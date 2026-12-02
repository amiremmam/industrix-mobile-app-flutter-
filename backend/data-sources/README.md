# 10th of Ramadan — researched catalog batch

`energya-10th-ramadan.json` contains **100 manufacturer-published cable
configurations (distinct manufacturer codes)** from **one manufacturer**, not
100 manufacturers or 100 product families. The company states its factory is in
the 10th of Ramadan industrial area: https://energyacables.com/. This establishes
the manufacturer's connection to the city, not independent proof of the plant
where every individual code was made. Each record links to the company's original
product-family page containing the code and cross-section. Nine source family
pages are represented (209, 2954, 2958, 2960, 2961, 2962, 2964, 2965, 3118).
Research checked on 2026-11-27. The site can change; recheck before commercial use.

No price, live stock, lead time, purchase offer, supplier account, address beyond
the manufacturer's published location, or commercial affiliation is claimed.
Manufacturer codes are stored as `model`. Namespaced `R10-ENR-...` values are
internal catalog SKUs, not manufacturer-assigned SKUs. Arabic names are translations
of the published construction and sizes; the manufacturer code and source URL are
preserved. Specs are limited to facts visible on the source pages. A product-family
page may list configurations even when individual availability is unknown. Do not
interpret an active master product as a verified offer. No images have been copied.

## Recreate the local database import

The workspace's `backend/data/` SQLite database is ignored by Git and is not a
portable deliverable; the tracked dataset and explicit importer are the repeatable
source of truth. Start with an existing migrated, seeded local SQLite database,
back it up first, and identify an active local `super_admin` user ID. Example:

```bash
cd backend
npm run db:up # on a fresh local database only; seed includes demo entities
node scripts/import-energya-catalog.js --db "$PWD/data/industrix.db" --actor-id 1
```

The importer is opt-in and refuses production mode and PostgreSQL environment
variables. It creates catalog products through draft, submit and review lifecycle,
using the specified local administrator account as the automated importer/reviewer;
this does not claim an independent human approval or manufacturer authorization.
It does not edit unrelated rows and re-running skips matching imported SKUs, even if
later archived or edited, without restoring them. A conflicting SKU aborts and rolls
back the entire import. Required category and unit must already exist. Existing
records and demo records are never deleted. A separate approval and data-quality
review is needed before importing to any production environment.

Validation: `node --test test/researched-catalog.test.js` exercises a fresh local
DB, rerun, source metadata, conflict/remote refusal and real HTTP catalog list and
detail; it does not verify upstream stock, contractual rights, or every product's
plant of manufacture. Mobile catalog pages forward/back and searches by code; the
widget test uses a mocked API, not a physical device.

CI run 46807166974 on `fdb0dfd` passed all four jobs, including the Flutter
pagination widget test, local-SQLite import/API tests and the separate PostgreSQL
suite. The importer itself is intentionally SQLite-only; passing the PostgreSQL
suite does not mean this dataset was imported to PostgreSQL.
