// The due-diligence agent pipeline (deterministic — no LLM in the loop).
// Steps: resolve → profile → price history → liquidity → (Solana) holders →
// peers → heuristic flags → memo. Every datum carries its source; anything
// that cannot be fetched is recorded as an explicit gap, never filled in.

import { createHash } from 'node:crypto';
import { CoinGecko } from './coingecko.mjs';
import { holderConcentration, loadKeypair, anchorMemo } from './solana.mjs';
import { priceStats, liquidityStats, buildFlags, screeningScore, dataCoverage, derivativeGaps, missingDerivativeGroups, fmt } from './analyze.mjs';

/** Ordering for peer-category candidates. Primary key: member count —
 *  the narrowest classification is the token's most specific peer set.
 *  `dist` is the |log10| distance between the candidate window's median
 *  market cap and the subject's own; when the subject's market cap is
 *  unknown it degenerates to a large sentinel (1e9 − page rows) that must
 *  not be compared as if it were a distance.
 *  Saturated ties (both categories filled the 250-row page, so the count
 *  carries no further information) are broken by `dist` FIRST: the old
 *  pageSum-first order systematically preferred a tiny niche bucket over
 *  the subject's actual size class (round-4 counterexample: a $500M token
 *  in both Perpetuals — pageSum $40B, dist ≈ 0.05 — and a small tag
 *  category — pageSum $1.5B — was pushed into the tag category and hung
 *  as a baseline row next to coins 10–50× smaller). pageSum only
 *  separates saturated candidates whose distances are effectively equal
 *  (≤ 0.05 in log10, ≈12% median ratio), and remains the first key for
 *  non-saturated ties, where it has behaved well. */
export function comparePeerCandidates(a, b) {
  if (a.memberCount !== b.memberCount) return a.memberCount - b.memberCount;
  const aSentinel = a.dist >= 1e8, bSentinel = b.dist >= 1e8;
  if (aSentinel || bSentinel) return (a.pageSum - b.pageSum) || (a.dist - b.dist);
  if (a.memberCount >= 250 && b.memberCount >= 250) {
    const dd = a.dist - b.dist;
    if (Math.abs(dd) > 0.05) return dd;
    return (a.pageSum - b.pageSum) || dd;
  }
  return (a.pageSum - b.pageSum) || (a.dist - b.dist);
}

/** Canonical JSON: object keys sorted recursively, so the serialisation is
 *  independent of key insertion order — a report JSON that an external tool
 *  re-saved with reordered keys (or different formatting) still hashes to the
 *  same value. Arrays keep their order (order is data there).
 *  The serialisation mirrors JSON.stringify's treatment of non-JSON values
 *  exactly — object properties whose value is `undefined` / a function / a
 *  symbol are dropped, the same values inside arrays become `null`, and
 *  non-finite numbers become `null`. Round 3 showed why this matters:
 *  hashReport runs on the in-memory report (where a CoinGecko field can be
 *  `undefined`), while --verify re-hashes the JSON file on disk (where
 *  JSON.stringify has already dropped/null-ed those fields) — any semantic
 *  difference between the two serialisations makes a freshly generated
 *  report fail its own verification. */
export function canonicalStringify(value) {
  if (value !== null && typeof value === 'object' && typeof value.toJSON === 'function') {
    value = value.toJSON();
  }
  if (value === null || typeof value !== 'object') {
    // Primitives: JSON.stringify yields 'null' for NaN/±Infinity and
    // `undefined` (no string) for undefined/function/symbol — pass both
    // behaviours through; the composite branches below translate them.
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    // Array.from iterates every index, holes included: `.map` skips
    // sparse slots and used to emit "[1,,3]" where JSON.stringify emits
    // "[1,null,3]" (round-4 finding). A hole reads back as `undefined`,
    // which the branch below translates to 'null' — exact parity.
    return '[' + Array.from(value, (v) => {
      const s = canonicalStringify(v);
      return s === undefined ? 'null' : s;
    }).join(',') + ']';
  }
  const parts = [];
  for (const k of Object.keys(value).sort()) {
    const s = canonicalStringify(value[k]);
    if (s === undefined) continue; // JSON.stringify drops these properties
    parts.push(JSON.stringify(k) + ':' + s);
  }
  return '{' + parts.join(',') + '}';
}

/** Canonical hash of a report. The hash covers the immutable analysis payload
 *  only: `anchor` and `reportHash` are excluded, and — critically — nothing in
 *  the pipeline mutates `sources`/`gaps` after the hash is computed (anchor
 *  outcomes live exclusively in `report.anchor`), so anyone can recompute the
 *  hash from the saved report JSON and get the same value. See
 *  `node cli.mjs --verify <report.json>`. */
export function hashReport(report) {
  const { anchor, reportHash, ...core } = report;
  return 'sha256:' + createHash('sha256').update(canonicalStringify(core)).digest('hex');
}

export async function runDueDiligence(cfg, query, { anchor = false, log = console.log } = {}) {
  const cg = new CoinGecko(cfg);
  const sources = [];
  const gaps = [];
  const src = (name, detail) => sources.push({ name, detail, at: new Date().toISOString() });

  log(`[1/7] Resolving "${query}" on CoinGecko…`);
  const { coin, via, alternatives } = await cg.resolve(query);
  src('CoinGecko search / contract lookup', `resolved "${query}" → ${coin.id} via ${via}`);
  const md = coin.market_data || {};

  log(`[2/7] Profile & market data for ${coin.id}…`);
  src('CoinGecko /coins/{id}', 'market data, supply, platforms, categories');

  log('[3/7] Fetching 90-day price history…');
  let stats = { available: false, reason: 'not fetched' };
  try {
    const chart = await cg.marketChart(coin.id, 90);
    stats = priceStats(chart);
    src('CoinGecko /coins/{id}/market_chart?days=90', `${chart.prices?.length || 0} price points`);
    if (!stats.available) gaps.push(`Price history: ${stats.reason}`);
  } catch (e) { gaps.push(`Price history unavailable: ${e.message}`); }

  log('[4/7] Aggregating exchange tickers (liquidity)…');
  let liq = { available: false, reason: 'not fetched' };
  try {
    // Paginate until a short page arrives (safety cap: 5 pages = 500 tickers).
    // Hitting the cap is recorded as a gap rather than silently truncating.
    let tickers = [];
    let truncated = false;
    for (let page = 1; page <= 5; page++) {
      const t = await cg.tickers(coin.id, page);
      const batch = t.tickers || [];
      tickers = tickers.concat(batch);
      if (batch.length < 100) break;
      if (page === 5) truncated = true;
    }
    if (truncated) gaps.push('Liquidity: ticker list hit the 5-page safety cap (500 tickers); venues beyond that are not in the liquidity stats.');
    liq = liquidityStats(tickers, md, { symbol: (coin.symbol || '').toUpperCase(), mint: coin.platforms?.solana || null });
    src('CoinGecko /coins/{id}/tickers', `${tickers.length} tickers aggregated`);
    if (!liq.available) gaps.push(`Liquidity: ${liq.reason}`);
    if (liq.available && liq.poolFallback) {
      gaps.push('Liquidity: fewer than 3 tickers passed the anomaly/stale/spread filters, so headline liquidity stats use ALL tickers (trusted-pool filter fell back; treat volume figures as unfiltered).');
    }
  } catch (e) { gaps.push(`Liquidity unavailable: ${e.message}`); }

  log('[5/7] Holder concentration…');
  let holders = null;
  const solMint = coin.platforms?.solana;
  if (solMint) {
    holders = await holderConcentration(cfg.mainnetRpcs, solMint);
    if (holders.unavailable) gaps.push(`Holder concentration (Solana): ${holders.reason}`);
    else src('Solana mainnet RPC', holders.source);
  } else {
    holders = { unavailable: true, reason: 'token has no Solana mint in CoinGecko platform data; CoinGecko does not publish holder distribution for other chains' };
    gaps.push(`Holder concentration: ${holders.reason}`);
    log('      no Solana mint — holder distribution not available from CoinGecko for this chain (recorded as a gap).');
  }

  log('[6/7] Peer comparison…');
  let peers = null;
  try {
    // Category selection, two tiers. Tier 1: specific functional categories —
    // what the token *does* (Dex Aggregator, Lending, Cat-Themed…). Tier 2:
    // generic buckets (ecosystems, indexes), probed only when tier 1 maps to
    // fewer than two usable categories. Portfolio / smart-contract-platform /
    // "made in" buckets are never probed. Within the probed set the winner is
    // the NARROWEST category (fewest member coins in the fetched page): the
    // narrowest classification is the token's most specific functional peer
    // set, and the displayed rows are then windowed around the subject by
    // size. Round 3 showed the two failure modes this replaces: a
    // first-6-by-list-order cap silently dropped Jupiter's "Dex Aggregator"
    // category (8th in its category list), and an ecosystem bucket won for
    // Arbitrum on page-median size alone, filling its peer table with
    // stablecoins and wrapped assets. Member counts saturate at the page
    // size for the big buckets (Meme / Solana Meme / Cat-Themed all exceed
    // 250); saturated ties are broken by how closely the displayed
    // window's median market cap matches the subject's own (dist), with
    // the page's aggregate market cap separating only near-equal
    // distances — see comparePeerCandidates (round 4 showed pageSum-first
    // pushed mid-size tokens into tiny tag buckets).
    const selfMcap = md.market_cap?.usd || null;
    const BROAD_CATEGORY = /portfolio|made in|smart contract platform/i;
    const GENERIC_CATEGORY = /ecosystem$|\bindex\b/i;
    const allCats = coin.categories || [];
    const tier1 = allCats.filter((c) => !BROAD_CATEGORY.test(c) && !GENERIC_CATEGORY.test(c));
    const tier2 = allCats.filter((c) => !BROAD_CATEGORY.test(c) && GENERIC_CATEGORY.test(c));
    const mapRow = (r) => ({
      id: r.id, symbol: (r.symbol || '').toUpperCase(), name: r.name,
      marketCap: r.market_cap, price: r.current_price,
      change7dPct: r.price_change_percentage_7d_in_currency ?? null,
      change30dPct: r.price_change_percentage_30d_in_currency ?? null,
      volumeToMcapPct: r.market_cap && r.total_volume != null ? +((r.total_volume / r.market_cap) * 100).toFixed(2) : null,
      isSelf: r.id === coin.id,
    });
    const windowOf = (allRows) => {
      const selfIdx = allRows.findIndex((r) => r.isSelf);
      if (selfIdx >= 0) {
        // Window around the token itself, so it is compared with its actual
        // size neighbours instead of the category's top 10 by default.
        const lo = Math.max(0, Math.min(selfIdx - 4, allRows.length - 10));
        return allRows.slice(lo, lo + 10);
      }
      const rows = allRows.slice(0, 9);
      // The token is outside the fetched category page: append it as an
      // explicit baseline row built from its own market data, so the table
      // never silently omits the subject of the memo.
      rows.push({
        id: coin.id, symbol: (coin.symbol || '').toUpperCase(), name: coin.name,
        marketCap: md.market_cap?.usd ?? null, price: md.current_price?.usd ?? null,
        change7dPct: md.price_change_percentage_7d ?? null,
        change30dPct: md.price_change_percentage_30d ?? null,
        volumeToMcapPct: md.market_cap?.usd && md.total_volume?.usd != null ? +((md.total_volume.usd / md.market_cap.usd) * 100).toFixed(2) : null,
        isSelf: true, baseline: true,
      });
      return rows;
    };
    const candidates = [];
    const probe = async (names, limit) => {
      let probed = 0;
      for (const catName of names) {
        if (probed >= limit) break;
        const cid = await cg.categoryId(catName);
        if (!cid) continue;
        probed++;
        // A wide page (250) so the member count is exact for the narrow
        // categories where it decides the winner; call count, not page
        // size, is what the API rate limit meters.
        const rows = await cg.categoryMarkets(cid, 250);
        if (!rows?.length) continue;
        const allRows = rows.map(mapRow);
        const win = windowOf(allRows);
        const wmc = win.filter((r) => !r.baseline).map((r) => r.marketCap).filter(Boolean).sort((a, b) => a - b);
        const winMedian = wmc[Math.floor(wmc.length / 2)] || 0;
        const dist = selfMcap && winMedian ? Math.abs(Math.log10(winMedian / selfMcap)) : 1e9 - rows.length;
        const pageSum = allRows.reduce((s, r) => s + (r.marketCap || 0), 0);
        candidates.push({ catName, cid, rows: win, memberCount: rows.length, pageSum, dist });
      }
    };
    await probe(tier1, 6);
    if (candidates.length < 2) await probe(tier2, 3);
    candidates.sort(comparePeerCandidates);
    const best = candidates[0];
    if (best) {
      peers = { category: best.catName, categoryId: best.cid, rows: best.rows };
      src('CoinGecko /coins/markets?category=' + best.cid, `peer set for category "${best.catName}" (narrowest of ${candidates.length} candidate categories, ${best.memberCount} coins in the fetched page)`);
    }
    if (!peers) gaps.push('Peer comparison: none of the token\'s CoinGecko categories maps to a markets category id.');
  } catch (e) { gaps.push(`Peer comparison unavailable: ${e.message}`); }

  log('[7/7] Screening flags & scoring…');
  const flags = buildFlags({ md, stats, liq, holders, coin });
  const coverage = dataCoverage({ stats, md, liq, holders, peers, hasSolanaMint: !!solMint, derivativeMissing: missingDerivativeGroups(md).length });
  const scoreInfo = screeningScore(flags, coverage);
  if (!coverage.items.marketData) {
    // Missing market data gets an explicit gap whatever shape it takes —
    // CoinGecko reporting 0 (circulating supply not verified) or the fields
    // being absent/null entirely. Round 3: the old check only fired on
    // `=== 0`, so a null market cap silently capped the score at 60 with no
    // explanation anywhere in the memo.
    const zero = md.market_cap?.usd === 0 || md.current_price?.usd === 0;
    gaps.push(`Market data: CoinGecko ${zero ? 'reports market cap and/or price as 0 (circulating supply not verified by CoinGecko)' : 'returned no usable market cap / price for this token'}; market-cap-dependent checks were skipped and the screen is marked incomplete.`);
  }
  for (const g of derivativeGaps(md)) gaps.push(g);

  const report = {
    generatedAt: new Date().toISOString(),
    query,
    resolvedVia: via,
    alternatives: alternatives || [],
    token: {
      id: coin.id,
      name: coin.name,
      symbol: (coin.symbol || '').toUpperCase(),
      marketCapRank: coin.market_cap_rank ?? null,
      image: coin.image?.small || null,
      genesisDate: coin.genesis_date || null,
      categories: coin.categories || [],
      platforms: coin.platforms || {},
      homepage: coin.links?.homepage?.[0] || null,
    },
    market: {
      priceUsd: md.current_price?.usd ?? null,
      marketCapUsd: md.market_cap?.usd ?? null,
      fdvUsd: md.fully_diluted_valuation?.usd ?? null,
      volume24hUsd: md.total_volume?.usd ?? null,
      athUsd: md.ath?.usd ?? null,
      athChangePct: md.ath_change_percentage?.usd ?? null,
      athDate: md.ath_date?.usd ?? null,
      circulatingSupply: md.circulating_supply ?? null,
      totalSupply: md.total_supply ?? null,
      maxSupply: md.max_supply ?? null,
      change24hPct: md.price_change_percentage_24h ?? null,
      change7dPct: md.price_change_percentage_7d ?? null,
      change30dPct: md.price_change_percentage_30d ?? null,
    },
    priceStats: stats,
    liquidity: liq,
    holders,
    peers,
    flags,
    screeningScore: scoreInfo.score,
    scoreDetail: scoreInfo,
    coverage,
    sources,
    gaps,
    anchor: null,
  };

  // Hash the immutable analysis payload. From here on, NOTHING mutates
  // `sources` or `gaps`: the anchoring outcome is recorded only in
  // `report.anchor`, which the hash excludes — so the saved JSON always
  // re-hashes to `reportHash` (see hashReport / `cli.mjs --verify`).
  report.reportHash = hashReport(report);

  if (anchor) {
    log('Anchoring report hash on Solana devnet…');
    const kp = loadKeypair(cfg.solanaKeypairPath);
    if (!kp) {
      report.anchor = { anchored: false, reason: `no devnet keypair at ${cfg.solanaKeypairPath} (run tools/gen-devnet-keypair.mjs)` };
    } else {
      try {
        const memoText = `longtail-dd ${report.reportHash} ${coin.id}`;
        report.anchor = await anchorMemo(cfg.devnetRpcs, kp, memoText, { log });
      } catch (e) {
        // Anchoring must never sink the memo itself.
        report.anchor = { anchored: false, reason: `anchor attempt failed: ${e.message}` };
      }
    }
  }
  log(`Done. Screening score ${scoreInfo.score}/100 (coverage ${coverage.covered}/${coverage.total}${scoreInfo.complete ? '' : ', incomplete'}), ${flags.length} flag(s), hash ${report.reportHash.slice(0, 23)}…`);
  return report;
}

export { fmt };
