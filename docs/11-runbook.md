# Beginner runbook — from zero to a first login

This walks through creating the Firebase project, the Supabase database, the
Google Cloud deployment, and proving the app signs a real user in. Every step
names the console page and the field. **No step asks you to share a secret.**

Prerequisites: a Google account, a GitHub account with access to this repository,
Node.js 22, Flutter 3.x + Android SDK, Docker (optional locally), `gcloud` CLI.

---

## Step 0 — Get the code running locally (15 min)

```bash
git clone https://github.com/amiremmam/industrix-mobile-app-flutter-.git
cd industrix-mobile-app-flutter-/backend
npm ci
cp .env.example .env          # local defaults are fine; nothing secret yet
npm run migrate               # creates backend/data/industrix.db
npm run seed                  # demo data: admin@industrix.local / Admin123!
npm test                      # 118 tests, SQLite; npm run test:pg needs DATABASE_URL
npm start                     # http://localhost:4000/api/v1/health
```

Check: `curl http://localhost:4000/api/v1/ready` → `{"data":{"status":"ready",...}}`.

> The demo logins work **only** with `AUTH_MODE=hybrid` (the local default).
> Production is Firebase-only.

---

## Step 1 — Firebase project (20 min)

1. <https://console.firebase.google.com> → **Add project** → name it
   `industrix-staging` (create a second one, `industrix-prod`, later).
2. **Build → Authentication → Get started → Sign-in method → Email/Password →
   Enable**. Leave "Email link (passwordless)" off.
3. **Authentication → Templates → Email address verification**: set the sender name
   and the action URL to your app domain (or keep the default for staging).
4. **Project settings → General → Your apps → Add app → Android**:
   * Package name: `com.industrix.app.staging` (add `…app` for production,
     `…app.dev` for dev).
   * Register the app, then **Download `google-services.json`** — this file is the
     `FIREBASE_GOOGLE_SERVICES_JSON` secret. Do not commit it.
5. **Project settings → Service accounts → Generate new private key** — only if
   you are *not* deploying to Cloud Run. On Cloud Run, skip this: the runtime
   service account is used via Workload Identity.
6. **Build → App Check → Apps → Android → Play Integrity** (register debug tokens
   later under **App Check → Manage debug tokens** when testing a debug build).
7. **Build → Cloud Messaging** is enabled automatically once the Android app is
   registered — no extra step.

Record: **Project ID** (looks like `industrix-staging-4f2a`). That is
`FIREBASE_PROJECT_ID`.

---

## Step 2 — Supabase database (20 min)

1. <https://supabase.com/dashboard> → **New project** → name `industrix-staging`,
   choose a region close to your users (e.g. `eu-central-1`), set a strong database
   password and **store it in your password manager**.
2. **Project Settings → Database → Connection string → URI**: copy it, replace
   `[YOUR-PASSWORD]` with the password, append `?sslmode=require`.
   That string is the `DATABASE_URL` secret.
3. **Storage → New bucket** → name `industrix-private-staging` → **Public bucket:
   OFF**. This is `STORAGE_BUCKET`.
4. **Project Settings → API**: copy the **Project URL** (`SUPABASE_URL`) and the
   **service_role key** (`SUPABASE_SERVICE_ROLE_KEY`). The service key is
   server-only — never in the app.
5. Apply the schema from your machine (needs the connection string):

```bash
cd backend
DATABASE_URL='postgres://…' npm run migrate    # 6 migrations, 55+ tables
```

Do **not** run `npm run seed` against staging: it creates demo accounts and
companies with known passwords.

---

## Step 3 — Deploy to Google Cloud (40 min)

```bash
# 1. Project + APIs
gcloud projects create industrix-staging --name="INDUSTRIX staging"
gcloud config set project industrix-staging
gcloud services enable run.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com iamcredentials.googleapis.com

# 2. Artifact Registry
gcloud artifacts repositories create industrix \
  --repository-format=docker --location=europe-west1

# 3. Runtime service account (this is what Firebase Admin uses — no key file)
gcloud iam service-accounts create industrix-runtime \
  --display-name="INDUSTRIX runtime"
gcloud projects add-iam-policy-binding industrix-staging \
  --member="serviceAccount:industrix-runtime@industrix-staging.iam.gserviceaccount.com" \
  --role="roles/cloudtrace.agent"

# 4. Deployer service account for GitHub Actions
gcloud iam service-accounts create industrix-deployer --display-name="INDUSTRIX deployer"
for role in roles/run.admin roles/artifactregistry.writer roles/iam.serviceAccountUser; do
  gcloud projects add-iam-policy-binding industrix-staging \
    --member="serviceAccount:industrix-deployer@industrix-staging.iam.gserviceaccount.com" \
    --role="$role"
done

# 5. Workload Identity Federation for GitHub (no long-lived key)
gcloud iam workload-identity-pools create github --location=global
gcloud iam workload-identity-pools providers create-oidc github \
  --location=global --workload-identity-pool=github \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository" \
  --attribute-condition="assertion.repository=='amiremmam/industrix-mobile-app-flutter-'"
gcloud iam service-accounts add-iam-policy-binding \
  industrix-deployer@industrix-staging.iam.gserviceaccount.com \
  --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/github/attribute.repository/amiremmam/industrix-mobile-app-flutter-"
```

Copy the **provider resource name** printed by
`gcloud iam workload-identity-pools providers describe github --location=global`
into the GitHub secret `GCP_WORKLOAD_IDENTITY_PROVIDER`.

Then create the runtime secrets:

```bash
for name in DATABASE_URL JWT_SECRET CORS_ORIGIN API_PUBLIC_URL FIREBASE_PROJECT_ID STORAGE_BUCKET SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY; do
  printf '%s' "<value for $name>" | gcloud secrets create "$name" --data-file=-
done
```

Give the runtime account read access:

```bash
gcloud projects add-iam-policy-binding industrix-staging \
  --member="serviceAccount:industrix-runtime@industrix-staging.iam.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor"
```

---

## Step 4 — Wire GitHub (10 min)

1. **Settings → Environments → New environment** → `staging`, then `production`.
   On `production` add **Required reviewers** and restrict branches to `main`.
2. Add the secrets/variables from `docs/10-secrets-and-environments.md` to each
   environment (secrets) and repository (variables).
3. **Actions → Deploy backend (Cloud Run) → Run workflow → staging**.
   Watch: image build → migrations job → deploy → readiness smoke test.
4. Confirm by hand:

```bash
curl https://<service-url>/api/v1/ready     # {"status":"ready"}
curl https://<service-url>/api/v1/health    # {"status":"ok"}
```

---

## Step 5 — Prove a real login (15 min) ✅ acceptance

1. **Create the first real account in Firebase**: Authentication → Users → **Add
   user** → email + password → then mark the email verified (**⋮ → Edit → Email
   verified**). Do this once so you have a way in before the email pipeline is
   configured for your domain.
2. Build the staging app:

```bash
cd mobile
flutter pub get
flutter build apk --flavor staging --dart-define=API_BASE_URL=https://<service-url>/api/v1
```

3. Install it, sign in with that account. The app calls `POST /auth/firebase`,
   the backend verifies the token, creates the PostgreSQL row as
   `profile_incomplete`, and lands on onboarding.
4. Tap **Later**, open the catalog. Products load → the API is proven end to end.
5. Backend check:

```sql
select id, email, firebase_uid, account_state from users order by id desc limit 3;
select action, entity_kind, created_at from audit_logs order by id desc limit 10;
```

You have now demonstrated: Firebase authentication → backend token verification →
managed PostgreSQL write → Flutter read of real data.

---

## Step 6 — Common problems

| Symptom | Cause | Fix |
| --- | --- | --- |
| App says "Cannot reach the server at …" | build points at a dead host | rebuild with the right `--dart-define`, or use **Server settings** on the login screen |
| Sign-in says "Firebase is not configured for this build" | no `google-services.json` at build time | inject `FIREBASE_GOOGLE_SERVICES_JSON` in CI |
| `POST /auth/firebase` returns 503 `AUTH_NOT_CONFIGURED` | server has no `FIREBASE_PROJECT_ID` or no credentials | set the secret, redeploy |
| 403 `EMAIL_NOT_VERIFIED` | the Firebase user's email is not verified | verify it in the console, or complete the email step |
| 403 "needs more account details: company" | expected — RFQ needs a company | finish onboarding |
| Deploy job fails on `DATABASE_URL` | secret missing in that environment | add it, re-run |
| `/ready` returns 503 | migrations never ran against that database | run the migrate job: `gcloud run jobs execute industrix-migrate-staging` |

## Step 7 — Before a store release

* Rotate `JWT_SECRET` only with a plan: doing so invalidates every access token.
* Confirm `PRODUCTION_API_BASE_URL` and the production Firebase project.
* Run **Actions → Android release (AAB)** with environment `production`.
* The job refuses a debug-signed bundle and a development host on purpose.
