# 12 — Performance baseline and rate limiting

**What this document contains:** measured numbers from one machine, and what the
rate limiter does and does not protect against. It contains **no capacity figures
and no production predictions**, because nothing has ever run in production.

**Status labels:** passed locally / passed CI / pending owner resource. Nothing
here is labelled beyond what was executed.

---

## 12.1 Latency, measured

Command (run in `backend/`):

```bash
node scripts/measure-latency.js            # SQLite, the dev/test engine
DATABASE_URL=… node scripts/measure-latency.js   # PostgreSQL
```

Environment: Linux x64, **2 vCPU**, Node v22.22.3, loopback only.
**60 sequential requests per endpoint, one client, no TLS, no proxy, no network
latency.** These are regression-guard numbers.

### SQLite (single process)

| Endpoint | p50 | p95 | max |
|---|---|---|---|
| `GET /health` (no database) | 1.0 ms | 2.3 ms | 3.0 ms |
| `GET /products?limit=20` | 1.2 ms | 1.6 ms | 5.0 ms |
| `GET /rfqs?limit=20` (auth) | 1.4 ms | 2.6 ms | 13.8 ms |
| `GET /orders?limit=20` (auth) | 1.4 ms | 2.1 ms | 2.8 ms |
| `GET /companies?limit=20` (auth) | 1.3 ms | 1.4 ms | 5.4 ms |

### PostgreSQL 19 (same machine, same database file as the parity suite)

| Endpoint | p50 | p95 | max |
|---|---|---|---|
| `GET /health` (no database) | 1.0 ms | 1.7 ms | 3.0 ms |
| `GET /products?limit=20` | 2.4 ms | 4.0 ms | 5.0 ms |
| `GET /rfqs?limit=20` (auth) | 3.8 ms | 5.8 ms | 6.8 ms |
| `GET /orders?limit=20` (auth) | 3.2 ms | 4.5 ms | 16.8 ms |
| `GET /companies?limit=20` (auth) | **10.1 ms** | **12.1 ms** | 18.2 ms |

**Reading these honestly:**

- PostgreSQL is 2–3× slower than SQLite here because every query crosses a worker
  process boundary to the `pg` client; SQLite is in-process. This is an
  architectural cost of the parity design, not a defect.
- `GET /companies` is the slowest endpoint on PostgreSQL (≈10 ms p50 vs ≈3 ms for
  `/rfqs`). It maps **every row** through `canSeeCompanyDetail()`, which calls
  `myCompanyIds(userId)` per row — an N+1 of membership lookups introduced by the
  fifth security pass when the projection was added. It is correct and it is
  measurable. **Open optimisation, not a fixed defect:** fetch the caller's
  company ids once per request and pass them in.
- `max` is noisy on a 2-vCPU shared sandbox (13.8 ms on `/rfqs` SQLite). p95 is
  the figure to compare between runs, not max.

**What was NOT measured:** concurrency of any kind, sustained load, large tables,
cold start, TLS or proxy overhead, managed PostgreSQL (network + connection
pooling), memory or CPU under load, mobile network conditions.

---

## 12.2 Rate limiting

### What is enforced (passed locally, `backend/test/limits.test.js`)

| Behaviour | Assertion |
|---|---|
| The bucket closes | after `RATE_LIMIT_LOGIN` wrong logins, further attempts are `429` |
| The rejection is explicit | body is `RATE_LIMITED` and names the bucket (`details.bucket = "login"`) |
| No credential echo | the submitted password never appears in the response |
| **A forged header cannot reset the bucket** | six requests each with a different `X-Forwarded-For` still hit `429` — because nothing is trusted in dev |
| **Production trusts exactly one hop** | asserted on the wiring (`trust proxy` = `isProd ? 1 : false`), because trusting all hops would let any client forge a new identity per request |

Separate buckets exist per surface (`signup`, `login`, `auth`, `upload`, `rfq`,
`general`) so hammering one cannot starve another.

### What is NOT protected — stated, not hidden

1. **The counters are per process, in memory.** Every Cloud Run instance has its
   own counter and a restart resets it. With `max-instances=10`, an attacker
   spreading attempts across instances gets up to 10× the nominal budget. A
   distributed store (Redis/Memorystore) or Cloud Armor is required for a real
   guarantee. **pending owner resource.**
2. **No test of distributed behaviour** is possible without a second instance.
3. **The OTP proof endpoint has no dedicated bucket.** It shares the `general`
   budget of 600 requests/minute. A six-digit code has 900,000 possibilities; the
   endpoint also rejects non-recipients with `403`, so the exposure is a
   recipient-company account being used to brute its own delivery code — but a
   dedicated, much tighter bucket is the correct next step and is **not
   implemented**. Recorded as an open finding rather than quietly fixed, because
   changing auth rate limits is a product decision.

---

## 12.3 Reproducing

```bash
cd backend
node scripts/measure-latency.js --requests 200
node --test test/limits.test.js
```

No result in this document is a capacity figure, and none of it was measured
against a deployed environment.
