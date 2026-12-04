// Configuration loading.
// The CoinGecko API key is read from the environment (COINGECKO_API_KEY) or,
// as a local-dev convenience, from ~/.coingecko/credentials.json. The key is
// NEVER written to disk by this program and never included in any report.

import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

function loadDotEnv() {
  const p = join(process.cwd(), '.env');
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m || process.env[m[1]]) continue;
    let v = m[2].trim();
    if (/^["']/.test(v)) {
      // Quoted value: keep everything inside the quotes (a # inside is data).
      const end = v.indexOf(v[0], 1);
      v = end > 0 ? v.slice(1, end) : v.slice(1);
    } else {
      // Unquoted value: strip a trailing " # comment".
      v = v.replace(/\s+#.*$/, '').trim();
    }
    process.env[m[1]] = v;
  }
}

export function loadConfig({ requireApiKey = true } = {}) {
  loadDotEnv();
  let apiKey = process.env.COINGECKO_API_KEY || '';
  let baseUrl = process.env.COINGECKO_BASE_URL || 'https://pro-api.coingecko.com/api/v3';
  // Header is configurable so a free Demo key works too: Demo keys are sent
  // as `x-cg-demo-api-key` against https://api.coingecko.com/api/v3, Pro keys
  // as `x-cg-pro-api-key`. Set COINGECKO_API_HEADER in .env to override; when
  // the base URL is the public (demo) host we default to the demo header.
  let header = process.env.COINGECKO_API_HEADER ||
    (baseUrl.includes('api.coingecko.com') && !baseUrl.includes('pro-api') ? 'x-cg-demo-api-key' : 'x-cg-pro-api-key');

  if (!apiKey) {
    const credPath = join(homedir(), '.coingecko', 'credentials.json');
    if (existsSync(credPath)) {
      try {
        const cred = JSON.parse(readFileSync(credPath, 'utf8'));
        apiKey = cred.api_key || '';
        if (cred.base_url) baseUrl = cred.base_url;
        if (cred.header) header = cred.header;
      } catch { /* fall through to the explicit error below */ }
    }
  }
  if (!apiKey && requireApiKey) {
    throw new Error(
      'No CoinGecko API key found. Set COINGECKO_API_KEY in .env (see .env.example) ' +
      'or place credentials at ~/.coingecko/credentials.json.'
    );
  }
  return {
    apiKey,
    baseUrl: baseUrl.replace(/\/$/, ''),
    header,
    solanaKeypairPath:
      process.env.SOLANA_KEYPAIR_PATH || join(homedir(), '.longtail-solana', 'devnet-keypair.json'),
    // The cluster RPC's own faucet is closed (HTTP 410); the second endpoint
    // (Alchemy's public demo) still honours requestAirdrop, which is why it is
    // in the default rotation for anchoring. SOLANA_DEVNET_RPC overrides.
    devnetRpcs: (process.env.SOLANA_DEVNET_RPC ||
      'https://api.devnet.solana.com,https://solana-devnet.g.alchemy.com/v2/demo').split(','),
    // Several keyless public mainnet endpoints by default: getTokenLargestAccounts
    // is throttled per-endpoint, so rotating across hosts materially raises the
    // chance the holder fetch succeeds. SOLANA_MAINNET_RPC overrides the list.
    mainnetRpcs: (process.env.SOLANA_MAINNET_RPC ||
      'https://api.mainnet-beta.solana.com,https://solana-rpc.publicnode.com').split(','),
  };
}
