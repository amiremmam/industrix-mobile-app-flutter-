# Security hardening & release readiness (review follow-up)

Responds point-by-point to the code review that scored the project 8/7.5/6/5.

## 1. APK must talk to a real backend — fixed in code, verified end-to-end
The shipped APK is no longer married to a build-time URL:

- **Runtime server address**: `Account → Server settings` (new screen). Enter any API
  origin, hit **Test connection** (real `GET /health`), then **Save**. The value is stored
  in the keystore and wins over the compiled default.
- `ApiClient.resolveBaseUrl()` order: saved override → `--dart-define=API_BASE_URL` → emulator default.
- `ApiClient.isPlaceholder()` + a CI check that greps the APK and emits a
  `placeholder-url` warning instead of silently shipping `industrix.example`.
- Evidence the API itself works over HTTP: `backend/test/e2e.live.test.js` boots the real
  server, logs in, reads `/me`, rotates the refresh token (old one rejected), and fetches
  Arabic catalog data. 6 E2E tests, part of the 42 passing.

> Honest limit: the sandbox cannot expose the API to the public internet
> (`storage.googleapis.com`, tunnels, and most third-party hosts are blocked), so I could not
> install the APK on a physical device against a public URL from here. The path is verified
> against the real server locally and the app can be pointed at any server without a rebuild.

## 2. Tokens moved to the platform keystore
- `flutter_secure_storage` (Android Keystore via EncryptedSharedPreferences, iOS Keychain
  `first_unlock`), wrapped in `core/storage/token_store.dart`.
- One-time `migrateLegacy()` moves any `ix_token`/`ix_refresh` left in SharedPreferences and deletes them.
- Tests use `MemoryTokenStore`; production code never touches plain preferences for secrets.
- 8 new widget/unit tests cover: normalization, override precedence, placeholder detection,
  Bearer header, single 401→refresh→replay, error surfacing, UTF-8 Arabic, `ping()`.

## 3. Insecure backend defaults removed
New `backend/src/config.js`, enforced **before** the port opens (`src/server.js`):

| Condition | Production behaviour |
|---|---|
| `JWT_SECRET` missing / dev value / < 32 chars | **process exits 1** |
| `CORS_ORIGIN` empty / `*` / `true` | **process exits 1** |
| no `DATABASE_PATH`/`DATABASE_URL` | **process exits 1** |
| origin not in the allowlist | `403 CORS_FORBIDDEN` (native apps send no Origin → allowed) |

Also: strict CSP in production, `x-powered-by` disabled, graceful SIGTERM/SIGINT.
`test/config.test.js` (10 tests) asserts each guard, including spawning the server and
asserting a real exit code 1.

## 4. Dependency advisories cleared
`npm audit` → **0 vulnerabilities** (was: `zod` high, `multer` 1.x advisory).
Upgraded to `zod@4.6.7` and `multer@2.5.0`; all 42 backend tests still pass.

## 5. Release signing — implemented and proven
`android/app/build.gradle`:
- reads `INDUSTRIX_KEYSTORE_PATH/_PASSWORD/_ALIAS/_KEY_PASSWORD` from the environment
  (GitHub Secrets) or `android/key.properties` (local, git-ignored);
- enables v2/v3/v4 schemes; `key.properties`, `*.jks`, `*.keystore` are git-ignored;
- when no keystore exists, the build is explicitly suffixed `-debugkey` and CI prints a warning.

The `signing-dry-run` workflow job generates an ephemeral keystore, builds, and **fails the
job if the signer is the debug key**. Verified run 46102137134 → notice:
`Release signing config verified (signer = INDUSTRIX DRY RUN)`.

To activate for real (one-time, ~2 minutes, requires repo admin):

```bash
openssl req -x509 -newkey rsa:2048 -keyout k.pem -out c.pem -days 10950 -nodes \
  -subj "/CN=INDUSTRIX/O=INDUSTRIX/C=EG"
openssl pkcs12 -export -in c.pem -inkey k.pem -name industrix -out industrix-release.p12
base64 -w0 industrix-release.p12 | gh secret set INDUSTRIX_KEYSTORE_BASE64
gh secret set INDUSTRIX_KEYSTORE_PASSWORD   # same password used above
gh secret set INDUSTRIX_KEY_ALIAS           # industrix
```
The sandbox token cannot write secrets (`403`), so this step is documented, not executed.

## 6. Documentation consistency
Build evidence is regenerated on every push; `docs/06-flutter-build.md` now points at the
latest release tag and the current run id instead of a stale commit.

## Remaining product gaps (unchanged, intentional)
Push notifications, offline cache, in-app chat, carrier/technician journeys, full company
member management, document/certificate lifecycle, advanced quote comparison in the mobile UI,
and the complete RFQ/order state matrix on mobile. These are product scope, not security.
