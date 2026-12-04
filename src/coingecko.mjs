// Thin CoinGecko Pro API client. CoinGecko is the core data source for the
// whole agent: resolution, market data, price history, exchange tickers
// (liquidity) and category peers all come from here.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class CoinGecko {
  constructor(cfg) {
    this.base = cfg.baseUrl;
    this.key = cfg.apiKey;
    this.header = cfg.header;
    this.lastCall = 0;
  }

  async get(path, { retries = 3 } = {}) {
    // Gentle self-throttle; the Analyst plan allows far more than we use.
    const wait = 120 - (Date.now() - this.lastCall);
    if (wait > 0) await sleep(wait);
    let lastErr;
    for (let i = 0; i <= retries; i++) {
      try {
        const res = await fetch(this.base + path, {
          headers: { [this.header]: this.key, accept: 'application/json' },
        });
        this.lastCall = Date.now();
        if (res.status === 429 || res.status >= 500) {
          lastErr = new Error(`CoinGecko ${res.status} on ${path}`);
          if (i < retries) await sleep(1500 * (i + 1)); // no pointless sleep after the final attempt
          continue;
        }
        if (!res.ok) {
          // Non-retryable client error (404/401/400…): mark it fatal so the
          // catch below rethrows immediately instead of sleeping through the
          // full retry ladder — a contract lookup across 5 platforms used to
          // waste ~10 s per wrong chain on hopeless 404s.
          const err = new Error(`CoinGecko ${res.status} on ${path}: ${(await res.text()).slice(0, 160)}`);
          err.fatal = true;
          throw err;
        }
        return await res.json();
      } catch (e) {
        if (e.fatal) throw e;
        lastErr = e;
        if (i < retries) await sleep(1000 * (i + 1));
      }
    }
    throw lastErr;
  }

  /** Resolve a free-text query (name / symbol / contract address) to a coin. */
  async resolve(query) {
    const q = String(query).trim();
    // 0x / base58 contract address? Try contract lookup on the major platforms first.
    if (/^0x[a-fA-F0-9]{40}$/.test(q)) {
      for (const platform of ['ethereum', 'binance-smart-chain', 'polygon-pos', 'arbitrum-one', 'base']) {
        try {
          const c = await this.get(`/coins/${platform}/contract/${q}`);
          if (c?.id) return { coin: c, via: `contract:${platform}` };
        } catch { /* try next platform */ }
      }
    }
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q) && !/^[a-zA-Z ]+$/.test(q)) {
      try {
        const c = await this.get(`/coins/solana/contract/${q}`);
        if (c?.id) return { coin: c, via: 'contract:solana' };
      } catch { /* fall through to search */ }
    }
    const s = await this.get(`/search?query=${encodeURIComponent(q)}`);
    const coins = (s.coins || []).filter((c) => c.id);
    if (!coins.length) throw new Error(`No CoinGecko match for "${q}"`);
    const ql = q.toLowerCase();
    const byRank = (a, b) => (a.market_cap_rank ?? 1e9) - (b.market_cap_rank ?? 1e9);
    // An id-shaped query (contains '-' or is long) that exactly equals a coin
    // id wins outright. Otherwise, among exact symbol/name/id matches take
    // the best market-cap rank — obscure coins often squat common names as
    // their id (e.g. "jupiter" is a rank-4978 coin; Jupiter the DEX is
    // "jupiter-exchange-solana", rank ~76).
    const exactId = coins.find((c) => c.id === ql);
    let best;
    if (exactId && (ql.includes('-') || ql.length > 14)) {
      best = exactId;
    } else {
      const exact = coins.filter(
        (c) => c.symbol?.toLowerCase() === ql || c.name?.toLowerCase() === ql || c.id === ql
      );
      best = [...(exact.length ? exact : coins)].sort(byRank)[0];
    }
    const alternatives = coins.filter((c) => c.id !== best.id).sort(byRank).slice(0, 3).map((c) => c.id);
    const detail = await this.coin(best.id, { tickers: false });
    return { coin: detail, via: 'search', alternatives };
  }

  coin(id, { tickers = false } = {}) {
    return this.get(
      `/coins/${id}?localization=false&tickers=${tickers}&market_data=true` +
      `&community_data=false&developer_data=false&sparkline=false`
    );
  }

  marketChart(id, days = 90) {
    return this.get(`/coins/${id}/market_chart?vs_currency=usd&days=${days}`);
  }

  tickers(id, page = 1) {
    return this.get(`/coins/${id}/tickers?page=${page}&order=volume_desc`);
  }

  /** Map a display category name (from a coin's `categories`) to a category id. */
  async categoryId(displayName) {
    if (!this._catList) this._catList = await this.get('/coins/categories/list');
    const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const target = norm(displayName);
    const hit = this._catList.find((c) => norm(c.name) === target);
    return hit?.category_id || null;
  }

  categoryMarkets(categoryId, perPage = 30) {
    return this.get(
      `/coins/markets?vs_currency=usd&category=${encodeURIComponent(categoryId)}` +
      `&order=market_cap_desc&per_page=${perPage}&page=1&price_change_percentage=24h,7d,30d`
    );
  }
}
