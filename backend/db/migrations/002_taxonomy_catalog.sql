-- INDUSTRIX migration 002: taxonomy (6 schemes), dynamic attributes, catalog
CREATE TABLE IF NOT EXISTS taxonomy_schemes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  description TEXT
);
CREATE TABLE IF NOT EXISTS taxonomy_nodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scheme_id INTEGER NOT NULL REFERENCES taxonomy_schemes(id),
  parent_id INTEGER REFERENCES taxonomy_nodes(id),
  code TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 1,
  name_ar TEXT NOT NULL,
  name_en TEXT,
  description_ar TEXT,
  description_en TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  sort_order INTEGER NOT NULL DEFAULT 0,
  source_ref TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(scheme_id, code)
);
CREATE TABLE IF NOT EXISTS taxonomy_node_brands (
  node_id INTEGER NOT NULL REFERENCES taxonomy_nodes(id) ON DELETE CASCADE,
  brand_id INTEGER NOT NULL,
  PRIMARY KEY (node_id, brand_id)
);
CREATE TABLE IF NOT EXISTS brands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  name_en TEXT,
  country TEXT,
  website TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS currencies (
  code TEXT PRIMARY KEY,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS attribute_definitions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scheme_id INTEGER NOT NULL REFERENCES taxonomy_schemes(id),
  taxonomy_node_id INTEGER REFERENCES taxonomy_nodes(id),
  key TEXT NOT NULL,
  label_ar TEXT NOT NULL,
  label_en TEXT NOT NULL,
  data_type TEXT NOT NULL DEFAULT 'text',
  unit_id INTEGER REFERENCES units(id),
  is_required INTEGER NOT NULL DEFAULT 0,
  is_filterable INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE(scheme_id, taxonomy_node_id, key)
);
CREATE TABLE IF NOT EXISTS attribute_options (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  attribute_id INTEGER NOT NULL REFERENCES attribute_definitions(id) ON DELETE CASCADE,
  value TEXT NOT NULL,
  label_ar TEXT,
  label_en TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT NOT NULL UNIQUE,
  name_ar TEXT NOT NULL,
  name_en TEXT,
  description_ar TEXT,
  description_en TEXT,
  taxonomy_node_id INTEGER NOT NULL REFERENCES taxonomy_nodes(id),
  brand_id INTEGER REFERENCES brands(id),
  manufacturer TEXT,
  model TEXT,
  unit_id INTEGER REFERENCES units(id),
  origin_country TEXT,
  condition TEXT NOT NULL DEFAULT 'new',
  status TEXT NOT NULL DEFAULT 'draft',
  keywords TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS product_attribute_values (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  attribute_id INTEGER NOT NULL REFERENCES attribute_definitions(id),
  text_value TEXT,
  number_value REAL,
  option_id INTEGER REFERENCES attribute_options(id),
  UNIQUE(product_id, attribute_id)
);
CREATE INDEX IF NOT EXISTS idx_taxonomy_parent ON taxonomy_nodes(parent_id);
CREATE INDEX IF NOT EXISTS idx_taxonomy_scheme ON taxonomy_nodes(scheme_id);
CREATE INDEX IF NOT EXISTS idx_products_node ON products(taxonomy_node_id);
CREATE INDEX IF NOT EXISTS idx_products_brand ON products(brand_id);
CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);
CREATE INDEX IF NOT EXISTS idx_attr_node ON attribute_definitions(taxonomy_node_id);
