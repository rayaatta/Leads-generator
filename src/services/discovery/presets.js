// Built-in discovery search presets for Kampala, Uganda.
// Delegates to the canonical data module src/data/discovery-presets.js so the
// API, the discovery engine and the frontend share one preset matrix.
// Presets are search definitions only — no business records or statistics.

import {
  SEARCH_PRESETS,
  QUICK_PRESETS,
  QUALIFICATION_RULES,
  getPresetById,
  getDiscoveryPresetPayload,
} from '../../data/discovery-presets.js';

export const DEFAULT_CITY_SUFFIX = 'Kampala, Uganda';

// Keep a small helper for custom presets (category/location terms chosen by
// the user, not present in the built-in matrix).
export function buildDiscoveryQuery(category, location) {
  const cat = String(category || '').trim();
  const loc = String(location || '').trim();
  if (!cat || !loc) return '';
  const locPart = /\bkampala\b/i.test(loc) ? loc : `${loc}, ${DEFAULT_CITY_SUFFIX}`;
  return `${cat} in ${locPart}`;
}

const QUICK_IDS = new Set(QUICK_PRESETS.map((q) => q.preset_id));

export const BUILT_IN_PRESETS = SEARCH_PRESETS.map((preset) => ({
  id: preset.id,
  name: `${preset.category} in ${preset.location}`,
  category: preset.category,
  location: preset.location,
  category_id: preset.category_id,
  location_id: preset.location_id,
  keywords: [preset.category_id],
  query: preset.query,
  alternate_queries: preset.alternate_queries,
  service_fit: preset.service_fit,
  quick_pick: QUICK_IDS.has(preset.id),
  built_in: true,
}));

// Lead-level qualification criteria metadata (server-side rules live in
// src/services/leads/qualification-service.js).
export const QUALIFICATION_CRITERIA = [
  { key: 'no_website_verified', label: 'No website recorded and verified', weight: 35 },
  { key: 'no_website_unverified', label: 'No website recorded (not yet verified)', weight: 15 },
  { key: 'website_needs_improvement', label: 'Website exists but was flagged for improvement', weight: 20 },
  { key: 'website_exists', label: 'A website already exists', weight: -25 },
  { key: 'mobile_issue', label: 'Mobile usability problems recorded', weight: 10 },
  { key: 'missing_info', label: 'Important business info hard to find', weight: 8 },
  { key: 'missing_contact', label: 'No clear customer enquiry option', weight: 8 },
  { key: 'has_phone', label: 'Phone number recorded (reachable)', weight: 5 },
  { key: 'has_email', label: 'Email recorded (reachable)', weight: 4 },
  { key: 'has_website_url', label: 'Website URL recorded', weight: -10 },
  { key: 'icp_fit', label: 'Category matches ICP target industries', weight: 5 },
];

// Resolve either a canonical preset id (category--location) or a quick-pick id.
export function findBuiltInPreset(id) {
  if (!id) return null;
  const direct = getPresetById(id);
  if (direct) {
    return {
      id: direct.id,
      category: direct.category,
      location: direct.location,
      query: direct.query,
    };
  }
  const quick = QUICK_PRESETS.find((q) => q.id === id || q.preset_id === id);
  if (quick) {
    return {
      id: quick.preset_id,
      category: quick.category,
      location: quick.location,
      query: quick.query,
    };
  }
  return null;
}

export { QUICK_PRESETS, QUALIFICATION_RULES, getDiscoveryPresetPayload };
