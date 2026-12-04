# Token Due-Diligence Agent — Long Tail Hackathon (AI Agents track)

Give the agent a token — by **name, symbol, or contract address** — and it produces a
**sourced due-diligence memo**: price & 90-day history, liquidity quality, holder
concentration, heuristic security/risk flags and a peer comparison. Every number cites
its source; anything that cannot be fetched is written into the memo as an explicit
**data gap**, never filled in.

The memo's SHA-256 hash can be **anchored on Solana devnet** in a Memo-program
transaction, giving each report a public, timestamped, tamper-evident receipt.
The hash covers the analysis payload only, and anyone can recompute it from the
saved report JSON (`node cli.mjs --verify <report.json>`) — the anchoring step
never mutates the hashed content.

**What kind of "agent" this is, honestly:** a *deterministic* due-diligence
agent — a fixed pipeline of data-fetch, analytics and heuristic-screening steps
with explicit data-gap accounting. There is no LLM in the loop: every number in
a memo is computed from cited API data by the code in `src/analyze.mjs`, which
is exactly what makes the output auditable. (A narrative layer could be added
on top of the cited evidence in future work; this submission contains no LLM
component at all.)

Built for the CoinGecko × Superteam **Long Tail** hackathon, AI Agents track.
Zero runtime dependencies — Node.js standard library only (including the Solana
transaction builder).

## Screenshots

| Web UI | Memo in the UI (MICHI, anchored) | Memo (standalone HTML) |
|---|---|---|
| ![UI home](screenshots/1-ui-home.png) | ![UI report](screenshots/2-ui-report.png) | ![MICHI memo](screenshots/3-michi-memo.png) |

Sample outputs (real runs, 2026-12-04; **all four reports are anchored on Solana
devnet** — run `node cli.mjs --verify reports/<file>-report.json` to check both the
hash and the on-chain memo): [`reports/`](reports/) contains the Markdown memo,
standalone HTML memo and full JSON report for

- **Jupiter (JUP)** — large-cap Solana DEX-aggregator token (peers: the *Dex
  Aggregator* category). Both holder methods failed on the public RPCs in this
  run — `api.mainnet-beta.solana.com` rate-limited the largest-accounts call
  (HTTP 429) and its full scan exceeded the 64 MB response cap, while
  `solana-rpc.publicnode.com` refused both calls outright (HTTP 403 — its
  indexed endpoints require a personal token) — so the memo shows the gap,
  naming each endpoint and method, and the score is capped at 80
  (raw 96, coverage 4/5) instead of inventing a number.
- **Arbitrum (ARB)** — EVM token (peers: the *Rollup* category); holder
  distribution is not published for its chain by our sources, so the screen is
  marked incomplete (coverage 4/5) and the score lands at 80 (raw 80 — its
  flags alone deduct to exactly the unverified-holders cap) — unverified
  holders cap every token the same way.
- **michi (MICHI)** — long-tail Solana meme, ~$2.4M market cap: full holder scan
  (5,574 accounts; top 10 hold 82.1%), coverage 5/5, score 62/100. Its liquidity
  pool fell back to unfiltered in this run (one wide-spread ticker carried
  75.1% of ticker volume and was kept, disclosed in the memo — and the fallback
  itself now raises an info flag; the round-3 run scored 64 before it existed).
- **FWOG** — long-tail Solana meme, ~$2.7M market cap: full holder scan
  (212,534 accounts; top 10 hold 48.6%), coverage 5/5, score 78/100.

Note: the screenshots above and these sample reports come from separate runs a
few minutes apart, so prices, market-cap ranks and anchor signatures differ
slightly between them; the screening scores agree.

## Quick start

Requirements: Node.js ≥ 18 and a CoinGecko API key (Pro/Analyst plan, or a free
Demo key — see the header note in `.env.example`).

```bash
# clone this repository, then from its root:
cp .env.example .env        # paste your COINGECKO_API_KEY into .env
node cli.mjs Jupiter        # → reports/jupiter-exchange-solana-<date>-memo.{md,html} + -report.json
node cli.mjs Jupiter --anchor   # also anchor the report hash on Solana devnet
node cli.mjs --verify reports/jupiter-exchange-solana-<date>-report.json
                            # recompute the hash; check the on-chain memo matches
node server.mjs             # web demo → http://localhost:8734
```

No key in `.env`? The agent also reads `~/.coingecko/credentials.json`
(fields `api_key`, `base_url`, `header`) when present. **The key is never written
to disk by the program and never appears in any report.** Note that
`node cli.mjs --verify <report.json>` needs **no API key at all** — it only
recomputes the hash locally and reads the devnet transaction.

Regression checks live in `test/`: `smoke.mjs` covers core boundaries
(canonical-hash stability under key reordering, tamper detection, keyless
`--verify` plumbing, tiny-price formatting), and `fixtures.mjs` drives the
analytics, the memo renderer and `--verify`'s rejection branches (tampered
memo, forged anchor claim, failed anchor transaction, wrong on-chain memo,
anchor transaction not found) plus a dead-first-endpoint failover case, from
fixed fixtures against a local stub Solana RPC that checks which signature
was asked for. `npm test` runs both suites and needs **no network and no
API key**.

## How the CoinGecko API is used (core data source)

| Agent step | CoinGecko endpoint |
|---|---|
| Resolve name/symbol/address → coin | `GET /search`, `GET /coins/{platform}/contract/{address}` (ethereum, bsc, polygon, arbitrum, base, solana) |
| Profile, market data, supply, ATH | `GET /coins/{id}` |
| 90-day price history & risk stats | `GET /coins/{id}/market_chart?days=90` |
| Liquidity (venues, spreads, volume) | `GET /coins/{id}/tickers` (paginated until a short page, safety cap 5 pages / 500 tickers; hitting the cap is recorded as a data gap) |
| Peer comparison | `GET /coins/categories/list` + `GET /coins/markets?category=…` |

Analytics computed locally from that data: 7d/30d/90d returns (measured by
timestamp from UTC daily closes — the memo states the basis wherever two
measurement conventions appear), annualised volatility, max drawdown,
volume/market-cap, venue concentration, and a **trusted-pool liquidity view** —
tickers CoinGecko flags anomalous/stale, and venues quoting > 2% spreads, are
excluded from headline liquidity stats. The two exclusion counts are reported
separately in the memo, and every liquidity ratio uses the trusted-pool volume
as its denominator (CoinGecko's global volume is shown in the snapshot only).
If fewer than 3 tickers survive the filters the pool falls back to all tickers
and that fallback is disclosed as a data gap and raised as an info-level flag;
stale tickers raise an info flag of their own.

Peer comparison picks the token's own CoinGecko categories: specific
functional categories are probed first (ecosystem/index buckets only as a
fallback when no functional category fits), and the winner is the narrowest
category by member count — counts that saturate the page are separated by how
closely the category window's median matches the subject's own market cap,
the aggregate market cap separating only near-equal distances — with the
displayed rows windowed around the subject by size.

Heuristic flags (each with its evidence numbers): unlock overhang (FDV ≫ market cap),
low float, deep drawdown vs ATH, extreme volatility, thin trading, venue concentration,
wide spreads, a heavy spread filter (many venues excluded — or, under a pool
fallback, that would have been excluded — for quoting > 2% spreads),
anomalous tickers, stale tickers, a trusted-pool fallback, holder
concentration, very new token. Flags feed a
0–100 screening score with two honesty rules: a clean screen can reach 100, and
**missing core data caps the score** (unverified holder concentration caps any
token at 80; any missing derivative-data group — FDV, supplies or ATH change —
caps it at 85, with the checks that consume those fields recorded as not run
rather than passed) — the memo always shows the data-coverage
count (e.g. 4/5) next to the score and marks capped screens "incomplete".
These are screening heuristics, **not financial advice**.

## How Solana is used

1. **Holder concentration (mainnet, read-only).** For tokens with a Solana mint
   (from CoinGecko's `platforms` data), the agent reports top-1/5/10/20 account
   shares of supply, with a note that the largest accounts include exchange, vesting,
   pool-vault and program wallets. Two methods, in order:
   (a) `getTokenLargestAccounts` + `getTokenSupply`, rotating across public endpoints
   with a bounded retry budget (no multi-minute stalls);
   (b) when that method is throttled everywhere — the usual case on public RPCs — a
   **full `getProgramAccounts` scan** that streams only the 8-byte amount field of
   every token account (`dataSlice`) and aggregates the complete distribution.
   The scan is byte-capped (64 MB): a mega-mint like JUP exceeds the cap, the scan
   aborts, and the memo records that as a data gap (with the score capped) rather
   than estimating. Tokens without a Solana mint get an explicit "not available"
   entry — CoinGecko does not publish holder distribution for other chains.
2. **Report anchoring (devnet).** With `--anchor` (CLI) or the checkbox (web UI), the
   agent computes `sha256` over the canonical report payload (anchor data excluded;
   the hashed content is never mutated afterwards) and writes
   `longtail-dd sha256:<hash> <coin-id>` into a **Solana devnet Memo-program
   transaction**, signed by a local devnet wallet. A transaction counts as anchored
   only once its confirmation is observed; a sent-but-unconfirmed transaction is
   reported as PENDING with its signature, never as anchored. The memo links the
   Solana Explorer URL, and `node cli.mjs --verify <report.json>` re-checks both
   the hash and the on-chain memo text. The transaction builder is hand-rolled on
   Node's stdlib `crypto` (ed25519) — no web3.js dependency.

### Devnet wallet setup (only needed for anchoring)

```bash
node tools/gen-devnet-keypair.mjs   # writes ~/.longtail-solana/devnet-keypair.json (mode 600, outside the repo)
```

Then fund the printed address with devnet SOL at <https://faucet.solana.com>.
When anchoring, the agent also tries the RPC `requestAirdrop` automatically, but
that faucet is rate-limited/closed at times, so the web faucet is the reliable
path; if the wallet stays unfunded the memo reports anchoring as not completed
(with the reason) instead of failing the report. Devnet SOL has no real-world
value. The keypair file is git-ignored and must never be committed.

## Project layout

```
cli.mjs               CLI entry: node cli.mjs <query> [--anchor] [--out <dir>]
server.mjs            Zero-dependency web demo (form + /api/dd NDJSON streaming endpoint)
public/index.html     Demo page
src/config.mjs        Key loading (env / ~/.coingecko/credentials.json)
src/coingecko.mjs     CoinGecko Pro API client (resolve, coin, chart, tickers, categories)
src/analyze.mjs       Pure analytics: price stats, liquidity, flags, screening score
src/solana.mjs        Base58 + ed25519 keypair, holder concentration, devnet Memo anchoring
src/agent.mjs         The 7-step pipeline → report object (+ report hash)
src/memo.mjs          Report → Markdown memo and standalone HTML memo
tools/gen-devnet-keypair.mjs
test/smoke.mjs        Boundary regression checks (npm test)
test/fixtures.mjs     Offline fixture suite: analytics, memo rendering, verify branches
reports/              Sample real outputs (JUP, ARB, MICHI, FWOG — all devnet-anchored)
screenshots/          Demo screenshots (UI home, UI report with successful anchor, memo HTML)
```

## Known limitations (stated honestly)

- Holder concentration is Solana-only and depends on public mainnet RPCs, which
  rate-limit `getTokenLargestAccounts`; the full-scan fallback covers most mints,
  but very widely held tokens (e.g. JUP) exceed the scan's safety cap and are
  recorded as "unavailable" gaps. A keyed RPC endpoint (`SOLANA_MAINNET_RPC`)
  removes most of these limits.
- Devnet anchoring needs a faucet-funded devnet wallet (manual one-time step above);
  without it, reports are still complete and carry their SHA-256 hash for later anchoring.
- Flags are heuristics over market data — they screen, they do not audit contracts.

## License

MIT
