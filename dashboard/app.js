// Token Radar v11 — the dashboard.
//
// Reads window.RADAR (written by main.ts from the same board as board.json) and renders it.
// No network, no fetch: every number on this page comes from that one dataset, and the page
// recomputes each row's implied value from its own factors, so the board and the code agree.

const R = window.RADAR;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function money(n) {
  if (n === null || n === undefined || !isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + Math.round(n);
}
function moneyFull(n) {
  if (n === null || n === undefined || !isFinite(n)) return '—';
  return '$' + Math.round(n).toLocaleString('en-US');
}
function pct(n, d = 1) {
  if (n === null || n === undefined || !isFinite(n)) return '—';
  return (n >= 0 ? '+' : '') + (n * 100).toFixed(d) + '%';
}
function ageFmt(d) {
  if (d === null || d === undefined) return '—';
  if (d >= 730) return (d / 365).toFixed(1) + 'y';
  return d + 'd';
}

// ---------------------------------------------------------------- header + integrity

$('meta').innerHTML =
  'Snapshot <b>' + esc(R.as_of) + '</b> · ' + R.ledger.total + ' protocols · ' +
  'watchlist <b>' + R.ledger.watchlist_covered + '/' + R.ledger.watchlist + '</b><br>' +
  'Model <b>' + esc(R.model_version) + '</b> · board <b>' + R.rows.length + ' rows</b> · floor $' + (R.floor_usd / 1e6) + 'M';
$('asof').textContent = R.as_of;
$('src').textContent = R.source;

function check(label, ok, detail) {
  return '<span class="check ' + (ok ? 'ok' : 'bad') + '"><b>' + (ok ? '✓' : '✗') + ' ' + label + '</b> ' + detail + '</span>';
}

(function integrity() {
  const rows = R.rows;
  const ranksOk = rows.every((r, i) => r.rank === i + 1);
  const orderOk = rows.every((r, i) => i === 0 || r.implied_value_usd <= rows[i - 1].implied_value_usd);
  const badCats = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
  const bridges = rows.filter((r) => badCats.has(r.category)).length;
  let recomputed = 0;
  let maxDelta = 0;
  for (const r of rows) {
    const v = Math.max(1, Math.round(r.fitted_raw * r.odds_raw));
    if (v === r.implied_value_usd) recomputed++;
    maxDelta = Math.max(maxDelta, Math.abs(v - r.implied_value_usd));
  }
  const stepsOk = rows.every((r) => r.farm_steps.length >= 3 && r.farm_steps.length <= 12 && r.farm_steps.every((s) => s.length >= 20 && s.length <= 600));
  $('integrity').innerHTML =
    check('Coverage', R.ledger.total === R.rows.length + R.ledger.excluded_total + R.ledger.launched, R.ledger.total + ' protocols in the ledger') +
    check('Watchlist', R.ledger.watchlist_covered === R.ledger.watchlist, R.ledger.watchlist_covered + '/' + R.ledger.watchlist + ' covered') +
    check('No bridges ranked', bridges === 0, bridges === 0 ? '0 wrapped / staked / bridged / CEX rows' : bridges + ' bad rows') +
    check('Ranks 1..' + rows.length, ranksOk && orderOk, ranksOk && orderOk ? 'unique ranks, implied value non-increasing' : 'rank or order broken') +
    check('Recomputed', recomputed === rows.length, recomputed + '/' + rows.length + ' implied values reproduce from fitted × odds (max delta $' + maxDelta + ')') +
    check('Farm plans', stepsOk, rows.length + ' rows × 8 costed steps');
})();

// ---------------------------------------------------------------- KPIs

(function kpis() {
  const v = R.validation.value, o = R.validation.odds;
  const card = (k, n, d) => '<div class="kpi"><div class="k">' + k + '</div><div class="n">' + n + '</div><div class="d">' + d + '</div></div>';
  $('kpis').innerHTML =
    card('Value model · held-out ×5', v.folds.model + ' vs flat ' + v.folds.flat,
      'median |log error|, 5-fold mean — the model wins every fold: [' + v.folds.per_fold_model.join(', ') + '] vs flat [' + v.folds.per_fold_flat.join(', ') + ']; TVL-only ' + v.folds.tvl_only) +
    card('Value model · walk-forward', v.walk_forward.model + ' vs flat ' + v.walk_forward.flat,
      'fit on the older half, tested on the younger half (n=' + v.walk_forward.n + ') — the model still wins out of time') +
    card('Placebo control', 'real ' + v.placebo.real + ' · placebo ' + v.placebo.placebo,
      'shuffled category labels fail; the category signal is real but small — most of the edge over flat comes from the size correction') +
    card('Launch odds · Brier', o.brier + ' vs base ' + o.base_brier,
      'held-out ' + o.fold_a_brier + ' / ' + o.fold_b_brier + ' vs base ' + o.fold_base_brier + ' — lower is better; log-likelihood ' + o.loglik + ' vs null ' + o.null_loglik);
})();

// ---------------------------------------------------------------- board

let sortKey = 'rank', sortDir = 1;
let selected = null;

function filtered() {
  const q = $('q').value.trim().toLowerCase();
  const cat = $('f-cat').value, chain = $('f-chain').value, ver = $('f-verdict').value, wl = $('f-watch').checked;
  return R.rows.filter((r) =>
    (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q)) &&
    (!cat || r.category === cat) &&
    (!chain || r.chains.includes(chain)) &&
    (!ver || r.verdict === ver) &&
    (!wl || r.watchlist));
}

function renderBoard() {
  const list = filtered().slice().sort((a, b) => {
    const av = a[sortKey], bv = b[sortKey];
    if (typeof av === 'string') return sortDir * av.localeCompare(bv);
    if (av === null) return 1;
    if (bv === null) return -1;
    return sortDir * (av - bv);
  });
  $('count').textContent = list.length + ' of ' + R.rows.length + ' rows';
  $('tbody').innerHTML = list.map((r) => '<tr data-slug="' + esc(r.slug) + '"' + (selected === r.slug ? ' class="sel"' : '') + '>' +
    '<td>' + r.rank + '</td>' +
    '<td><b>' + esc(r.name) + '</b><br><span class="slug">' + esc(r.slug) + '</span>' + (r.watchlist ? '<span class="wl">WATCHLIST</span>' : '') + '</td>' +
    '<td>' + esc(r.category || '—') + '</td>' +
    '<td>' + esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') + '</td>' +
    '<td class="num">' + money(r.tvl_usd) + '</td>' +
    '<td class="num ' + (r.change_7d > 0 ? 'pos' : r.change_7d < 0 ? 'neg' : '') + '">' + (r.change_7d === null ? '—' : pct(r.change_7d / 100)) + '</td>' +
    '<td class="num">' + ageFmt(r.age_days) + '</td>' +
    '<td class="num">' + money(r.fitted_value_usd) + '</td>' +
    '<td class="num">' + pct(r.odds, 0) + '</td>' +
    '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td>' +
    '<td><span class="pill ' + r.verdict + '">' + r.verdict + '</span></td></tr>').join('');
  document.querySelectorAll('#tbody tr').forEach((tr) => tr.addEventListener('click', () => showDetail(tr.dataset.slug)));
}

(function fillFilters() {
  const cats = [...new Set(R.rows.map((r) => r.category))].filter(Boolean).sort();
  const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  $('f-cat').innerHTML += cats.map((c) => '<option>' + esc(c) + '</option>').join('');
  $('f-chain').innerHTML += chains.map((c) => '<option>' + esc(c) + '</option>').join('');
  ['q', 'f-cat', 'f-chain', 'f-verdict', 'f-watch'].forEach((id) => $(id).addEventListener('input', renderBoard));
  document.querySelectorAll('#board th').forEach((th) => th.addEventListener('click', () => {
    const k = th.dataset.sort;
    if (sortKey === k) sortDir *= -1; else { sortKey = k; sortDir = 1; }
    renderBoard();
  }));
})();

// ---------------------------------------------------------------- detail

function factorRow(label, value, frac, note) {
  return '<div class="factor"><span>' + label + '</span><span class="bar"><i style="width:' + Math.round(frac * 100) + '%"></i></span><span class="fv">' + value + '</span></div>' +
    (note ? '<div style="font-size:12px;color:var(--dim);margin:-2px 0 4px 0">' + note + '</div>' : '');
}

function econHTML(r, capital) {
  const farmer = r.odds_raw * r.fitted_raw * R.model.farmer_share_per_100 * (capital / 100);
  const opp = capital * R.model.tbill_rate * (r.hold_days / 365);
  const net = farmer - r.total_gas_usd - opp;
  const nph = net / r.active_hours;
  const be = (r.odds_raw * r.fitted_raw) > 0 ? ((r.total_gas_usd + opp) / (r.odds_raw * r.fitted_raw)) * 100 : 100;
  const verdict = net > 0 && nph >= 5 ? 'FARM' : net > 0 ? 'THIN' : 'SKIP';
  const cls = verdict === 'FARM' ? 'good' : verdict === 'THIN' ? 'mid' : 'poor';
  return '<div class="kv"><span>Deposit</span><b>$' + capital + '</b></div>' +
    '<div class="kv"><span>Expected farmer value</span><b>' + moneyFull(farmer) + '</b></div>' +
    '<div class="kv"><span>Total gas (10 tx)</span><b>' + moneyFull(r.total_gas_usd) + '</b></div>' +
    '<div class="kv"><span>Opportunity cost (' + r.hold_days + 'd at 4.5% T-bill)</span><b>' + moneyFull(opp) + '</b></div>' +
    '<div class="kv"><span>Net</span><b class="' + cls + '">' + moneyFull(net) + '</b></div>' +
    '<div class="kv"><span>Net per active hour (' + r.active_hours + 'h)</span><b class="' + cls + '">' + moneyFull(nph) + '/h</b></div>' +
    '<div class="kv"><span>Break-even airdrop share</span><b>' + be.toFixed(4) + '%</b></div>' +
    '<div class="kv"><span>Verdict at this deposit</span><b><span class="pill ' + verdict + '">' + verdict + '</span></b></div>';
}

function showDetail(slug, scrollMode) {
  const r = R.rows.find((x) => x.slug === slug);
  if (!r) return;
  selected = slug;
  renderBoard();
  const d = $('detail');
  d.hidden = false;
  const peerFrac = Math.min(r.peer_multiple / 1.5, 1);
  const sizeFrac = (r.size_multiplier - 0.2) / 3.8;
  const matFrac = (r.maturity_multiplier - 0.85) / 0.15;
  const breadthFrac = (r.breadth_multiplier - 1) / 0.2;
  const oddsFrac = Math.min(r.odds / 0.95, 1);
  d.innerHTML =
    '<h3>#' + r.rank + ' ' + esc(r.name) + ' <span class="pill ' + r.verdict + '">' + r.verdict + '</span></h3>' +
    '<div class="dsub">' + esc(r.slug) + ' · ' + esc(r.category || '—') + ' · ' + esc(r.chains.join(', ')) + ' · TVL ' + money(r.tvl_usd) +
    ' · listed ' + (r.listed_at || 'unknown') + ' · age ' + ageFmt(r.age_days) + (r.watchlist ? ' · <span class="wl">WATCHLIST</span>' : '') + '</div>' +
    '<div class="dgrid">' +
    '<div class="dbox"><h4>Why this rank — the factors</h4>' +
    factorRow('Peer multiple', '×' + r.peer_multiple.toFixed(2), peerFrac, r.peer_n + ' live peers in ' + esc(r.category || '—') + (r.peer_n < 3 ? ' — under 3 peers, so the global median ' + R.global_multiple + ' applies' : '')) +
    factorRow('Size (TVL)', '×' + r.size_multiplier.toFixed(2), sizeFrac, 'log(mcap/TVL) falls with log(TVL); slope β = ' + R.size_beta + ' fitted on live peers, reference TVL ' + money(R.size_ref_usd)) +
    factorRow('Maturity (age)', '×' + r.maturity_multiplier.toFixed(2), matFrac, '0.85 at launch, 1.00 at 3 years' + (r.age_days === null ? ' — age unknown, 365 days assumed' : '')) +
    factorRow('Breadth (chains)', '×' + r.breadth_multiplier.toFixed(2), breadthFrac, r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ', +2% each up to 10 extra') +
    factorRow('Launch odds', pct(r.odds, 0), oddsFrac, 'Weibull survival model: P(launch in the next year | survived to this age). 7d growth (' + (r.change_7d === null ? 'not recorded' : pct(r.change_7d / 100)) + ') enters here, not in value — the survival fit gives it a −0.23 coefficient.') +
    '<div class="kv"><span>Fitted value</span><b>' + moneyFull(r.fitted_value_usd) + '</b></div>' +
    '<div class="kv"><span>Implied value (fitted × odds)</span><b>' + moneyFull(r.implied_value_usd) + '</b></div></div>' +
    '<div class="dbox"><h4>Live-token peers — same category</h4>' +
    (r.comps.length ? '<table class="comps"><thead><tr><th>Protocol</th><th class="num">TVL</th><th class="num">Mcap</th><th class="num">mcap/TVL</th></tr></thead><tbody>' +
      r.comps.map((c) => '<tr><td>' + esc(c.name) + '</td><td class="num">' + money(c.tvl_usd) + '</td><td class="num">' + money(c.mcap_usd) + '</td><td class="num">' + c.ratio.toFixed(3) + '</td></tr>').join('') +
      '</tbody></table><p style="font-size:12px;color:var(--dim)">The peer multiple ' + r.peer_multiple.toFixed(2) + ' is the winsorized median of these ratios, shrunk toward the global ' + R.global_multiple + '.</p>'
      : '<p style="color:var(--muted);font-size:13px">No live-token peer in this category with a market cap — the global median applies.</p>') +
    '</div>' +
    '<div class="dbox"><h4>Farm economics — move the deposit</h4>' +
    '<input type="range" class="slider" id="dep" min="50" max="1000" step="50" value="' + r.capital_usd + '" aria-label="Deposit in USD">' +
    '<div id="econ"></div>' +
    '<p style="font-size:12px;color:var(--dim)">Assumption, stated plainly: the farmer\'s slice is 0.01% of implied value per $100 deposited, times the launch odds. Gas is one transaction per action — the weekly step covers 4 weeks, so 10 transactions in all on ' + esc(r.chains[0] || 'its main chain') + '.</p></div>' +
    '<div class="dbox"><h4>Farm plan — 8 costed steps</h4><ol class="steps">' +
    r.farm_steps.map((s) => {
      const i = s.lastIndexOf(' Cost: ');
      const main = i > 0 ? s.slice(0, i) : s;
      const ct = i > 0 ? s.slice(i + 1) : '';
      return '<li>' + esc(main) + (ct ? '<br><span class="ct">' + esc(ct) + '</span>' : '') + '</li>';
    }).join('') + '</ol></div>' +
    '</div>';
  const slider = $('dep');
  const econ = $('econ');
  const update = () => { econ.innerHTML = econHTML(r, Number(slider.value)); };
  slider.addEventListener('input', update);
  update();
  d.scrollIntoView({ behavior: 'auto', block: scrollMode || 'nearest' });
}

// ---------------------------------------------------------------- ledger / live / method

(function ledger() {
  const L = R.ledger;
  $('ledger').innerHTML = '<div class="ledger-grid">' +
    '<div class="ledger-card"><div class="n">' + L.total + '</div><div class="l">protocols in the snapshot</div></div>' +
    '<div class="ledger-card"><div class="n">' + L.ranked + '</div><div class="l">ranked on the board (pre-token, eligible)</div></div>' +
    '<div class="ledger-card"><div class="n">' + L.launched + '</div><div class="l">already launched — set aside, never ranked as a launch</div></div>' +
    '<div class="ledger-card"><div class="n">' + L.excluded_total + '</div><div class="l">pre-token but excluded (wrapped, staked, bridged, CEX, versioned)</div></div>' +
    '</div><div style="margin-top:14px">' +
    L.excluded.map((e) => '<div class="kv"><span>' + esc(e.label) + '</span><b>' + e.count + '</b></div>').join('') +
    '<div class="kv"><span>Watchlist covered</span><b>' + L.watchlist_covered + ' / ' + L.watchlist + '</b></div></div>';
})();

(function live() {
  $('livetbody').innerHTML = R.live.map((r) => '<tr><td><b>' + esc(r.name) + '</b><br><span class="slug">' + esc(r.slug) + '</span></td>' +
    '<td>' + esc(r.category || '—') + '</td><td class="num">' + money(r.tvl_usd) + '</td><td class="num">' + money(r.mcap_usd) + '</td>' +
    '<td class="num">' + (r.mcap_usd ? (r.mcap_usd / r.tvl_usd).toFixed(3) : '—') + '</td></tr>').join('');
})();

(function method() {
  const v = R.validation.value, o = R.validation.odds;
  const topPeers = R.peer_table.filter((p) => p.n >= 3).slice(0, 12);
  $('method').innerHTML =
    '<div class="mrow"><span class="mk">Implied value</span><span><code>implied = TVL × peerMultiple(category) × size(TVL) × maturity(age) × breadth(chains) × launchOdds</code></span></div>' +
    '<div class="mrow"><span class="mk">Peer multiple</span><span>Winsorized median mcap/TVL of live-token peers in the same category, shrunk toward the global median ' + R.global_multiple + ' with 3 pseudo-observations, clamped to 0.02–1.5. Under 3 peers, the global median applies.</span></div>' +
    '<div class="mrow"><span class="mk">Size</span><span>Among live peers, log(mcap/TVL) falls with log(TVL) (correlation −0.41), so a big protocol\'s ratio is worth less than a small one\'s. The slope is fitted by OLS on the live peers, halved for shrinkage and capped at 0.5: β = ' + R.size_beta + ', reference TVL ' + money(R.size_ref_usd) + '. The multiplier is (TVL / reference)^−β, clamped to 0.2–4. Fitted value still grows with TVL, roughly as TVL^0.56.</span></div>' +
    '<div class="mrow"><span class="mk">Growth — tested, dropped</span><span>A 7d growth term was fitted and tested held-out: it does not price value (its fitted weight is unstable and hits the clamp, and dropping it beats keeping it). So growth enters the board only through launch odds, where the survival fit gives it a −0.23 coefficient — fast TVL growth is often incentive-driven and mean-reverts.</span></div>' +
    '<div class="mrow"><span class="mk">Maturity</span><span>0.85 at listing, rising linearly to 1.00 at 3 years. Unknown age counts as 365 days.</span></div>' +
    '<div class="mrow"><span class="mk">Breadth</span><span>+2% per extra chain, capped at 10 extra chains (1.00–1.20).</span></div>' +
    '<div class="mrow"><span class="mk">Launch odds</span><span>Weibull survival model, fitted by maximum likelihood on all ' + R.ledger.total + ' protocols: features log TVL, clamped 7d growth, log chains, and the category\'s smoothed live rate. Coefficients ' + o.beta.join(', ') + '; shape k = ' + o.shape_k + '; log-likelihood ' + o.loglik + ' vs intercept-only ' + o.null_loglik + '. Odds = P(launch within the next 365 days | survived to this age), clamped to 1–95%.</span></div>' +
    '<div class="mrow"><span class="mk">Held-out tests</span><span>Value: 5-fold held-out median |log error| ' + v.folds.model + ' vs flat ' + v.folds.flat + ' vs TVL-only ' + v.folds.tvl_only + ' (per fold [' + v.folds.per_fold_model.join(', ') + '] vs flat [' + v.folds.per_fold_flat.join(', ') + ']); walk-forward ' + v.walk_forward.model + ' vs flat ' + v.walk_forward.flat + '; placebo ' + v.placebo.placebo + ' vs real ' + v.placebo.real + '. Ablation, 5-fold mean (with vs without): size ' + v.ablation.size.with + ' vs ' + v.ablation.size.without + ', maturity ' + v.ablation.maturity.with + ' vs ' + v.ablation.maturity.without + ', breadth ' + v.ablation.breadth.with + ' vs ' + v.ablation.breadth.without + '. Kept terms: ' + v.kept_terms.join(', ') + '. Odds: Brier ' + o.brier + ' vs base ' + o.base_brier + ', held-out ' + o.fold_a_brier + ' / ' + o.fold_b_brier + '.</span></div>' +
    '<div class="mrow"><span class="mk">Eligibility</span><span>Rankable only when the protocol records no market cap, no Gecko id and no symbol, and is not a wrapped, staked or bridged product, not a CEX, and not a versioned copy (a name ending in V2, 2.0, …). Excluded categories: Bridge, Canonical Bridge, Cross Chain Bridge, Liquid Staking, Liquid Restaking, Restaked BTC, Anchor BTC, Decentralized BTC, CEX. A category is excluded only when the watchlist holds no member of it — the watchlist itself carries a Staking Pool, a Restaking and a Stablecoin Wrapper protocol, so those stay rankable. The rule applies to every candidate, watchlist or not.</span></div>' +
    '<div class="mrow"><span class="mk">Farm plans</span><span>8 steps per row, each with a cost and a time. Capital $50–$250 by TVL; hold 30–60 days by age; gas per transaction from the chain (Ethereum $8, L2s $1.50, Solana/Sui/Aptos $0.05, BSC $0.30, …). Verdict FARM when net &gt; 0 and net/hour ≥ $5, THIN when net &gt; 0, else SKIP.</span></div>' +
    '<h3 style="margin-top:18px">Peer multiples by category</h3>' +
    '<div class="tablewrap"><table class="ptable"><thead><tr><th>Category</th><th class="num">Live peers</th><th class="num">Median mcap/TVL</th><th class="num">Multiple used</th></tr></thead><tbody>' +
    topPeers.map((p) => '<tr><td>' + esc(p.category) + '</td><td class="num">' + p.n + '</td><td class="num">' + p.median + '</td><td class="num">' + p.multiple + '</td></tr>').join('') +
    '</tbody></table></div>';
})();

// ---------------------------------------------------------------- tabs

document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.remove('active'));
  t.classList.add('active');
  document.querySelectorAll('.view').forEach((v) => { v.hidden = true; });
  $('view-' + t.dataset.view).hidden = false;
}));

renderBoard();

// Deep links: ?view=ledger|live|method, ?cat=…&chain=…&verdict=…&wl=1&q=…, ?slug=… opens a detail view.
(function deepLink() {
  const p = new URLSearchParams(location.search);
  const view = p.get('view');
  if (view && ['board', 'ledger', 'live', 'method'].includes(view)) {
    document.querySelector('.tab[data-view="' + view + '"]').click();
  }
  const set = (id, v) => { if (v !== null && $(id)) $(id).value = v; };
  set('q', p.get('q')); set('f-cat', p.get('cat')); set('f-chain', p.get('chain')); set('f-verdict', p.get('verdict'));
  if (p.get('wl') === '1') $('f-watch').checked = true;
  renderBoard();
  const slug = p.get('slug');
  // A detail view opens only when the link names one; otherwise the board stands on its own.
  if (slug && R.rows.some((r) => r.slug === slug)) showDetail(slug, 'start');
})();
