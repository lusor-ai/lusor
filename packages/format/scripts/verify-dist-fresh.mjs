#!/usr/bin/env node
/**
 * Assert the COMMITTED `dist/` matches what `src/` compiles to.
 *
 * WHY dist IS COMMITTED
 * This package's `exports` map points at `dist/`, and no `file:` install path
 * builds a dependency: only npm runs `prepare`; pnpm and bun do not. With
 * `dist/` gitignored, a fresh checkout could not resolve `@lusor/format` at
 * all, and a newly added export would crash a consumer on restart during
 * module linking. Committing the artifact makes every installer work by
 * construction, with no build step.
 *
 * WHY THIS CHECK EXISTS
 * A committed build artifact can silently go stale against its source, which
 * would be worse than the problem it solves: consumers would render element
 * trees with old formatter logic, and `verbosity: 'default'` is a wire-format
 * contract. So this recompiles `src/` into a temp directory and
 * compares byte-for-byte with the committed output.
 *
 * Usage: `npm run verify:dist` (from packages/format)
 * Exit code 1 if `dist/` is stale, incomplete, or has extra files.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, '..');
const require = createRequire(import.meta.url);
const tscBin = require.resolve('typescript/bin/tsc', { paths: [pkgRoot] });
const committed = join(pkgRoot, 'dist');

const scratch = mkdtempSync(join(tmpdir(), 'lusor-format-dist-'));
try {
  execFileSync(
    process.execPath,
    [tscBin, '--outDir', scratch, '--declarationDir', scratch],
    { cwd: pkgRoot, stdio: 'pipe' },
  );

  const list = (dir) => {
    let out;
    try {
      out = readdirSync(dir, { recursive: true, withFileTypes: true });
    } catch {
      return null;
    }
    return out
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath ?? e.path, e.name).slice(dir.length + 1))
      .sort();
  };

  const fresh = list(scratch);
  const shipped = list(committed);

  if (shipped === null) {
    console.error(
      `✗ dist/ is missing. Run \`npm run build\` and commit the output — this ` +
        `package is consumed through its exports map, which points at dist/.`,
    );
    process.exit(1);
  }

  const missing = fresh.filter((f) => !shipped.includes(f));
  const extra = shipped.filter((f) => !fresh.includes(f));

  // Source maps are compared by PRESENCE only. Their `sources` / `file`
  // fields are relative to the output directory, so a build into a scratch
  // dir differs from the committed one by path alone — a false positive
  // every time. The emitted `.js` / `.d.ts` are what consumers execute and
  // typecheck against, and those are compared byte-for-byte.
  const isMap = (f) => f.endsWith('.map');
  const normalizeText = (file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const differing = fresh
    .filter((f) => shipped.includes(f) && !isMap(f))
    .filter((f) => normalizeText(join(scratch, f)) !== normalizeText(join(committed, f)));

  if (missing.length || extra.length || differing.length) {
    for (const f of missing) console.error(`✗ missing from dist/: ${f}`);
    for (const f of extra) console.error(`✗ stale file in dist/ (not produced by src/): ${f}`);
    for (const f of differing) console.error(`✗ dist/${f} does not match src/`);
    console.error(
      `\nCommitted dist/ is out of date. Run \`npm run build\` and commit the ` +
        `result. Consumers resolve @lusor/format through dist/, so a stale ` +
        `artifact means consumers run old formatter logic — and ` +
        `\`verbosity: 'default'\` is a wire-format contract.`,
    );
    process.exit(1);
  }

  const compared = fresh.filter((f) => !isMap(f)).length;
  console.log(
    `✓ committed dist/ matches src/ (${compared} emitted files compared ` +
      `byte-for-byte, ${shipped.length - compared} source maps checked for presence)`,
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
