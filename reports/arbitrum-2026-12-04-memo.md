# Due-Diligence Memo — Arbitrum (ARB)

*Generated 2026-12-04T07:20:22.045Z · Query: `Arbitrum` · Resolved via search · CoinGecko id `arbitrum` · Market-cap rank #73*

*Note: the query also matched other tokens (aarna-atv111-arbitrum, makerdao-arbitrum-nova-dai-bridge-arbitrum-nova, runblox-arbitrum). This memo covers `arbitrum` — the best-ranked match. Check the id if you meant a different token.*

**Screening score: 80/100** · Data coverage: 4/5 core datasets · **incomplete screen** (heuristic screen over the flags below — not investment advice)

## Snapshot

| Metric | Value |
|---|---|
| Price | $0.1185 |
| Market cap | $829.07M |
| Fully diluted valuation | $1.18B |
| 24h volume (CoinGecko global) | $155.60M |
| Change 24h / 7d / 30d | +3.0% / +0.4% / -26.0% |
| ATH | $2.39 (-95.0% vs ATH, 2024-01-12) |
| Supply (circ / total / max) | 7.00B / 10.00B / 10.00B |
| Categories | Smart Contract Platform, Arbitrum Ecosystem, Ethereum Ecosystem, Arbitrum Nova Ecosystem, Layer 2 (L2), eGirl Capital Portfolio |
| Contract(s) | arbitrum-one: `0x912ce59144191c1204e64559fe8253a0e49e6548` ; arbitrum-nova: `0xf823c3cd3cebe0a1fa952ba88dc9eef8e0bf46ad` ; ethereum: `0xb50721bcf8d664c30412cfbc6cf7a15145234ad1` |

## Price history (90 days, CoinGecko market_chart)

- Returns (UTC daily closes, measured by timestamp): 7d +4.5% · 30d -25.4% · 90d window -33.9%
- Annualised volatility: 104.7% · Max drawdown in window: -52.7%
- Average daily volume over window: $206.11M
- Basis note: these returns are computed from daily closes; the Snapshot's 7d/30d changes are CoinGecko's rolling 24h-window percentages from /coins/{id}. Small differences between the two are expected — they are different measurements, not an error.

## Liquidity (CoinGecko tickers)

- Markets tracked: 198 · Trusted-pool 24h volume: $165.63M · Pool volume / market cap: 19.98% · Top-venue share: 15.8% · Top-3 share: 30.6% · Median top-venue spread: 0.168%
- All shares and ratios in this section use the trusted-pool ticker volume ($165.63M) as the denominator. CoinGecko's global 24h volume for this token is $155.60M (Snapshot) and is not mixed into these ratios.
- Excluded from the headline pool: 30 ticker(s) — 28 flagged by CoinGecko as anomalous/stale (is_anomaly/is_stale, 3.9% of ticker volume) and 2 dropped by this tool's own >2% bid/ask spread filter (10.2% of ticker volume; a classic wash-volume pattern). The two counts are different filters and are reported separately.

| Venue | Pair | Volume 24h | Share of pool | Spread |
|---|---|---|---|---|
| FameEX | ARB/USDT | $26.21M | 15.8% | 0.085% |
| Binance | ARB/USDT | $12.46M | 7.5% | 0.168% |
| Bitazza | ARB/THB | $12.08M | 7.3% | 0.483% |
| BloFin | ARB/USDT | $7.91M | 4.8% | 0.421% |
| Uniswap V3 (Arbitrum One) | 0X912CE591…6548/0X82AF4944…BAB1 | $7.85M | 4.7% | 0.603% |

## Holder concentration

Not available — token has no Solana mint in CoinGecko platform data; CoinGecko does not publish holder distribution for other chains.

## Peers — category "Rollup" (CoinGecko markets)

Peer changes are CoinGecko rolling 24h-window percentages (markets endpoint) — the same window definition as the Snapshot, a different basis from the daily-close returns in Price history. The two endpoints refresh on different cache cycles, so the subject token's row here can differ slightly from its Snapshot figures.

| Token | Market cap | Price | 7d | 30d | Vol/MCap |
|---|---|---|---|---|---|
| **ARB** | $829.07M | $0.1185 | +0.2% | -25.6% | 18.77% |
| STRK | $247.35M | $0.0313 | -0.8% | -26.4% | 188.08% |
| OP | $166.11M | $0.0725 | +0.9% | -34.6% | 40.53% |
| IMX | $78.23M | $0.0865 | -8.2% | -27.3% | 9.56% |
| CKB | $43.95M | $0.000879 | +4.2% | -23.0% | 112.89% |
| ALT | $32.51M | $0.00414 | -7.7% | -27.0% | 26.05% |
| HEZ | $32.21M | $2.91 | -2.8% | -10.6% | 0.42% |
| OPEN | $25.59M | $0.0737 | -8.4% | -14.6% | 26.90% |
| PHA | $23.70M | $0.0272 | -9.3% | -27.3% | 56.16% |
| CTSI | $18.05M | $0.0188 | -9.1% | -28.9% | 9.13% |

## Screening flags (heuristics, evidence attached)

- 🟠 **Trading far below all-time high** — -95.0% vs ATH of $2.39 (2024-01-12).
- 🟠 **CoinGecko flags anomalous tickers** — 28 ticker(s) marked is_anomaly by CoinGecko (possible wash/inflated volume).
- 🔵 **CoinGecko flags stale tickers** — 2 ticker(s) marked is_stale by CoinGecko were excluded from the trusted pool — stale quotes are not live liquidity.

## Data gaps (stated, not filled)

- Holder concentration: token has no Solana mint in CoinGecko platform data; CoinGecko does not publish holder distribution for other chains

## Provenance

- Report hash: `sha256:39c9ff78027c2e16a10b83a1e3dbf449c4df7584a2a0e267396d27ac2b40f5ea` — covers the analysis payload above (anchor data excluded). Verify it from the saved JSON: `node cli.mjs --verify <report.json>` recomputes the hash and, when an anchor exists, checks the on-chain memo matches.
- Anchored on Solana devnet (finalized): [4h5tVkVZ8jvUvZSkj4yBt6vJY7z7gjbEoWXtuQWb8gwEfVxsxmfxNBuauHJjmhNSnaGTy37N3FJBTXRAQATeqXXt](https://explorer.solana.com/tx/4h5tVkVZ8jvUvZSkj4yBt6vJY7z7gjbEoWXtuQWb8gwEfVxsxmfxNBuauHJjmhNSnaGTy37N3FJBTXRAQATeqXXt?cluster=devnet) — memo: `longtail-dd sha256:39c9ff78027c2e16a10b83a1e3dbf449c4df7584a2a0e267396d27ac2b40f5ea arbitrum`
- Sources:
  - CoinGecko search / contract lookup — resolved "Arbitrum" → arbitrum via search (2026-12-04T07:20:19.123Z)
  - CoinGecko /coins/{id} — market data, supply, platforms, categories (2026-12-04T07:20:19.123Z)
  - CoinGecko /coins/{id}/market_chart?days=90 — 2161 price points (2026-12-04T07:20:19.618Z)
  - CoinGecko /coins/{id}/tickers — 198 tickers aggregated (2026-12-04T07:20:20.221Z)
  - CoinGecko /coins/markets?category=rollup — peer set for category "Rollup" (narrowest of 3 candidate categories, 27 coins in the fetched page) (2026-12-04T07:20:22.044Z)

*Screening output for research only. Heuristic flags are computed from the cited data; this memo is not financial advice.*