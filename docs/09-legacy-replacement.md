# Legacy prototype → replacement map

The original prototype is **not deleted**. This page records, for every legacy
part, what replaced it and what would break if it were removed.

| Legacy element | Where it lives | Replaced by | Still working? |
| --- | --- | --- | --- |
| Static marketing/catalog page | `web/` (served by the API at `/`) | Flutter app + same API | yes, unchanged |
| Admin dashboard | `admin/` (served at `/admin`) | same dashboard, same API | yes, unchanged |
| Password login (`/auth/login`) | `src/routes/auth.js` | Firebase `POST /auth/firebase` | yes while `AUTH_MODE=hybrid`; returns a clear 400 when `AUTH_MODE=firebase` |
| Password signup (`/auth/register`) | `src/routes/auth.js` | Firebase signup + `create: true` | same as above |
| Local JWT as the only identity | `src/auth.js` | Firebase ID token → backend access token | backend token still used for API calls |
| Local SQLite database | `backend/data/industrix.db` | PostgreSQL (`DATABASE_URL`) | dev/test only |
| Seed/legacy import from `industrix.db` | `db/seed.js` | unchanged (reads the legacy file once) | yes |
| Files on local disk with client-trusted MIME | `src/files.js` | private bucket + content sniffing + signed URLs | local driver kept for dev |
| APK job with a placeholder URL | `.github/workflows/flutter-apk.yml` | `ci.yml` (dev APK) + `release-android.yml` (signed AAB) | the old workflow is now manual-only for experiments |

## Rules for future deletions

1. Do not delete a legacy path until its replacement is in the table above.
2. A legacy endpoint may only be removed after the clients that call it are gone
   (check `web/`, `admin/`, and the Flutter app).
3. `industrix.db` is only a seed source. Removing it before a fresh seed means
   losing the 654 taxonomy nodes and 271 brands.
