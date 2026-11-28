# Secrets, variables and environment matrix

**No secret value belongs in this document, in Git, in the Flutter app, or in an
APK.** The tables below name each secret, say where it is stored, and who reads
it. Nothing here is a value.

---

## 1. GitHub — repository/environment secrets

Configure under **Settings → Environments → `staging` / `production` → Secrets**.
Environment secrets are used so a staging build can never read a production key.

| Secret | Used by | Needed for | Risk if leaked |
| --- | --- | --- | --- |
| `INDUSTRIX_KEYSTORE_BASE64` | `release-android.yml`, `flutter-apk.yml` | base64 of the upload keystore (`.jks`) | anyone can publish as INDUSTRIX |
| `INDUSTRIX_KEYSTORE_PASSWORD` | same | keystore password | same |
| `INDUSTRIX_KEY_ALIAS` | same | key alias (default `industrix`) | low |
| `INDUSTRIX_KEY_PASSWORD` | same | key password | same as keystore |
| `FIREBASE_GOOGLE_SERVICES_JSON` | `ci.yml`, `release-android.yml` | the per-environment `google-services.json`, injected at build time | low (client config), but must match the project |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | `deploy-backend.yml` | full resource name of the OIDC provider | medium |
| `GCP_DEPLOY_SERVICE_ACCOUNT` | `deploy-backend.yml` | deployer service-account email | medium |
| `DATABASE_URL` | `deploy-backend.yml` | PostgreSQL connection string incl. password | **critical** |
| `JWT_SECRET` | `deploy-backend.yml` | ≥32 random chars (`openssl rand -hex 32`) | **critical** — token forgery |
| `SUPABASE_SERVICE_ROLE_KEY` | `deploy-backend.yml` | Supabase service role (bypasses RLS) | **critical** |

## 2. GitHub — environment variables (not secret)

| Variable | Example shape | Notes |
| --- | --- | --- |
| `GCP_PROJECT_ID` | `industrix-prod` | per environment |
| `GCP_REGION` | `europe-west1` | must match the Artifact Registry region |
| `CLOUD_RUN_SERVICE` | `industrix-api` | per environment |
| `API_PUBLIC_URL` | `https://api.industrix.app` | never localhost/`*.example` |
| `CORS_ORIGIN` | `https://app.industrix.app,https://admin.industrix.app` | explicit list |
| `FIREBASE_PROJECT_ID` | `industrix-prod` | per environment |
| `STORAGE_BUCKET` | `industrix-private-prod` | private bucket |
| `SECRET_VERSION` | `1` | **required**: pins every Secret Manager version used by a deploy. `:latest` is refused because it lets a redeploy silently change credentials |
| `STAGING_API_BASE_URL` | `https://api-staging.industrix.app/api/v1` | Flutter staging build |
| `PRODUCTION_API_BASE_URL` | `https://api.industrix.app/api/v1` | Flutter production build |

## 3. Google Secret Manager — runtime secrets for Cloud Run

The deploy workflow mounts these by name. Create them once per project:

| Secret name | Content |
| --- | --- |
| `DATABASE_URL` | Supabase pooled connection string, `?sslmode=require` |
| `JWT_SECRET` | 32+ random bytes, hex |
| `CORS_ORIGIN` | the explicit origin list |
| `API_PUBLIC_URL` | public service URL |
| `FIREBASE_PROJECT_ID` | Firebase project id |
| `STORAGE_BUCKET` | bucket name |
| `SUPABASE_URL` | project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | service role key |

```bash
# Shape only — replace every <…> with a real value locally, never paste it in chat.
printf '%s' "<value>" | gcloud secrets create JWT_SECRET --data-file=-
printf '%s' "<value>" | gcloud secrets versions add JWT_SECRET --data-file=-
```

### Version pinning

The deploy mounts **a specific version**, never `latest`:

```
--set-secrets "JWT_SECRET=JWT_SECRET:${SECRET_VERSION},…"
```

`SECRET_VERSION` is a repository/environment variable. Publishing a new secret
value does **not** change what the next deploy runs until that variable is bumped,
and bumping it is a reviewed change.

### Rotation, and what changing `JWT_SECRET` actually does

| Secret | Rotating it means | Effect |
| --- | --- | --- |
| `JWT_SECRET` | new random value, new version, bump `SECRET_VERSION`, redeploy | **every access token is invalidated immediately** — all clients must re-authenticate. Refresh tokens keep working, because they are stored as SHA-256 hashes in `sessions`, not derived from the secret. Expect a re-login wave; rotate outside peak hours. |
| `DATABASE_URL` | new connection string (e.g. after a password change) | in-flight requests fail; no data change |
| `SUPABASE_SERVICE_ROLE_KEY` | regenerate in Supabase | uploads fail until the new version is live |
| `SUPABASE_URL` | only on project migration | existing signed URLs stop working |

Rotate on a schedule and on any suspicion of exposure. Never paste a value into
chat, an issue, or a commit — write it into Secret Manager and reference the
**name**.

## 4. Flutter build-time values

The app receives **one** value: `API_BASE_URL` via `--dart-define`. It is not a
secret; it is public by nature. Everything else (Firebase project settings) comes
from `google-services.json`, generated in CI.

| Build | `API_BASE_URL` | Signing |
| --- | --- | --- |
| `--flavor dev` | `http://10.0.2.2:4000/api/v1` (emulator → host) | debug key |
| `--flavor staging` | `https://api-staging.industrix.app/api/v1` | release key or debug for internal |
| `--flavor production` | must be supplied, real host | **release key only** — Gradle refuses otherwise |

## 5. Staging / production matrix

| | Staging | Production |
| --- | --- | --- |
| API URL | `https://api-staging.industrix.app/api/v1` | `https://api.industrix.app/api/v1` |
| Cloud Run service | `industrix-api` (staging project) | `industrix-api` (prod project) |
| Database | Supabase staging project | Supabase production project |
| Storage bucket | `industrix-private-staging` | `industrix-private-prod` |
| Firebase project | `industrix-staging` | `industrix-prod` |
| `AUTH_MODE` | `firebase` | `firebase` |
| Deploy trigger | push to `main`, or manual | manual dispatch only, `production` environment (required reviewers) |
| Migrations | Cloud Run Job before traffic | Cloud Run Job before traffic |
| Store artifact | dev/staging APK (internal) | signed AAB upload |

> Both environments run `NODE_ENV=production`. "Staging" means *a separate
> production-configured deployment*, not a relaxed one — otherwise staging proves
> nothing about production.

## 6. Never do this

* Commit `.env`, `key.properties`, a `.jks`, or a service-account JSON.
* Put `DATABASE_URL`, `JWT_SECRET` or a service key in a `--dart-define`.
* Reuse the production keystore or database for staging.
* Paste a secret into a chat, an issue, or a CI log. If one leaks: rotate it in the
  console, then update the GitHub Environment secret.
