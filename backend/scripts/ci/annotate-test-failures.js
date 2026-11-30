'use strict';
// Turn a failing `node --test` run into GitHub annotations.
//
// WHY THIS EXISTS. The backend job used to run `npm test` bare. When it failed, the
// only thing visible from outside the runner was "Process completed with exit code 1":
// the full log lives on blob storage that is not always reachable from outside, and the
// check-run carried no detail. During Phase 1 that cost a whole investigation cycle on
// a failure that turned out to be reproducible — I simply could not see it. A CI system
// you cannot read is a CI system that reports green you cannot trust.
//
// Usage: node scripts/ci/annotate-test-failures.js test-output.log
// Exits 0 always: it is a reporting step, and it must not mask the real exit code
// (the test step itself exits non-zero, which is what fails the job).
const fs = require('node:fs');

const file = process.argv[2] || 'test-output.log';
let text = '';
try {
  text = fs.readFileSync(file, 'utf8');
} catch {
  process.exit(0); // the tests may have failed before writing anything
}

const notOk = text.split('\n').filter((l) => /^not ok /.test(l));
const tail = text.trim().split('\n').slice(-25).join('\n');

const escape = (v) => String(v).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

if (notOk.length > 0) {
  for (const line of notOk.slice(0, 40)) {
    console.log(`::error title=backend test::${escape(line)}`);
  }
  console.log(`::error title=${notOk.length} backend test(s) failed::see the job summary`);
} else {
  // No per-test line matched, so the failure is elsewhere: a migration, the seed, or
  // the runner itself. Emitting the last lines is still far better than "exit code 1".
  console.log(`::error title=backend suite failed before reporting tests::${escape(tail)}`);
}

if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### Backend failures\n\n\`\`\`\n${notOk.length ? notOk.join('\n') : tail}\n\`\`\`\n`,
  );
}
