import { throwDbError } from '../../database/db-errors.js';
import { ApiError } from '../../utils/http.js';
import { getLeadOrThrow } from './lead-service.js';
import { getServicePlaybook } from './service-playbook.js';

export const LEAD_OUTCOMES = [
  'positive_reply',
  'meeting_booked',
  'proposal_requested',
  'won',
  'not_interested',
  'no_response',
  'bad_contact',
  'not_fit',
];

const OUTCOME_LABELS = {
  positive_reply: 'Positive reply',
  meeting_booked: 'Meeting booked',
  proposal_requested: 'Proposal requested',
  won: 'Won',
  not_interested: 'Not interested',
  no_response: 'No response',
  bad_contact: 'Bad contact details',
  not_fit: 'Not a fit',
};

const POSITIVE = new Set(['positive_reply', 'meeting_booked', 'proposal_requested', 'won']);
const RESPONSE = new Set([...POSITIVE, 'not_interested']);
const STAGE_BY_OUTCOME = {
  positive_reply: 'Responded',
  meeting_booked: 'Interested',
  proposal_requested: 'Interested',
  won: 'Won',
  not_interested: 'Lost',
  not_fit: 'Lost',
};

export async function recordLeadOutcome(supabase, ownerId, leadId, input) {
  const lead = await getLeadOrThrow(supabase, ownerId, leadId);
  if (!LEAD_OUTCOMES.includes(input.outcome)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Choose a valid sales outcome.', {
      fields: { outcome: 'Choose a valid sales outcome.' },
    });
  }
  const now = new Date().toISOString();
  const playbook = getServicePlaybook(lead);
  const row = {
    owner_id: ownerId,
    lead_id: leadId,
    outcome: input.outcome,
    outcome_label: OUTCOME_LABELS[input.outcome],
    channel: input.channel || null,
    reason: input.reason || null,
    notes: input.notes || null,
    category: lead.category || null,
    area: lead.area || null,
    source_type: lead.source_type || 'manual',
    suggested_service: playbook.service_key,
    service_segment: playbook.segment_id,
    created_at: now,
  };
  const { data: feedback, error } = await supabase
    .from('lead_feedback')
    .insert(row)
    .select('*')
    .single();
  if (error) throwDbError(error, 'Could not save sales outcome.');

  const stage = STAGE_BY_OUTCOME[input.outcome];
  if ((stage && stage !== lead.stage) || input.channel) {
    const { error: updateError } = await supabase.from('leads')
      .update({
        ...(stage && stage !== lead.stage ? { stage } : {}),
        ...(input.channel ? { last_contact_at: now } : {}),
        updated_at: now,
      })
      .eq('id', leadId).eq('owner_id', ownerId);
    if (updateError) throwDbError(updateError, 'Outcome saved, but the pipeline stage could not be updated.');
  }

  const description = JSON.stringify({
    outcome: input.outcome,
    label: OUTCOME_LABELS[input.outcome],
    channel: input.channel || null,
    reason: input.reason || null,
    notes: input.notes || null,
  });
  const { error: activityError } = await supabase.from('lead_activities').insert({
    owner_id: ownerId,
    lead_id: leadId,
    activity_type: 'sales_outcome',
    channel: input.channel || null,
    description,
    created_at: now,
  });
  if (activityError) throwDbError(activityError, 'Outcome saved, but the activity timeline could not be updated.');

  return { feedback, label: OUTCOME_LABELS[input.outcome], positive: POSITIVE.has(input.outcome), stage: stage || lead.stage };
}

function aggregate(rows, field) {
  const buckets = new Map();
  for (const row of rows) {
    const key = String(row[field] || 'Unknown');
    const bucket = buckets.get(key) || { name: key, total: 0, positive: 0, responded: 0, won: 0, bad_contact: 0 };
    bucket.total += 1;
    if (POSITIVE.has(row.outcome)) bucket.positive += 1;
    if (RESPONSE.has(row.outcome)) bucket.responded += 1;
    if (row.outcome === 'won') bucket.won += 1;
    if (row.outcome === 'bad_contact') bucket.bad_contact += 1;
    buckets.set(key, bucket);
  }
  return [...buckets.values()]
    .map((item) => ({
      ...item,
      positive_rate: item.total ? Math.round((item.positive / item.total) * 100) : 0,
      response_rate: item.total ? Math.round((item.responded / item.total) * 100) : 0,
      win_rate: item.total ? Math.round((item.won / item.total) * 100) : 0,
      sample_size_small: item.total < 5,
    }))
    .sort((a, b) => b.total - a.total || b.positive_rate - a.positive_rate)
    .slice(0, 8);
}

export async function getFeedbackSummary(supabase, ownerId) {
  const { data, error } = await supabase.from('lead_feedback')
    .select('*').eq('owner_id', ownerId).order('created_at', { ascending: false }).limit(5000);
  if (error) throwDbError(error, 'Could not load sales feedback.');
  const rows = data || [];
  const positive = rows.filter((row) => POSITIVE.has(row.outcome)).length;
  const responded = rows.filter((row) => RESPONSE.has(row.outcome)).length;
  const won = rows.filter((row) => row.outcome === 'won').length;
  const denominator = rows.filter((row) => !['not_fit', 'bad_contact'].includes(row.outcome)).length;
  return {
    sample_size: rows.length,
    positive_outcomes: positive,
    responded,
    won,
    bad_contact: rows.filter((row) => row.outcome === 'bad_contact').length,
    response_rate: denominator ? Math.round((responded / denominator) * 100) : null,
    positive_rate: denominator ? Math.round((positive / denominator) * 100) : null,
    win_rate: denominator ? Math.round((won / denominator) * 100) : null,
    by_category: aggregate(rows, 'category'),
    by_source: aggregate(rows, 'source_type'),
    by_area: aggregate(rows, 'area'),
    by_service: aggregate(rows, 'suggested_service'),
    minimum_sample_size: 5,
    guidance: rows.length < 5
      ? 'Keep recording outcomes. There is not enough feedback to draw reliable patterns yet.'
      : 'Compare groups with at least 5 recorded outcomes. Smaller samples are shown for context only and should not change targeting rules.',
  };
}
