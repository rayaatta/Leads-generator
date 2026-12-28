import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Load .env from the project root (no-op if the file is absent).
dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

function trim(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function parseBool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

const nodeEnv = trim(process.env.NODE_ENV) || 'development';
const defaultDataFile = path.join(PROJECT_ROOT, 'data', 'db.json');

export const env = {
  nodeEnv,
  isProduction: nodeEnv === 'production',
  port: Number(process.env.PORT) || 3000,
  appUrl: trim(process.env.APP_URL) || `http://localhost:${Number(process.env.PORT) || 3000}`,

  // Local JSON data file. Override with DATA_FILE if you want to store data
  // somewhere else. Created automatically on first run.
  dataFile: trim(process.env.DATA_FILE)
    ? path.resolve(PROJECT_ROOT, trim(process.env.DATA_FILE))
    : defaultDataFile,

  cookieSecure: parseBool(process.env.COOKIE_SECURE, nodeEnv === 'production'),

  googlePlacesApiKey: trim(process.env.GOOGLE_PLACES_API_KEY),

  // Free web-search integrations. Exa is opt-in and restricted by the app to
  // one Lite request per agent run; SearXNG uses public community instances.
  search: {
    exaApiKey: trim(process.env.EXA_API_KEY),
    exaFreeTierEnabled: parseBool(process.env.EXA_FREE_TIER_ENABLED, false),
    searxngEnabled: parseBool(process.env.SEARXNG_ENABLED, true),
    searxngInstances: trim(process.env.SEARXNG_INSTANCES),
  },

  ai: {
    provider: trim(process.env.AI_PROVIDER).toLowerCase(),
    apiKey: trim(process.env.AI_API_KEY),
    model: trim(process.env.AI_MODEL),
    baseUrl: trim(process.env.AI_BASE_URL),
  },
};

export function isGooglePlacesConfigured() {
  return Boolean(env.googlePlacesApiKey);
}

export function isAiConfigured() {
  return Boolean(env.ai.provider && env.ai.apiKey && env.ai.model);
}

// Safe, secret-free configuration status for Settings / health endpoints.
export function getConfigStatus() {
  return {
    storage: {
      type: 'json-file',
      configured: true,
      // Do not return the on-disk path from the public health endpoint.
      file_backed: true,
      message: 'Local JSON file storage is active. No database or Supabase account is required.',
    },
    googlePlaces: {
      configured: isGooglePlacesConfigured(),
      provider: 'Google Places API (New) — Text Search',
      setup_steps: [
        'Enable "Places API (New)" in Google Cloud Console.',
        'Create an API key restricted to the Places API (New).',
        'Set GOOGLE_PLACES_API_KEY on the server (never in the browser).',
      ],
      message: isGooglePlacesConfigured()
        ? 'Google Places discovery enabled.'
        : 'GOOGLE_PLACES_API_KEY is not set. Business discovery is disabled; manual entry and CSV import still work.',
    },
    freeSearch: {
      configured: env.search.searxngEnabled || (env.search.exaFreeTierEnabled && Boolean(env.search.exaApiKey)),
      searxng_enabled: env.search.searxngEnabled,
      exa_free_starter_enabled: env.search.exaFreeTierEnabled && Boolean(env.search.exaApiKey),
      message: [
        env.search.searxngEnabled ? 'SearXNG public search fallback is enabled.' : 'SearXNG public search is disabled.',
        env.search.exaFreeTierEnabled && env.search.exaApiKey ? 'Exa Free Starter is enabled (one Lite query per run).' : 'Exa Free Starter is optional and currently disabled.',
      ].join(' '),
    },
    aiOutreach: {
      configured: isAiConfigured(),
      provider: isAiConfigured() ? env.ai.provider : null,
      message: isAiConfigured()
        ? `AI provider "${env.ai.provider}" configured.`
        : 'AI provider is not configured. Outreach uses the built-in template fallback.',
    },
  };
}
