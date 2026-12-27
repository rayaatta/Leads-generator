import { throwDbError } from '../../database/db-errors.js';
import { ApiError } from '../../utils/http.js';
import { computeScore } from './scoring-service.js';
import { computeQualification } from './qualification-service.js';
import { computeIntentScore, DIRECTORY_SOURCE_TYPES } from '../../sources/intent-rules.js';
import { computeSalesIntelligence, SALES_INTELLIGENCE_VERSION } from './sales-intelligence-service.js';
import { runHomepageAudit } from './website-audit-service.js';
import { attachRecommendedDemo } from '../outreach/demo-matcher.js';

// ---------------------------------------------------------------------------
// Normalisation helpers used for duplicate detection (never auto-merge).
// ---------------------------------------------------------------------------
export function normalizeName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '');
}

export function normalizePhone(value) {
  let digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0') && digits.length === 10) digits = `256${digits.slice(1)}`;
  else if (digits.length === 9 && /^[37]/.test(digits)) digits = `256${digits}`;
  return digits;
}

export function normalizeDomain(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return url.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export async function findDuplicates(supabase, ownerId, data, excludeId = null) {
  const { data: rows, error } = await supabase
    .from('leads')
    .select('id, business_name, phone, website_url, stage, archived_at')
    .eq('owner_id', ownerId);
  if (error) throwDbError(error, 'Could not check for duplicate leads.');

  const targetName = normalizeName(data.business_name);
  const targetPhone = normalizePhone(data.phone);
  const targetDomain = normalizeDomain(data.website_url);
  if (!targetName && !targetPhone && !targetDomain) return [];

  const matches = [];
  for (const row of rows || []) {
    if (excludeId && row.id === excludeId) continue;
    if (row.archived_at) continue;
    const matchedOn = [];
    if (targetName && normalizeName(row.business_name) === targetName) matchedOn.push('name');
    if (targetPhone && normalizePhone(row.phone) === targetPhone) matchedOn.push('phone');
    if (targetDomain && normalizeDomain(row.website_url) === targetDomain) matchedOn.push('website');
    if (matchedOn.length > 0) {
      matches.push({
        id: row.id,
        business_name: row.business_name,
        stage: row.stage,
        matched_on: matchedOn,
      });
    }
  }
  return matches;
}

export async function getLatestIcp(supabase, ownerId) {
  const { data, error } = await supabase
    .from('icp_profiles')
    .select('*')
    .eq('owner_id', ownerId)
    .order('updated_at', { ascending: false })
    .limit(1);
  if (error) throwDbError(error, 'Could not load ICP profile.');
  return data && data[0] ? data[0] : null;
}

// Build a DB row from already-validated input. Whitelisted fields only.
function leadRowFromInput(value) {
  const row = {};
  const fields = [
    'business_name', 'category', 'category_group', 'area', 'address', 'phone',
    'phone_normalized', 'email', 'website_url', 'social_url', 'source_url',
    'website_status', 'has_whatsapp', 'last_review_date', 'license_status', 'stage',
    'notes', 'do_not_contact', 'website_assessment', 'assessment_notes',
    'proposal_amount', 'proposal_notes', 'verified_at', 'source_type',
    'source_preset_id', 'source_query', 'source_metadata', 'qualification_status',
    'intent_signal', 'signal_date', 'intent_score', 'not_a_fit_reason',
    'contact_verified_at', 'decision_maker_name', 'decision_maker_title',
    'decision_maker_source_url', 'decision_maker_verified_at', 'website_audit', 'website_audit_at',
  ];
  for (const f of fields) {
    if (value[f] !== undefined) row[f] = value[f];
  }
  return row;
}

async function logActivity(supabase, ownerId, leadId, activityType, description, channel = null) {
  await supabase.from('lead_activities').insert({
    owner_id: ownerId,
    lead_id: leadId,
    activity_type: activityType,
    channel,
    description,
  });
}

export async function createLead(supabase, ownerId, input) {
  const duplicates = await findDuplicates(supabase, ownerId, input);
  if (duplicates.length > 0 && !input.confirm_duplicate) {
    throw new ApiError(
      409,
      'DUPLICATE_WARNING',
      'A similar lead already exists. Review the possible duplicate and confirm to add it anyway.',
      { duplicates }
    );
  }

  const icp = await getLatestIcp(supabase, ownerId);
  const base = leadRowFromInput(input);
  const row = {
    owner_id: ownerId,
    business_name: base.business_name,
    category: base.category,
    category_group: base.category_group ?? null,
    area: base.area,
    address: base.address ?? null,
    phone: base.phone ?? null,
    phone_normalized: base.phone_normalized ?? (base.phone ? normalizePhone(base.phone) || null : null),
    email: base.email ?? null,
    website_url: base.website_url ?? null,
    social_url: base.social_url ?? null,
    source_type: base.source_type || 'manual',
    source_url: base.source_url ?? null,
    website_status: base.website_status || 'not_verified',
    has_whatsapp: base.has_whatsapp ?? false,
    last_review_date: base.last_review_date ?? null,
    license_status: base.license_status ?? null,
    verified_at: base.verified_at ?? null,
    stage: base.stage || 'New',
    notes: base.notes ?? null,
    do_not_contact: base.do_not_contact ?? false,
    website_assessment: base.website_assessment || {},
    assessment_notes: base.assessment_notes ?? null,
    proposal_amount: base.proposal_amount ?? null,
    proposal_notes: base.proposal_notes ?? null,
    source_preset_id: base.source_preset_id ?? null,
    source_query: base.source_query ?? null,
    source_metadata: base.source_metadata || {},
    website_audit: base.website_audit || null,
    website_audit_at: base.website_audit_at || base.website_audit?.checked_at || null,
    qualification_status: base.qualification_status,
    intent_signal: base.intent_signal ?? null,
    signal_date: base.signal_date ?? null,
    intent_score: base.intent_score ?? null,
    not_a_fit_reason: base.not_a_fit_reason ?? null,
    contact_verified_at: base.contact_verified_at ?? null,
    decision_maker_name: base.decision_maker_name ?? null,
    decision_maker_title: base.decision_maker_title ?? null,
    decision_maker_source_url: base.decision_maker_source_url ?? null,
    decision_maker_verified_at: base.decision_maker_verified_at ?? null,
  };

  // Compute an intent score server-side when an intent signal is supplied but
  // no explicit score was provided. Never overwrites a provided valid score.
  if (row.intent_signal && row.intent_score === null) {
    const sourceType = row.source_type || 'manual';
    row.intent_score = computeIntentScore({
      text: row.intent_signal,
      title: row.business_name,
      signal_date: row.signal_date,
      signal_date_is_observed: !DIRECTORY_SOURCE_TYPES.has(sourceType),
      source_type: sourceType,
      website_url: row.website_url,
      website_status: row.website_status,
      phone: row.phone || row.phone_normalized,
      email: row.email,
      has_whatsapp: Boolean(row.has_whatsapp),
      contact_hints: {
        phones: [row.phone, row.phone_normalized].filter(Boolean),
        emails: [row.email].filter(Boolean),
        whatsapp: row.has_whatsapp ? ['whatsapp route recorded'] : [],
      },
    }).score;
  }

  // Score is always computed on the server — never accepted from the client.
  const score = computeScore(row, icp);
  row.opportunity_score = score.total;
  row.score_reasons = score;

  // Qualification metadata is always computed on the server.
  const qualification = computeQualification(row, icp);
  row.qualification_score = qualification.score;
  row.qualification_reasons = qualification;
  row.qualification_updated_at = qualification.computed_at;
  if (!base.qualification_status) row.qualification_status = qualification.suggested_status;
  if (row.do_not_contact && !base.stage) row.stage = 'Do Not Contact';
  row.sales_intelligence = computeSalesIntelligence(row, icp);

  const { data: lead, error } = await supabase
    .from('leads')
    .insert(row)
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not create lead.');
  if (!lead) throw new ApiError(500, 'CREATE_FAILED', 'Lead was not created.');

  // For Google Places results we only persist the place_id reference, never
  // a bulk copy of Google content. The user confirmed the rest manually.
  if (input.place_id) {
    await supabase.from('google_place_refs').insert({
      owner_id: ownerId,
      lead_id: lead.id,
      place_id: input.place_id,
    });
  }

  await logActivity(supabase, ownerId, lead.id, 'lead_created', `Lead created from ${row.source_type}.`);
  return { lead: attachRecommendedDemo(lead), duplicate_warnings: duplicates };
}

export async function getLeadOrThrow(supabase, ownerId, leadId) {
  const { data, error } = await supabase
    .from('leads')
    .select('*')
    .eq('id', leadId)
    .eq('owner_id', ownerId)
    .maybeSingle();
  if (error) throwDbError(error, 'Could not load lead.');
  if (!data) throw new ApiError(404, 'LEAD_NOT_FOUND', 'Lead not found.');
  return attachRecommendedDemo(data);
}

export async function updateLead(supabase, ownerId, leadId, value) {
  const existing = await getLeadOrThrow(supabase, ownerId, leadId);
  const updates = leadRowFromInput(value);
  // confirm_duplicate / place_id are handled outside the leads table.
  delete updates.source_type; // source type should not silently change via edit
  delete updates.confirm_duplicate;

  if (updates.do_not_contact === true && updates.stage === undefined) {
    updates.stage = 'Do Not Contact';
  }

  const icp = await getLatestIcp(supabase, ownerId);
  const merged = { ...existing, ...updates };
  const score = computeScore(merged, icp);
  updates.opportunity_score = score.total;
  updates.score_reasons = score;
  const qualification = computeQualification(merged, icp);
  updates.qualification_score = qualification.score;
  updates.qualification_reasons = qualification;
  updates.qualification_updated_at = qualification.computed_at;
  updates.sales_intelligence = computeSalesIntelligence(merged, icp);
  updates.updated_at = new Date().toISOString();

  const { data: lead, error } = await supabase
    .from('leads')
    .update(updates)
    .eq('id', leadId)
    .eq('owner_id', ownerId)
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not update lead.');

  if (updates.stage && updates.stage !== existing.stage) {
    await logActivity(supabase, ownerId, leadId, 'stage_change',
      `Stage changed from "${existing.stage}" to "${updates.stage}".`);
  } else {
    await logActivity(supabase, ownerId, leadId, 'lead_updated', 'Lead details updated.');
  }
  return attachRecommendedDemo(lead);
}

export async function archiveLead(supabase, ownerId, leadId) {
  const existing = await getLeadOrThrow(supabase, ownerId, leadId);
  if (existing.archived_at) return existing;
  const { data, error } = await supabase
    .from('leads')
    .update({ archived_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', leadId)
    .eq('owner_id', ownerId)
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not archive lead.');
  await logActivity(supabase, ownerId, leadId, 'lead_archived', 'Lead archived (data retained).');
  return attachRecommendedDemo(data);
}

export async function restoreLead(supabase, ownerId, leadId) {
  await getLeadOrThrow(supabase, ownerId, leadId);
  const { data, error } = await supabase
    .from('leads')
    .update({ archived_at: null, updated_at: new Date().toISOString() })
    .eq('id', leadId)
    .eq('owner_id', ownerId)
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not restore lead.');
  await logActivity(supabase, ownerId, leadId, 'lead_updated', 'Lead restored from archive.');
  return attachRecommendedDemo(data);
}

export async function deleteLead(supabase, ownerId, leadId) {
  await getLeadOrThrow(supabase, ownerId, leadId);
  const { error } = await supabase
    .from('leads')
    .delete()
    .eq('id', leadId)
    .eq('owner_id', ownerId);
  if (error) throwDbError(error, 'Could not delete lead.');
  return { id: leadId };
}

export async function listLeads(supabase, ownerId, query = {}) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(query.page_size, 10) || 10));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let q = supabase.from('leads').select('*', { count: 'exact' }).eq('owner_id', ownerId);

  const archived = query.archived;
  if (archived === 'true' || archived === 'only') q = q.not('archived_at', 'is', null);
  else if (archived !== 'all') q = q.is('archived_at', null);

  if (query.stage) q = q.eq('stage', query.stage);
  if (query.category) q = q.eq('category', query.category);
  if (query.area) q = q.eq('area', query.area);

  if (query.opportunity === 'high') q = q.gte('opportunity_score', 70);
  else if (query.opportunity === 'medium') q = q.gte('opportunity_score', 40).lt('opportunity_score', 70);
  else if (query.opportunity === 'low') q = q.lt('opportunity_score', 40);

  if (query.search) {
    const term = String(query.search).replace(/[,()"'\\]/g, ' ').trim().slice(0, 100);
    if (term) {
      const pattern = `%${term}%`;
      q = q.or(`business_name.ilike.${pattern},category.ilike.${pattern},area.ilike.${pattern},phone.ilike.${pattern},email.ilike.${pattern}`);
    }
  }

  const sortMap = {
    business_name: 'business_name',
    score: 'opportunity_score',
    stage: 'stage',
    created_at: 'created_at',
    updated_at: 'updated_at',
  };
  const sortColumn = sortMap[query.sort] || 'created_at';
  const ascending = String(query.order || 'desc').toLowerCase() === 'asc';
  q = q.order(sortColumn, { ascending }).range(from, to);

  const { data, error, count } = await q;
  if (error) throwDbError(error, 'Could not load leads.');

  const leads = data || [];
  // Keep the list's sales-priority view fresh when the ICP changes or a lead
  // predates the intelligence layer. This is computed for display only;
  // persistence happens through the explicit recompute/detail workflows.
  if (leads.length > 0) {
    const icp = await getLatestIcp(supabase, ownerId);
    for (const lead of leads) {
      const intelligence = lead.sales_intelligence;
      if (!intelligence
        || intelligence.version !== SALES_INTELLIGENCE_VERSION
        || (intelligence.icp_updated_at || null) !== (icp?.updated_at || null)) {
        lead.sales_intelligence = computeSalesIntelligence(lead, icp);
      }
    }
  }
  // Attach each lead's next pending follow-up date.
  if (leads.length > 0) {
    const ids = leads.map((l) => l.id);
    const { data: tasks, error: taskError } = await supabase
      .from('follow_up_tasks')
      .select('id, lead_id, due_at, status')
      .eq('owner_id', ownerId)
      .eq('status', 'pending')
      .in('lead_id', ids)
      .order('due_at', { ascending: true });
    if (!taskError && tasks) {
      const nextByLead = new Map();
      for (const t of tasks) {
        if (!nextByLead.has(t.lead_id)) nextByLead.set(t.lead_id, t.due_at);
      }
      for (const lead of leads) lead.next_follow_up = nextByLead.get(lead.id) || null;
    } else {
      for (const lead of leads) lead.next_follow_up = null;
    }
  }

  const total = count ?? leads.length;
  return {
    data: leads.map(attachRecommendedDemo),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function getLeadDetail(supabase, ownerId, leadId) {
  const lead = await getLeadOrThrow(supabase, ownerId, leadId);
  const intelligence = lead.sales_intelligence;
  const icp = await getLatestIcp(supabase, ownerId);
  if (!intelligence
    || intelligence.version !== SALES_INTELLIGENCE_VERSION
    || (intelligence.icp_updated_at || null) !== (icp?.updated_at || null)) {
    const computed = computeSalesIntelligence(lead, icp);
    const { error: intelligenceError } = await supabase.from('leads')
      .update({ sales_intelligence: computed })
      .eq('id', leadId).eq('owner_id', ownerId);
    if (intelligenceError) throwDbError(intelligenceError, 'Could not refresh sales intelligence.');
    lead.sales_intelligence = computed;
  }
  const [activitiesRes, tasksRes, refsRes, duplicates] = await Promise.all([
    supabase.from('lead_activities').select('*').eq('owner_id', ownerId).eq('lead_id', leadId)
      .order('created_at', { ascending: false }).limit(200),
    supabase.from('follow_up_tasks').select('*').eq('owner_id', ownerId).eq('lead_id', leadId)
      .order('due_at', { ascending: true }),
    supabase.from('google_place_refs').select('*').eq('owner_id', ownerId).eq('lead_id', leadId),
    findDuplicates(supabase, ownerId, lead, leadId),
  ]);
  if (activitiesRes.error) throwDbError(activitiesRes.error, 'Could not load activities.');
  if (tasksRes.error) throwDbError(tasksRes.error, 'Could not load follow-ups.');
  return {
    lead: attachRecommendedDemo(lead),
    activities: activitiesRes.data || [],
    follow_ups: tasksRes.data || [],
    place_refs: refsRes.data || [],
    potential_duplicates: duplicates,
  };
}

export async function recomputeScore(supabase, ownerId, leadId, { log = true } = {}) {
  const lead = await getLeadOrThrow(supabase, ownerId, leadId);
  const icp = await getLatestIcp(supabase, ownerId);
  const score = computeScore(lead, icp);
  const { data, error } = await supabase
    .from('leads')
    .update({
      opportunity_score: score.total,
      score_reasons: score,
      sales_intelligence: computeSalesIntelligence(lead, icp),
      updated_at: new Date().toISOString(),
    })
    .eq('id', leadId)
    .eq('owner_id', ownerId)
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not save score.');
  if (log) {
    await logActivity(supabase, ownerId, leadId, 'score_recomputed',
      `Opportunity score recalculated: ${score.total}/100 (${score.classification}).`);
  }
  return { lead: attachRecommendedDemo(data), score };
}

export async function recomputeQualification(supabase, ownerId, leadId, overrideStatus = null) {
  const lead = await getLeadOrThrow(supabase, ownerId, leadId);
  const icp = await getLatestIcp(supabase, ownerId);
  const qualification = computeQualification(lead, icp);
  const status = overrideStatus || qualification.suggested_status;
  const { data, error } = await supabase
    .from('leads')
    .update({
      qualification_status: status,
      qualification_score: qualification.score,
      qualification_reasons: qualification,
      qualification_updated_at: qualification.computed_at,
      sales_intelligence: computeSalesIntelligence(lead, icp),
      updated_at: new Date().toISOString(),
    })
    .eq('id', leadId)
    .eq('owner_id', ownerId)
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not save qualification.');
  await logActivity(supabase, ownerId, leadId, 'lead_updated',
    `Qualification recalculated: ${qualification.score}/100 (${status}).`);
  return { lead: attachRecommendedDemo(data), qualification };
}


export async function runAndSaveWebsiteAudit(supabase, ownerId, leadId, options = {}) {
  const lead = await getLeadOrThrow(supabase, ownerId, leadId);
  const audit = await runHomepageAudit(lead.website_url, options);
  const icp = await getLatestIcp(supabase, ownerId);
  const updatedLead = { ...lead, website_audit: audit, website_audit_at: audit.checked_at };
  const intelligence = computeSalesIntelligence(updatedLead, icp);
  const { data, error } = await supabase.from('leads')
    .update({
      website_audit: audit,
      website_audit_at: audit.checked_at,
      sales_intelligence: intelligence,
      updated_at: new Date().toISOString(),
    })
    .eq('id', leadId).eq('owner_id', ownerId)
    .select('*').single();
  if (error) throwDbError(error, 'Website audit completed but could not be saved.');
  await logActivity(supabase, ownerId, leadId, 'website_audit',
    `Public homepage audit completed: ${audit.technical_score}/100 technical checks (${audit.http_status} HTTP).`);
  return { lead: attachRecommendedDemo(data), audit, intelligence };
}

export async function recomputeSalesIntelligence(supabase, ownerId, leadId) {
  const lead = await getLeadOrThrow(supabase, ownerId, leadId);
  const icp = await getLatestIcp(supabase, ownerId);
  const intelligence = computeSalesIntelligence(lead, icp);
  const { data, error } = await supabase.from('leads')
    .update({ sales_intelligence: intelligence, updated_at: new Date().toISOString() })
    .eq('id', leadId).eq('owner_id', ownerId)
    .select('*').single();
  if (error) throwDbError(error, 'Could not save sales intelligence.');
  await logActivity(supabase, ownerId, leadId, 'sales_intelligence_recomputed',
    `Sales intelligence recalculated: ${intelligence.overall_score}/100 (${intelligence.priority_tier}).`);
  return { lead: attachRecommendedDemo(data), intelligence };
}

export async function suppressLead(supabase, ownerId, leadId, reason = '') {
  await getLeadOrThrow(supabase, ownerId, leadId);
  const { data, error } = await supabase
    .from('leads')
    .update({
      do_not_contact: true,
      stage: 'Do Not Contact',
      updated_at: new Date().toISOString(),
    })
    .eq('id', leadId)
    .eq('owner_id', ownerId)
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not mark lead as Do Not Contact.');
  const detail = reason ? `Marked as Do Not Contact: ${String(reason).slice(0, 500)}` : 'Marked as Do Not Contact.';
  await logActivity(supabase, ownerId, leadId, 'note', detail);
  return data;
}
