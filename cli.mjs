#!/usr/bin/env node
// CLI:
//   node cli.mjs <name|symbol|contract-address> [--anchor] [--out reports]
//     Writes <id>-memo.md, <id>-memo.html and <id>-report.json into the out dir.
//   node cli.mjs --verify <report.json>
//     Recomputes the report hash from the saved JSON and, when the report was
//     anchored, fetches the devnet transaction and checks its Memo text
//     carries the same hash. Exit code 0 = verified, 1 = mismatch/failure.

import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from './src/config.mjs';
import { runDueDiligence, hashReport } from './src/agent.mjs';
import { toMarkdown, toHtml } from './src/memo.mjs';
import { rpc, b58decode } from './src/solana.mjs';

// --- argument parsing: flags may appear in any order; --out consumes the
// next argument as its value (and errors when it is missing) instead of the
// old "first non-flag wins" heuristic that mistook the --out value for the
// query.
const argv = process.argv.slice(2);
let query = null, verifyPath = null, outDir = 'reports';
const anchor = argv.includes('--anchor');
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--anchor') continue;
  if (a === '--out') {
    if (i + 1 >= argv.length) { console.error('error: --out requires a directory argument'); process.exit(2); }
    outDir = argv[++i];
  } else if (a === '--verify') {
    if (i + 1 >= argv.length) { console.error('error: --verify requires a report.json path'); process.exit(2); }
    verifyPath = argv[++i];
  } else if (a.startsWith('--')) {
    console.error(`error: unknown flag ${a}`);
    process.exit(2);
  } else if (query === null) {
    query = a;
  } else {
    console.error(`error: unexpected extra argument "${a}"`);
    process.exit(2);
  }
}

if (verifyPath) {
  const report = JSON.parse(readFileSync(verifyPath, 'utf8'));
  const recomputed = hashReport(report);
  const hashOk = recomputed === report.reportHash;
  console.log(`report:        ${verifyPath}`);
  console.log(`stored hash:   ${report.reportHash}`);
  console.log(`recomputed:    ${recomputed}`);
  console.log(`hash match:    ${hashOk ? 'YES ✓' : 'NO ✗ — the saved report body differs from what was hashed'}`);
  let ok = hashOk;
  // The memo files a human actually reads are rendered deterministically from
  // the same report object, so re-render and compare: a tampered -memo.md /
  // -memo.html sitting next to an untouched -report.json is caught here.
  for (const [suffix, render] of [['-memo.md', toMarkdown], ['-memo.html', toHtml]]) {
    const memoPath = verifyPath.replace(/-report\.json$/, suffix);
    if (memoPath !== verifyPath && existsSync(memoPath)) {
      const same = readFileSync(memoPath, 'utf8') === render(report);
      console.log(`memo check:    ${suffix} ${same ? 'matches the report JSON ✓' : 'DIFFERS from the report JSON ✗ — the memo file was edited after generation'}`);
      ok = ok && same;
    }
  }
  // A report that CLAIMS an anchor but records no signature is forged or
  // corrupted: the hash deliberately excludes the anchor block, so anyone
  // can flip `anchored: true` into a saved JSON and — before this check —
  // verification passed with "hash check only". Fail it outright.
  if (report.anchor?.anchored === true && !report.anchor?.signature) {
    console.log('anchor check:  report claims anchored:true but records no signature — FAIL (the anchor claim is unverifiable)');
    ok = false;
  }
  if (report.anchor?.signature) {
    try {
      // Verification needs no CoinGecko key: load config without requiring one
      // (only the devnet RPC list is used here).
      const cfg = loadConfig({ requireApiKey: false });
      // Rotate across every configured devnet endpoint — the first one that
      // returns the transaction wins (a single pinned endpoint used to fail
      // the whole check whenever it rate-limited).
      let tx = null, rpcErr = null;
      for (const url of cfg.devnetRpcs) {
        try {
          tx = await rpc(url, 'getTransaction', [
            report.anchor.signature, { encoding: 'json', maxSupportedTransactionVersion: 0 },
          ]);
          if (tx) break;
        } catch (e) { rpcErr = e; }
      }
      if (!tx) throw rpcErr || new Error('transaction not found on devnet');
      // A failed transaction still lands on-chain with its Memo instruction
      // attached — its memo text proves nothing. Only a successfully executed
      // transaction counts as an anchor.
      if (tx.meta?.err) throw new Error(`anchor transaction FAILED on-chain (meta.err = ${JSON.stringify(tx.meta.err)}) — the memo was never validly anchored`);
      const keys = tx.transaction.message.accountKeys;
      const memoIx = tx.transaction.message.instructions.find(
        (ix) => keys[ix.programIdIndex] === 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
      );
      const memoText = memoIx ? Buffer.from(b58decode(memoIx.data)).toString('utf8') : '';
      const memoOk = memoText.includes(report.reportHash);
      console.log(`on-chain memo: ${memoText || '(none found)'}`);
      console.log(`memo carries the report hash: ${memoOk ? 'YES ✓' : 'NO ✗'}`);
      // Report the chain's own facts, not the (editable) local anchor fields.
      console.log(`on-chain facts: slot ${tx.slot} · block time ${tx.blockTime ? new Date(tx.blockTime * 1000).toISOString() : 'n/a'} · execution error: none`);
      ok = ok && memoOk;
    } catch (e) {
      console.log(`on-chain check failed: ${e.message}`);
      ok = false;
    }
  } else if (report.anchor?.anchored === true) {
    console.log('on-chain check: SKIPPED — the anchored claim has no signature to check (counted as a failure above).');
  } else {
    console.log('on-chain check: report was not anchored (no signature) — hash check only.');
  }
  process.exit(ok ? 0 : 1);
}

if (!query) {
  console.error('usage: node cli.mjs <name|symbol|contract-address> [--anchor] [--out <dir>]\n       node cli.mjs --verify <report.json>');
  process.exit(2);
}

const cfg = loadConfig();
const report = await runDueDiligence(cfg, query, { anchor });
mkdirSync(outDir, { recursive: true });
const stamp = report.generatedAt.slice(0, 10);
const base = join(outDir, `${report.token.id}-${stamp}`);
writeFileSync(base + '-memo.md', toMarkdown(report));
writeFileSync(base + '-memo.html', toHtml(report));
writeFileSync(base + '-report.json', JSON.stringify(report, null, 2));
console.log(`\nWrote:\n  ${base}-memo.md\n  ${base}-memo.html\n  ${base}-report.json`);
