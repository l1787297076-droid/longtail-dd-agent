// Renderers: report object → Markdown memo and standalone HTML memo.

import { fmt, fmtPrice } from './analyze.mjs';

const usd = (n) => (typeof n !== 'number' || !Number.isFinite(n) ? 'n/a' : '$' + fmt(n));
const usdPrice = (n) => (typeof n !== 'number' || !Number.isFinite(n) ? 'n/a' : '$' + fmtPrice(n));
// Table-cell safety: token names/symbols are third-party data — a '|' or a
// newline inside one would silently corrupt the Markdown table structure.
const cell = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
// Percent values that are already in percent units; renders 'n/a' (never
// 'null%' / 'n/a%') when the value is missing.
const pctS = (x, d = 1) => (x === null || x === undefined || !Number.isFinite(x) ? 'n/a' : `${x > 0 ? '+' : ''}${x.toFixed(d)}%`);
const pctPlain = (x, d = 1) => (x === null || x === undefined || !Number.isFinite(x) ? 'n/a' : `${x.toFixed(d)}%`);
const shareS = (x) => (x === null || x === undefined || !Number.isFinite(x) ? 'n/a' : `${(x * 100).toFixed(1)}%`);
const sevIcon = { high: '🔴', warn: '🟠', info: '🔵' };

export function toMarkdown(r) {
  const t = r.token, m = r.market;
  const L = [];
  L.push(`# Due-Diligence Memo — ${cell(t.name)} (${cell(t.symbol)})`);
  L.push('');
  L.push(`*Generated ${r.generatedAt} · Query: \`${r.query}\` · Resolved via ${r.resolvedVia} · CoinGecko id \`${t.id}\`${t.marketCapRank ? ` · Market-cap rank #${t.marketCapRank}` : ''}*`);
  if (r.alternatives?.length) {
    L.push('');
    L.push(`*Note: the query also matched other tokens (${r.alternatives.join(', ')}). This memo covers \`${t.id}\` — the best-ranked match. Check the id if you meant a different token.*`);
  }
  L.push('');
  const cov = r.coverage;
  const covTxt = cov ? ` · Data coverage: ${cov.covered}/${cov.total} core datasets` : '';
  const capTxt = r.scoreDetail?.capped ? ` · score capped at ${r.scoreDetail.cap} (${r.scoreDetail.capReasons.join('; ')})` : '';
  const incTxt = r.scoreDetail && !r.scoreDetail.complete ? ' · **incomplete screen**' : '';
  L.push(`**Screening score: ${r.screeningScore}/100**${covTxt}${incTxt}${capTxt} (heuristic screen over the flags below — not investment advice)`);
  L.push('');
  L.push('## Snapshot');
  L.push('');
  L.push(`| Metric | Value |`);
  L.push(`|---|---|`);
  L.push(`| Price | ${usdPrice(m.priceUsd)} |`);
  L.push(`| Market cap | ${usd(m.marketCapUsd)} |`);
  L.push(`| Fully diluted valuation | ${usd(m.fdvUsd)} |`);
  L.push(`| 24h volume (CoinGecko global) | ${usd(m.volume24hUsd)} |`);
  L.push(`| Change 24h / 7d / 30d | ${pctS(m.change24hPct)} / ${pctS(m.change7dPct)} / ${pctS(m.change30dPct)} |`);
  L.push(`| ATH | ${usdPrice(m.athUsd)} (${pctS(m.athChangePct)} vs ATH${m.athDate ? `, ${String(m.athDate).slice(0, 10)}` : ''}) |`);
  L.push(`| Supply (circ / total / max) | ${fmt(m.circulatingSupply)} / ${fmt(m.totalSupply)} / ${fmt(m.maxSupply)} |`);
  if (t.genesisDate) L.push(`| Genesis date | ${t.genesisDate} |`);
  L.push(`| Categories | ${cell(t.categories.slice(0, 6).join(', ')) || 'n/a'} |`);
  const plats = Object.entries(t.platforms || {}).filter(([, v]) => v);
  if (plats.length) L.push(`| Contract(s) | ${plats.map(([k, v]) => `${k}: \`${v}\``).join(' ; ')} |`);
  L.push('');
  if (r.priceStats?.available) {
    const s = r.priceStats;
    L.push('## Price history (90 days, CoinGecko market_chart)');
    L.push('');
    L.push(`- Returns (UTC daily closes, measured by timestamp): 7d ${pctS(s.return7dPct)} · 30d ${pctS(s.return30dPct)} · 90d window ${pctS(s.returnWindowPct)}`);
    L.push(`- Annualised volatility: ${pctPlain(s.annualizedVolatilityPct)} · Max drawdown in window: ${pctPlain(s.maxDrawdownPct)}`);
    L.push(`- Average daily volume over window: ${usd(s.avgDailyVolumeUsd)}`);
    L.push(`- Basis note: these returns are computed from daily closes; the Snapshot's 7d/30d changes are CoinGecko's rolling 24h-window percentages from /coins/{id}. Small differences between the two are expected — they are different measurements, not an error.`);
    L.push('');
  }
  if (r.liquidity?.available) {
    const q = r.liquidity;
    L.push('## Liquidity (CoinGecko tickers)');
    L.push('');
    const bothMedians = q.medianSpreadAllPct !== null && q.medianSpreadAllPct !== undefined && q.medianSpreadAllPct !== q.medianTopSpreadPct;
    L.push(`- Markets tracked: ${q.marketsCount} · ${q.poolFallback ? 'Pool' : 'Trusted-pool'} 24h volume: ${usd(q.poolVolume24hUsd)} · Pool volume / market cap: ${pctPlain(q.volumeToMcapPct, 2)} · Top-venue share: ${pctPlain(q.topVenueSharePct)} · Top-3 share: ${pctPlain(q.top3VenueSharePct)} · Median top-venue spread: ${pctPlain(q.medianTopSpreadPct, 3)}${bothMedians ? ` · Median spread across all top venues (before filtering): ${pctPlain(q.medianSpreadAllPct, 3)}` : ''}`);
    L.push(`- All shares and ratios in this section use the ${q.poolFallback ? 'unfiltered pool' : 'trusted-pool'} ticker volume (${usd(q.poolVolume24hUsd)}) as the denominator. CoinGecko's global 24h volume for this token is ${usd(q.globalVolume24hUsd)} (Snapshot) and is not mixed into these ratios.`);
    if (q.coingeckoFlaggedExcluded > 0 || q.spreadFilterExcluded > 0) {
      // Always disclose both filters' raw hits and their volume shares —
      // including under a fallback, where the old condition
      // (excludedFromHeadline > 0) hid them entirely, and including the
      // volume share, which is where the size of the filtered flow shows
      // (round 3: JUP's 5 spread-dropped tickers carried 28.7% of volume
      // and appeared nowhere in the memo).
      if (q.poolFallback) {
        L.push(`- Filter outcome: ${q.coingeckoFlaggedExcluded} ticker(s) flagged by CoinGecko as anomalous/stale (is_anomaly/is_stale, ${pctPlain(q.flaggedExcludedVolumeSharePct)} of ticker volume) and ${q.spreadFilterExcluded} ticker(s) over this tool's >2% bid/ask spread threshold (${pctPlain(q.spreadExcludedVolumeSharePct)} of ticker volume) would have been excluded from the headline pool, but the trusted pool fell back to all tickers, so they were kept (also recorded under Data gaps).`);
      } else {
        L.push(`- Excluded from the headline pool: ${q.excludedFromHeadline} ticker(s) — ${q.coingeckoFlaggedExcluded} flagged by CoinGecko as anomalous/stale (is_anomaly/is_stale, ${pctPlain(q.flaggedExcludedVolumeSharePct)} of ticker volume) and ${q.spreadFilterExcluded} dropped by this tool's own >2% bid/ask spread filter (${pctPlain(q.spreadExcludedVolumeSharePct)} of ticker volume; a classic wash-volume pattern). The two counts are different filters and are reported separately.`);
      }
    }
    if (q.poolFallback) L.push(`- ⚠️ Trusted-pool fallback: fewer than 3 tickers passed the filters, so the stats above use ALL tickers unfiltered (also recorded under Data gaps).`);
    L.push('');
    const showTrust = q.topVenues.some((v) => v.trustScore);
    if (showTrust) {
      L.push('| Venue | Pair | Volume 24h | Share of pool | Spread | Trust |');
      L.push('|---|---|---|---|---|---|');
      for (const v of q.topVenues) L.push(`| ${cell(v.exchange)} | ${cell(v.pair)} | ${usd(v.volumeUsd)} | ${pctPlain(v.sharePct)} | ${pctPlain(v.spreadPct, 3)} | ${v.trustScore || 'n/a'} |`);
    } else {
      // CoinGecko returned no trust_score for any top venue: an all-"n/a"
      // column carries no information, so the column is omitted entirely.
      L.push('| Venue | Pair | Volume 24h | Share of pool | Spread |');
      L.push('|---|---|---|---|---|');
      for (const v of q.topVenues) L.push(`| ${cell(v.exchange)} | ${cell(v.pair)} | ${usd(v.volumeUsd)} | ${pctPlain(v.sharePct)} | ${pctPlain(v.spreadPct, 3)} |`);
    }
    L.push('');
  }
  L.push('## Holder concentration');
  L.push('');
  if (r.holders && !r.holders.unavailable) {
    const h = r.holders;
    L.push(`Solana mint \`${h.mint}\` — largest accounts as share of total supply (${fmt(h.totalSupply)})${h.totalAccounts ? ` · ${h.totalAccounts.toLocaleString('en-US')} token accounts scanned in full` : ''}:`);
    L.push('');
    L.push(`- Top 1: ${shareS(h.top1Share)} · Top 5: ${shareS(h.top5Share)} · Top 10: ${shareS(h.top10Share)} · Top ${h.accountsSampled}: ${shareS(h.top20Share)}`);
    L.push(`- Note: ${h.note}`);
  } else {
    L.push(`Not available — ${r.holders?.reason || 'no data'}.`);
  }
  L.push('');
  if (r.peers) {
    L.push(`## Peers — category "${r.peers.category}" (CoinGecko markets)`);
    L.push('');
    L.push('Peer changes are CoinGecko rolling 24h-window percentages (markets endpoint) — the same window definition as the Snapshot, a different basis from the daily-close returns in Price history. The two endpoints refresh on different cache cycles, so the subject token\'s row here can differ slightly from its Snapshot figures.');
    L.push('');
    L.push('| Token | Market cap | Price | 7d | 30d | Vol/MCap |');
    L.push('|---|---|---|---|---|---|');
    for (const p of r.peers.rows) {
      L.push(`| ${p.isSelf ? '**' : ''}${cell(p.symbol)}${p.isSelf ? '**' : ''}${p.baseline ? ' (subject, baseline row)' : ''} | ${usd(p.marketCap)} | ${usdPrice(p.price)} | ${pctS(p.change7dPct)} | ${pctS(p.change30dPct)} | ${pctPlain(p.volumeToMcapPct, 2)} |`);
    }
    L.push('');
  }
  L.push('## Screening flags (heuristics, evidence attached)');
  L.push('');
  for (const f of r.flags) L.push(`- ${sevIcon[f.severity] || ''} **${f.title}** — ${f.evidence}`);
  L.push('');
  if (r.gaps.length) {
    L.push('## Data gaps (stated, not filled)');
    L.push('');
    for (const g of r.gaps) L.push(`- ${g}`);
    L.push('');
  }
  L.push('## Provenance');
  L.push('');
  L.push(`- Report hash: \`${r.reportHash}\` — covers the analysis payload above (anchor data excluded). Verify it from the saved JSON: \`node cli.mjs --verify <report.json>\` recomputes the hash and, when an anchor exists, checks the on-chain memo matches.`);
  if (r.anchor?.anchored && r.anchor.signature) {
    L.push(`- Anchored on Solana devnet (${r.anchor.status || 'confirmed'}): [${r.anchor.signature}](${r.anchor.explorer}) — memo: \`${r.anchor.memo}\``);
  } else if (r.anchor?.anchored) {
    // An anchored claim with no recorded signature is unverifiable — say so
    // instead of rendering a link to "undefined".
    L.push(`- ⚠️ Anchoring was claimed for this report but no transaction signature was recorded — treat this report as NOT anchored.`);
  } else if (r.anchor?.status === 'pending') {
    L.push(`- Solana anchoring PENDING: transaction sent but not confirmed within the polling window — signature [${r.anchor.signature}](${r.anchor.explorer}). Do not treat this report as anchored until the transaction confirms. Memo text: \`${r.anchor.memo}\``);
  } else if (r.anchor) {
    L.push(`- Solana anchoring not completed: ${r.anchor.reason}`);
  }
  L.push('- Sources:');
  for (const s of r.sources) L.push(`  - ${s.name} — ${s.detail} (${s.at})`);
  L.push('');
  L.push('*Screening output for research only. Heuristic flags are computed from the cited data; this memo is not financial advice.*');
  return L.join('\n');
}

export function toHtml(r) {
  const md = toMarkdown(r);
  // Minimal, safe Markdown→HTML for our own generated subset (headings,
  // tables, lists, bold, code, links). Input is our own memo text.
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const inline = (s) => {
    // Code spans are lifted out first and restored last: the emphasis/link
    // substitutions must never reach inside them (a '*' inside a code span
    // used to pair with one outside and corrupt the tag nesting).
    const spans = [];
    const lifted = esc(s).replace(/`([^`]+)`/g, (_, body) => {
      spans.push(body);
      return `\u0001${spans.length - 1}\u0002`;
    });
    return lifted
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/\u0001(\d+)\u0002/g, (_, i) => `<code>${spans[+i]}</code>`);
  };
  const lines = md.split('\n');
  let html = '', inTable = false, inList = false;
  const closeBlocks = () => {
    if (inTable) { html += '</tbody></table>'; inTable = false; }
    if (inList) { html += '</ul>'; inList = false; }
  };
  for (const line of lines) {
    if (line.startsWith('|')) {
      const cells = line.split('|').slice(1, -1).map((c) => c.trim());
      if (cells.every((c) => /^-+$/.test(c.replace(/[: ]/g, '')))) continue;
      if (!inTable) { closeBlocks(); html += '<table><tbody>'; inTable = true; }
      html += '<tr>' + cells.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>';
      continue;
    }
    if (inTable) closeBlocks();
    if (line.startsWith('# ')) { closeBlocks(); html += `<h1>${inline(line.slice(2))}</h1>`; }
    else if (line.startsWith('## ')) { closeBlocks(); html += `<h2>${inline(line.slice(3))}</h2>`; }
    else if (line.startsWith('- ') || line.startsWith('  - ')) {
      if (!inList) { html += '<ul>'; inList = true; }
      html += `<li>${inline(line.replace(/^\s*- /, ''))}</li>`;
    }
    else if (line.trim() === '') { closeBlocks(); }
    else { closeBlocks(); html += `<p>${inline(line)}</p>`; }
  }
  closeBlocks();
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Due-Diligence Memo — ${esc(r.token.name)} (${esc(r.token.symbol)})</title>
<style>
  body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#0b1220;color:#dbe4f0;margin:0;padding:32px 16px}
  main{max-width:860px;margin:0 auto;background:#101a2c;border:1px solid #1e2c47;border-radius:14px;padding:28px 34px}
  h1{font-size:26px;margin:4px 0 10px} h2{font-size:18px;margin:26px 0 8px;color:#7ee2c0;border-bottom:1px solid #1e2c47;padding-bottom:6px}
  p,li{line-height:1.65;font-size:15px} table{border-collapse:collapse;width:100%;margin:10px 0}
  td{border-bottom:1px solid #1e2c47;padding:7px 10px;font-size:14px} tr:first-child td{color:#8fa5c4}
  code{background:#0b1220;padding:1px 6px;border-radius:6px;font-size:12.5px;overflow-wrap:anywhere}
  a{color:#7ee2c0} strong{color:#fff}
</style></head><body><main>${html}</main></body></html>`;
}
