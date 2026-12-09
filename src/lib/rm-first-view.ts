import type { JourneyRow, RmJourneyData } from './rm-journey.ts';
import { journeyStatus } from './rm-journey-status.ts';
import { followupHealth, isOpenDeal, latestAccountUpdate } from './rm-workspace-summary.ts';

const PREVIEW_ACCOUNTS = 6;

export function groupRmProspects(rows: JourneyRow[]) {
  const groups = new Map<string, JourneyRow[]>();
  for (const row of rows) {
    const group = groups.get(row.prospectKey);
    if (group) group.push(row);
    else groups.set(row.prospectKey, [row]);
  }
  return [...groups.values()];
}

export function rmOwnerFor(row: JourneyRow, rmId?: string) {
  return row.people.rms.find(owner => owner.id === rmId)
    || row.people.rms.find(owner => row.responsibleRmIds?.includes(owner.id))
    || row.people.rms[0];
}

function countOpenDeals(rows: JourneyRow[], rmId?: string) {
  return new Set(rows.flatMap(row => row.deals.filter(deal => (!rmId || deal.ownerId === rmId) && isOpenDeal(deal)).map(deal => deal.id))).size;
}

export function summarizeRmMetrics(rows: JourneyRow[], groups: JourneyRow[][], now: string, rmId?: string) {
  const overdue = new Set<string>();
  for (const row of rows) {
    for (const owner of row.people.rms.filter(owner => !rmId || owner.id === rmId)) {
      for (const task of journeyStatus(row, owner.id, now).overdue) overdue.add(task.id);
    }
  }
  return {
    linkedProspects: groups.filter(group => group.some(row => row.contacts.length || row.company || row.deals.length)).length,
    openDeals: countOpenDeals(rows, rmId),
    overdueTasks: overdue.size,
    slaOverdue: groups.filter(([row]) => journeyStatus(row, rmOwnerFor(row, rmId).id, now).slaBreached).length,
  };
}

export function buildRmFirstView(snapshot: RmJourneyData, rmId?: string) {
  const { updatedAt, warnings } = snapshot;
  const rows = rmId ? snapshot.rows.filter(row => row.people.rms.some(owner => owner.id === rmId)) : snapshot.rows;
  const groups = groupRmProspects(rows);
  return {
    updatedAt,
    totalGroups: groups.length,
    metrics: summarizeRmMetrics(rows, groups, updatedAt, rmId),
    accounts: groups.slice(0, PREVIEW_ACCOUNTS).map(group => {
      const row = group[0];
      const state = journeyStatus(row, rmOwnerFor(row, rmId).id, updatedAt);
      const latest = latestAccountUpdate(group, rmId ?? '', updatedAt);
      return {
        name: row.company?.name.slice(0, 120).toWellFormed() || (row.contacts.length ? 'Linked account' : 'Meeting record'),
        meetingCount: group.length,
        latestType: latest?.title,
        latestAt: latest?.at,
        followup: followupHealth(state, warnings.length > 0),
        nextAction: state.overdue.length ? 'Overdue task' : state.future.length ? 'Next scheduled task' : 'No upcoming task',
        nextActionAt: (state.overdue[0] ?? state.future[0])?.due,
        openDeals: countOpenDeals(group, rmId),
      };
    }),
  };
}

export type RmFirstView = ReturnType<typeof buildRmFirstView> & { stale: boolean };
