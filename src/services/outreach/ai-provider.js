import { env, isAiConfigured } from '../../config/environment.js';
import { ApiError } from '../../utils/http.js';

// Pluggable AI provider adapter. To add a provider, add an adapter function
// to the ADAPTERS map. The rest of the app only calls `generateWithAi()`.
// The provider endpoint is configured by the operator via env vars — never by
// user input — and is validated to avoid pointing at private/internal hosts.

const BLOCKED_HOST = /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/i;

function validateBaseUrl(raw) {
  if (!raw) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new ApiError(500, 'AI_MISCONFIGURED', 'AI_BASE_URL is not a valid URL.');
  }
  if (url.protocol !== 'https:') {
    throw new ApiError(500, 'AI_MISCONFIGURED', 'AI_BASE_URL must use https.');
  }
  if (BLOCKED_HOST.test(url.hostname)) {
    throw new ApiError(500, 'AI_MISCONFIGURED', 'AI_BASE_URL points to a blocked host.');
  }
  return url.toString().replace(/\/+$/, '');
}

function extractJson(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { return JSON.parse(trimmed.slice(start, end + 1)); } catch { return null; }
    }
    return null;
  }
}

async function callOpenAiCompatible({ system, prompt }) {
  const base = validateBaseUrl(env.ai.baseUrl) || 'https://api.openai.com/v1';
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.ai.apiKey}`,
    },
    body: JSON.stringify({
      model: env.ai.model,
      temperature: 0.4,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`AI provider returned HTTP ${res.status}`);
  const json = await res.json();
  return json?.choices?.[0]?.message?.content || '';
}

async function callAnthropic({ system, prompt }) {
  const base = validateBaseUrl(env.ai.baseUrl) || 'https://api.anthropic.com/v1';
  const res = await fetch(`${base}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': env.ai.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: env.ai.model,
      max_tokens: 1400,
      temperature: 0.4,
      system,
      messages: [{ role: 'user', content: prompt }],
    }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`AI provider returned HTTP ${res.status}`);
  const json = await res.json();
  const blocks = Array.isArray(json?.content) ? json.content : [];
  return blocks.map((b) => b?.text || '').join('\n');
}

const ADAPTERS = {
  openai: callOpenAiCompatible,
  'openai-compatible': callOpenAiCompatible,
  anthropic: callAnthropic,
};

export function getAdapterName() {
  return env.ai.provider;
}

/**
 * Ask the configured AI provider for outreach drafts.
 * Returns parsed JSON object or throws; callers fall back to templates.
 */
export async function generateWithAi({ system, prompt }) {
  if (!isAiConfigured()) {
    throw new ApiError(503, 'AI_NOT_CONFIGURED', 'AI provider is not configured.');
  }
  const adapter = ADAPTERS[env.ai.provider];
  if (!adapter) {
    throw new ApiError(500, 'AI_PROVIDER_UNSUPPORTED', `Unsupported AI_PROVIDER "${env.ai.provider}".`);
  }
  const text = await adapter({ system, prompt });
  const parsed = extractJson(text);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('AI provider returned an unreadable response.');
  }
  return parsed;
}
