#!/usr/bin/env node
// Generate a Solana devnet keypair for report anchoring.
// Stored OUTSIDE the repo at ~/.longtail-solana/devnet-keypair.json (mode 600).
// This wallet only ever holds devnet SOL (no real value).

import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { generateKeypair } from '../src/solana.mjs';

const path = process.env.SOLANA_KEYPAIR_PATH || join(homedir(), '.longtail-solana', 'devnet-keypair.json');
if (existsSync(path)) {
  console.log(`Keypair already exists at ${path} — not overwriting.`);
  process.exit(0);
}
const kp = generateKeypair();
mkdirSync(dirname(path), { recursive: true });
writeFileSync(path, JSON.stringify([...kp.secret]), { mode: 0o600 });
console.log(`Wrote devnet keypair to ${path}`);
console.log(`Public address: ${kp.address}`);
console.log('Fund it with devnet SOL at https://faucet.solana.com — when anchoring, the agent also tries the RPC requestAirdrop automatically, but the cluster faucet is rate-limited/closed at times, so the web faucet is the reliable path.');
