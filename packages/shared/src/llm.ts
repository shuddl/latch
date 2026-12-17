// The single seam for build-time AI (CLAUDE.md §2.2: LLMs at build/heal time only,
// never in the per-transaction runtime). Everything that needs the model depends on
// this interface, so the spec ingestor, map generator, and heal patcher are testable
// with a fake client — and the Verification Engine, not the model, remains the gate.

import Anthropic from '@anthropic-ai/sdk';
import { LatchError } from './errors';

/** A PDF handed to the model as-is (the model reads tables and layout directly). */
export interface LlmDocument {
  mediaType: 'application/pdf';
  /** Base64 of the file bytes, no line breaks. */
  base64: string;
}

export interface LlmExtractOptions {
  system: string;
  user: string;
  /** Documents the model should read before the user text (e.g. a companion-guide PDF). */
  documents?: LlmDocument[];
  maxTokens?: number;
}

/** Returns a parsed-but-unvalidated JSON value; the caller validates with Zod. */
export interface LlmClient {
  extractJson(opts: LlmExtractOptions): Promise<unknown>;
}

/** Pull the first JSON object/array out of a model response, tolerating code fences. */
export function parseJsonLoose(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fenced?.[1] ?? text).trim();
  const start = body.search(/[[{]/);
  if (start < 0) throw new LatchError('INTERNAL', 'Model did not return JSON');
  // Walk to the matching closing bracket so trailing prose is ignored.
  const open = body[start]!;
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < body.length; i++) {
    const ch = body[i]!;
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(body.slice(start, i + 1));
        } catch (e) {
          throw new LatchError('INTERNAL', `Model returned invalid JSON: ${String(e)}`);
        }
      }
    }
  }
  throw new LatchError('INTERNAL', 'Model returned truncated JSON');
}

export interface AnthropicConfig {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

/** The model used for build/heal-time extraction unless ANTHROPIC_MODEL overrides it. */
export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';

/** Room for the model's reasoning plus a full rule set; non-streaming keeps this under
 *  HTTP timeouts. Reasoning counts toward the limit, so a low ceiling truncates the JSON. */
const DEFAULT_MAX_TOKENS = 16_000;

/** Lets the API re-run a request on a fallback model if a safety classifier declines it. */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

// Build/heal-time only. Uses the official SDK (fetch-based, runs on Workers).
export function createAnthropicClient(cfg: AnthropicConfig): LlmClient {
  const model = cfg.model ?? DEFAULT_ANTHROPIC_MODEL;
  const client = new Anthropic({
    apiKey: cfg.apiKey,
    ...(cfg.baseUrl ? { baseURL: cfg.baseUrl } : {}),
    ...(cfg.fetchImpl ? { fetch: cfg.fetchImpl } : {}),
  });
  return {
    async extractJson({ system, user, documents = [], maxTokens = DEFAULT_MAX_TOKENS }: LlmExtractOptions): Promise<unknown> {
      let response: Anthropic.Beta.BetaMessage;
      try {
        response = await client.beta.messages.create({
          model,
          max_tokens: maxTokens,
          // LATCH-ASSUMPTION: refusal fallbacks are requested only on the default model,
          // which is known to accept the parameter; an overridden model is sent a plain request.
          ...(model === DEFAULT_ANTHROPIC_MODEL ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {}),
          system: `${system}\n\nRespond with ONLY a single JSON value — no prose, no code fences.`,
          messages: [
            {
              role: 'user',
              content: [
                // Documents come before the text that asks about them.
                ...documents.map((d) => ({
                  type: 'document' as const,
                  source: { type: 'base64' as const, media_type: d.mediaType, data: d.base64 },
                })),
                { type: 'text' as const, text: user },
              ],
            },
          ],
        });
      } catch (e) {
        // Most specific first; never surface raw SDK errors or request contents.
        if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
          throw new LatchError('INTERNAL', 'The AI service rejected the configured API key.', { status: 502 });
        }
        if (e instanceof Anthropic.RateLimitError) {
          throw new LatchError('INTERNAL', 'The AI service is rate-limiting requests; try again shortly.', { status: 503 });
        }
        if (e instanceof Anthropic.BadRequestError) {
          throw new LatchError('INTERNAL', 'The AI service could not read that request (the guide may be too large or not a valid PDF).', { status: 502 });
        }
        if (e instanceof Anthropic.APIConnectionError) {
          throw new LatchError('INTERNAL', 'Could not reach the AI service.', { status: 502 });
        }
        if (e instanceof Anthropic.APIError) {
          throw new LatchError('INTERNAL', `The AI service returned an error (${e.status ?? 'unknown'}).`, { status: 502 });
        }
        throw e;
      }
      // Always check why generation stopped before reading the content.
      if (response.stop_reason === 'refusal') {
        throw new LatchError('INTERNAL', 'The AI service declined to process this guide.', { status: 502 });
      }
      if (response.stop_reason === 'max_tokens') {
        throw new LatchError('INTERNAL', 'The AI response was cut off before it finished; try again.', { status: 502 });
      }
      const text = response.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
      return parseJsonLoose(text);
    },
  };
}
