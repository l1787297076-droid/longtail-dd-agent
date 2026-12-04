// Offline fixture regression suite. Run: npm test (together with smoke.mjs)
//
// Round 3's verdict was that `--verify` alone only proves a saved JSON is
// consistent with its memo and its on-chain hash — it says nothing about
// whether the analysis and rendering logic compute correctly, and the old
// smoke test exercised exactly one sample over the live network. This
// suite drives the pure analytics (priceStats / liquidityStats /
// buildFlags / dataCoverage / screeningScore), the memo renderer and the
// `--verify` CLI's rejection branches from fixed fixtures, fully offline:
// the CLI cases run against a stub Solana RPC on 127.0.0.1 that serves
// fabricated getTransaction responses, with HOME and USERPROFILE pointed
// at an empty directory and the working directory in a temp folder (no
// .env, no ~/.coingecko/credentials.json, no API key in the environment).

import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, readdirSync, mkdtempSync, copyFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashReport, canonicalStringify, comparePeerCandidates } from '../src/agent.mjs';
import { priceStats, liquidityStats, buildFlags, dataCoverage, screeningScore, derivativeGaps, missingDerivativeGroups } from '../src/analyze.mjs';
import { toMarkdown, toHtml } from '../src/memo.mjs';
import { b58encode } from '../src/solana.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/* ---------- A. canonicalStringify: exact JSON.stringify semantics ------- */
// Round-3 P1-1: undefined object properties must drop, undefined array
// items must become null, non-finite numbers must become null — otherwise
// the in-memory hash (computed before JSON serialisation) disagrees with
// the hash of the saved file.
assert.equal(canonicalStringify({ a: 1, b: undefined }), '{"a":1}');
assert.equal(canonicalStringify([1, undefined, 2]), '[1,null,2]');
assert.equal(canonicalStringify([1, , 3]), '[1,null,3]',
  'sparse array holes serialise as null, exactly like JSON.stringify (round-4 P2-1)');
assert.equal(canonicalStringify({ x: NaN, y: Infinity, z: -Infinity }), '{"x":null,"y":null,"z":null}');
const withUndef = {
  token: { id: 'fixture' },
  peers: { rows: [{ id: 'a', marketCap: undefined, price: 1 }, { id: 'b', marketCap: 5, price: undefined }] },
  v: NaN,
};
assert.equal(
  hashReport(withUndef),
  hashReport(JSON.parse(JSON.stringify(withUndef))),
  'in-memory hash equals saved-JSON hash when fields are undefined'
);

/* ---------- B. priceStats: the <7-day gate (round-3 P1-3) -------------- */
const mkChart = (pts) => ({ prices: pts, total_volumes: pts.map(([t]) => [t, 1000]) });
const H = 3600000, D = 86400000, T0 = Date.UTC(2026, 0, 1);
const oneDay = Array.from({ length: 12 }, (_, i) => [T0 + i * H, 100 + i]);
assert.equal(priceStats(mkChart(oneDay)).available, false, 'a 1-day series must not be "available"');
const twoDays = [...oneDay, [T0 + D, 110], [T0 + D + H, 111]];
assert.equal(priceStats(mkChart(twoDays)).available, false, 'a 2-day series must not be "available"');
const nineDays = Array.from({ length: 18 }, (_, i) => [T0 + Math.floor(i / 2) * D + (i % 2) * H, 100 + i * 2]);
const s9 = priceStats(mkChart(nineDays));
assert.equal(s9.available, true, 'a 9-day series is available');
assert.ok(Number.isFinite(s9.annualizedVolatilityPct) && s9.annualizedVolatilityPct > 0,
  'volatility over 9 days is a real positive number, not a fabricated 0');
// Round-4 P1-1: zero-price closes are data holes. A series padded with 8
// zero days and only 2 real ones must not come back "available" (it used
// to — with a null volatility and a divide-by-zero window return).
const zeroPadded = Array.from({ length: 20 }, (_, i) => {
  const day = Math.floor(i / 2);
  return [T0 + day * D + (i % 2) * H, day < 8 ? 0 : 1 + (day - 8) * 0.1];
});
assert.equal(priceStats(mkChart(zeroPadded)).available, false,
  'a zero-padded series with 2 real days is not "available"');

/* ---------- C. liquidity fallback + flag wording (round-3 P1-4) -------- */
const tk = (vol, spread, extra = {}) => ({
  converted_volume: { usd: vol }, bid_ask_spread_percentage: spread,
  market: { name: 'Ex' }, base: 'AAA', target: 'USDT', trust_score: null, ...extra,
});
// Fallback case: only 2 trusted tickers survive, so the pool falls back to
// all tickers. 8 spread-dropped tickers carry 400 of 630 total volume.
const fallbackTickers = [
  tk(100, 0.1), tk(100, 0.2),
  ...Array.from({ length: 8 }, () => tk(50, 5)),
  tk(30, 0.5, { is_anomaly: true }),
];
const liqFb = liquidityStats(fallbackTickers, { market_cap: { usd: 100000 }, total_volume: { usd: 630 } }, {});
assert.equal(liqFb.available, true);
assert.equal(liqFb.poolFallback, true);
assert.equal(liqFb.spreadFilterExcluded, 8);
assert.equal(liqFb.coingeckoFlaggedExcluded, 1);
assert.equal(liqFb.spreadExcludedVolumeSharePct, 63.5, 'spread-dropped volume share is computed');
assert.equal(liqFb.flaggedExcludedVolumeSharePct, 4.8, 'CoinGecko-flagged volume share is computed');
const fbFlags = buildFlags({ md: {}, stats: { available: false }, liq: liqFb, holders: null, coin: {} });
const heavyFb = fbFlags.find((f) => f.code === 'SPREAD_FILTER_HEAVY');
assert.ok(heavyFb, 'SPREAD_FILTER_HEAVY fires under fallback');
assert.match(heavyFb.evidence, /were kept/, 'fallback evidence must say the tickers were kept');
assert.doesNotMatch(heavyFb.evidence, /were dropped by the >2% spread filter —/,
  'fallback evidence must not claim tickers were dropped');
// Non-fallback case: 3 trusted tickers survive; dropped means dropped.
const cleanTickers = [
  tk(100, 0.1), tk(100, 0.2), tk(90, 0.3),
  ...Array.from({ length: 8 }, () => tk(50, 5)),
];
const liqClean = liquidityStats(cleanTickers, { market_cap: { usd: 100000 }, total_volume: { usd: 690 } }, {});
assert.equal(liqClean.poolFallback, false);
const heavyClean = buildFlags({ md: {}, stats: { available: false }, liq: liqClean, holders: null, coin: {} })
  .find((f) => f.code === 'SPREAD_FILTER_HEAVY');
assert.ok(heavyClean, 'SPREAD_FILTER_HEAVY fires without fallback');
assert.match(heavyClean.evidence, /were dropped by the >2% spread filter/,
  'non-fallback evidence states the tickers were dropped');
// Round-4 P2-2: a pool fallback and stale tickers must leave a signal in
// the flag list itself, not only in body prose.
assert.ok(fbFlags.some((f) => f.code === 'POOL_FALLBACK' && f.severity === 'info'),
  'a pool fallback raises an info flag');
const staleTickers = [tk(100, 0.1), tk(90, 0.2), tk(80, 0.3), tk(500, 0.4, { is_stale: true })];
const liqStale = liquidityStats(staleTickers, { market_cap: { usd: 100000 }, total_volume: { usd: 770 } }, {});
assert.equal(liqStale.staleTickers, 1);
const staleFlags = buildFlags({ md: {}, stats: { available: false }, liq: liqStale, holders: null, coin: {} });
assert.ok(staleFlags.some((f) => f.code === 'STALE_TICKERS' && f.severity === 'info'),
  'stale tickers raise an info flag');

/* ---------- D. coverage / score ordering (round-3 P1-3) ---------------- */
const fullMd = { market_cap: { usd: 100 }, current_price: { usd: 1 } };
const covEvm = dataCoverage({
  stats: { available: true }, md: fullMd, liq: { available: true },
  holders: { unavailable: true, reason: 'no Solana mint' }, peers: { rows: [] }, hasSolanaMint: false,
});
assert.equal(covEvm.covered, 4);
const evmScore = screeningScore([{ severity: 'info', code: 'NO_FLAGS', title: '', evidence: '' }], covEvm);
assert.equal(evmScore.score, 80, 'unverified-holder tokens cap at 80');
const covSol = dataCoverage({
  stats: { available: true }, md: fullMd, liq: { available: true },
  holders: { top10Share: 0.9 }, peers: { rows: [] }, hasSolanaMint: true,
});
// Round-4 P1-4: the Solana side of this comparison must come out of
// buildFlags itself — the old version hand-wrote the flags array into
// screeningScore, so a buildFlags regression on a 0.9 top-10 share would
// have kept the suite green while the product mis-scored.
const solFlags = buildFlags({
  md: {}, stats: { available: false }, liq: { available: false },
  holders: { top10Share: 0.9, top1Share: 0.5 }, coin: {},
});
assert.ok(solFlags.some((f) => f.code === 'HOLDER_CONCENTRATION' && f.severity === 'high'),
  'buildFlags itself flags a 90% top-10 share as high');
const solScore = screeningScore(solFlags, covSol);
assert.equal(solScore.score, 82, 'measured high concentration scores 100 − 18 = 82');
assert.ok(evmScore.score < solScore.score,
  'an unmeasured token must not outscore a measured high-concentration token');
// Derivative groups (round-4 P1-1): EVERY missing group is recorded, and
// partial presence no longer silences the rest.
const allMissingMd = { fully_diluted_valuation: { usd: null }, circulating_supply: null, total_supply: null, ath_change_percentage: { usd: null } };
assert.equal(derivativeGaps(allMissingMd).length, 3, 'all three derivative groups missing → three gap lines');
assert.deepEqual(missingDerivativeGroups(allMissingMd), ['fdv', 'supply', 'athChange']);
const onePresentMd = { fully_diluted_valuation: { usd: null }, circulating_supply: null, total_supply: null, ath_change_percentage: { usd: -5 } };
assert.equal(derivativeGaps(onePresentMd).length, 2, 'two groups missing → two gap lines');
assert.deepEqual(missingDerivativeGroups(onePresentMd), ['fdv', 'supply']);
assert.equal(
  derivativeGaps({ fully_diluted_valuation: { usd: 10 }, circulating_supply: 5, total_supply: 10, ath_change_percentage: { usd: -5 } }).length,
  0, 'all derivative groups present → no gaps'
);

/* ---------- D2. degenerate token cannot score 100 (round-4 P1-1) ------ */
// The reviewer's construction: $500 market cap, every derivative field
// null, three tickers quoting no spread at all, ten days of perfectly
// flat prices, holders measured and benign. Before the fix this printed
// 100/100 · coverage 5/5 · NO_FLAGS.
const degMd = {
  market_cap: { usd: 500 }, current_price: { usd: 0.001 },
  fully_diluted_valuation: { usd: null }, circulating_supply: null, total_supply: null,
  ath_change_percentage: { usd: null }, ath: { usd: null }, total_volume: { usd: 600 },
};
const degStats = priceStats(mkChart(Array.from({ length: 20 }, (_, i) => [T0 + Math.floor(i / 2) * D + (i % 2) * H, 0.001])));
assert.equal(degStats.available, true, 'a flat 10-day series is measurable');
const degTk = (vol) => ({
  converted_volume: { usd: vol }, bid_ask_spread_percentage: null,
  market: { name: 'Ex' }, base: 'AAA', target: 'USDT', trust_score: null,
});
const degLiq = liquidityStats([degTk(300), degTk(200), degTk(100)], degMd, {});
const degHolders = { top1Share: 0.05, top5Share: 0.08, top10Share: 0.1, top20Share: 0.15 };
const degFlags = buildFlags({ md: degMd, stats: degStats, liq: degLiq, holders: degHolders, coin: {} });
const degCov = dataCoverage({
  stats: degStats, md: degMd, liq: degLiq, holders: degHolders,
  peers: { rows: [] }, hasSolanaMint: true, derivativeMissing: missingDerivativeGroups(degMd).length,
});
const degScore = screeningScore(degFlags, degCov);
assert.equal(degCov.derivativeMissing, 3);
assert.equal(degScore.score, 85, 'a token whose derivative checks could not run caps at 85, never 100');
assert.ok(degScore.capped && degScore.capReasons.some((r) => /derivative/i.test(r)),
  'the cap reason names the derivative gap');

/* ---------- D2b. zero-valued derivative fields are missing (round-5 seal) */
// The final review's one optional seal: CoinGecko sometimes reports 0
// rather than null for an unverified FDV / supply. The old `== null`
// predicates let those zeros slip past missingDerivativeGroups, so the
// 85 cap never engaged. Now `!(x > 0)` treats 0 as missing too.
const zeroMd = {
  market_cap: { usd: 500 }, current_price: { usd: 0.001 },
  fully_diluted_valuation: { usd: 0 }, circulating_supply: 0, total_supply: 0,
  ath_change_percentage: { usd: -5 },
};
assert.deepEqual(missingDerivativeGroups(zeroMd), ['fdv', 'supply'],
  'fdv = 0 and supplies = 0 (not null) count as missing derivative groups');
assert.equal(derivativeGaps(zeroMd).length, 2, 'zero-valued fdv/supply produce their gap lines');
assert.deepEqual(
  missingDerivativeGroups({ fully_diluted_valuation: { usd: 0 }, circulating_supply: 100, total_supply: 200, ath_change_percentage: { usd: -5 } }),
  ['fdv'], 'only the fdv group is missing when supplies are positive'
);
assert.deepEqual(
  missingDerivativeGroups({ fully_diluted_valuation: { usd: 10 }, circulating_supply: 0, total_supply: 200, ath_change_percentage: { usd: -5 } }),
  [], 'a positive total supply rescues the supply group even when circulating is 0'
);
const zeroCov = dataCoverage({
  stats: degStats, md: zeroMd, liq: degLiq, holders: degHolders,
  peers: { rows: [] }, hasSolanaMint: true, derivativeMissing: missingDerivativeGroups(zeroMd).length,
});
const zeroScore = screeningScore([], zeroCov);
assert.equal(zeroCov.derivativeMissing, 2);
assert.equal(zeroScore.score, 85, 'zero-valued derivative fields trigger the same 85 cap as null ones');
assert.ok(zeroScore.capped && zeroScore.capReasons.some((r) => /derivative/i.test(r)),
  'the cap reason names the derivative gap for zero-valued fields');

/* ---------- D3. peers tie-break at saturation (round-4 P1-3) ---------- */
// The reviewer's counterexample: a $500M token belonging to two saturated
// (250-member) categories — a functional one whose window sits at its own
// size (dist 0.05, pageSum $40B) and a tiny tag bucket (dist 1.22,
// pageSum $1.5B). pageSum-first picked the tag bucket; dist must win.
const catFunctional = { catName: 'Perpetuals', memberCount: 250, pageSum: 40e9, dist: 0.05 };
const catTag = { catName: 'Niche Tag', memberCount: 250, pageSum: 1.5e9, dist: 1.22 };
assert.ok(comparePeerCandidates(catFunctional, catTag) < 0 && comparePeerCandidates(catTag, catFunctional) > 0,
  'saturated tie: the size-close functional category beats the tiny-aggregate tag category');
const catNarrow = { catName: 'Dex Aggregator', memberCount: 35, pageSum: 3e9, dist: 0.4 };
assert.ok(comparePeerCandidates(catNarrow, catFunctional) < 0, 'fewer members still wins outright');
const satNear1 = { catName: 'X', memberCount: 250, pageSum: 1.0e9, dist: 0.30 };
const satNear2 = { catName: 'Y', memberCount: 250, pageSum: 2.0e9, dist: 0.31 };
assert.ok(comparePeerCandidates(satNear1, satNear2) < 0,
  'saturated tie with near-equal dist: pageSum separates');

/* ---------- E. memo rendering fixtures (round-3 P1-4 / P1-5) ---------- */
const baseReport = {
  generatedAt: '2026-12-04T00:00:00.000Z', query: 'fixture', resolvedVia: 'search', alternatives: [],
  token: { id: 'fixture', name: 'Fixture', symbol: 'FIX', marketCapRank: null, categories: ['Meme'], platforms: {}, genesisDate: null },
  market: {
    priceUsd: 1, marketCapUsd: 100000, fdvUsd: 100000, volume24hUsd: 630, athUsd: 2,
    athChangePct: -50, athDate: '2025-01-01', circulatingSupply: 100, totalSupply: 100,
    maxSupply: 100, change24hPct: 0, change7dPct: 0, change30dPct: 0,
  },
  priceStats: { available: false },
  liquidity: liqFb,
  holders: { unavailable: true, reason: 'fixture' },
  peers: null,
  flags: fbFlags,
  screeningScore: 50,
  scoreDetail: { capped: false, cap: 100, capReasons: [], complete: false },
  coverage: covEvm,
  sources: [], gaps: [], anchor: null, reportHash: 'sha256:fixture',
};
const mdFb = toMarkdown(baseReport);
assert.match(mdFb, /would have been excluded/, 'fallback filter outcome is disclosed in the memo');
assert.match(mdFb, /63\.5% of ticker volume/, 'spread-excluded volume share is disclosed');
assert.match(mdFb, /4\.8% of ticker volume/, 'flagged volume share is disclosed');
const mdClean = toMarkdown({ ...baseReport, liquidity: liqClean, flags: buildFlags({ md: {}, stats: { available: false }, liq: liqClean, holders: null, coin: {} }) });
assert.match(mdClean, /Excluded from the headline pool: 8 ticker\(s\)/, 'non-fallback exclusions are disclosed');
assert.match(mdClean, /Median spread across all top venues \(before filtering\)/,
  'both spread medians are shown when they differ');
const mdForged = toMarkdown({ ...baseReport, anchor: { anchored: true } });
assert.ok(!mdForged.includes('undefined'), 'a signature-less anchor claim renders no "undefined"');
assert.match(mdForged, /NOT anchored/, 'a signature-less anchor claim is called out as not anchored');
const htmlForged = toHtml({ ...baseReport, anchor: { anchored: true } });
assert.match(htmlForged, /NOT anchored/, 'the HTML rendering calls out the forged anchor claim too');
assert.ok(!htmlForged.includes('href="undefined"'), 'the HTML rendering contains no undefined link target');

/* ---------- F. --verify CLI branches against a stub RPC --------------- */
let stubMode = 'good'; // 'good' | 'err' | 'wrongmemo' | 'notfound'
let stubReport = null;
const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
const stub = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    let result = null;
    try {
      const j = JSON.parse(body);
      if (j.method === 'getTransaction' && stubReport) {
        // Round-4 P1-4: the stub checks WHICH transaction was asked for,
        // like a real node — a request for any other signature (or the
        // 'notfound' mode) gets result:null, so the CLI passing a wrong
        // signature would fail the "good" cases below instead of passing
        // against a stub that answers everything.
        if (j.params?.[0] === stubReport.anchor?.signature && stubMode !== 'notfound') {
          const memoText = stubMode === 'wrongmemo'
            ? 'longtail-dd sha256:0000000000000000000000000000000000000000000000000000000000000000 forged'
            : `longtail-dd ${stubReport.reportHash} ${stubReport.token.id}`;
          result = {
            slot: 123456,
            blockTime: 1764800000,
            meta: { err: stubMode === 'err' ? { InstructionError: [0, { Custom: 1 }] } : null },
            transaction: {
              message: {
                accountKeys: ['Payer111111111111111111111111111111111111', MEMO_PROGRAM],
                instructions: [{ programIdIndex: 1, accounts: [], data: b58encode(Buffer.from(memoText, 'utf8')) }],
              },
            },
          };
        }
      }
    } catch { /* leave result null */ }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
  });
});
await new Promise((r) => stub.listen(0, '127.0.0.1', r));
const stubUrl = `http://127.0.0.1:${stub.address().port}`;

// Every temp dir this suite creates is registered and removed in the
// finally block at the end of the section (round-4 P1-4: a run used to
// leave ~10 longtail-fix-* directories behind in tmpdir).
const tmpDirs = [];
const mkTmp = (prefix) => { const d = mkdtempSync(join(tmpdir(), prefix)); tmpDirs.push(d); return d; };

try {
const emptyHome = mkTmp('longtail-fix-home-');
const cleanCwd = mkTmp('longtail-fix-cwd-');
// Async spawn on purpose: the stub RPC lives in this same process, so a
// blocking spawnSync would freeze the event loop and the stub could never
// answer the child's RPC call.
const runVerify = (reportJsonPath, extraEnv = {}) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [join(root, 'cli.mjs'), '--verify', reportJsonPath], {
    cwd: cleanCwd, // no .env here; HOME/USERPROFILE point at an empty dir
    env: { PATH: process.env.PATH, HOME: emptyHome, USERPROFILE: emptyHome, SOLANA_DEVNET_RPC: stubUrl, ...extraEnv },
  });
  let stdout = '', stderr = '';
  const timer = setTimeout(() => child.kill('SIGKILL'), 60000);
  child.stdout.on('data', (d) => (stdout += d));
  child.stderr.on('data', (d) => (stderr += d));
  child.on('error', reject);
  child.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr }); });
});
const stageSample = (name) => {
  const dir = mkTmp('longtail-fix-sample-');
  const base = name.replace(/-report\.json$/, '');
  for (const suffix of ['-report.json', '-memo.md', '-memo.html']) {
    copyFileSync(join(root, 'reports', base + suffix), join(dir, base + suffix));
  }
  return { dir, path: join(dir, name), base };
};

// All four samples verify end-to-end (hash + memo files + stubbed chain)
// in the isolated, keyless environment.
const sampleNames = readdirSync(join(root, 'reports')).filter((f) => f.endsWith('-report.json')).sort();
assert.equal(sampleNames.length, 4, 'four sample reports are present');
for (const name of sampleNames) {
  stubMode = 'good';
  stubReport = JSON.parse(readFileSync(join(root, 'reports', name), 'utf8'));
  const { path } = stageSample(name);
  const r = await runVerify(path);
  assert.equal(r.status, 0, `offline keyless verify passes for ${name}:\n${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /hash match:\s+YES/);
  assert.match(r.stdout, /memo carries the report hash: YES/);
}

// Rejection branch 1: a memo file edited after generation.
{
  const name = sampleNames[0];
  stubMode = 'good';
  stubReport = JSON.parse(readFileSync(join(root, 'reports', name), 'utf8'));
  const { dir, path, base } = stageSample(name);
  const memoPath = join(dir, base + '-memo.md');
  writeFileSync(memoPath, readFileSync(memoPath, 'utf8') + '\ntampered\n');
  const r = await runVerify(path);
  assert.equal(r.status, 1, 'a tampered memo file must fail verification');
  assert.match(r.stdout, /DIFFERS/);
}
// Rejection branch 2: forged anchor claim (anchored:true, signature
// deleted, memo files re-rendered so ONLY the claim check can catch it).
{
  const name = sampleNames[0];
  const { dir, path, base } = stageSample(name);
  const rep = JSON.parse(readFileSync(path, 'utf8'));
  rep.anchor = { anchored: true };
  writeFileSync(path, JSON.stringify(rep, null, 2));
  writeFileSync(join(dir, base + '-memo.md'), toMarkdown(rep));
  writeFileSync(join(dir, base + '-memo.html'), toHtml(rep));
  stubMode = 'good';
  stubReport = rep;
  const r = await runVerify(path);
  assert.equal(r.status, 1, 'a signature-less anchored claim must fail verification');
  assert.match(r.stdout, /no signature — FAIL/);
}
// Rejection branch 3: the anchor transaction failed on-chain (meta.err).
{
  const name = sampleNames[0];
  stubMode = 'err';
  stubReport = JSON.parse(readFileSync(join(root, 'reports', name), 'utf8'));
  const { path } = stageSample(name);
  const r = await runVerify(path);
  assert.equal(r.status, 1, 'a failed anchor transaction must fail verification');
  assert.match(r.stdout, /on-chain check failed/);
}
// Rejection branch 4: the on-chain memo carries a different hash.
{
  const name = sampleNames[0];
  stubMode = 'wrongmemo';
  stubReport = JSON.parse(readFileSync(join(root, 'reports', name), 'utf8'));
  const { path } = stageSample(name);
  const r = await runVerify(path);
  assert.equal(r.status, 1, 'a memo/hash mismatch must fail verification');
  assert.match(r.stdout, /memo carries the report hash: NO/);
}
// Rejection branch 5: the anchor transaction is not found on-chain
// (the node answers result:null for the report's signature).
{
  const name = sampleNames[0];
  stubMode = 'notfound';
  stubReport = JSON.parse(readFileSync(join(root, 'reports', name), 'utf8'));
  const { path } = stageSample(name);
  const r = await runVerify(path);
  assert.equal(r.status, 1, 'a missing anchor transaction must fail verification');
  assert.match(r.stdout, /on-chain check failed/);
}
// Failover: the first configured devnet endpoint is dead, the second one
// answers — verification must rotate and still pass (round-4 P1-4).
{
  const name = sampleNames[0];
  stubMode = 'good';
  stubReport = JSON.parse(readFileSync(join(root, 'reports', name), 'utf8'));
  const { path } = stageSample(name);
  const r = await runVerify(path, { SOLANA_DEVNET_RPC: `http://127.0.0.1:1,${stubUrl}` });
  assert.equal(r.status, 0, `verify fails over to the second devnet endpoint:\n${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /memo carries the report hash: YES/);
}

console.log('fixture tests passed (offline: analyze + memo + verify branches, 4 samples)');
} finally {
  stub.close();
  for (const d of tmpDirs) {
    try { rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}
