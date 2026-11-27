'use strict';
// File storage abstraction: local disk now; swap `store()` for S3/GCS later
// without touching routes. All uploads are type/size validated.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');
const { run, get } = require('./db');
const { badRequest, notFound } = require('./errors');

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '..', 'data', 'uploads');
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED = {
  image: ['image/jpeg', 'image/png', 'image/webp'],
  doc: ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/plain', 'application/json'],
};
const ALL_MIME = [...ALLOWED.image, ...ALLOWED.doc];

const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: MAX_BYTES, files: 5 },
  fileFilter: (req, file, cb) => {
    if (!ALL_MIME.includes(file.mimetype)) return cb(badRequest(`File type not allowed: ${file.mimetype}`));
    cb(null, true);
  },
});

function storeFile(file, ownerUserId, kind) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '') || '';
  const name = crypto.randomBytes(16).toString('hex') + ext;
  const full = path.join(UPLOAD_DIR, name);
  fs.writeFileSync(full, file.buffer);
  const { id } = run('INSERT INTO files (owner_user_id, original_name, stored_path, mime_type, size_bytes, kind) VALUES (?,?,?,?,?,?)',
    [ownerUserId, file.originalname, name, file.mimetype, file.size, kind || 'attachment']);
  return get('SELECT * FROM files WHERE id = ?', [id]);
}
function filePath(row) { return path.join(UPLOAD_DIR, row.stored_path); }
function getFileOr404(id) {
  const row = get('SELECT * FROM files WHERE id = ?', [id]);
  if (!row) throw notFound('File');
  return row;
}
module.exports = { upload, storeFile, filePath, getFileOr404, UPLOAD_DIR };
