import { Router } from 'express';
import { PIPELINE_STAGES } from '../config/constants.js';
import { throwDbError } from '../database/db-errors.js';
import { asyncHandler, ok } from '../utils/http.js';

const router = Router();

function startOfTodayISO(now = new Date()) {
  // Use Africa/Nairobi calendar date for follow-up bucketing.
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function nairobiDateString(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(d);
}

// All dashboard numbers are calculated live from the database for the
// signed-in user — nothing is hardcoded or cached.
router.get('/summary', asyncHandler(async (req, res) => {
  const ownerId = req.user.id;
  const supabase = req.supabase;

  const [leadsRes, tasksRes, activitiesRes] = await Promise.all([
    supabase.from('leads')
      .select('id, business_name, category, area, stage, website_status, opportunity_score, created_at, updated_at, last_contact_at, do_not_contact')
      .eq('owner_id', ownerId)
      .is('archived_at', null)
      .order('created_at', { ascending: false }),
    supabase.from('follow_up_tasks')
      .select('id, lead_id, title, notes, due_at, status, created_at')
      .eq('owner_id', ownerId)
      .eq('status', 'pending')
      .order('due_at', { ascending: true }),
    supabase.from('lead_activities')
      .select('id, lead_id, activity_type, channel, description, created_at')
      .eq('owner_id', ownerId)
      .order('created_at', { ascending: false })
      .limit(10),
  ]);

  if (leadsRes.error) throwDbError(leadsRes.error, 'Could not load leads for dashboard.');
  if (tasksRes.error) throwDbError(tasksRes.error, 'Could not load follow-ups for dashboard.');
  if (activitiesRes.error) throwDbError(activitiesRes.error, 'Could not load activity for dashboard.');

  const leads = leadsRes.data || [];
  const tasks = tasksRes.data || [];
  const activities = activitiesRes.data || [];
  const leadNames = new Map(leads.map((l) => [l.id, l.business_name]));

  const stageCounts = {};
  for (const stage of PIPELINE_STAGES) stageCounts[stage] = 0;
  stageCounts['Do Not Contact'] = 0;
  for (const lead of leads) {
    if (stageCounts[lead.stage] === undefined) stageCounts[lead.stage] = 0;
    stageCounts[lead.stage] += 1;
  }

  const today = startOfTodayISO();
  const pending = tasks.filter((t) => t.status === 'pending');
  const overdueTasks = pending.filter((t) => nairobiDateString(t.due_at) < today);
  const dueTodayTasks = pending.filter((t) => nairobiDateString(t.due_at) === today);
  const upcomingTasks = pending.filter((t) => nairobiDateString(t.due_at) > today);

  // Recent activity may reference archived/deleted leads; include available names.
  const missingLeadIds = [...new Set(activities.map((a) => a.lead_id).filter((id) => id && !leadNames.has(id)))];
  if (missingLeadIds.length > 0) {
    const { data: extraLeads } = await supabase.from('leads')
      .select('id, business_name').eq('owner_id', ownerId).in('id', missingLeadIds);
    for (const l of extraLeads || []) leadNames.set(l.id, l.business_name);
  }

  const metrics = {
    total_leads: leads.length,
    new_leads: stageCounts['New'] || 0,
    ready_for_contact: stageCounts['Ready to Contact'] || 0,
    contacted: stageCounts['Contacted'] || 0,
    interested: stageCounts['Interested'] || 0,
    proposals_sent: stageCounts['Proposal Sent'] || 0,
    won_projects: stageCounts['Won'] || 0,
    lost_leads: stageCounts['Lost'] || 0,
    do_not_contact: stageCounts['Do Not Contact'] || 0,
    overdue_follow_ups: overdueTasks.length,
    due_today_follow_ups: dueTodayTasks.length,
  };

  const summary = {
    metrics,
    pipeline_summary: PIPELINE_STAGES.map((stage) => ({
      stage,
      count: stageCounts[stage] || 0,
    })),
    chart: PIPELINE_STAGES.map((stage) => ({
      stage,
      count: stageCounts[stage] || 0,
    })),
    upcoming_follow_ups: [...overdueTasks.slice(0, 3), ...dueTodayTasks, ...upcomingTasks]
      .slice(0, 8)
      .map((t) => ({
        ...t,
        lead_name: leadNames.get(t.lead_id) || 'Unknown lead',
        bucket: nairobiDateString(t.due_at) < today ? 'overdue'
          : nairobiDateString(t.due_at) === today ? 'due_today' : 'upcoming',
      })),
    recent_activity: activities.map((a) => ({
      ...a,
      lead_name: leadNames.get(a.lead_id) || 'Unknown lead',
    })),
    recently_added_leads: leads.slice(0, 5).map((l) => ({
      id: l.id,
      business_name: l.business_name,
      category: l.category,
      area: l.area,
      stage: l.stage,
      opportunity_score: l.opportunity_score,
      created_at: l.created_at,
    })),
  };

  return ok(res, summary);
}));

export default router;
