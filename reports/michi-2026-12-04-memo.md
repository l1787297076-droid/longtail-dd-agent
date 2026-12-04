# Due-Diligence Memo — michi (MICHI)

*Generated 2026-12-04T07:22:01.469Z · Query: `michi` · Resolved via search · CoinGecko id `michi` · Market-cap rank #1978*

*Note: the query also matched other tokens (michicoin). This memo covers `michi` — the best-ranked match. Check the id if you meant a different token.*

**Screening score: 62/100** · Data coverage: 5/5 core datasets (heuristic screen over the flags below — not investment advice)

## Snapshot

| Metric | Value |
|---|---|
| Price | $0.0024 |
| Market cap | $2.40M |
| Fully diluted valuation | $2.40M |
| 24h volume (CoinGecko global) | $36.5K |
| Change 24h / 7d / 30d | +6.6% / -6.7% / +16.2% |
| ATH | $0.00494 (-51.3% vs ATH, 2026-08-25) |
| Supply (circ / total / max) | 1.00B / 1.00B / 1.00B |
| Categories | Solana Ecosystem, Meme, Solana Meme, Cat-Themed, Pump.fun Ecosystem |
| Contract(s) | solana: `AywAYdNJnSLSXwKWYxDciPjqGRnwp4iZdQptuuQTpump` |

## Price history (90 days, CoinGecko market_chart)

- Returns (UTC daily closes, measured by timestamp): 7d -4.8% · 30d +19.7% · 90d window -33.1%
- Annualised volatility: 142.2% · Max drawdown in window: -58.0%
- Average daily volume over window: $38.0K
- Basis note: these returns are computed from daily closes; the Snapshot's 7d/30d changes are CoinGecko's rolling 24h-window percentages from /coins/{id}. Small differences between the two are expected — they are different measurements, not an error.

## Liquidity (CoinGecko tickers)

- Markets tracked: 3 · Pool 24h volume: $36.5K · Pool volume / market cap: 1.52% · Top-venue share: 75.1% · Top-3 share: 100.0% · Median top-venue spread: 0.611%
- All shares and ratios in this section use the unfiltered pool ticker volume ($36.5K) as the denominator. CoinGecko's global 24h volume for this token is $36.5K (Snapshot) and is not mixed into these ratios.
- Filter outcome: 0 ticker(s) flagged by CoinGecko as anomalous/stale (is_anomaly/is_stale, 0.0% of ticker volume) and 1 ticker(s) over this tool's >2% bid/ask spread threshold (75.1% of ticker volume) would have been excluded from the headline pool, but the trusted pool fell back to all tickers, so they were kept (also recorded under Data gaps).
- ⚠️ Trusted-pool fallback: fewer than 3 tickers passed the filters, so the stats above use ALL tickers unfiltered (also recorded under Data gaps).

| Venue | Pair | Volume 24h | Share of pool | Spread |
|---|---|---|---|---|
| KCEX | MICHI/USDT | $27.4K | 75.1% | 2.257% |
| PumpSwap | MICHI/SOL | $9.0K | 24.8% | 0.606% |
| Raydium (CLMM) | MICHI/EPJFWDD5AU…DT1V | $29 | 0.1% | 0.611% |

## Holder concentration

Solana mint `AywAYdNJnSLSXwKWYxDciPjqGRnwp4iZdQptuuQTpump` — largest accounts as share of total supply (999.99M) · 5,574 token accounts scanned in full:

- Top 1: 71.0% · Top 5: 77.9% · Top 10: 82.1% · Top 20: 85.4%
- Note: Computed from a full scan of every token account for this mint. Largest accounts include exchange wallets, vesting/escrow, liquidity-pool vaults and program accounts; treat as an upper bound on individual-holder concentration.

## Peers — category "Cat-Themed" (CoinGecko markets)

Peer changes are CoinGecko rolling 24h-window percentages (markets endpoint) — the same window definition as the Snapshot, a different basis from the daily-close returns in Price history. The two endpoints refresh on different cache cycles, so the subject token's row here can differ slightly from its Snapshot figures.

| Token | Market cap | Price | 7d | 30d | Vol/MCap |
|---|---|---|---|---|---|
| XCAT | $2.92M | $2.92 | -67.5% | n/a | 0.00% |
| CATE | $2.88M | $0.0000000514 | -1.5% | -22.5% | 0.13% |
| WEN | $2.70M | $0.00000371 | -4.3% | -32.3% | 5.90% |
| TSUKI | $2.60M | $0.00274 | -17.9% | -7.0% | 1.51% |
| **MICHI** | $2.40M | $0.0024 | -7.3% | +16.3% | 1.52% |
| BUN | $2.25M | $0.0109 | -19.6% | -64.9% | 51.49% |
| LMEOW | $1.79M | $0.00179 | +50.4% | -8.8% | 27.55% |
| CROCAT | $1.69M | $0.00169 | -20.0% | -57.1% | 0.19% |
| NACHO | $1.61M | $0.00000487 | -11.7% | -51.7% | 0.07% |
| VRAX | $1.59M | $0.00173 | -12.4% | -56.5% | 75.53% |

## Screening flags (heuristics, evidence attached)

- 🟠 **Volume concentrated on one venue** — KCEX accounts for 75.1% of unfiltered (fallback) pool ticker volume.
- 🟠 **Many venues excluded for wide spreads** — 1 of 3 tickers (33.3% of venues, 75.1% of ticker volume) would have been dropped by the >2% spread filter but were kept — the trusted pool fell back to all tickers — most of this token's quoted volume sits on venues too wide to clear genuine flow.
- 🔵 **Trusted-pool filter fell back to all tickers** — Fewer than 3 tickers passed the anomaly/stale/spread filters, so the liquidity figures in this memo use every ticker unfiltered — a lower-quality reading than a trusted-pool one.
- 🔴 **Holder concentration is high** — Top 10 Solana accounts hold 82.1% of supply (top 1: 71.0%). Includes exchange/escrow wallets — see memo note.

## Data gaps (stated, not filled)

- Liquidity: fewer than 3 tickers passed the anomaly/stale/spread filters, so headline liquidity stats use ALL tickers (trusted-pool filter fell back; treat volume figures as unfiltered).

## Provenance

- Report hash: `sha256:7332b0a48f9f38a522fd1a6ab04e079ac7130cf471d5aba291477bb425da2453` — covers the analysis payload above (anchor data excluded). Verify it from the saved JSON: `node cli.mjs --verify <report.json>` recomputes the hash and, when an anchor exists, checks the on-chain memo matches.
- Anchored on Solana devnet (finalized): [zdBUFXHnfstqYF8tr3SYv2YHd5TXT7tgtF9Ur6Y3VdXsBfwSEnMbQBv7YA6yLRTsVJoc4PiZQn2CvFLECyanHih](https://explorer.solana.com/tx/zdBUFXHnfstqYF8tr3SYv2YHd5TXT7tgtF9Ur6Y3VdXsBfwSEnMbQBv7YA6yLRTsVJoc4PiZQn2CvFLECyanHih?cluster=devnet) — memo: `longtail-dd sha256:7332b0a48f9f38a522fd1a6ab04e079ac7130cf471d5aba291477bb425da2453 michi`
- Sources:
  - CoinGecko search / contract lookup — resolved "michi" → michi via search (2026-12-04T07:21:44.327Z)
  - CoinGecko /coins/{id} — market data, supply, platforms, categories (2026-12-04T07:21:44.327Z)
  - CoinGecko /coins/{id}/market_chart?days=90 — 2161 price points (2026-12-04T07:21:44.881Z)
  - CoinGecko /coins/{id}/tickers — 3 tickers aggregated (2026-12-04T07:21:45.114Z)
  - Solana mainnet RPC — Solana mainnet RPC (api.mainnet-beta.solana.com) getProgramAccounts full scan (dataSlice amounts) + getTokenSupply (2026-12-04T07:21:58.662Z)
  - CoinGecko /coins/markets?category=cat-themed-coins — peer set for category "Cat-Themed" (narrowest of 3 candidate categories, 250 coins in the fetched page) (2026-12-04T07:22:01.468Z)

*Screening output for research only. Heuristic flags are computed from the cited data; this memo is not financial advice.*