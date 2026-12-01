'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// Master Product domain: review lifecycle, variants, revisions, relations.
//
// THE HOLE THIS CLOSES
// POST /products used to accept `status` straight from the request body, so
// anyone holding products.manage could publish to the public catalog with
// `status: 'active'` and no review at all. Publishing is now a consequence of
// an approval decision, not a field a client can set.
//
// Two axes exist and must not be confused:
//   review_status — the platform's editorial decision
//                   draft → review → approved | rejected ; approved → archived
//   status        — catalog visibility
//                   draft | active | inactive
// `active` can only be reached through approve(). Everything else the catalog
// already reads (`status='active'`) keeps working unchanged.
// ─────────────────────────────────────────────────────────────────────────────
const crypto = require('node:crypto');
const { get, run, query, transaction } = require('./db');
const { notFound, badRequest, conflict, forbidden } = require('./errors');
const { audit } = require('./audit');

const REVIEW_STATUSES = ['draft', 'review', 'approved', 'rejected', 'archived'];

// Legal editorial transitions. `archived` is terminal; a rejected product may be
// corrected and resubmitted, which is the whole point of recording review_note.
const REVIEW_TRANSITIONS = {
  draft: ['review'],
  review: ['approved', 'rejected'],
  rejected: ['draft', 'review'],
  approved: ['archived'],
  archived: [],
};

function assertReviewTransition(from, to) {
  const allowed = REVIEW_TRANSITIONS[from] || [];
  if (!allowed.includes(to)) {
    throw conflict(`Illegal review transition: ${from} -> ${to} (allowed: ${allowed.length ? allowed.join(', ') : 'none, state is final'})`);
  }
}

/** Bump revision number, snapshot the product, record who did it and why. */
function recordRevision(productId, changeKind, summary, actorUserId, snapshot) {
  const last = get('SELECT MAX(revision_no) AS n FROM product_revisions WHERE product_id = ?', [productId]);
  const next = Number((last && last.n) || 0) + 1;
  const row = snapshot || get('SELECT * FROM products WHERE id = ?', [productId]);
  run(
    `INSERT INTO product_revisions (product_id, revision_no, change_kind, summary, snapshot_json, actor_user_id)
     VALUES (?,?,?,?,?,?)`,
    [productId, next, changeKind, summary || null, row ? JSON.stringify(row) : null, actorUserId || null],
  );
  return next;
}

/**
 * Mandatory specifications that are still missing, given the taxonomy node the
 * product sits in. Publication is blocked while this is non-empty — Phase 1.3
 * "preventing publication when mandatory specifications are missing".
 */
function missingMandatorySpecs(product) {
  const defs = query(
    `SELECT ad.id, ad.key, ad.label_ar, ad.is_required
       FROM attribute_definitions ad
      WHERE ad.is_required = 1
        AND (ad.taxonomy_node_id = ? OR ad.taxonomy_node_id IS NULL)`,
    [product.taxonomy_node_id],
  );
  if (!defs.length) return [];
  const filled = new Set(
    query('SELECT attribute_id FROM product_attribute_values WHERE product_id = ?', [product.id])
      .map((r) => Number(r.attribute_id)),
  );
  return defs.filter((d) => !filled.has(Number(d.id))).map((d) => d.key);
}

// ── create (draft only) ──────────────────────────────────────────────────────
// The client may not choose a review state. Everything starts as a draft; the
// only way out is submit() then approve()/reject().
function createMasterProduct(d, actorUserId) {
  return transaction(() => {
    const exists = get('SELECT id FROM products WHERE sku = ?', [d.sku]);
    if (exists) throw conflict(`SKU already exists: ${d.sku}`);

    const { id } = run(
      `INSERT INTO products (sku, name_ar, name_en, description_ar, description_en,
        taxonomy_node_id, brand_id, manufacturer, model, unit_id, origin_country,
        condition, status, keywords, keywords_en, product_type, category,
        specialization, spec_summary, review_status, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        d.sku, d.name_ar, d.name_en || null, d.description_ar || null, d.description_en || null,
        d.taxonomy_node_id, d.brand_id || null, d.manufacturer || null, d.model || null,
        d.unit_id || null, d.origin_country || null, d.condition || 'new',
        'draft', d.keywords || null, d.keywords_en || null,
        d.product_type || null, d.category || null, d.specialization || null,
        d.spec_summary || null, 'draft', actorUserId,
      ],
    );

    // Specifications: { attribute_id: value } or [{attribute_id, value}].
    applySpecs(id, d.specifications, actorUserId);
    for (const v of d.variants || []) insertVariant(id, v);
    recordRevision(id, 'created', 'master product created', actorUserId);
    return id;
  });
}

function applySpecs(productId, specs, actorUserId) {
  if (!specs) return;
  const list = Array.isArray(specs)
    ? specs
    : Object.entries(specs).map(([attribute_id, value]) => ({ attribute_id, value }));
  for (const s of list) {
    const attributeId = Number(s.attribute_id);
    if (!Number.isInteger(attributeId) || attributeId <= 0) throw badRequest(`Invalid attribute_id: ${s.attribute_id}`);
    const def = get('SELECT id, data_type FROM attribute_definitions WHERE id = ?', [attributeId]);
    if (!def) throw badRequest(`Unknown attribute: ${attributeId}`);
    const value = s.value;
    const num = def.data_type === 'number' || def.data_type === 'decimal' ? Number(value) : null;
    if (num !== null && Number.isNaN(num)) throw badRequest(`Attribute ${attributeId} expects a number`);
    // Upsert on (product_id, attribute_id): a spec edit replaces, never duplicates.
    const existing = get('SELECT id FROM product_attribute_values WHERE product_id = ? AND attribute_id = ?',
      [productId, attributeId]);
    if (existing) {
      run('UPDATE product_attribute_values SET text_value = ?, number_value = ? WHERE id = ?',
        [num === null ? String(value ?? '') : null, num, existing.id]);
    } else {
      run('INSERT INTO product_attribute_values (product_id, attribute_id, text_value, number_value) VALUES (?,?,?,?)',
        [productId, attributeId, num === null ? String(value ?? '') : null, num]);
    }
    if (actorUserId) audit(actorUserId, 'product.spec.set', 'product', productId, null, { attribute_id: attributeId });
  }
}

function insertVariant(productId, v) {
  if (!v || !v.name_ar) throw badRequest('A variant needs name_ar');
  const { id } = run(
    `INSERT INTO product_variants (product_id, sku, name_ar, name_en, model, configuration, spec_summary, status, sort_order)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [productId, v.sku || null, v.name_ar, v.name_en || null, v.model || null,
      v.configuration || null, v.spec_summary || null, v.status || 'active', v.sort_order || 0],
  );
  return id;
}

// ── edit ─────────────────────────────────────────────────────────────────────
// Editing an approved product sends it back to review: an approval is a decision
// about specific content, so changing the content without re-review would make
// the approval meaningless.
function updateMasterProduct(productId, d, actorUserId) {
  return transaction(() => {
    const before = get('SELECT * FROM products WHERE id = ? AND deleted_at IS NULL', [productId]);
    if (!before) throw notFound('Product');

    const fields = [
      'name_ar', 'name_en', 'description_ar', 'description_en', 'brand_id', 'manufacturer',
      'model', 'unit_id', 'origin_country', 'condition', 'keywords', 'keywords_en',
      'product_type', 'category', 'specialization', 'spec_summary',
    ];
    const sets = [];
    const params = [];
    const changed = [];
    for (const f of fields) {
      if (d[f] === undefined) continue;
      if (String(before[f] ?? '') !== String(d[f] ?? '')) changed.push(f);
      sets.push(`${f} = ?`);
      params.push(d[f] === '' ? null : d[f]);
    }
    // The taxonomy may be corrected too, but never to a node that does not exist.
    if (d.taxonomy_node_id !== undefined && Number(d.taxonomy_node_id) !== Number(before.taxonomy_node_id)) {
      const node = get('SELECT id FROM taxonomy_nodes WHERE id = ?', [d.taxonomy_node_id]);
      if (!node) throw badRequest(`Unknown taxonomy node: ${d.taxonomy_node_id}`);
      sets.push('taxonomy_node_id = ?');
      params.push(d.taxonomy_node_id);
      changed.push('taxonomy_node_id');
    }
    if (d.specifications !== undefined) {
      applySpecs(productId, d.specifications, actorUserId);
      changed.push('specifications');
    }
    if (!sets.length && !changed.length && !d.variants) throw badRequest('Nothing to update');

    // Only an approved product is sent back to review; a draft stays a draft.
    // Leaving the public catalog matters as much as the review flag: an approved
    // product that is edited and stays `status='active'` would publish the NEW
    // content with the OLD approval — which is exactly what review exists to
    // prevent. Found by test/master-product.test.js, not by reading the code.
    let reviewStatus = before.review_status;
    const sendBack = before.review_status === 'approved' && changed.length > 0;
    if (sendBack) reviewStatus = 'review';
    if (sets.length) {
      sets.push('review_status = ?');
      params.push(reviewStatus);
      if (sendBack) { sets.push("status = 'draft'"); }
      sets.push('updated_at = CURRENT_TIMESTAMP');
      run(`UPDATE products SET ${sets.join(', ')} WHERE id = ?`, [...params, productId]);
    } else if (reviewStatus !== before.review_status) {
      run(`UPDATE products SET review_status = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [reviewStatus, sendBack ? 'draft' : before.status, productId]);
    }
    for (const v of d.variants || []) insertVariant(productId, v);
    if (changed.length) {
      recordRevision(productId, 'edited', `changed: ${changed.join(', ')}`, actorUserId, before);
    }
    return { changed, reviewStatus };
  });
}

// ── review workflow ──────────────────────────────────────────────────────────
function submitForReview(productId, actorUserId) {
  return transaction(() => {
    const p = get('SELECT * FROM products WHERE id = ? AND deleted_at IS NULL', [productId]);
    if (!p) throw notFound('Product');
    assertReviewTransition(p.review_status, 'review');
    run(`UPDATE products SET review_status = 'review', status = 'draft',
          submitted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [productId]);
    recordRevision(productId, 'submitted', 'submitted for review', actorUserId, p);
    audit(actorUserId, 'product.submit', 'product', productId, { review_status: p.review_status }, { review_status: 'review' });
    return get('SELECT * FROM products WHERE id = ?', [productId]);
  });
}

function reviewProduct(productId, decision, note, actorUserId) {
  if (!['approve', 'reject'].includes(decision)) throw badRequest('decision must be approve or reject');
  if (decision === 'reject' && !note) throw badRequest('A rejection needs a reason');
  return transaction(() => {
    const p = get('SELECT * FROM products WHERE id = ? AND deleted_at IS NULL', [productId]);
    if (!p) throw notFound('Product');
    const target = decision === 'approve' ? 'approved' : 'rejected';
    assertReviewTransition(p.review_status, target);

    if (decision === 'approve') {
      // Mandatory specs are checked HERE, not at create time: a draft is allowed
      // to be incomplete, publication is not.
      const missing = missingMandatorySpecs(p);
      if (missing.length) {
        throw conflict(`Cannot approve: missing mandatory specifications (${missing.join(', ')})`);
      }
      run(`UPDATE products SET review_status = 'approved', status = 'active',
            review_note = ?, reviewed_at = CURRENT_TIMESTAMP, approved_by = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?`, [note || null, actorUserId, productId]);
    } else {
      run(`UPDATE products SET review_status = 'rejected', status = 'draft',
            review_note = ?, reviewed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?`, [note || null, productId]);
    }
    recordRevision(productId, decision === 'approve' ? 'approved' : 'rejected', note || null, actorUserId, p);
    audit(actorUserId, `product.${decision}`, 'product', productId,
      { review_status: p.review_status, status: p.status },
      { review_status: target, note: note || null });
    return get('SELECT * FROM products WHERE id = ?', [productId]);
  });
}

function archiveProduct(productId, actorUserId) {
  return transaction(() => {
    // Serialize the catalog and report-driven archive paths on the same row.
    if (!run('UPDATE products SET id = id WHERE id = ? AND deleted_at IS NULL', [productId]).changes) throw notFound('Product');
    const p = get('SELECT * FROM products WHERE id = ? AND deleted_at IS NULL', [productId]);
    assertReviewTransition(p.review_status, 'archived');
    run(`UPDATE products SET review_status = 'archived', status = 'inactive', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [productId]);
    recordRevision(productId, 'archived', null, actorUserId, p);
    audit(actorUserId, 'product.archive', 'product', productId, { review_status: p.review_status }, { review_status: 'archived' });
    return get('SELECT * FROM products WHERE id = ?', [productId]);
  });
}

// ── relations ────────────────────────────────────────────────────────────────
const RELATIONS = ['compatible', 'alternative', 'superseded', 'accessory'];

function addRelation(productId, relatedProductId, relation, actorUserId) {
  if (!RELATIONS.includes(relation)) throw badRequest(`relation must be one of ${RELATIONS.join(', ')}`);
  if (Number(productId) === Number(relatedProductId)) throw badRequest('A product cannot relate to itself');
  const both = get('SELECT id FROM products WHERE id IN (?,?) AND deleted_at IS NULL', [productId, relatedProductId]);
  if (query('SELECT id FROM products WHERE id IN (?,?) AND deleted_at IS NULL', [productId, relatedProductId]).length !== 2) {
    throw notFound('Product');
  }
  const dup = get('SELECT id FROM product_relations WHERE product_id = ? AND related_product_id = ? AND relation = ?',
    [productId, relatedProductId, relation]);
  if (dup) throw conflict('That relation already exists');
  const { id } = run('INSERT INTO product_relations (product_id, related_product_id, relation, created_by) VALUES (?,?,?,?)',
    [productId, relatedProductId, relation, actorUserId]);
  audit(actorUserId, 'product.relation.add', 'product', productId, null, { related: relatedProductId, relation });
  return id;
}

function relationsFor(productId) {
  return query(
    `SELECT pr.id, pr.relation, pr.related_product_id, p.name_ar, p.name_en, p.sku, p.review_status
       FROM product_relations pr JOIN products p ON p.id = pr.related_product_id
      WHERE pr.product_id = ? AND p.deleted_at IS NULL AND p.review_status <> 'archived'
      ORDER BY pr.relation, p.name_ar`,
    [productId],
  );
}

module.exports = {
  REVIEW_STATUSES, REVIEW_TRANSITIONS, RELATIONS,
  assertReviewTransition, createMasterProduct, updateMasterProduct, submitForReview,
  reviewProduct, archiveProduct, addRelation, relationsFor,
  recordRevision, missingMandatorySpecs, applySpecs, insertVariant,
};
