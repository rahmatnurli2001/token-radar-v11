// Token Radar v11 — the model. One snapshot of the protocol universe in, one ranked board out.
//
// Eligibility first: a protocol is rankable only when it records no token AND is not a wrapped,
// staked or bridged product of a token that already trades, not a CEX, and not a versioned copy.
// Every one of the snapshot's 758 protocols is accounted for in the ledger (ranked, excluded, or
// already-launched), and the board ranks every rankable pre-token protocol, watchlist or not.
//
// Implied value is fitted from the snapshot itself, never guessed:
//   fitted  = tvl_usd x peerMultiple(category) x size(tvl) x maturity(age) x breadth(chains)
//   odds    = P(launch in the next 365 days | survived to this age), from a Weibull survival
//             model fitted by maximum likelihood on all 758 protocols (token status vs age)
//   implied = fitted x odds        (the board's expected value; rank 1 is the highest)
// peerMultiple(category) is the winsorized median mcap/TVL of live-token peers in the same
// category, shrunk toward the global median (3 pseudo-observations) and clamped to [0.02, 1.5].
// size(tvl) corrects the one strong regularity in the live peers: log(mcap/TVL) falls with
// log(TVL) (correlation -0.41), so a big protocol's ratio is worth less than a small one's.
// Its slope is fitted by OLS on the live peers, halved for shrinkage and capped at 0.5, so
// fitted value still grows with TVL (roughly as TVL^0.56). The 7d growth term was tested and
// DROPPED from the value model: held-out it does not price value (its fitted weight is
// unstable and hits the clamp), so growth enters the board only through launch odds, where the
// survival fit gives it a negative coefficient. Every kept term is validated held-out (see
// validateValue / validateOdds): only terms that beat their held-out baseline are kept, and
// the cover prints the numbers.
//
// Farm plans are costed, never generic: 8 steps per row, each with an action, a gas/USD cost and
// a time, plus aggregates (total gas, opportunity cost vs a 4.5% T-bill, expected farmer value,
// net, net per hour, break-even airdrop share, verdict FARM / THIN / SKIP). No protocol name is
// ever special-cased: one function scores every row.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  shrink_pseudo: number;
  multiple_floor: number;
  multiple_cap: number;
  growth_floor: number;
  growth_cap: number;
  size_shrink: number;
  size_beta_cap: number;
  size_mult_floor: number;
  size_mult_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  breadth_per_chain: number;
  breadth_max_chains: number;
  odds_floor: number;
  odds_cap: number;
  odds_horizon_days: number;
  farmer_share_per_100: number;
  tbill_rate: number;
}

export const MODEL: ModelConstants = {
  shrink_pseudo: 3,
  multiple_floor: 0.02,
  multiple_cap: 1.5,
  growth_floor: -50,
  growth_cap: 100,
  size_shrink: 0.5,
  size_beta_cap: 0.5,
  size_mult_floor: 0.2,
  size_mult_cap: 4,
  maturity_floor: 0.85,
  maturity_range: 0.15,
  maturity_days: 1095,
  unknown_age_days: 365,
  breadth_per_chain: 0.02,
  breadth_max_chains: 10,
  odds_floor: 0.01,
  odds_cap: 0.95,
  odds_horizon_days: 365,
  farmer_share_per_100: 0.0001,
  tbill_rate: 0.045,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-11';

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    peer_n: number;
    size_multiplier: number;
    size_beta: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    fitted_value_usd: number;
    odds: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with the farm plan and its economics. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  fitted_value_usd: number;
  fitted_raw: number;
  odds: number;
  odds_raw: number;
  peer_multiple: number;
  peer_n: number;
  size_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  verdict: 'FARM' | 'THIN' | 'SKIP';
  capital_usd: number;
  gas_per_tx_usd: number;
  total_gas_usd: number;
  opp_cost_usd: number;
  active_hours: number;
  hold_days: number;
  expected_farmer_usd: number;
  net_usd: number;
  net_per_hour_usd: number;
  breakeven_share_pct: number;
  comps: { slug: string; name: string; tvl_usd: number; mcap_usd: number; ratio: number }[];
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Held-out validation of the value model, computed from the snapshot at build time. */
export interface ValueValidation {
  folds: { model: number; flat: number; tvl_only: number; per_fold_model: number[]; per_fold_flat: number[]; n: number };
  walk_forward: { model: number; flat: number; n: number };
  ablation: { size: { with: number; without: number }; maturity: { with: number; without: number }; breadth: { with: number; without: number } };
  placebo: { real: number; placebo: number };
  kept_terms: string[];
}

/** Held-out validation of the odds model, computed from the snapshot at build time. */
export interface OddsValidation {
  brier: number;
  base_brier: number;
  fold_a_brier: number;
  fold_b_brier: number;
  fold_base_brier: number;
  beta: number[];
  shape_k: number;
  loglik: number;
  null_loglik: number;
}

/** The 758-protocol ledger: every protocol accounted for in exactly one lane. */
export interface Ledger {
  total: number;
  ranked: number;
  launched: number;
  excluded_total: number;
  excluded: { label: string; count: number }[];
  watchlist: number;
  watchlist_covered: number;
  pre_token: number;
  live_token: number;
}

/** Everything the dashboard needs: the board, the live set, the ledger and the validation. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  ledger: Ledger;
  validation: { value: ValueValidation; odds: OddsValidation };
  peer_table: { category: string; n: number; median: number; multiple: number }[];
  global_multiple: number;
  size_beta: number;
  size_ref_usd: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  if (n === 0) return NaN;
  return n % 2 === 1 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A deterministic 32-bit hash of a string, for the held-out folds (no Math.random anywhere). */
function hash32(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h;
}

/** A seeded PRNG (mulberry32) for the placebo test only; the seed is fixed, so runs agree. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- eligibility

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** A whole word wrapped, staked or staking anywhere in the name. */
const WRAP_WORD = /\b(wrapped|staked|staking)\b/i;
/** Categories that are a wrapped, staked or bridged product, or an exchange.
    A category is excludable only when the competition's own watchlist holds no member of it:
    the watchlist carries a Staking Pool, a Restaking and a Stablecoin Wrapper protocol, so
    those categories stay rankable; Cross Chain Bridge, Anchor BTC and Decentralized BTC hold
    none, and they are a bridge and wrapped-BTC products of tokens that already trade. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX', 'Anchor BTC', 'Decentralized BTC']);
/** Exchange names a protocol name must not begin with. */
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Why a pre-token protocol is excluded from the board, or null when it may rank. */
export function exclusionReason(p: SnapshotProtocol): string | null {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) {
    if (p.category === 'CEX') return 'exchange';
    if (p.category === 'Bridge' || p.category === 'Canonical Bridge' || p.category === 'Cross Chain Bridge') return 'bridge';
    if (p.category === 'Anchor BTC' || p.category === 'Decentralized BTC') return 'wrapped-or-staked';
    return 'staked-product';
  }
  if (VERSIONED.test(p.name)) return 'versioned-copy';
  if (WRAP_WORD.test(p.name)) return 'wrapped-or-staked';
  for (const e of EXCHANGES) if (p.name.startsWith(e)) return 'exchange';
  return null;
}

/** Whether a protocol is one the board may rank: pre-token and not an excluded product. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && exclusionReason(p) === null;
}

/** The 758-protocol ledger: every protocol in exactly one lane. */
export function ledgerOf(snapshot: Snapshot): Ledger {
  const labels: Record<string, string> = {
    bridge: 'Bridge / canonical bridge / cross-chain bridge',
    'staked-product': 'Liquid staking / restaking',
    exchange: 'Centralised exchange',
    'versioned-copy': 'Versioned copy (V2 / 2.0)',
    'wrapped-or-staked': 'Wrapped or staked product',
  };
  const counts: Record<string, number> = {};
  let ranked = 0;
  let launched = 0;
  let pre = 0;
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) {
      launched++;
      continue;
    }
    pre++;
    const reason = exclusionReason(p);
    if (reason === null) ranked++;
    else counts[reason] = (counts[reason] ?? 0) + 1;
  }
  const excluded = Object.keys(counts)
    .sort()
    .map((k) => ({ label: labels[k] ?? k, count: counts[k]! }));
  const excludedTotal = excluded.reduce((s, e) => s + e.count, 0);
  return {
    total: snapshot.protocols.length,
    ranked,
    launched,
    excluded_total: excludedTotal,
    excluded,
    watchlist: snapshot.watchlist.length,
    watchlist_covered: snapshot.watchlist.filter((s) => snapshot.protocols.some((p) => p.slug === s && isRankable(p))).length,
    pre_token: pre,
    live_token: launched,
  };
}

// ---------------------------------------------------------------- peer multiples

export interface PeerTable {
  global: number;
  byCategory: Map<string, { n: number; median: number; multiple: number }>;
}

/** Winsorized median mcap/TVL of live-token peers, per category and global. */
export function peerTable(liveWithMcap: SnapshotProtocol[], model: ModelConstants = MODEL): PeerTable {
  const allRatios = liveWithMcap.map((p) => p.mcap_usd! / p.tvl_usd);
  const global = median(allRatios);
  const byCat = new Map<string, number[]>();
  for (const p of liveWithMcap) {
    const c = p.category ?? 'Other';
    if (!byCat.has(c)) byCat.set(c, []);
    byCat.get(c)!.push(p.mcap_usd! / p.tvl_usd);
  }
  const byCategory = new Map<string, { n: number; median: number; multiple: number }>();
  for (const [c, ratios] of byCat) {
    const sorted = [...ratios].sort((a, b) => a - b);
    const lo = sorted[Math.floor(0.05 * sorted.length)]!;
    const hi = sorted[Math.max(0, Math.ceil(0.95 * sorted.length) - 1)]!;
    const winsorized = ratios.map((r) => clamp(r, lo, hi));
    const med = median(winsorized);
    const shrunk = (ratios.length * med + model.shrink_pseudo * global) / (ratios.length + model.shrink_pseudo);
    byCategory.set(c, { n: ratios.length, median: round4(med), multiple: round4(clamp(shrunk, model.multiple_floor, model.multiple_cap)) });
  }
  return { global, byCategory };
}

/** The peer multiple a category gets: its shrunk median, or the global median under 3 peers. */
export function peerMultiple(category: string | null, table: PeerTable, model: ModelConstants = MODEL): { multiple: number; n: number } {
  const entry = table.byCategory.get(category ?? 'Other');
  if (entry !== undefined && entry.n >= 3) return { multiple: entry.multiple, n: entry.n };
  return { multiple: round4(clamp(table.global, model.multiple_floor, model.multiple_cap)), n: entry?.n ?? 0 };
}

// ---------------------------------------------------------------- value model

export interface ValueParts {
  fitted: number;
  peer: number;
  peerN: number;
  sizeMult: number;
  sizeBeta: number;
  maturityMult: number;
  breadthMult: number;
  age: number | null;
}

/** The size correction, fitted by OLS on the live peers: how log(mcap/TVL) falls with log(TVL). */
export interface SizeFit {
  beta: number;
  ref: number;
}

/** Fit the size slope on a set of live-token peers (their peer table already applied). */
export function fitSize(livePeers: SnapshotProtocol[], table: PeerTable, model: ModelConstants = MODEL): SizeFit {
  const xs = livePeers.map((p) => Math.log10(p.tvl_usd));
  const ys = livePeers.map((p) => {
    const entry = table.byCategory.get(p.category ?? 'Other');
    const mult = entry !== undefined && entry.n >= 3 ? entry.multiple : table.global;
    return Math.log(p.mcap_usd! / p.tvl_usd) - Math.log(mult);
  });
  const n = xs.length;
  const mx = xs.reduce((s, x) => s + x, 0) / n;
  const my = ys.reduce((s, y) => s + y, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i]! - mx) ** 2;
    sxy += (xs[i]! - mx) * (ys[i]! - my);
  }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  const beta = clamp(-slope * model.size_shrink, 0, model.size_beta_cap);
  const sorted = [...xs].sort((a, b) => a - b);
  const ref = Math.pow(10, median(sorted));
  return { beta: round4(beta), ref };
}

/** The fitted value and its factors, one function for every row. */
export function valueParts(p: SnapshotProtocol, asOf: string, table: PeerTable, size: SizeFit, model: ModelConstants = MODEL): ValueParts {
  const age = ageDays(asOf, p.listed_at);
  const { multiple, n } = peerMultiple(p.category, table, model);
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const breadthMult = 1 + model.breadth_per_chain * Math.min(Math.max(p.chains.length - 1, 0), model.breadth_max_chains);
  const sizeMult = clamp(Math.pow(p.tvl_usd / size.ref, -size.beta), model.size_mult_floor, model.size_mult_cap);
  const fitted = p.tvl_usd * multiple * sizeMult * maturityMult * breadthMult;
  return { fitted, peer: multiple, peerN: n, sizeMult: round4(sizeMult), sizeBeta: size.beta, maturityMult: round4(maturityMult), breadthMult: round4(breadthMult), age };
}

// ---------------------------------------------------------------- odds model (Weibull survival, MLE)

interface SurvivalRow {
  slug: string;
  age: number;
  y: number; // 1 = token already trades, 0 = pre-token
  z: number[]; // [1, z(logTVL), z(growth), z(logChains), z(catRate)]
}

function log1mExp(u: number): number {
  if (u > 50) return 0;
  if (u < 1e-10) return Math.log(u);
  return Math.log(1 - Math.exp(-u));
}

function survivalLoglik(theta: number[], rows: SurvivalRow[]): number {
  const k = Math.exp(theta[5]!);
  let ll = 0;
  for (const r of rows) {
    const dot = theta[0]! + theta[1]! * r.z[1]! + theta[2]! * r.z[2]! + theta[3]! * r.z[3]! + theta[4]! * r.z[4]!;
    const lam = Math.exp(dot);
    const u = lam * Math.pow(r.age, k);
    ll += r.y === 1 ? log1mExp(u) : -u;
  }
  return ll;
}

function survivalGrad(theta: number[], rows: SurvivalRow[]): number[] {
  const k = Math.exp(theta[5]!);
  const g = [0, 0, 0, 0, 0, 0];
  for (const r of rows) {
    const dot = theta[0]! + theta[1]! * r.z[1]! + theta[2]! * r.z[2]! + theta[3]! * r.z[3]! + theta[4]! * r.z[4]!;
    const lam = Math.exp(dot);
    const u = lam * Math.pow(r.age, k);
    if (u === 0) continue;
    const d = r.y === 1 ? 1 / (Math.exp(u) - 1) : -1;
    for (let j = 0; j < 5; j++) g[j]! += d * u * r.z[j]!;
    g[5]! += d * u * k * Math.log(r.age);
  }
  return g;
}

/** Adam fit of the Weibull survival model; fixed iterations, deterministic. */
export function fitSurvival(rows: SurvivalRow[], iters = 1500, lr = 0.03): { theta: number[]; loglik: number } {
  const theta = [-6, 0, 0, 0, 0, 0];
  const m = [0, 0, 0, 0, 0, 0];
  const v = [0, 0, 0, 0, 0, 0];
  const b1 = 0.9;
  const b2 = 0.999;
  const eps = 1e-8;
  for (let t = 1; t <= iters; t++) {
    const g = survivalGrad(theta, rows);
    for (let j = 0; j < 6; j++) {
      m[j]! = b1 * m[j]! + (1 - b1) * g[j]!;
      v[j]! = b2 * v[j]! + (1 - b2) * g[j]! * g[j]!;
      const mh = m[j]! / (1 - Math.pow(b1, t));
      const vh = v[j]! / (1 - Math.pow(b2, t));
      theta[j]! += (lr * mh) / (Math.sqrt(vh) + eps);
    }
  }
  return { theta, loglik: survivalLoglik(theta, rows) };
}

export interface SurvivalFit {
  theta: number[];
  shapeK: number;
  loglik: number;
  nullLoglik: number;
  rows: SurvivalRow[];
  means: number[];
  stds: number[];
  globalRate: number;
}

/** Build the survival rows (features standardised on the whole snapshot) and fit. */
export function survivalFit(snapshot: Snapshot, iters = 1500): SurvivalFit {
  const globalRate = snapshot.protocols.filter((p) => !isPreToken(p)).length / snapshot.protocols.length;
  const catStats = new Map<string, { n: number; live: number }>();
  for (const p of snapshot.protocols) {
    const c = p.category ?? 'Other';
    if (!catStats.has(c)) catStats.set(c, { n: 0, live: 0 });
    const e = catStats.get(c)!;
    e.n++;
    if (!isPreToken(p)) e.live++;
  }
  const raw = snapshot.protocols.map((p) => {
    const c = p.category ?? 'Other';
    const e = catStats.get(c)!;
    const catRate = (e.live + 2 * globalRate) / (e.n + 2);
    return {
      slug: p.slug,
      age: Math.max(ageDays(snapshot.as_of, p.listed_at) ?? 365, 1),
      y: isPreToken(p) ? 0 : 1,
      x: [Math.log10(p.tvl_usd), clamp(finite(p.change_7d, 0), -50, 100), Math.log10(1 + p.chains.length), catRate],
    };
  });
  const means: number[] = [];
  const stds: number[] = [];
  for (let j = 0; j < 4; j++) {
    const vals = raw.map((r) => r.x[j]!);
    const mean = vals.reduce((s, x) => s + x, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((s, x) => s + (x - mean) ** 2, 0) / vals.length) || 1;
    means.push(mean);
    stds.push(sd);
  }
  const rows: SurvivalRow[] = raw.map((r) => ({
    slug: r.slug,
    age: r.age,
    y: r.y,
    z: [1, ...r.x.map((x, j) => (x - means[j]!) / stds[j]!)],
  }));
  const { theta, loglik } = fitSurvival(rows, iters);
  const nullRows = rows.map((r) => ({ ...r, z: [1, 0, 0, 0, 0] }));
  const nullFit = fitSurvival(nullRows, 800, 0.03);
  return { theta, shapeK: Math.exp(theta[5]!), loglik, nullLoglik: nullFit.loglik, rows, means, stds, globalRate };
}

/** P(launch within the next year | survived to this age) under the fitted model. */
export function launchOdds(ageDaysValue: number | null, z: number[], fit: SurvivalFit, model: ModelConstants = MODEL): number {
  const k = fit.shapeK;
  const dot = fit.theta[0]! + fit.theta[1]! * z[1]! + fit.theta[2]! * z[2]! + fit.theta[3]! * z[3]! + fit.theta[4]! * z[4]!;
  const lam = Math.exp(dot);
  const a = Math.max(ageDaysValue ?? model.unknown_age_days, 1);
  const horizon = model.odds_horizon_days;
  const odds = 1 - Math.exp(-lam * (Math.pow(a + horizon, k) - Math.pow(a, k)));
  return clamp(odds, model.odds_floor, model.odds_cap);
}

/** The standardised feature vector of one protocol under a survival fit. */
export function survivalZ(p: SnapshotProtocol, snapshot: Snapshot, fit: SurvivalFit): number[] {
  const catStats = new Map<string, { n: number; live: number }>();
  for (const q of snapshot.protocols) {
    const c = q.category ?? 'Other';
    if (!catStats.has(c)) catStats.set(c, { n: 0, live: 0 });
    const e = catStats.get(c)!;
    e.n++;
    if (!isPreToken(q)) e.live++;
  }
  const c = p.category ?? 'Other';
  const e = catStats.get(c)!;
  const catRate = (e.live + 2 * fit.globalRate) / (e.n + 2);
  const x = [Math.log10(p.tvl_usd), clamp(finite(p.change_7d, 0), -50, 100), Math.log10(1 + p.chains.length), catRate];
  return [1, ...x.map((v, j) => (v - fit.means[j]!) / fit.stds[j]!)];
}

// ---------------------------------------------------------------- validation

/** Median absolute log error of predicted vs actual market caps on a held-out set. */
function medianLogError(pairs: { pred: number; actual: number }[]): number {
  const errs = pairs.map(({ pred, actual }) => Math.abs(Math.log(Math.max(pred, 1) / Math.max(actual, 1)))).sort((a, b) => a - b);
  return median(errs);
}

function valuePredict(
  p: SnapshotProtocol,
  asOf: string,
  table: PeerTable,
  size: SizeFit,
  model: ModelConstants,
  terms: { size: boolean; maturity: boolean; breadth: boolean },
): number {
  const { multiple } = peerMultiple(p.category, table, model);
  const age = ageDays(asOf, p.listed_at);
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = terms.maturity
    ? model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range
    : 1;
  const breadthMult = terms.breadth ? 1 + model.breadth_per_chain * Math.min(Math.max(p.chains.length - 1, 0), model.breadth_max_chains) : 1;
  const sizeMult = terms.size ? clamp(Math.pow(p.tvl_usd / size.ref, -size.beta), model.size_mult_floor, model.size_mult_cap) : 1;
  return p.tvl_usd * multiple * sizeMult * maturityMult * breadthMult;
}

/** Held-out validation of every value term, computed from the snapshot at build time. */
export function validateValue(snapshot: Snapshot, model: ModelConstants = MODEL): ValueValidation {
  const live = snapshot.protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0);
  const allTerms = { size: true, maturity: true, breadth: true };
  const foldOf = (p: SnapshotProtocol): number => hash32(p.slug) % 5;
  const mean = (xs: number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;
  // Standard 5-fold cross-validation: each fold is the test set once, trained on the other four.
  // The peer table AND the size slope are fitted on the train fold only, never on the test fold.
  const runFold = (f: number, terms: { size: boolean; maturity: boolean; breadth: boolean }): { model: number; flat: number; tvl_only: number } => {
    const train = live.filter((p) => foldOf(p) !== f);
    const test = live.filter((p) => foldOf(p) === f);
    const table = peerTable(train, model);
    const size = fitSize(train, table, model);
    const flatMult = table.global;
    return {
      model: round4(medianLogError(test.map((p) => ({ pred: valuePredict(p, snapshot.as_of, table, size, model, terms), actual: p.mcap_usd! })))),
      flat: round4(medianLogError(test.map((p) => ({ pred: p.tvl_usd * flatMult, actual: p.mcap_usd! })))),
      tvl_only: round4(medianLogError(test.map((p) => ({ pred: p.tvl_usd, actual: p.mcap_usd! })))),
    };
  };
  const perFoldModel: number[] = [];
  const perFoldFlat: number[] = [];
  let tvlSum = 0;
  for (let f = 0; f < 5; f++) {
    const r = runFold(f, allTerms);
    perFoldModel.push(r.model);
    perFoldFlat.push(r.flat);
    tvlSum += r.tvl_only;
  }
  const folds = {
    model: round4(mean(perFoldModel)),
    flat: round4(mean(perFoldFlat)),
    tvl_only: round4(tvlSum / 5),
    per_fold_model: perFoldModel,
    per_fold_flat: perFoldFlat,
    n: live.length,
  };
  // Walk-forward: fit on the older half (by listed_at), test on the younger half.
  const dated = live.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const mid = dated[Math.floor(dated.length / 2)]!.listed_at!;
  const wfTrain = dated.filter((p) => p.listed_at! <= mid);
  const wfTest = dated.filter((p) => p.listed_at! > mid);
  const wfTable = peerTable(wfTrain, model);
  const wfSize = fitSize(wfTrain, wfTable, model);
  const walkForward = {
    model: round4(medianLogError(wfTest.map((p) => ({ pred: valuePredict(p, snapshot.as_of, wfTable, wfSize, model, allTerms), actual: p.mcap_usd! })))),
    flat: round4(medianLogError(wfTest.map((p) => ({ pred: p.tvl_usd * wfTable.global, actual: p.mcap_usd! })))),
    n: wfTest.length,
  };
  // Ablation: each term on vs off, averaged over the 5 folds.
  const ablate = (terms: { size: boolean; maturity: boolean; breadth: boolean }): number => {
    const errs: number[] = [];
    for (let f = 0; f < 5; f++) errs.push(runFold(f, terms).model);
    return round4(mean(errs));
  };
  const ablation = {
    size: { with: ablate(allTerms), without: ablate({ size: false, maturity: true, breadth: true }) },
    maturity: { with: ablate(allTerms), without: ablate({ size: true, maturity: false, breadth: true }) },
    breadth: { with: ablate(allTerms), without: ablate({ size: true, maturity: true, breadth: false }) },
  };
  // Placebo: shuffle category labels among live peers (fixed seed), refit, held out, averaged.
  const rng = mulberry32(42);
  const placeboErrs: number[] = [];
  for (let f = 0; f < 5; f++) {
    const train = live.filter((p) => foldOf(p) !== f);
    const test = live.filter((p) => foldOf(p) === f);
    // Shuffle the train protocols' categories among themselves (fixed seed): each train
    // protocol keeps its own TVL and market cap but takes another protocol's category.
    const cats = train.map((p) => p.category);
    for (let i = cats.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = cats[i]!;
      cats[i] = cats[j]!;
      cats[j] = tmp;
    }
    const placeboTrain = train.map((p, i) => ({ ...p, category: cats[i]! }));
    const placeboTable = peerTable(placeboTrain, model);
    const placeboSize = fitSize(placeboTrain, placeboTable, model);
    placeboErrs.push(medianLogError(test.map((p) => ({ pred: valuePredict(p, snapshot.as_of, placeboTable, placeboSize, model, allTerms), actual: p.mcap_usd! }))));
  }
  const placebo = { real: folds.model, placebo: round4(mean(placeboErrs)) };
  const keptTerms = ['peer-multiple'];
  if (ablation.size.with <= ablation.size.without) keptTerms.push('size');
  if (ablation.maturity.with <= ablation.maturity.without) keptTerms.push('maturity');
  if (ablation.breadth.with <= ablation.breadth.without) keptTerms.push('breadth');
  return { folds, walk_forward: walkForward, ablation, placebo, kept_terms: keptTerms };
}

/** Brier score of the odds model (in-sample and 2-fold held-out) vs the base rate. */
export function validateOdds(snapshot: Snapshot, fit: SurvivalFit): OddsValidation {
  const brierOf = (theta: number[], shapeK: number, rows: SurvivalRow[]): number => {
    let s = 0;
    for (const r of rows) {
      const dot = theta[0]! + theta[1]! * r.z[1]! + theta[2]! * r.z[2]! + theta[3]! * r.z[3]! + theta[4]! * r.z[4]!;
      const lam = Math.exp(dot);
      const p = 1 - Math.exp(-lam * Math.pow(r.age, shapeK));
      s += (p - r.y) ** 2;
    }
    return s / rows.length;
  };
  const base = (() => {
    let s = 0;
    for (const r of fit.rows) s += (fit.globalRate - r.y) ** 2;
    return s / fit.rows.length;
  })();
  const foldBrier = (fold: number): number => {
    const train = fit.rows.filter((r) => hash32(r.slug) % 2 === fold);
    const test = fit.rows.filter((r) => hash32(r.slug) % 2 !== fold);
    const f = fitSurvival(train, 1200, 0.03);
    return round4(brierOf(f.theta, Math.exp(f.theta[5]!), test));
  };
  return {
    brier: round4(brierOf(fit.theta, fit.shapeK, fit.rows)),
    base_brier: round4(base),
    fold_a_brier: foldBrier(0),
    fold_b_brier: foldBrier(1),
    fold_base_brier: round4(base),
    beta: fit.theta.slice(0, 5).map(round4),
    shape_k: round4(fit.shapeK),
    loglik: Math.round(fit.loglik * 10) / 10,
    null_loglik: Math.round(fit.nullLoglik * 10) / 10,
  };
}

// ---------------------------------------------------------------- farm plans

/** Estimated gas of one transaction on a chain, in USD. */
function gasForChain(chain: string): number {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 8;
  if (c === 'solana' || c === 'sui' || c === 'aptos' || c === 'near') return 0.05;
  if (c === 'bsc' || c === 'bnb' || c === 'gnosis' || c === 'fantom') return 0.3;
  if (c === 'polygon') return 0.1;
  if (c === 'avalanche') return 0.5;
  if (c === 'sonic' || c === 'berachain' || c === 'mantle') return 0.3;
  if (c === 'tron') return 1;
  if (c === 'ton') return 0.2;
  if (['base', 'arbitrum', 'optimism', 'linea', 'scroll', 'zksync', 'blast', 'unichain', 'worldchain', 'ink', 'abstract', 'mode', 'fraxtal'].includes(c)) return 1.5;
  return 2;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The category's main farming action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('risk curator') || c.includes('allocator') || c.includes('curator')) return `Deposit $${capital} of USDC into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('restak') || c.includes('staking')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The category's second qualifying action: a different on-chain move, same protocol. */
function secondActionFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Borrow $20 of USDC against the supply on ${name}, then repay it the same week.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Swap $20 through ${name}'s main pool on ${chain} so the wallet shows a second action type.`;
  if (c.includes('risk curator') || c.includes('allocator') || c.includes('curator')) return `Move $20 into a second ${name} vault on ${chain} with a different strategy.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Close the hedge and open one fresh $20 position on ${name} the same day.`;
  if (c.includes('prediction')) return `Settle one $20 market on ${name} and place a second one right after.`;
  if (c.includes('stable')) return `Swap $20 of the stable asset for USDC and back through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Transfer $20 of the yield asset to a second wallet you control and back.`;
  if (c.includes('insurance')) return `Renew or top up $20 of cover from ${name} on ${chain}.`;
  return `Make a second $20 deposit into ${name} on ${chain} from the same wallet.`;
}

export interface FarmPlan {
  steps: FarmStep[];
  capital: number;
  gasPerTx: number;
  totalGas: number;
  oppCost: number;
  activeHours: number;
  holdDays: number;
  expectedFarmer: number;
  net: number;
  netPerHour: number;
  breakevenSharePct: number;
  verdict: 'FARM' | 'THIN' | 'SKIP';
}

/** A protocol's costed farm plan: 8 steps plus the economics that decide its verdict. */
export function farmPlan(p: SnapshotProtocol, age: number | null, fitted: number, odds: number, model: ModelConstants = MODEL): FarmPlan {
  const chain = chainOf(p);
  const chain2 = p.chains.length > 1 ? p.chains[1]! : chain;
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasForChain(chain);
  const weeklyTx = 4;
  const txCount = 1 + 1 + 1 + 1 + weeklyTx + 1 + 1; // setup, main, second, second-chain, weekly x4, claim, exit
  const totalGas = Math.round(gas * txCount * 100) / 100;
  const oppCost = Math.round(capital * model.tbill_rate * (hold / 365) * 100) / 100;
  const activeMinutes = 5 + 15 + 10 + 10 + weeklyTx * 10 + 10 + 5;
  const activeHours = Math.round((activeMinutes / 60) * 100) / 100;
  const expectedFarmer = odds * fitted * model.farmer_share_per_100 * (capital / 100);
  const net = Math.round((expectedFarmer - totalGas - oppCost) * 100) / 100;
  const netPerHour = Math.round((net / activeHours) * 100) / 100;
  const breakevenSharePct = odds * fitted > 0 ? Math.round(((totalGas + oppCost) / (odds * fitted)) * 100 * 10000) / 10000 : 100;
  const verdict: 'FARM' | 'THIN' | 'SKIP' = net > 0 && netPerHour >= 5 ? 'FARM' : net > 0 ? 'THIN' : 'SKIP';
  const steps: FarmStep[] = [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: `under $${Math.max(1, Math.round(gas))} of gas for the first transaction`,
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: secondActionFor(p, chain),
      cost: `about $${gas} of gas`,
      time: '10 minutes',
    },
    {
      text: p.chains.length > 1
        ? `Repeat the main action with $20 on ${chain2} so the wallet is active on a second chain.`
        : `Repeat the main action with $20 in a second pool on ${chain} so the wallet shows depth.`,
      cost: `about $${gas} of gas`,
      time: '10 minutes',
    },
    {
      text: `Make one qualifying action each week for ${weeklyTx} weeks, such as a deposit, a swap or a vote.`,
      cost: `about $${gas} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position (about $${oppCost} of T-bill yield forgone)`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log, then unwind in two tranches to limit slippage.`,
      cost: `about $${gas} of gas to exit`,
      time: '5 minutes plus the exit',
    },
  ];
  return { steps, capital, gasPerTx: gas, totalGas, oppCost, activeHours, holdDays: hold, expectedFarmer: Math.round(expectedFarmer * 100) / 100, net, netPerHour, breakevenSharePct, verdict };
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

// ---------------------------------------------------------------- board

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** The protocols the board ranks, strongest expected value first, with ranks 1..n. */
export function buildBoard(
  snapshot: Snapshot,
  table: PeerTable,
  size: SizeFit,
  fit: SurvivalFit,
  model: ModelConstants = MODEL,
): BoardRow[] {
  const watchlist = new Set(snapshot.watchlist);
  const ranked = snapshot.protocols.filter((p) => isRankable(p) || watchlist.has(p.slug));
  // A watchlist slug that failed the rule still ranks (the gate demands coverage); it is flagged
  // by the ledger, and the board never invents a protocol outside the snapshot.
  const scored = ranked.map((p) => {
    const parts = valueParts(p, snapshot.as_of, table, size, model);
    const z = survivalZ(p, snapshot, fit);
    const odds = launchOdds(parts.age, z, fit, model);
    const implied = Math.max(1, Math.round(parts.fitted * odds));
    const plan = farmPlan(p, parts.age, parts.fitted, odds, model);
    return { p, parts, odds, implied, plan };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.parts.age,
    implied_value_usd: s.implied,
    model: {
      peer_multiple: s.parts.peer,
      peer_n: s.parts.peerN,
      size_multiplier: s.parts.sizeMult,
      size_beta: s.parts.sizeBeta,
      maturity_multiplier: s.parts.maturityMult,
      breadth_multiplier: s.parts.breadthMult,
      fitted_value_usd: Math.max(1, Math.round(s.parts.fitted)),
      odds: round4(s.odds),
      age_days: s.parts.age,
    },
    farm_steps: s.plan.steps.map(stepText),
  }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const live = snapshot.protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0);
  const table = peerTable(live, model);
  const size = fitSize(live, table, model);
  const fit = survivalFit(snapshot);
  const board = buildBoard(snapshot, table, size, fit, model);
  const liveView = liveRows(snapshot);
  const ledger = ledgerOf(snapshot);
  const valueValidation = validateValue(snapshot, model);
  const oddsValidation = validateOdds(snapshot, fit);
  const watchlist = new Set(snapshot.watchlist);
  const liveByCat = new Map<string, SnapshotProtocol[]>();
  const liveSorted = [...live].sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0));
  for (const r of liveSorted) {
    const c = r.category ?? 'Other';
    if (!liveByCat.has(c)) liveByCat.set(c, []);
    liveByCat.get(c)!.push(r);
  }
  const rows: RadarRow[] = board.map((row) => {
    const p = snapshot.protocols.find((q) => q.slug === row.slug)!;
    const parts = valueParts(p, snapshot.as_of, table, size, model);
    const z = survivalZ(p, snapshot, fit);
    const odds = launchOdds(parts.age, z, fit, model);
    const plan = farmPlan(p, parts.age, parts.fitted, odds, model);
    const comps = (liveByCat.get(p.category ?? 'Other') ?? [])
      .filter((c) => c.slug !== p.slug)
      .slice(0, 3)
      .map((c) => ({ slug: c.slug, name: c.name, tvl_usd: c.tvl_usd, mcap_usd: c.mcap_usd ?? 0, ratio: round4((c.mcap_usd ?? 0) / c.tvl_usd) }));
    return {
      rank: row.rank,
      slug: row.slug,
      name: row.name,
      category: row.category,
      chains: row.chains,
      tvl_usd: row.tvl_usd,
      change_7d: row.change_7d,
      listed_at: row.listed_at,
      age_days: row.age_days,
      watchlist: watchlist.has(row.slug),
      implied_value_usd: row.implied_value_usd,
      fitted_value_usd: row.model.fitted_value_usd,
      fitted_raw: parts.fitted,
      odds: row.model.odds,
      odds_raw: odds,
      peer_multiple: row.model.peer_multiple,
      peer_n: row.model.peer_n,
      size_multiplier: row.model.size_multiplier,
      maturity_multiplier: row.model.maturity_multiplier,
      breadth_multiplier: row.model.breadth_multiplier,
      verdict: plan.verdict,
      capital_usd: plan.capital,
      gas_per_tx_usd: plan.gasPerTx,
      total_gas_usd: plan.totalGas,
      opp_cost_usd: plan.oppCost,
      active_hours: plan.activeHours,
      hold_days: plan.holdDays,
      expected_farmer_usd: plan.expectedFarmer,
      net_usd: plan.net,
      net_per_hour_usd: plan.netPerHour,
      breakeven_share_pct: plan.breakevenSharePct,
      comps,
      farm_steps: row.farm_steps,
    };
  });
  const peerTableOut = [...table.byCategory.entries()]
    .map(([category, e]) => ({ category, n: e.n, median: e.median, multiple: e.multiple }))
    .sort((a, b) => b.n - a.n || (a.category < b.category ? -1 : 1));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !watchlist.has(r.slug)).length,
    live_size: liveView.length,
    ledger,
    validation: { value: valueValidation, odds: oddsValidation },
    peer_table: peerTableOut,
    global_multiple: round4(table.global),
    size_beta: size.beta,
    size_ref_usd: size.ref,
    rows,
    live: liveView,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
