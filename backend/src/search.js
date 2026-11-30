'use strict';
// Search: SQLite LIKE now (dev); PostgreSQL FTS (tsvector + trigram) in prod.
// Interface is stable so routes never change when the engine is swapped.
const { query } = require('./db');
// `afterId` selects the keyset form: walk forward from the last id the caller was
// already given. It cannot be used to jump to an arbitrary offset, which is what
// makes the deep-crawl pattern (page=1..N) bounded without capping honest browsing.
function searchProducts({ q, taxonomyNodeId, brandId, status = 'active', page = 1, limit = 20, afterId = null }) {
  const where = ['p.deleted_at IS NULL'];
  const params = [];
  if (status) { where.push('p.status = ?'); params.push(status); }
  if (taxonomyNodeId) { where.push('p.taxonomy_node_id = ?'); params.push(taxonomyNodeId); }
  if (brandId) { where.push('p.brand_id = ?'); params.push(brandId); }
  if (q) {
    const like = `%${q}%`;
    where.push('(p.name_ar LIKE ? OR p.name_en LIKE ? OR p.sku LIKE ? OR p.model LIKE ? OR p.keywords LIKE ? OR p.description_ar LIKE ? OR p.description_en LIKE ?)');
    params.push(like, like, like, like, like, like, like);
  }
  const keyset = afterId !== null && afterId !== undefined;
  if (keyset) { where.push('p.id < ?'); params.push(Number(afterId)); }
  const w = where.join(' AND ');
  const totalRow = query(`SELECT COUNT(*) AS c FROM products p WHERE ${w}`, params)[0];
  const base = `SELECT p.*, b.name AS brand_name, t.name_ar AS taxonomy_ar, t.name_en AS taxonomy_en
    FROM products p LEFT JOIN brands b ON b.id = p.brand_id
    LEFT JOIN taxonomy_nodes t ON t.id = p.taxonomy_node_id
    WHERE ${w} ORDER BY p.id DESC LIMIT ?`;
  const rows = keyset
    ? query(base, [...params, limit])
    : query(`${base} OFFSET ?`, [...params, limit, (page - 1) * limit]);
  return { rows, total: totalRow.c, keyset };
}
function searchServices({ q, governorateId, page = 1, limit = 20, afterId = null }) {
  const where = ['s.deleted_at IS NULL', "s.status = 'active'"];
  const params = [];
  if (q) { const like = `%${q}%`; where.push('(s.title_ar LIKE ? OR s.title_en LIKE ? OR s.description_ar LIKE ?)'); params.push(like, like, like); }
  if (governorateId) {
    where.push('EXISTS (SELECT 1 FROM service_coverage sc WHERE sc.service_id = s.id AND sc.governorate_id = ?)');
    params.push(governorateId);
  }
  const keyset = afterId !== null && afterId !== undefined;
  if (keyset) { where.push('s.id < ?'); params.push(Number(afterId)); }
  const w = where.join(' AND ');
  const totalRow = query(`SELECT COUNT(*) AS c FROM services s WHERE ${w}`, params)[0];
  const base = `SELECT s.*, c.name_ar AS company_ar FROM services s
    JOIN companies c ON c.id = s.company_id WHERE ${w} ORDER BY s.id DESC LIMIT ?`;
  const rows = keyset
    ? query(base, [...params, limit])
    : query(`${base} OFFSET ?`, [...params, limit, (page - 1) * limit]);
  return { rows, total: totalRow.c, keyset };
}
module.exports = { searchProducts, searchServices };
