-- INDUSTRIX migration 004: RFQ -> quotes -> compare -> orders (payments optional/off)
CREATE TABLE IF NOT EXISTS rfqs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  buyer_company_id INTEGER NOT NULL REFERENCES companies(id),
  created_by INTEGER REFERENCES users(id),
  type TEXT NOT NULL DEFAULT 'product',
  title TEXT NOT NULL,
  is_blind INTEGER NOT NULL DEFAULT 0,
  delivery_governorate_id INTEGER REFERENCES governorates(id),
  delivery_city_id INTEGER REFERENCES cities(id),
  delivery_address TEXT,
  needed_by TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS rfq_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rfq_id INTEGER NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id),
  service_id INTEGER REFERENCES services(id),
  description TEXT NOT NULL,
  qty REAL NOT NULL DEFAULT 1,
  unit_id INTEGER REFERENCES units(id),
  specs TEXT
);
CREATE TABLE IF NOT EXISTS rfq_recipients (
  rfq_id INTEGER NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  PRIMARY KEY (rfq_id, company_id)
);
CREATE TABLE IF NOT EXISTS rfq_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rfq_id INTEGER NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
  file_id INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'attachment'
);
CREATE TABLE IF NOT EXISTS quotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rfq_id INTEGER NOT NULL REFERENCES rfqs(id),
  supplier_company_id INTEGER NOT NULL REFERENCES companies(id),
  created_by INTEGER REFERENCES users(id),
  validity_days INTEGER,
  status TEXT NOT NULL DEFAULT 'submitted',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS quote_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  rfq_item_id INTEGER REFERENCES rfq_items(id),
  description TEXT NOT NULL,
  qty REAL NOT NULL DEFAULT 1,
  unit_price NUMERIC(14,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EGP'
);
CREATE TABLE IF NOT EXISTS quote_add_ons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'EGP',
  note TEXT
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quote_id INTEGER REFERENCES quotes(id),
  rfq_id INTEGER REFERENCES rfqs(id),
  buyer_company_id INTEGER NOT NULL REFERENCES companies(id),
  supplier_company_id INTEGER NOT NULL REFERENCES companies(id),
  currency TEXT NOT NULL DEFAULT 'EGP',
  net_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  vat_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  shipping_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  services_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  discount_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  grand_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'confirmed',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  qty REAL NOT NULL DEFAULT 1,
  unit_price NUMERIC(14,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EGP'
);
CREATE TABLE IF NOT EXISTS order_status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_by INTEGER REFERENCES users(id),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  amount NUMERIC(14,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EGP',
  method TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_rfqs_buyer ON rfqs(buyer_company_id);
CREATE INDEX IF NOT EXISTS idx_rfqs_status ON rfqs(status);
CREATE INDEX IF NOT EXISTS idx_quotes_rfq ON quotes(rfq_id);
CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer_company_id);
CREATE INDEX IF NOT EXISTS idx_orders_supplier ON orders(supplier_company_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
