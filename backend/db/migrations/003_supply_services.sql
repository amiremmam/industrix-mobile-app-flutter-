-- INDUSTRIX migration 003: supply offers (independent) + services (independent)
CREATE TABLE IF NOT EXISTS supply_offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  price NUMERIC(14,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EGP',
  unit_id INTEGER REFERENCES units(id),
  moq INTEGER NOT NULL DEFAULT 1,
  stock_qty INTEGER NOT NULL DEFAULT 0,
  lead_days INTEGER,
  warranty TEXT,
  payment_terms TEXT,
  valid_until TEXT,
  delivery_place TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS price_tiers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  offer_id INTEGER NOT NULL REFERENCES supply_offers(id) ON DELETE CASCADE,
  min_qty INTEGER NOT NULL,
  price NUMERIC(14,2) NOT NULL,
  UNIQUE(offer_id, min_qty)
);
CREATE TABLE IF NOT EXISTS offer_add_ons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  offer_id INTEGER NOT NULL REFERENCES supply_offers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  price NUMERIC(14,2),
  currency TEXT NOT NULL DEFAULT 'EGP',
  scope TEXT
);
CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  taxonomy_node_id INTEGER REFERENCES taxonomy_nodes(id),
  title_ar TEXT NOT NULL,
  title_en TEXT,
  description_ar TEXT,
  description_en TEXT,
  scope TEXT,
  pricing_mode TEXT NOT NULL DEFAULT 'quote',
  price NUMERIC(14,2),
  currency TEXT NOT NULL DEFAULT 'EGP',
  unit_id INTEGER REFERENCES units(id),
  duration_days INTEGER,
  requirements TEXT,
  warranty TEXT,
  rating REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS service_coverage (
  service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  governorate_id INTEGER NOT NULL REFERENCES governorates(id),
  PRIMARY KEY (service_id, governorate_id)
);
CREATE INDEX IF NOT EXISTS idx_offers_product ON supply_offers(product_id);
CREATE INDEX IF NOT EXISTS idx_offers_company ON supply_offers(company_id);
CREATE INDEX IF NOT EXISTS idx_services_company ON services(company_id);
CREATE INDEX IF NOT EXISTS idx_services_status ON services(status);
