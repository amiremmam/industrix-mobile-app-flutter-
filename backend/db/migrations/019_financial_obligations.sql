-- ─────────────────────────────────────────────────────────────────────────────
-- 019 — Phase 4, part 2: commission policies, obligations, and the money audit trail.
--
-- The governing rule of this phase is negative: NOTHING COMPUTES A RATE THAT NOBODY
-- SET. `commission_policies` therefore ships EMPTY. A calculation with no matching
-- policy throws `commission_not_configured` — the same shape as
-- `payment_not_configured`, which already refuses to pretend a gateway exists.
--
-- That is why there is no seed row and no default rate column. A default rate is a
-- business decision this codebase is not entitled to make, and a silent 0% would be
-- worse than an error: it would look like a computed answer.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS commission_policies (
  id INTEGER PRIMARY KEY,
  -- global | category | company. The narrower scope wins, and two policies of the
  -- SAME scope that both apply is a refusal rather than a coin toss.
  scope TEXT NOT NULL,
  -- Nullable on purpose: a global policy has neither, and a category policy has no
  -- company. Enforcing "exactly the right field is set" belongs in the engine, where
  -- it can produce a useful error, rather than in a CHECK that a portable DB may
  -- enforce differently.
  taxonomy_node_id INTEGER REFERENCES taxonomy_nodes(id),
  company_id INTEGER REFERENCES companies(id),
  -- Basis points, not a percentage: 2.5% is 250. Integers do not drift.
  rate_bps INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'EGP',
  effective_from TEXT,
  effective_to TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_commission_scope ON commission_policies(scope);
CREATE INDEX IF NOT EXISTS ix_commission_company ON commission_policies(company_id);

-- ── Who is owed what ───────────────────────────────────────────────────────
-- One row per party per master order. Money never moves; this is a record of what a
-- settlement WOULD be, with its arithmetic shown so it can be checked by hand.
CREATE TABLE IF NOT EXISTS financial_obligations (
  id INTEGER PRIMARY KEY,
  master_order_id INTEGER NOT NULL REFERENCES master_orders(id) ON DELETE CASCADE,
  -- supplier | carrier | installer | consultant | platform
  party_kind TEXT NOT NULL,
  -- NULL only for `platform`, which is the operator and is not a company.
  party_company_id INTEGER REFERENCES companies(id),
  -- Which child order the amount came from. NULL for the platform aggregate.
  order_id INTEGER REFERENCES orders(id),
  currency TEXT NOT NULL DEFAULT 'EGP',

  -- THE ARITHMETIC, STORED RATHER THAN RECOMPUTED. A basis amount that has to be
  -- derived later from a possibly-edited order is not evidence of anything.
  basis_kind TEXT NOT NULL,          -- net | shipping | services | commission
  basis_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  rate_bps INTEGER,                  -- NULL when no commission applied
  commission_amount NUMERIC(14,2),   -- NULL, never 0, when no policy was configured
  amount NUMERIC(14,2) NOT NULL,     -- what the party is owed, after any deduction

  -- pending | calculated | released | completed | withheld
  status TEXT NOT NULL DEFAULT 'calculated',
  -- Set when the commission could not be computed. The obligation is still recorded —
  -- the supplier is owed its net regardless — but the absence is explicit and the
  -- settlement is held back rather than being quietly 0.
  commission_code TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_obligation_master ON financial_obligations(master_order_id);
CREATE INDEX IF NOT EXISTS ix_obligation_party ON financial_obligations(party_company_id);
-- One obligation per (master order, party, basis). Recalculating updates it; it must
-- never fork into two rows that disagree about what the same party is owed.
CREATE UNIQUE INDEX IF NOT EXISTS ux_obligation_party
  ON financial_obligations(master_order_id, party_kind, basis_kind, party_company_id);

-- ── The money audit trail ──────────────────────────────────────────────────
-- Append-only. Every decision that touches an amount lands here, including decisions
-- that only READ it (a recalculation that found no policy is a decision too).
CREATE TABLE IF NOT EXISTS financial_events (
  id INTEGER PRIMARY KEY,
  master_order_id INTEGER REFERENCES master_orders(id) ON DELETE CASCADE,
  obligation_id INTEGER REFERENCES financial_obligations(id) ON DELETE CASCADE,
  settlement_id INTEGER,
  -- obligation.calculated | obligation.skipped | settlement.created | settlement.released
  -- | settlement.completed | settlement.withheld | settlement.recalculated
  -- | refund.requested | refund.approved | refund.refused
  kind TEXT NOT NULL,
  actor_user_id INTEGER REFERENCES users(id),
  amount_before NUMERIC(14,2),
  amount_after NUMERIC(14,2),
  -- The reason, verbatim. A withholding without a reason is indistinguishable from a
  -- bug, and this column is what makes the difference answerable a year later.
  reason TEXT,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_fin_event_master ON financial_events(master_order_id);
CREATE INDEX IF NOT EXISTS ix_fin_event_obligation ON financial_events(obligation_id);
