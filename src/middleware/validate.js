import {
  ACTIVITY_TYPES,
  ASSESSMENT_KEYS,
  BUSINESS_TYPES,
  FOLLOW_UP_STATUSES,
  LEAD_STAGES,
  SIGNAL_SOURCE_TYPES,
  SIGNAL_STATUSES,
  SIGNAL_STRENGTHS,
  SOURCE_TYPES,
  TARGET_CONDITIONS,
  TARGET_SERVICES,
  WEBSITE_STATUSES,
} from '../config/constants.js';
import { QUALIFICATION_STATUSES } from '../services/leads/qualification-service.js';

// Only non-Google metadata may be stored on a lead from discovery.
export const SOURCE_METADATA_KEYS = [
  'preset_id', 'preset_name', 'query', 'category', 'location', 'source_label', 'captured_at',

  'website_lookup_url', 'website_lookup_status', 'website_lookup_confidence', 'website_lookup_checked_at',
];
import { buildDiscoveryQuery } from '../services/discovery/query-builder.js';

// Input validation & sanitisation helpers.
// Every route validates input BEFORE touching the database, and only
// whitelisted fields are ever written. owner_id and opportunity_score are
// NEVER accepted from the client.

const EMAIL_RE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;
const PHONE_RE = /^[+0-9()\-\s.]{7,24}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUUID(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

function cleanString(value, max = 500) {
  if (value === undefined || value === null) return '';
  return String(value).trim().slice(0, max);
}

function isHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function validateAuthInput(body, { signup = false } = {}) {
  const errors = {};
  const email = cleanString(body?.email, 254).toLowerCase();
  const password = typeof body?.password === 'string' ? body.password : '';
  const name = cleanString(body?.name, 100);

  if (!email || !EMAIL_RE.test(email)) errors.email = 'Enter a valid email address.';
  if (!password || password.length < 8) errors.password = 'Password must be at least 8 characters.';
  if (password.length > 128) errors.password = 'Password is too long.';
  if (signup && !name) errors.name = 'Name is required.';

  return { ok: Object.keys(errors).length === 0, errors, value: { email, password, name } };
}

export function validateLeadInput(body, { partial = false } = {}) {
  const errors = {};
  const input = body && typeof body === 'object' ? body : {};
  const value = {};

  const strFields = {
    business_name: 200,
    category: 100,
    category_group: 60,
    area: 100,
    address: 300,
    phone: 40,
    phone_normalized: 40,
    email: 254,
    website_url: 500,
    social_url: 500,
    source_url: 500,
    license_status: 200,
    notes: 5000,
    assessment_notes: 3000,
    proposal_notes: 3000,
    decision_maker_name: 150,
    decision_maker_title: 120,
    decision_maker_source_url: 500,
  };

  for (const [field, max] of Object.entries(strFields)) {
    if (input[field] !== undefined) {
      const v = cleanString(input[field], max);
      value[field] = v === '' ? null : v;
    } else if (!partial && ['business_name', 'category', 'area'].includes(field)) {
      value[field] = null;
    }
  }

  if (!partial || input.business_name !== undefined) {
    if (!value.business_name || value.business_name.length < 2) {
      errors.business_name = 'Business name is required (at least 2 characters).';
    }
  }
  if (!partial || input.category !== undefined) {
    if (!value.category) errors.category = 'Category is required.';
  }
  if (!partial || input.area !== undefined) {
    if (!value.area) errors.area = 'Location / area is required.';
  }

  if (value.email && !EMAIL_RE.test(value.email)) errors.email = 'Enter a valid email address.';
  if (value.phone && !PHONE_RE.test(value.phone)) errors.phone = 'Enter a valid phone number (digits, spaces, + allowed).';

  for (const urlField of ['website_url', 'social_url', 'source_url', 'decision_maker_source_url']) {
    if (value[urlField] && !isHttpUrl(value[urlField])) {
      errors[urlField] = 'Enter a full URL starting with http:// or https://.';
    }
  }

  if (input.source_type !== undefined) {
    if (!SOURCE_TYPES.includes(input.source_type)) errors.source_type = 'Invalid source type.';
    else value.source_type = input.source_type;
  }

  // Optional intent-signal metadata (signals inbox / capture upgrade).
  if (input.intent_signal !== undefined) {
    const v = cleanString(input.intent_signal, 2000);
    value.intent_signal = v === '' ? null : v;
  }
  if (input.signal_date !== undefined) {
    if (input.signal_date === null || input.signal_date === '') {
      value.signal_date = null;
    } else {
      const d = new Date(input.signal_date);
      if (Number.isNaN(d.getTime())) errors.signal_date = 'Signal date is invalid.';
      else value.signal_date = d.toISOString();
    }
  }
  if (input.intent_score !== undefined) {
    if (input.intent_score === null || input.intent_score === '') {
      value.intent_score = null;
    } else {
      const n = Number(input.intent_score);
      if (!Number.isFinite(n) || n < 0 || n > 100) errors.intent_score = 'Intent score must be between 0 and 100.';
      else value.intent_score = Math.round(n);
    }
  }
  if (input.not_a_fit_reason !== undefined) {
    const v = cleanString(input.not_a_fit_reason, 500);
    value.not_a_fit_reason = v === '' ? null : v;
  }

  if (input.website_status !== undefined) {
    if (!WEBSITE_STATUSES.includes(input.website_status)) errors.website_status = 'Invalid website status.';
    else value.website_status = input.website_status;
  }
  if (input.has_whatsapp !== undefined) {
    if (typeof input.has_whatsapp !== 'boolean') errors.has_whatsapp = 'has_whatsapp must be true or false.';
    else value.has_whatsapp = input.has_whatsapp;
  }
  if (input.last_review_date !== undefined) {
    if (input.last_review_date === null || input.last_review_date === '') {
      value.last_review_date = null;
    } else {
      const d = new Date(input.last_review_date);
      if (Number.isNaN(d.getTime())) errors.last_review_date = 'Last review date is invalid.';
      else value.last_review_date = d.toISOString();
    }
  }

  if (input.stage !== undefined) {
    if (!LEAD_STAGES.includes(input.stage)) errors.stage = 'Invalid lead stage.';
    else value.stage = input.stage;
  }

  if (input.verified_at !== undefined) {
    if (input.verified_at === null || input.verified_at === '') {
      value.verified_at = null;
    } else {
      const d = new Date(input.verified_at);
      if (Number.isNaN(d.getTime())) errors.verified_at = 'Verified date is invalid.';
      else value.verified_at = d.toISOString();
    }
  }

  for (const field of ['contact_verified_at', 'decision_maker_verified_at']) {
    if (input[field] !== undefined) {
      if (input[field] === null || input[field] === '') {
        value[field] = null;
      } else {
        const d = new Date(input[field]);
        if (Number.isNaN(d.getTime())) errors[field] = 'Verification date is invalid.';
        else value[field] = d.toISOString();
      }
    }
  }

  if (input.do_not_contact !== undefined) {
    if (typeof input.do_not_contact !== 'boolean') errors.do_not_contact = 'do_not_contact must be true or false.';
    else value.do_not_contact = input.do_not_contact;
  }

  if (input.website_assessment !== undefined) {
    if (!input.website_assessment || typeof input.website_assessment !== 'object' || Array.isArray(input.website_assessment)) {
      errors.website_assessment = 'Website assessment must be an object of checkbox values.';
    } else {
      const clean = {};
      for (const key of ASSESSMENT_KEYS) {
        if (input.website_assessment[key] !== undefined) clean[key] = Boolean(input.website_assessment[key]);
      }
      value.website_assessment = clean;
    }
  }

  if (input.proposal_amount !== undefined) {
    if (input.proposal_amount === null || input.proposal_amount === '') {
      value.proposal_amount = null;
    } else {
      const n = Number(input.proposal_amount);
      if (!Number.isFinite(n) || n < 0 || n > 1_000_000_000) errors.proposal_amount = 'Enter a valid non-negative amount.';
      else value.proposal_amount = n;
    }
  }

  if (input.place_id !== undefined) {
    const placeId = cleanString(input.place_id, 300);
    if (placeId) value.place_id = placeId;
  }

  if (input.confirm_duplicate !== undefined) value.confirm_duplicate = Boolean(input.confirm_duplicate);

  // Lead source metadata (from discovery presets/searches; never Google content).
  if (input.source_preset_id !== undefined) {
    value.source_preset_id = cleanString(input.source_preset_id, 100) || null;
  }
  if (input.source_query !== undefined) {
    value.source_query = cleanString(input.source_query, 300) || null;
  }
  if (input.source_metadata !== undefined) {
    if (!input.source_metadata || typeof input.source_metadata !== 'object' || Array.isArray(input.source_metadata)) {
      errors.source_metadata = 'Source metadata must be an object.';
    } else {
      const clean = {};
      for (const key of SOURCE_METADATA_KEYS) {
        if (input.source_metadata[key] !== undefined && input.source_metadata[key] !== null) {
          const v = cleanString(input.source_metadata[key], 300);
          if (v) clean[key] = v;
        }
      }
      value.source_metadata = clean;
    }
  }

  if (input.qualification_status !== undefined) {
    if (!QUALIFICATION_STATUSES.includes(input.qualification_status)) {
      errors.qualification_status = 'Invalid qualification status.';
    } else {
      value.qualification_status = input.qualification_status;
    }
  }

  return { ok: Object.keys(errors).length === 0, errors, value };
}

export function validatePresetInput(body, { partial = false } = {}) {
  const errors = {};
  const input = body && typeof body === 'object' ? body : {};
  const value = {};

  if (!partial || input.name !== undefined) {
    const name = cleanString(input.name, 120);
    if (name.length < 2) errors.name = 'Preset name is required (at least 2 characters).';
    value.name = name;
  }
  if (!partial || input.category !== undefined) {
    const category = cleanString(input.category, 120);
    if (!category) errors.category = 'Category is required.';
    value.category = category;
  }
  if (!partial || input.location !== undefined) {
    const location = cleanString(input.location, 120);
    if (!location) errors.location = 'Location is required.';
    value.location = location;
  }
  if (input.keywords !== undefined) {
    value.keywords = cleanStringArray(input.keywords, null, 'keywords', errors, { max: 20 }) || [];
  }
  if (input.qualification_rules !== undefined) {
    if (!input.qualification_rules || typeof input.qualification_rules !== 'object' || Array.isArray(input.qualification_rules)) {
      errors.qualification_rules = 'Qualification rules must be an object.';
    } else {
      value.qualification_rules = input.qualification_rules;
    }
  }
  if (input.is_active !== undefined) {
    if (typeof input.is_active !== 'boolean') errors.is_active = 'is_active must be true or false.';
    else value.is_active = input.is_active;
  }

  return { ok: Object.keys(errors).length === 0, errors, value };
}

export function validateSavedSearchInput(body, { partial = false } = {}) {
  const errors = {};
  const input = body && typeof body === 'object' ? body : {};
  const value = {};

  if (!partial || input.name !== undefined) {
    const name = cleanString(input.name, 120);
    if (name.length < 2) errors.name = 'Saved search name is required (at least 2 characters).';
    value.name = name;
  }
  if (!partial || input.preset_id !== undefined) {
    if (input.preset_id !== undefined && input.preset_id !== null && input.preset_id !== '') {
      value.preset_id = cleanString(input.preset_id, 100);
    } else if (!partial) {
      value.preset_id = null;
    }
  }
  if (!partial || input.category !== undefined) {
    const category = cleanString(input.category, 120);
    if (!category) errors.category = 'Category is required.';
    value.category = category;
  }
  if (!partial || input.location !== undefined) {
    const location = cleanString(input.location, 120);
    if (!location) errors.location = 'Location is required.';
    value.location = location;
  }
  if (!partial || input.query !== undefined) {
    const query = cleanString(input.query, 300);
    if (!partial && !query && !value.preset_id) {
      errors.query = 'A search query is required (or provide a preset_id).';
    }
    if (query) value.query = query;
  }
  if (input.filters !== undefined) {
    if (!input.filters || typeof input.filters !== 'object' || Array.isArray(input.filters)) {
      errors.filters = 'Filters must be an object.';
    } else {
      value.filters = input.filters;
    }
  }
  if (input.is_pinned !== undefined) {
    if (typeof input.is_pinned !== 'boolean') errors.is_pinned = 'is_pinned must be true or false.';
    else value.is_pinned = input.is_pinned;
  }

  return { ok: Object.keys(errors).length === 0, errors, value };
}

export function validateActivityInput(body) {
  const errors = {};
  const value = {};
  const allowed = ['note', 'call', 'whatsapp', 'email', 'meeting', 'proposal', 'other'];
  const type = cleanString(body?.activity_type, 40);
  if (!allowed.includes(type)) errors.activity_type = 'Choose a valid activity type.';
  value.activity_type = type;

  const description = cleanString(body?.description, 3000);
  if (!description) errors.description = 'Description is required.';
  value.description = description;

  const channel = cleanString(body?.channel, 40);
  value.channel = channel || null;

  if (body?.stage !== undefined && body.stage !== '') {
    if (!LEAD_STAGES.includes(body.stage)) errors.stage = 'Invalid stage.';
    else value.stage = body.stage;
  }

  return { ok: Object.keys(errors).length === 0, errors, value };
}

export function validateFollowUpInput(body, { partial = false } = {}) {
  const errors = {};
  const input = body && typeof body === 'object' ? body : {};
  const value = {};

  if (!partial) {
    if (!isUUID(input.lead_id)) errors.lead_id = 'A valid lead is required.';
    else value.lead_id = input.lead_id;

    const title = cleanString(input.title, 200);
    if (!title) errors.title = 'Title is required.';
    value.title = title;

    const due = new Date(input.due_at);
    if (!input.due_at || Number.isNaN(due.getTime())) errors.due_at = 'A valid due date/time is required.';
    else value.due_at = due.toISOString();
  } else {
    if (input.title !== undefined) {
      const title = cleanString(input.title, 200);
      if (!title) errors.title = 'Title cannot be empty.';
      value.title = title;
    }
    if (input.due_at !== undefined) {
      const due = new Date(input.due_at);
      if (Number.isNaN(due.getTime())) errors.due_at = 'A valid due date/time is required.';
      else value.due_at = due.toISOString();
    }
    if (input.status !== undefined) {
      if (!FOLLOW_UP_STATUSES.includes(input.status)) errors.status = 'Invalid status.';
      else value.status = input.status;
    }
  }

  if (input.notes !== undefined) {
    value.notes = cleanString(input.notes, 2000) || null;
  }

  return { ok: Object.keys(errors).length === 0, errors, value };
}

function cleanStringArray(value, allowed, field, errors, { max = 40 } = {}) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    errors[field] = 'Must be a list of values.';
    return undefined;
  }
  const clean = [...new Set(value.map((v) => cleanString(v, 100)).filter(Boolean))];
  if (clean.length > max) errors[field] = `Too many values (max ${max}).`;
  if (allowed && clean.some((v) => !allowed.includes(v))) {
    errors[field] = 'One or more values are not allowed.';
    return undefined;
  }
  return clean;
}

export function validateIcpInput(body, { partial = false } = {}) {
  const errors = {};
  const input = body && typeof body === 'object' ? body : {};
  const value = {};

  if (!partial || input.profile_name !== undefined) {
    const name = cleanString(input.profile_name, 120) || 'Default ICP';
    if (name.length < 2) errors.profile_name = 'Profile name is too short.';
    value.profile_name = name;
  }

  const industries = cleanStringArray(input.industries ?? (partial ? undefined : []), null, 'industries', errors);
  if (industries !== undefined) value.industries = industries;
  const locations = cleanStringArray(input.locations ?? (partial ? undefined : []), null, 'locations', errors);
  if (locations !== undefined) value.locations = locations;
  const conditions = cleanStringArray(
    input.target_conditions ?? (partial ? undefined : []), TARGET_CONDITIONS, 'target_conditions', errors
  );
  if (conditions !== undefined) value.target_conditions = conditions;
  const services = cleanStringArray(
    input.target_services ?? (partial ? undefined : []), TARGET_SERVICES, 'target_services', errors
  );
  if (services !== undefined) value.target_services = services;
  const businessTypes = cleanStringArray(
    input.target_business_types ?? (partial ? undefined : []), BUSINESS_TYPES, 'target_business_types', errors
  );
  if (businessTypes !== undefined) value.target_business_types = businessTypes;

  return { ok: Object.keys(errors).length === 0, errors, value };
}

export function validateDiscoveryInput(body) {
  const errors = {};
  const input = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  // Discovery fields must be plain strings (reject objects/arrays/numbers so
  // coercions like String(['x']) cannot smuggle unexpected values into queries).
  const readText = (field, max) => {
    const raw = input[field];
    if (raw === undefined || raw === null) return '';
    if (typeof raw !== 'string') {
      errors[field] = 'Must be text.';
      return '';
    }
    const trimmed = raw.trim();
    if (trimmed.length > max) {
      errors[field] = `Must be ${max} characters or fewer.`;
      return '';
    }
    return trimmed;
  };

  const category = readText('category', 120);
  const location = readText('location', 120);
  if (!category && !errors.category) errors.category = 'Category is required.';
  if (!location && !errors.location) errors.location = 'Location is required.';
  const pageToken = readText('page_token', 2000) || null;
  const customCategory = readText('custom_category', 120);
  const customLocation = readText('custom_location', 120);
  const categoryIsOther = category.toLowerCase() === 'other';
  const locationIsOther = location.toLowerCase() === 'other';
  if (categoryIsOther && !customCategory && !errors.custom_category) errors.custom_category = 'Enter a custom category term.';
  if (locationIsOther && !customLocation && !errors.custom_location) errors.custom_location = 'Enter a custom location.';

  const effectiveCategory = categoryIsOther ? customCategory : category;
  const effectiveLocation = locationIsOther ? customLocation : location;
  const query = buildDiscoveryQuery(effectiveCategory, effectiveLocation);

  return {
    ok: Object.keys(errors).length === 0,
    errors,
    value: { category: effectiveCategory, location: effectiveLocation, page_token: pageToken, query },
  };
}

export function validateCaptureInput(body) {
  const errors = {};
  const input = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  const url = cleanString(input.url, 2000);
  const text = cleanString(input.text ?? input.raw_text ?? input.content, 10000);
  const explicitSourceUrl = cleanString(input.source_url, 2000);

  if (!url && !text) errors.url = 'Paste a URL or some text to capture.';
  if (url && !isHttpUrl(url)) errors.url = 'Enter a full URL starting with http:// or https://.';
  if (explicitSourceUrl && !isHttpUrl(explicitSourceUrl)) {
    errors.source_url = 'Enter a full URL starting with http:// or https://.';
  }

  let sourceType = cleanString(input.source_type, 40) || 'quick_capture';
  if (input.source_type !== undefined && !SIGNAL_SOURCE_TYPES.includes(sourceType)) {
    errors.source_type = 'Invalid source type.';
    sourceType = 'quick_capture';
  }

  const value = {
    url,
    text,
    source_url: explicitSourceUrl || url || null,
    source_name: cleanString(input.source_name, 200),
    title: cleanString(input.title, 300),
    snippet: cleanString(input.snippet, 3000),
    source_type: sourceType,
  };

  if (input.signal_date !== undefined && input.signal_date !== null && input.signal_date !== '') {
    const d = new Date(input.signal_date);
    if (Number.isNaN(d.getTime())) errors.signal_date = 'Signal date is invalid.';
    else value.signal_date = d.toISOString();
  }

  return { ok: Object.keys(errors).length === 0, errors, value };
}

export function validateSignalUpdateInput(body) {
  const errors = {};
  const input = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const value = {};

  if (input.status !== undefined) {
    if (!SIGNAL_STATUSES.includes(input.status)) errors.status = 'Invalid signal status.';
    else value.status = input.status;
  }
  if (input.dismiss_reason !== undefined || input.reason !== undefined) {
    value.dismiss_reason = cleanString(input.dismiss_reason ?? input.reason, 500) || null;
  }
  if (input.signal_strength !== undefined) {
    if (!SIGNAL_STRENGTHS.includes(input.signal_strength)) errors.signal_strength = 'Invalid signal strength.';
    else value.signal_strength = input.signal_strength;
  }

  return { ok: Object.keys(errors).length === 0, errors, value };
}

export function validateAgentSettingsInput(body, { partial = true } = {}) {
  const errors = {};
  const input = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const value = {};

  if (input.enabled !== undefined) {
    if (typeof input.enabled !== 'boolean') errors.enabled = 'enabled must be true or false.';
    else value.enabled = input.enabled;
  }

  if (input.run_time !== undefined) {
    const runTime = cleanString(input.run_time, 5);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(runTime)) {
      errors.run_time = 'Use 24-hour HH:MM time, for example 08:00.';
    } else {
      value.run_time = runTime;
    }
  }

  if (input.max_candidates !== undefined) {
    const n = Number(input.max_candidates);
    if (!Number.isInteger(n) || n < 1 || n > 500) {
      errors.max_candidates = 'max_candidates must be a whole number between 1 and 500.';
    } else {
      value.max_candidates = n;
    }
  }

  if (input.sources !== undefined) {
    const sources = cleanStringArray(input.sources, SIGNAL_SOURCE_TYPES, 'sources', errors, { max: 20 });
    if (sources !== undefined) value.sources = sources;
  }

  if (input.timezone !== undefined) {
    const tz = cleanString(input.timezone, 80);
    if (!tz) errors.timezone = 'Timezone cannot be empty.';
    else value.timezone = tz;
  }

  if (input.max_queries_per_run !== undefined) {
    const n = Number(input.max_queries_per_run);
    if (!Number.isInteger(n) || n < 1 || n > 20) {
      errors.max_queries_per_run = 'max_queries_per_run must be a whole number between 1 and 20.';
    } else {
      value.max_queries_per_run = n;
    }
  }

  for (const [field, max] of [['rss_feeds', 20], ['directory_urls', 20]]) {
    if (input[field] === undefined) continue;
    if (!Array.isArray(input[field])) {
      errors[field] = 'Must be a list of URLs.';
      continue;
    }
    if (input[field].length > max) {
      errors[field] = `Too many values (max ${max}).`;
      continue;
    }
    const urls = [];
    let bad = false;
    for (const raw of input[field]) {
      const u = cleanString(raw, 1000);
      if (!u || !isHttpUrl(u)) { bad = true; break; }
      if (!urls.includes(u)) urls.push(u);
    }
    if (bad) errors[field] = 'Every entry must be a full http:// or https:// URL.';
    else value[field] = urls;
  }

  if (input.custom_queries !== undefined) {
    if (!Array.isArray(input.custom_queries)) {
      errors.custom_queries = 'Must be a list of search queries.';
    } else if (input.custom_queries.length > 50) {
      errors.custom_queries = 'Too many values (max 50).';
    } else {
      value.custom_queries = [...new Set(input.custom_queries.map((q) => cleanString(q, 300)).filter(Boolean))];
    }
  }

  if (!partial && Object.keys(value).length === 0 && Object.keys(errors).length === 0) {
    errors.body = 'Provide at least one setting to update.';
  }

  return { ok: Object.keys(errors).length === 0, errors, value };
}

export { cleanString, isHttpUrl };
