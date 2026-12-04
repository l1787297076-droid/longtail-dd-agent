// Solana integration, zero-dependency (Node stdlib crypto only):
//  1) Holder concentration for Solana tokens via JSON-RPC
//     (getTokenLargestAccounts + getTokenSupply on mainnet).
//  2) Report anchoring: the SHA-256 hash of a due-diligence report is written
//     into a Solana *devnet* Memo-program transaction, giving every memo a
//     public, timestamped, tamper-evident receipt.

import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Error text from public RPCs is third-party output: a 429 JSON body ends
 *  in a raw \r\n, and that text used to be written verbatim into memo list
 *  items — splitting them across lines and breaking the HTML rendering
 *  (round-4 finding). Collapse every whitespace run to a single space
 *  wherever error text is composed. */
const cleanErrText = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/* ---------------- base58 ---------------- */
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function b58encode(buf) {
  let zeros = 0;
  while (zeros < buf.length && buf[zeros] === 0) zeros++;
  let n = 0n;
  for (const b of buf) n = n * 256n + BigInt(b);
  let s = '';
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  return '1'.repeat(zeros) + s;
}
export function b58decode(str) {
  let n = 0n;
  for (const ch of str) {
    const i = B58.indexOf(ch);
    if (i < 0) throw new Error(`invalid base58 char: ${ch}`);
    n = n * 58n + BigInt(i);
  }
  let zeros = 0;
  while (zeros < str.length && str[zeros] === '1') zeros++;
  const bytes = [];
  while (n > 0n) { bytes.unshift(Number(n % 256n)); n /= 256n; }
  return Buffer.concat([Buffer.alloc(zeros), Buffer.from(bytes)]);
}

/* ---------------- keypair (ed25519 via Node crypto) ---------------- */
const PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

export function keypairFromSecret(secret64) {
  const seed = Buffer.from(secret64).subarray(0, 32);
  const priv = createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, seed]), format: 'der', type: 'pkcs8' });
  const pubDer = createPublicKey(priv).export({ format: 'der', type: 'spki' });
  const pub = Buffer.from(pubDer).subarray(pubDer.length - 32);
  return { priv, pub, address: b58encode(pub) };
}

export function generateKeypair() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const privDer = privateKey.export({ format: 'der', type: 'pkcs8' });
  const pubDer = publicKey.export({ format: 'der', type: 'spki' });
  const seed = Buffer.from(privDer).subarray(privDer.length - 32);
  const pub = Buffer.from(pubDer).subarray(pubDer.length - 32);
  return { secret: Buffer.concat([seed, pub]), address: b58encode(pub) };
}

export function loadKeypair(path) {
  if (!existsSync(path)) return null;
  const arr = JSON.parse(readFileSync(path, 'utf8'));
  return keypairFromSecret(Buffer.from(arr));
}

/* ---------------- JSON-RPC ---------------- */
export async function rpc(url, method, params, { timeoutMs = 20000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: ctl.signal,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    // Check the HTTP status before parsing: public RPCs answer 429/502 with
    // plain-text or HTML bodies, and res.json() on those used to surface as a
    // misleading JSON SyntaxError that hid the real cause.
    if (!res.ok) {
      const body = cleanErrText((await res.text().catch(() => '')).slice(0, 120));
      const err = new Error(`RPC ${method}: HTTP ${res.status}${body ? ` — ${body}` : ''}`);
      err.httpStatus = res.status;
      throw err;
    }
    const j = await res.json();
    if (j.error) {
      const err = new Error(`RPC ${method}: ${cleanErrText(j.error.message || JSON.stringify(j.error))}`);
      err.code = j.error.code;
      throw err;
    }
    return j.result;
  } finally {
    clearTimeout(t);
  }
}

/* -------- holder concentration (mainnet, best-effort with retries) -------- */
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

/** Streaming getProgramAccounts with a hard byte cap: the response for a
 *  widely-held mint can be hundreds of MB, so the body is read chunk by
 *  chunk and aborted once it exceeds `maxBytes` (protects big mints). */
async function fetchProgramAccounts(url, program, mint, { maxBytes = 64 * 1024 * 1024, timeoutMs = 60000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: ctl.signal,
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'getProgramAccounts',
        params: [program, {
          encoding: 'base64',
          // Only the u64 amount field (offset 64, 8 bytes) of each token
          // account — cuts the payload ~30× vs full account data.
          dataSlice: { offset: 64, length: 8 },
          filters: [{ memcmp: { offset: 0, bytes: mint } }],
        }],
      }),
    });
    if (!res.ok) throw new Error(`RPC getProgramAccounts: HTTP ${res.status}`);
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`holder scan aborted: response exceeded ${Math.round(maxBytes / 1048576)} MB cap (mint has too many accounts for a full scan)`);
      }
      chunks.push(value);
    }
    const j = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (j.error) throw new Error(`RPC getProgramAccounts: ${cleanErrText(j.error.message || JSON.stringify(j.error))}`);
    return j.result || [];
  } finally {
    clearTimeout(t);
  }
}

/** Fallback holder distribution: aggregate EVERY token account for the mint
 *  (amounts only, via dataSlice) and compute the top shares from the full
 *  distribution — more complete than the top-20 largest-accounts sample.
 *  Only attempted when getTokenLargestAccounts is throttled everywhere;
 *  the byte cap keeps it safe for widely-held mints. */
async function holderScan(url, mint, supplyInfo) {
  for (const program of [TOKEN_PROGRAM, TOKEN2022_PROGRAM]) {
    const rows = await fetchProgramAccounts(url, program, mint);
    if (!rows.length) continue;
    const amounts = rows
      .map((r) => Buffer.from(r.account.data[0], 'base64'))
      .filter((b) => b.length === 8)
      .map((b) => b.readBigUInt64LE(0))
      .sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
    if (!amounts.length) continue;
    const sum = amounts.reduce((s, x) => s + x, 0n);
    // Prefer the mint's true supply (raw amount) as the denominator; the sum
    // of all account balances is the fallback (differs only by burned supply).
    const denom = supplyInfo?.rawAmount ? BigInt(supplyInfo.rawAmount) : sum;
    if (denom <= 0n) continue;
    const share = (n) => Number(amounts.slice(0, n).reduce((s, x) => s + x, 0n)) / Number(denom);
    const decimals = supplyInfo?.decimals ?? 0;
    return {
      source: `Solana mainnet RPC (${new URL(url).hostname}) getProgramAccounts full scan (dataSlice amounts) + getTokenSupply`,
      mint,
      totalSupply: supplyInfo?.uiAmount ?? Number(sum) / 10 ** decimals,
      accountsSampled: Math.min(20, amounts.length),
      totalAccounts: amounts.length,
      method: 'program-accounts-scan',
      top1Share: share(1),
      top5Share: share(5),
      top10Share: share(10),
      top20Share: share(Math.min(20, amounts.length)),
      note: 'Computed from a full scan of every token account for this mint. Largest accounts include exchange wallets, vesting/escrow, liquidity-pool vaults and program accounts; treat as an upper bound on individual-holder concentration.',
    };
  }
  return null;
}

/** Bounded best-effort fetch with two methods:
 *   1. getTokenLargestAccounts, rotating across endpoints (supply fetched
 *      once per endpoint and reused). The old strategy — 4 attempts × up to
 *      36 s backoff, supply re-fetched every attempt — could stall a run
 *      for 90 s+; the budget here is ≈3 rounds × short backoff.
 *   2. If that method is throttled on every endpoint (the common case on
 *      public RPCs), a full getProgramAccounts amount scan (byte-capped). */
export async function holderConcentration(rpcs, mint, { rounds = 3 } = {}) {
  let lastErr = null;
  // Errors are recorded per method AND host: keying by host alone let a
  // later getProgramAccounts error overwrite the earlier
  // getTokenLargestAccounts error on the same host, misreporting which
  // method actually failed how.
  const errByHost = new Map(); // "method @ host" → last error
  const supplyByUrl = new Map();
  const noteErr = (url, e, method) => {
    lastErr = e;
    try { errByHost.set(`${method} @ ${new URL(url).hostname}`, cleanErrText(e.message)); } catch { /* keep lastErr only */ }
  };
  for (let round = 0; round < rounds; round++) {
    for (const url of rpcs) {
      try {
        if (!supplyByUrl.has(url)) {
          const s = await rpc(url, 'getTokenSupply', [mint]);
          supplyByUrl.set(url, s?.value ? { uiAmount: s.value.uiAmount, rawAmount: s.value.amount, decimals: s.value.decimals } : null);
        }
        const supplyInfo = supplyByUrl.get(url);
        const largestRes = await rpc(url, 'getTokenLargestAccounts', [mint]);
        const largest = largestRes?.value || [];
        if (!supplyInfo?.uiAmount || !largest.length) throw new Error('empty RPC response');
        const amounts = largest.map((a) => a.uiAmount || 0).sort((a, b) => b - a);
        const share = (n) => amounts.slice(0, n).reduce((s, x) => s + x, 0) / supplyInfo.uiAmount;
        return {
          source: `Solana mainnet RPC (${new URL(url).hostname}) getTokenLargestAccounts + getTokenSupply`,
          mint,
          totalSupply: supplyInfo.uiAmount,
          accountsSampled: amounts.length,
          method: 'largest-accounts',
          top1Share: share(1),
          top5Share: share(5),
          top10Share: share(10),
          top20Share: share(Math.min(20, amounts.length)),
          note: 'Largest accounts include exchange wallets, vesting/escrow and program accounts; treat as an upper bound on individual-holder concentration.',
        };
      } catch (e) {
        noteErr(url, e, 'largest-accounts');
      }
    }
    if (round < rounds - 1) await sleep(3000 * (round + 1)); // 3 s, then 6 s — total wait ≤ ~9 s + call time
  }
  // Method 2: full scan, rotating across endpoints — pinning the scan to a
  // single node used to waste the whole fallback whenever that one node was
  // the throttled one. Prefer endpoints that already answered getTokenSupply.
  const scanOrder = [...rpcs].sort((a, b) => (supplyByUrl.get(b) ? 1 : 0) - (supplyByUrl.get(a) ? 1 : 0));
  for (const scanUrl of scanOrder) {
    try {
      const scanned = await holderScan(scanUrl, mint, supplyByUrl.get(scanUrl));
      if (scanned) return scanned;
    } catch (e) {
      noteErr(scanUrl, e, 'program-accounts-scan');
    }
  }
  // Truncate EACH method@host entry on its own (≤90 chars of message)
  // before joining: the old single 400-char slice over the joined string
  // cut mid-entry and silently ate the program-accounts-scan summaries —
  // exactly the failures that explain why no holder data arrived
  // (round-4 finding). With the default two endpoints × two methods the
  // joined summary stays well under the 1000-char safety cap.
  const summary = errByHost.size
    ? [...errByHost.entries()].map(([h, m]) => `${h}: ${cleanErrText(m).slice(0, 90)}`).join('; ').slice(0, 1000)
    : (lastErr?.message || 'unknown error');
  return { unavailable: true, reason: `Solana RPC did not return holder data (${summary})` };
}

/* ---------------- devnet memo anchoring ---------------- */
const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';

function shortvec(n) {
  const out = [];
  let v = n;
  for (;;) {
    let b = v & 0x7f;
    v >>= 7;
    if (v) { out.push(b | 0x80); } else { out.push(b); break; }
  }
  return Buffer.from(out);
}

function compileMemoTx(kp, blockhashB58, memoText) {
  const payer = kp.pub;
  const program = b58decode(MEMO_PROGRAM);
  const blockhash = b58decode(blockhashB58);
  const data = Buffer.from(memoText, 'utf8');
  const msg = Buffer.concat([
    Buffer.from([1, 0, 1]),                       // header: 1 signer, 0 ro-signed, 1 ro-unsigned
    shortvec(2), payer, program,                  // account keys
    blockhash,
    shortvec(1),                                  // 1 instruction
    Buffer.from([1]),                             // programIdIndex
    shortvec(0),                                  // no instruction accounts
    shortvec(data.length), data,
  ]);
  const sig = sign(null, msg, kp.priv);
  return Buffer.concat([shortvec(1), sig, msg]);
}

export async function anchorMemo(rpcs, kp, memoText, { log = () => {} } = {}) {
  // Rotate across every configured devnet endpoint instead of pinning rpcs[0]:
  // the first endpoint that answers each step wins.
  const tryEach = async (fn) => {
    let err;
    for (const url of rpcs) {
      try { return await fn(url); } catch (e) { err = e; }
    }
    throw err || new Error('no devnet RPC configured');
  };
  // Signature status across endpoints: an endpoint that has not yet synced
  // the transaction answers { value: [null] } — a *successful* response that
  // tryEach would accept, hiding a confirmation another endpoint can already
  // see. Poll every endpoint and take the first non-null status.
  const statusOf = async (sig) => {
    let err = null, answered = false;
    for (const url of rpcs) {
      try {
        const st = await rpc(url, 'getSignatureStatuses', [[sig]]);
        answered = true;
        const s = st?.value?.[0];
        if (s) return s;
      } catch (e) { err = e; }
    }
    if (!answered && err) throw err;
    return null;
  };
  const balOf = async () => tryEach(async (url) => (await rpc(url, 'getBalance', [kp.address]))?.value ?? 0);
  let balance = 0;
  try { balance = await balOf(); } catch { /* treated as 0 */ }
  if (balance < 10000) {
    log(`devnet balance low (${balance} lamports), requesting airdrop…`);
    try {
      const sig = await tryEach((url) => rpc(url, 'requestAirdrop', [kp.address, 1_000_000_000]));
      for (let i = 0; i < 15; i++) {
        await sleep(2000);
        const s = await statusOf(sig).catch(() => null);
        if (s && (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized')) break;
      }
      balance = await balOf();
    } catch (e) {
      return { anchored: false, reason: `devnet airdrop failed (${e.message}); wallet ${kp.address} needs devnet SOL` };
    }
  }
  if (balance < 10000) return { anchored: false, reason: `devnet wallet ${kp.address} has insufficient devnet SOL` };
  const bh = await tryEach((url) => rpc(url, 'getLatestBlockhash', []));
  const tx = compileMemoTx(kp, bh.value.blockhash, memoText);
  const signature = await tryEach((url) => rpc(url, 'sendTransaction', [
    tx.toString('base64'),
    { encoding: 'base64', skipPreflight: false, preflightCommitment: 'confirmed' },
  ]));
  const explorer = `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
  for (let i = 0; i < 15; i++) {
    await sleep(2000);
    const s = await statusOf(signature).catch(() => null);
    if (s?.err) return { anchored: false, reason: `memo tx failed on-chain: ${JSON.stringify(s.err)}`, signature, explorer };
    if (s && (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized')) {
      return {
        anchored: true,
        status: s.confirmationStatus,
        signature,
        cluster: 'devnet',
        explorer,
        memo: memoText,
      };
    }
  }
  // Sent but never observed confirmed: that is NOT anchored. Report it as a
  // distinct pending state (with the signature, so anyone can check) instead
  // of the old behaviour of claiming anchored:true with a footnote.
  return {
    anchored: false,
    status: 'pending',
    signature,
    cluster: 'devnet',
    explorer,
    memo: memoText,
    reason: 'transaction sent but confirmation was not observed within the 30 s polling window — verify the signature on the explorer before treating this report as anchored',
  };
}
