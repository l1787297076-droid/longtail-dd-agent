#!/usr/bin/env node
// Minimal demo server (zero dependencies).
//   GET /                 → search page
//   GET /api/dd?q=<query> → streams NDJSON: {"type":"log","msg":"[3/7] …"}
//                           progress lines, then a final
//                           {"type":"result","report":{…},"html":"…"}
//                           (or {"type":"error","error":"…"})
//   GET /api/dd?q=<query>&anchor=1 → also anchors the report hash on devnet
// Run:  node server.mjs   (PORT env, default 8734)

import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './src/config.mjs';
import { runDueDiligence } from './src/agent.mjs';
import { toHtml } from './src/memo.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const indexHtml = readFileSync(join(here, 'public', 'index.html'), 'utf8');
const cfg = loadConfig();
const port = Number(process.env.PORT || 8734);

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(indexHtml);
    return;
  }
  if (url.pathname === '/api/dd') {
    const q = url.searchParams.get('q') || '';
    const anchor = url.searchParams.get('anchor') === '1';
    if (!q.trim()) { res.writeHead(400, { 'content-type': 'application/json' }); res.end('{"error":"missing q"}'); return; }
    res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' });
    const send = (obj) => res.write(JSON.stringify(obj) + '\n');
    try {
      const report = await runDueDiligence(cfg, q, {
        anchor,
        log: (msg) => send({ type: 'log', msg }),
      });
      // The page embeds the memo HTML in an auto-height iframe (see index.html).
      send({ type: 'result', report, html: toHtml(report) });
    } catch (e) {
      send({ type: 'error', error: String(e.message || e) });
    }
    res.end();
    return;
  }
  res.writeHead(404); res.end('not found');
}).listen(port, () => console.log(`Long Tail due-diligence demo → http://localhost:${port}`));
