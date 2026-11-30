-- 007: Master Product layer — review lifecycle, variants, revisions, relations.
--
-- WHY EXTEND `products` INSTEAD OF CREATING `master_products`
-- `products` is already the platform-owned canonical definition: supply_offers,
-- price_tiers and rfq_items all reference it. A parallel table would require
-- migrating those three plus 12 catalog tests for no behavioural gain. What is
-- genuinely missing is the *review lifecycle* and *edit history*, which is what
-- this migration adds.
--
-- PORTABILITY: everything here is CREATE TABLE ... IF NOT EXISTS and ALTER TABLE
-- ADD COLUMN. No DROP, no RENAME, no type change — migrations.rollback.test.js
-- fails the build otherwise, because a rollback to the previous release must
-- still be able to serve on this schema.

-- ── Review lifecycle on the master product ───────────────────────────────────
-- Existing statuses (draft/active/inactive) keep working: the catalog still
-- reads status='active', and approval is what sets it. The new values are
-- review (submitted), approved (platform-owned but not yet published), and
-- rejected/archived.
ALTER TABLE products ADD COLUMN review_status TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE products ADD COLUMN review_note TEXT;
ALTER TABLE products ADD COLUMN submitted_at TEXT;
ALTER TABLE products ADD COLUMN reviewed_at TEXT;
ALTER TABLE products ADD COLUMN approved_by INTEGER REFERENCES users(id);
-- Structured specifications live in product_attribute_values (already exists);
-- this is the denormalised copy the search and the matcher read, so a matching
-- pass never has to join six tables.
ALTER TABLE products ADD COLUMN spec_summary TEXT;
ALTER TABLE products ADD COLUMN keywords_en TEXT;
ALTER TABLE products ADD COLUMN product_type TEXT;
ALTER TABLE products ADD COLUMN category TEXT;
ALTER TABLE products ADD COLUMN specialization TEXT;

-- review_status is what authorisation decisions read; index it for the admin queue.
CREATE INDEX IF NOT EXISTS ix_products_review_status ON products(review_status);
CREATE INDEX IF NOT EXISTS ix_products_taxonomy ON products(taxonomy_node_id);

-- ── Product variants ────────────────────────────────────────────────────────
-- A variant is a real distinct entity (model/version/configuration) that a
-- supplier offer may target instead of the master product itself.
CREATE TABLE IF NOT EXISTS product_variants (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sku TEXT,
  name_ar TEXT NOT NULL,
  name_en TEXT,
  model TEXT,
  configuration TEXT,
  spec_summary TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_product_variants_product ON product_variants(product_id);

-- ── Revision history ────────────────────────────────────────────────────────
-- Every specification edit and every review decision writes one row, so "who
-- changed this and when" is answerable without reconstructing diffs later.
CREATE TABLE IF NOT EXISTS product_revisions (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  revision_no INTEGER NOT NULL,
  change_kind TEXT NOT NULL,
  summary TEXT,
  snapshot_json TEXT,
  actor_user_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_product_revisions_product ON product_revisions(product_id, revision_no);

-- ── Relations between products ──────────────────────────────────────────────
-- compatible | alternative | superseded | accessory
CREATE TABLE IF NOT EXISTS product_relations (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  related_product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  relation TEXT NOT NULL,
  note TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(product_id, related_product_id, relation)
);

-- ── Approved brands per taxonomy node ───────────────────────────────────────
-- Phase 1.3 asks for "managing approved brands for each taxonomy/category".
-- taxonomy_node_brands already exists (996 rows, imported from the legacy
-- fixture) but carries no approval state, so approval is added to it rather
-- than duplicating the mapping.
ALTER TABLE taxonomy_node_brands ADD COLUMN approved INTEGER NOT NULL DEFAULT 1;
ALTER TABLE taxonomy_node_brands ADD COLUMN approved_by INTEGER REFERENCES users(id);
ALTER TABLE taxonomy_node_brands ADD COLUMN approved_at TEXT;
