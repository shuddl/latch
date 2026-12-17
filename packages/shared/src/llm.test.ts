import { describe, it, expect } from 'vitest';
import { createAnthropicClient, DEFAULT_ANTHROPIC_MODEL, parseJsonLoose } from './llm';

describe('parseJsonLoose', () => {
  it('parses a bare JSON object', () => {
    expect(parseJsonLoose('{"a":1}')).toEqual({ a: 1 });
  });
  it('strips code fences', () => {
    expect(parseJsonLoose('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  it('ignores leading and trailing prose', () => {
    expect(parseJsonLoose('Sure! Here you go:\n{"a":[1,2]}\nHope that helps.')).toEqual({ a: [1, 2] });
  });
  it('handles braces inside strings', () => {
    expect(parseJsonLoose('{"note":"a } b"}')).toEqual({ note: 'a } b' });
  });
  it('throws on non-JSON', () => {
    expect(() => parseJsonLoose('no json here')).toThrow();
  });
});

describe('createAnthropicClient', () => {
  const message = (text: string, stop_reason = 'end_turn') => ({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: DEFAULT_ANTHROPIC_MODEL,
    content: [{ type: 'text', text }],
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  });
  /** A fetch stand-in that records the request and returns a canned reply. */
  function fakeFetch(status: number, body: unknown) {
    const calls: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
    const impl = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      calls.push({
        url: String(input),
        headers: new Headers(init?.headers),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    return { impl, calls };
  }
  const client = (f: typeof fetch, model?: string) =>
    createAnthropicClient({ apiKey: 'test-key', fetchImpl: f, ...(model ? { model } : {}) });

  it('sends the system prompt, the user text and returns the parsed JSON', async () => {
    const { impl, calls } = fakeFetch(200, message('{"ok":true}'));
    expect(await client(impl).extractJson({ system: 'S', user: 'U' })).toEqual({ ok: true });
    const req = calls[0]!;
    expect(req.url).toMatch(/\/v1\/messages/);
    expect(req.body['model']).toBe(DEFAULT_ANTHROPIC_MODEL);
    expect(String(req.body['system'])).toContain('S');
    expect(req.body['messages']).toEqual([{ role: 'user', content: [{ type: 'text', text: 'U' }] }]);
    // Refusal fallbacks are requested on the default model.
    expect(req.body['fallbacks']).toBe('default');
    expect(req.headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
  });

  it('puts a PDF before the text as a base64 document block', async () => {
    const { impl, calls } = fakeFetch(200, message('[]'));
    await client(impl).extractJson({
      system: 'S',
      user: 'Read the guide',
      documents: [{ mediaType: 'application/pdf', base64: 'JVBERi0=' }],
    });
    const content = (calls[0]!.body['messages'] as { content: unknown[] }[])[0]!.content;
    expect(content).toEqual([
      { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBERi0=' } },
      { type: 'text', text: 'Read the guide' },
    ]);
  });

  it('sends a plain request (no fallbacks) when the model is overridden', async () => {
    const { impl, calls } = fakeFetch(200, message('{}'));
    await client(impl, 'claude-sonnet-5-5').extractJson({ system: 'S', user: 'U' });
    expect(calls[0]!.body['model']).toBe('claude-sonnet-5-5');
    expect(calls[0]!.body).not.toHaveProperty('fallbacks');
  });

  it('turns a refusal into a plain error instead of parsing its text', async () => {
    const { impl } = fakeFetch(200, message('', 'refusal'));
    await expect(client(impl).extractJson({ system: 'S', user: 'U' })).rejects.toThrow(/declined/);
  });

  it('reports a cut-off response rather than returning truncated JSON', async () => {
    const { impl } = fakeFetch(200, message('{"a":', 'max_tokens'));
    await expect(client(impl).extractJson({ system: 'S', user: 'U' })).rejects.toThrow(/cut off/);
  });

  it('maps a rejected API key to a plain message that leaks nothing', async () => {
    const { impl } = fakeFetch(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key test-key' } });
    const err = await client(impl).extractJson({ system: 'S', user: 'U' }).then(
      () => new Error('expected a rejection'),
      (e: unknown) => (e instanceof Error ? e : new Error(String(e))),
    );
    expect(err.message).toBe('The AI service rejected the configured API key.');
    expect(err.message).not.toContain('test-key');
  });
});
