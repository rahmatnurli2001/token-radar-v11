// Token Radar v11 — the entry point.
//
// Reads the sealed snapshot (from /input/snapshot.json, or --input <file|dir>), scores every
// pre-token protocol with the model in lib/model.ts, and writes the entry to the output directory
// (from /output, or MAKEFUN_OUTPUT_DIR):
//   board.json     — the ranked board, every rankable pre-token protocol
//   data.js        — the same board with its full decomposition, for the dashboard
//   dashboard/     — this repository's dashboard/, copied whole
//   screenshots/   — this repository's screenshots/, copied whole (exactly 3)
//   dossier.json   — the judge's summary, written by the vendored make.fun library
//
// The run is deterministic: the same snapshot in gives the same bytes out, twice. Nothing here
// touches the network, and the output directory is only ever created, never removed.
//
// Outside the grader's container:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input token-radar-01-kit/input/snapshot.json

import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The dossier's caps, from the competition's gate: the text cap shapes the bytes. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> from the arguments, with --name=value also accepted. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true, mode: 0o755 });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`, { mode: 0o644 });
writeFileSync(join(out, 'data.js'), dataScript(radar), { mode: 0o644 });

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true, mode: 0o755 });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

/** The gate reads the output as another user: files 0644, folders 0755, whatever the umask is. */
function fixModes(dir: string): void {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) {
      fixModes(path);
      chmodSync(path, 0o755);
    } else if (st.isFile()) {
      chmodSync(path, 0o644);
    }
  }
}

const dash = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length !== 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in exactly 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS }), { mode: 0o644 });
fixModes(out);

const v = radar.validation.value;
const o = radar.validation.odds;
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: ledger — ranked ${radar.ledger.ranked}, excluded ${radar.ledger.excluded_total}, already launched ${radar.ledger.launched}\n` +
    `token radar: value held-out median |log error| (5-fold mean) — model ${v.folds.model} vs flat ${v.folds.flat} vs TVL-only ${v.folds.tvl_only}; per fold [${v.folds.per_fold_model.join(', ')}]\n` +
    `token radar: value walk-forward ${v.walk_forward.model} vs flat ${v.walk_forward.flat}; placebo ${v.placebo.placebo} vs real ${v.placebo.real}; kept terms: ${v.kept_terms.join(', ')}\n` +
    `token radar: odds Brier ${o.brier} vs base ${o.base_brier}; held-out ${o.fold_a_brier} / ${o.fold_b_brier} vs base ${o.fold_base_brier}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (${dash.length} files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
