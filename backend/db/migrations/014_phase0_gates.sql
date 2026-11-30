-- ─────────────────────────────────────────────────────────────────────────────
-- 014 — Phase 0 gates.
--
-- The roadmap's ten mandatory requirements are properties of HOW phases are built,
-- not features. If the harness does not exist before the first feature, it never
-- gets added — that is the documented history of this repository (73526c96 fixed a
-- test hazard for one file and left it for the next one written).
--
-- This migration adds only PERMISSION ROWS. Five capabilities the later phases gate
-- on, named now so that a route cannot be written before its permission exists and
-- then quietly shipped ungated:
--
--   services.provide   Phase 1 — an independent installer/consultant acts
--   hub.operate        Phase 2 — a hub operator receives, inspects, consolidates
--   finance.view       Phase 4 — seeing obligations and settlements
--   finance.settle     Phase 4 — releasing a settlement is not a staff action
--   finance.refund     Phase 4 — a refund moves money out; super_admin only
--
-- Why rows and not a CHECK or a column: `permissions` already exists with
-- (id, key, name_ar, name_en) and `role_permissions` already joins it. Adding
-- capabilities is data in this schema, which is why this phase needs no destructive
-- DDL at all.
--
-- super_admin: the seed grants it every permission row (`rolePerms.super_admin =
-- perms.map(...)`), so it holds a row for each of these five as well. That is
-- existing behaviour and is left alone — `requirePermission` also short-circuits on
-- the role, so the row is redundant but harmless. Stated precisely because an earlier
-- draft of this comment claimed no such row exists, and the test proved otherwise.
--
-- Idempotent by construction: the INSERTs are guarded by NOT EXISTS, so re-running
-- the migration (the CI job runs migrations twice to prove this) changes nothing.
--
-- Portable DDL only. No DROP / TRUNCATE / RENAME / ALTER COLUMN.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── The five capabilities ────────────────────────────────────────────────────
INSERT INTO permissions (key, name_ar, name_en)
SELECT 'services.provide', 'تقديم خدمات التركيب والاستشارة', 'Provide installation and consulting services'
WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE key = 'services.provide');

INSERT INTO permissions (key, name_ar, name_en)
SELECT 'hub.operate', 'تشغيل مركز التجميع', 'Operate a consolidation hub'
WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE key = 'hub.operate');

INSERT INTO permissions (key, name_ar, name_en)
SELECT 'finance.view', 'عرض الالتزامات المالية', 'View financial obligations'
WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE key = 'finance.view');

INSERT INTO permissions (key, name_ar, name_en)
SELECT 'finance.settle', 'تحرير التسويات', 'Release settlements'
WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE key = 'finance.settle');

INSERT INTO permissions (key, name_ar, name_en)
SELECT 'finance.refund', 'اعتماد الاسترداد', 'Approve refunds'
WHERE NOT EXISTS (SELECT 1 FROM permissions WHERE key = 'finance.refund');

-- ── Grants ───────────────────────────────────────────────────────────────────
-- Each pair (role, permission) inserted once. The role keys are the ones the seed
-- creates: installer, freelancer, logistics, staff, super_admin.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.key = 'installer' AND p.key = 'services.provide'
  AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id);

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.key = 'freelancer' AND p.key = 'services.provide'
  AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id);

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.key = 'logistics' AND p.key = 'hub.operate'
  AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id);

-- Reading finance is a staff capability; releasing and refunding are not.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.key = 'staff' AND p.key = 'finance.view'
  AND NOT EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id);
