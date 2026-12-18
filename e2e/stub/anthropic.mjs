#!/usr/bin/env node
// A stand-in for the Anthropic Messages API, for browser tests only. It answers the two
// build-time prompts (read the guide → spec; spec → map rules) with fixed, correct output
// for the document type named in the request, so the "guide → generated map → certify"
// flow runs deterministically and offline. It never runs outside `pnpm e2e`.

import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.argv[2] ?? 8798);
const load = (name) => JSON.parse(readFileSync(fileURLToPath(new URL(`./${name}.json`, import.meta.url)), 'utf8'));
const SPECS = load('specs');
const RULES = { 214: load('rules-214'), 204: load('rules-204') };

/** The transaction set a request is about, read from its prompt text. */
function documentType(text) {
  const match = /Transaction set: (\d{3})|"transactionSet":\s*"(\d{3})"/.exec(text);
  return match ? (match[1] ?? match[2]) : null;
}

createServer((req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'GET') return send(200, { ok: true });
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => {
    const body = JSON.parse(raw);
    const userText = body.messages
      .flatMap((m) => (Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]))
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n');
    const type = documentType(userText);
    const wantsRules = String(body.system).includes('transform rules');
    const answer = wantsRules ? RULES[type] : SPECS[type];
    if (!answer) {
      return send(400, { type: 'error', error: { type: 'invalid_request_error', message: `stub has no answer for ${type}` } });
    }
    send(200, {
      id: 'msg_stub',
      type: 'message',
      role: 'assistant',
      model: body.model,
      content: [{ type: 'text', text: JSON.stringify(answer) }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    });
  });
}).listen(PORT, '127.0.0.1', () => console.log(`anthropic stub on ${PORT}`));
