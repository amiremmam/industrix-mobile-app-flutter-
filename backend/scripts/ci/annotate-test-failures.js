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

// A bare "not ok 3 - name" is not a diagnosis. The reason is in the indented
// `error:` block that follows it (and, for a failing before/after hook, that block is
// the ONLY place the cause appears — every test in the file just reports "not ok").
const BLOCK_MARKERS = new Set(['|-', '|', '>', '>-']);
const lines = text.split('\n');
const failures = [];
for (let i = 0; i < lines.length; i += 1) {
  if (!/^not ok /.test(lines[i])) continue;
  let detail = '';
  for (let j = i + 1; j < Math.min(i + 60, lines.length); j += 1) {
    if (/^not ok /.test(lines[j]) || /^(ok|# )/.test(lines[j])) break;
    const m = /^\s+error:\s*(.*)$/.exec(lines[j]);
    if (!m) continue;
    const inline = m[1].trim();
    // `error: message` carries the text on the same line; `error: |-` opens a YAML
    // block whose body follows. Handling only one of the two was how the first two
    // drafts of this script printed "|-" instead of the reason.
    if (inline && !BLOCK_MARKERS.has(inline)) { detail = inline; break; }
    detail = lines.slice(j + 1, j + 8)
      .map((l) => l.trim())
      .find((l) => l.length > 0 && !BLOCK_MARKERS.has(l) && !/^[a-z_]+:(\s|$)/.test(l) && l !== '...') || '';
    break;
  }
  failures.push({ line: lines[i], detail });
}
const notOk = failures.map((f) => f.line);
const tail = text.trim().split('\n').slice(-25).join('\n');

const escape = (v) => String(v).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

if (notOk.length > 0) {
  for (const f of failures.slice(0, 20)) {
    console.log(`::error title=backend test::${escape(f.detail ? `${f.line} :: ${f.detail}` : f.line)}`);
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
    `### Backend failures\n\n\`\`\`\n${
      failures.length ? failures.map((f) => `${f.line}\n  ${f.detail}`).join('\n') : tail
    }\n\`\`\`\n`,
  );
}
