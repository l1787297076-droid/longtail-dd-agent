// Regression smoke tests for the core boundary logic. Run: npm test
// Covers: canonical-hash stability under key reordering, tamper detection,
// tiny-price formatting. The `--verify` CLI cases (all four samples,
// isolated environment, rejection branches) live in test/fixtures.mjs and
// run against a local stub RPC — the whole suite is offline.

import assert from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashReport, canonicalStringify } from '../src/agent.mjs';
import { fmt, fmtPrice } from '../src/analyze.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sampleName = readdirSync(join(root, 'reports')).find((f) => f.endsWith('-report.json'));
assert.ok(sampleName, 'a sample report exists in reports/');
const report = JSON.parse(readFileSync(join(root, 'reports', sampleName), 'utf8'));

// 1. Canonical hash is stable under deep key reordering (an external tool
//    re-saving the JSON must not change the hash).
const shuffle = (v) => {
  if (Array.isArray(v)) return v.map(shuffle);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, shuffle(x)]));
  }
  return v;
};
assert.equal(hashReport(shuffle(report)), report.reportHash, 'hash stable under key reordering');
assert.equal(canonicalStringify({ b: 1, a: { d: 4, c: 3 } }), '{"a":{"c":3,"d":4},"b":1}');

// 2. Tampering with any analysed number breaks the hash.
const tampered = JSON.parse(JSON.stringify(report));
tampered.market.priceUsd = (tampered.market.priceUsd || 0) + 1;
assert.notEqual(hashReport(tampered), report.reportHash, 'tampered report must not verify');

// 3. Formatting boundary cases (the round-1 "$0 price" bug class, plus the
//    round-3 unit-carry case: 999,999,999 must render 1.00B, not 1000.00M).
assert.equal(fmtPrice(0.00256), '0.00256');
assert.equal(fmtPrice(0), '0');
assert.equal(fmtPrice(5.13e-8), '0.0000000513');
assert.equal(fmt(1.5e12), '1.50T');
assert.equal(fmt(999999999), '1.00B');
assert.equal(fmt(999999), '1.00M');
assert.equal(fmt(NaN), 'n/a');
assert.equal(fmt(Infinity), 'n/a');
assert.equal(fmtPrice(NaN), 'n/a');
assert.equal(fmtPrice(Infinity), 'n/a');

console.log(`smoke tests passed (sample: ${sampleName})`);
