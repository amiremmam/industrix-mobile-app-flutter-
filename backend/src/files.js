'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// File storage.
//
// Three guarantees:
//  1. Validation is by CONTENT, not by the client-supplied MIME type or filename
//     (magic-byte sniffing + extension allowlist + size limit).
//  2. Bytes live in a PRIVATE bucket. Nothing is publicly readable; access is a
//     short-lived signed URL and only to callers who may see that file.
//  3. The storage driver is replaceable: `local` for development/tests,
//     `supabase` (S3-compatible API) for staging/production. Routes never talk to
//     a bucket directly.
// ─────────────────────────────────────────────────────────────────────────────
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');
const { run, get, query } = require('./db');
const { badRequest, notFound, forbidden } = require('./errors');
const { logger } = require('./logging');

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '..', 'data', 'uploads');
const MAX_MB = Number(process.env.MAX_UPLOAD_MB || 10);
const MAX_BYTES = MAX_MB * 1024 * 1024;
const DRIVER = (process.env.STORAGE_DRIVER || (process.env.STORAGE_BUCKET && process.env.SUPABASE_URL ? 'supabase' : 'local')).toLowerCase();
const BUCKET = process.env.STORAGE_BUCKET || null;
const SIGNED_URL_TTL = Number(process.env.SIGNED_URL_TTL_SECONDS || 300);

// ── content sniffing ────────────────────────────────────────────────────────
// Extensions we accept, and the magic bytes that must match them.
const TYPES = [
  { mime: 'image/jpeg', ext: 'jpg', kind: 'image', magic: [Buffer.from([0xff, 0xd8, 0xff])] },
  { mime: 'image/png', ext: 'png', kind: 'image', magic: [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])] },
  { mime: 'image/webp', ext: 'webp', kind: 'image', magic: [Buffer.from('RIFF'), Buffer.from('WEBP')], magicOffsets: [0, 8] },
  { mime: 'application/pdf', ext: 'pdf', kind: 'doc', magic: [Buffer.from('%PDF-')] },
  // OOXML (docx/xlsx) and legacy office files are ZIP/OLE containers.
  { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx', kind: 'doc', magic: [Buffer.from([0x50, 0x4b, 0x03, 0x04])] },
  { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx', kind: 'doc', magic: [Buffer.from([0x50, 0x4b, 0x03, 0x04])] },
  { mime: 'application/msword', ext: 'doc', kind: 'doc', magic: [Buffer.from([0xd0, 0xcf, 0x11, 0xe0])] },
  { mime: 'application/vnd.ms-excel', ext: 'xls', kind: 'doc', magic: [Buffer.from([0xd0, 0xcf, 0x11, 0xe0])] },
];
const ALLOWED_MIME = TYPES.map((t) => t.mime);

/** Returns the detected type, or null when the content does not match its claim. */
function sniff(buffer) {
  if (!buffer || buffer.length < 12) return null;
  for (const type of TYPES) {
    const offsets = type.magicOffsets || type.magic.map(() => 0);
    const ok = type.magic.every((sig, i) => buffer.subarray(offsets[i], offsets[i] + sig.length).equals(sig));
    if (ok) return type;
  }
  return null;
}

/**
 * Validate an uploaded buffer against its declared MIME type and the policy for
 * `purpose` (documents vs avatars). Throws 400 with a specific reason.
 */
function validateUpload(file, { purpose = 'document' } = {}) {
  if (!file || !file.buffer || !file.size) throw badRequest('Empty upload');
  if (file.size > MAX_BYTES) throw badRequest(`File larger than ${MAX_MB} MB`);
  const declared = String(file.mimetype || '').toLowerCase();
  if (!ALLOWED_MIME.includes(declared)) throw badRequest(`File type not allowed: ${declared || 'unknown'}`);
  const detected = sniff(file.buffer);
  if (!detected) {
    throw badRequest('File content does not match a supported document or image format');
  }
  if (detected.mime !== declared) {
    // A .pdf renamed to .png, a script disguised as an image, etc.
    throw badRequest(`File content is ${detected.mime} but the upload claims ${declared}`);
  }
  if (purpose === 'avatar' && detected.kind !== 'image') throw badRequest('An avatar must be an image');
  return detected;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 5, fields: 20 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIME.includes(String(file.mimetype || '').toLowerCase())) {
      return cb(badRequest(`File type not allowed: ${file.mimetype}`));
    }
    return cb(null, true);
  },
});

// ── storage drivers ─────────────────────────────────────────────────────────
function objectKey(ownerUserId, ext) {
  // Never derive the path from the client filename (path traversal, collisions).
  return `u${ownerUserId}/${new Date().toISOString().slice(0, 10)}/${crypto.randomBytes(16).toString('hex')}.${ext}`;
}

const localDriver = {
  name: 'local',
  async put(key, buffer) {
    const full = path.join(UPLOAD_DIR, key);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, buffer, { mode: 0o600 });
    return { key };
  },
  async remove(key) {
    fs.rmSync(path.join(UPLOAD_DIR, key), { force: true });
  },
  /** Local dev has no bucket: the API streams the bytes itself after an auth check. */
  async signedUrl(key) { return `/api/v1/files/${encodeURIComponent(key)}/content`; },
  async read(key) {
    const full = path.join(UPLOAD_DIR, key);
    if (!fs.existsSync(full)) throw notFound('File');
    return fs.readFileSync(full);
  },
};

const supabaseDriver = {
  name: 'supabase',
  base() {
    const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for the supabase storage driver');
    if (!BUCKET) throw new Error('STORAGE_BUCKET is required for the supabase storage driver');
    return { url, key };
  },
  async put(key, buffer, mime) {
    const { url, key: serviceKey } = this.base();
    const res = await fetch(`${url}/storage/v1/object/${BUCKET}/${key}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': mime,
        'x-upsert': 'false',
        'cache-control': 'private, max-age=0',
      },
      body: buffer,
    });
    if (!res.ok) throw new Error(`storage upload failed (${res.status})`);
    return { key };
  },
  async remove(key) {
    const { url, key: serviceKey } = this.base();
    await fetch(`${url}/storage/v1/object/${BUCKET}/${key}`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${serviceKey}` },
    });
  },
  /** Short-lived signed URL: the bucket itself stays private. */
  async signedUrl(key) {
    const { url, key: serviceKey } = this.base();
    const res = await fetch(`${url}/storage/v1/object/sign/${BUCKET}/${key}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: SIGNED_URL_TTL }),
    });
    if (!res.ok) throw new Error(`storage signing failed (${res.status})`);
    const body = await res.json();
    return `${url}/storage/v1${body.signedURL || body.signedUrl}`;
  },
  async read(key) {
    const url = await this.signedUrl(key);
    const res = await fetch(url);
    if (!res.ok) throw notFound('File');
    return Buffer.from(await res.arrayBuffer());
  },
};

const driver = DRIVER === 'supabase' ? supabaseDriver : localDriver;

// ── persistence ─────────────────────────────────────────────────────────────
/**
 * Validate, store, and record a file. The DB row is written only after the bytes
 * are stored; a storage failure never leaves a dangling "file" the client thinks
 * it can use.
 */
// Entity kinds a client may attach a file to, and the check that the caller is
// actually allowed to act for that entity. Without this, `entity_kind/entity_id`
// came straight from the request body: a user could file an upload against another
// company and, because file access follows `file_links`, become able to hand that
// file to whoever controls the target.
const LINKABLE_ENTITY_KINDS = ['company', 'rfq', 'order'];

/**
 * @returns {null|string} null when acceptable, otherwise the reason to refuse.
 */
function entityLinkProblem(userId, entity) {
  if (!entity || !entity.kind || entity.id == null) return null;
  const kind = String(entity.kind);
  if (!LINKABLE_ENTITY_KINDS.includes(kind)) return `Unsupported entity kind: ${kind}`;
  const id = Number(entity.id);
  if (!Number.isInteger(id) || id <= 0) return 'Invalid entity id';
  if (kind === 'company') {
    const membership = get('SELECT 1 AS x FROM company_members WHERE company_id = ? AND user_id = ?', [id, userId]);
    if (!membership) return 'You are not a member of that company';
    return null;
  }
  if (kind === 'rfq') {
    const rfq = get('SELECT buyer_company_id FROM rfqs WHERE id = ?', [id]);
    if (!rfq) return 'Unknown RFQ';
    const mine = query('SELECT company_id FROM company_members WHERE user_id = ?', [userId]).map((r) => Number(r.company_id));
    if (!mine.includes(Number(rfq.buyer_company_id))) return 'Only the buying company may attach files to this RFQ';
    return null;
  }
  const order = get('SELECT buyer_company_id, supplier_company_id FROM orders WHERE id = ?', [id]);
  if (!order) return 'Unknown order';
  const mine = query('SELECT company_id FROM company_members WHERE user_id = ?', [userId]).map((r) => Number(r.company_id));
  if (!mine.includes(Number(order.buyer_company_id)) && !mine.includes(Number(order.supplier_company_id))) {
    return 'Only a party to this order may attach files to it';
  }
  return null;
}

async function storeFile(file, ownerUserId, { kind = 'attachment', purpose = 'document', entity } = {}) {
  const linkProblem = entityLinkProblem(ownerUserId, entity);
  if (linkProblem) throw badRequest(linkProblem);
  const type = validateUpload(file, { purpose });
  const key = objectKey(ownerUserId, type.ext);
  await driver.put(key, file.buffer, type.mime);
  const originalName = path.basename(String(file.originalname || `upload.${type.ext}`)).slice(0, 200);
  const { id } = run(
    'INSERT INTO files (owner_user_id, original_name, stored_path, mime_type, size_bytes, kind) VALUES (?,?,?,?,?,?)',
    [ownerUserId, originalName, key, type.mime, file.size, kind],
  );
  if (entity && entity.kind && entity.id) {
    run('INSERT INTO file_links (file_id, entity_kind, entity_id) VALUES (?,?,?)', [id, entity.kind, Number(entity.id)]);
  }
  return get('SELECT * FROM files WHERE id = ?', [id]);
}

const filePath = (row) => path.join(UPLOAD_DIR, row.stored_path);
const getFileOr404 = (id) => { const row = get('SELECT * FROM files WHERE id = ?', [id]); if (!row) throw notFound('File'); return row; };

/** Who may read which file: owner, super_admin, or a member of a linked company. */
function canReadFile(user, row) {
  if (!user) return false;
  if (row.owner_user_id === user.id) return true;
  const roles = query('SELECT r.key FROM roles r JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = ?', [user.id]).map((r) => r.key);
  if (roles.includes('super_admin')) return true;
  // Evidence inherits exactly the dispute's opening-company visibility. Resolve
  // membership at read time so removal revokes access, and don't link the file to
  // the order (which would also expose it to the counterparty).
  if (get(`SELECT 1 AS x FROM dispute_evidence e
           JOIN disputes d ON d.id = e.dispute_id
           JOIN company_members cm ON cm.company_id = d.opened_by_company_id
           WHERE e.file_id = ? AND e.kind = 'file' AND cm.user_id = ? LIMIT 1`,
    [row.id, user.id])) return true;
  const companyLinks = query(
    `SELECT fl.entity_kind FROM file_links fl WHERE fl.file_id = ? AND fl.entity_kind = 'company'`, [row.id]);
  for (const link of companyLinks) {
    const member = query(
      `SELECT 1 AS x FROM file_links fl
       JOIN company_members cm ON cm.company_id = fl.entity_id
       WHERE fl.file_id = ? AND cm.user_id = ?`, [row.id, user.id]);
    if (member.length) return true;
  }
  return false;
}

/** Short-lived signed URL for an authorised caller. */
async function signedUrlFor(user, row) {
  if (!canReadFile(user, row)) throw forbidden('No access to this file');
  return { url: await driver.signedUrl(row.stored_path), expiresIn: SIGNED_URL_TTL };
}

async function readAuthorised(user, row) {
  if (!canReadFile(user, row)) throw forbidden('No access to this file');
  return driver.read(row.stored_path);
}

function storageStatus() {
  return {
    driver: driver.name,
    bucket: BUCKET,
    private: driver.name !== 'local',
    maxUploadMb: MAX_MB,
    signedUrlTtlSeconds: SIGNED_URL_TTL,
  };
}

module.exports = {
  upload, storeFile, filePath, getFileOr404, validateUpload, sniff,
  canReadFile, signedUrlFor, readAuthorised, storageStatus,
  UPLOAD_DIR, MAX_BYTES, ALLOWED_MIME, driver,
};
