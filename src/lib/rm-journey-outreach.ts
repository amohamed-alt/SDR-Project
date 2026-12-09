import { batchRead, readAssociations } from './hubspot';
import { attendeeIds } from './rm-journey-core';

const definitions = [
  { type: 'calls', title: 'Call attempt', fields: ['hs_timestamp', 'hubspot_owner_id'] },
  { type: 'emails', title: 'Email', fields: ['hs_timestamp', 'hubspot_owner_id', 'hs_email_direction'] },
  { type: 'communications', title: 'Communication', fields: ['hs_timestamp', 'hubspot_owner_id'] },
  { type: 'meetings', title: 'Completed meeting', fields: ['hs_timestamp', 'hs_meeting_start_time', 'hs_meeting_outcome', 'hubspot_owner_id', 'hs_attendee_owner_ids'] },
];
const associationRead = { complete: true, allowLegacyFallback: true, allowMissingSources: true } as const;
const HISTORY_LIMIT = 5_000;

function sourcesByActivity(sourceIds: string[], associations: Map<string, string[]>, activityIds: ReadonlySet<string>) {
  const index = new Map<string, string[]>();
  // Keep the same source order as the original contact/deal filter.
  for (const sourceId of sourceIds) {
    for (const activityId of associations.get(sourceId) ?? []) {
      if (!activityIds.has(activityId)) continue;
      const sources = index.get(activityId);
      if (sources) sources.push(sourceId);
      else index.set(activityId, [sourceId]);
    }
  }
  return index;
}

export async function journeyOutreach(contactIds: string[], dealIds: string[]) {
  const warnings: string[] = [];
  const events = (await Promise.all(definitions.map(async definition => {
    const { type, title, fields } = definition;
    try {
      const [contactLinks, dealLinks] = await Promise.all([
        readAssociations('contacts', type, contactIds, associationRead),
        readAssociations('deals', type, dealIds, associationRead),
      ]);
      const activityIds = new Set<string>();
      for (const links of [contactLinks, dealLinks]) {
        for (const ids of links.values()) {
          for (const id of ids) activityIds.add(id);
        }
      }
      if (activityIds.size > HISTORY_LIMIT) warnings.push(`${title} history exceeds 5,000 records; outreach evidence is partial.`);
      const rows = await batchRead(type, [...activityIds].slice(0, HISTORY_LIMIT), fields);
      const hydratedIds = new Set(rows.map(row => row.id));
      const contacts = sourcesByActivity(contactIds, contactLinks, hydratedIds);
      const deals = sourcesByActivity(dealIds, dealLinks, hydratedIds);

      return rows.flatMap(({ id, properties }) => {
        if (type === 'meetings' && properties.hs_meeting_outcome !== 'COMPLETED') return [];
        if (type === 'emails' && !['OUTGOING', 'EMAIL'].some(value => String(properties.hs_email_direction || '').includes(value))) return [];
        const timestamp = type === 'meetings' ? properties.hs_meeting_start_time : properties.hs_timestamp;
        return [{
          id,
          type: title,
          at: String(timestamp || properties.hs_timestamp || ''),
          participantIds: type === 'meetings' ? attendeeIds(properties.hs_attendee_owner_ids) : [],
          ownerId: String(properties.hubspot_owner_id || ''),
          contactIds: contacts.get(id) ?? [],
          dealIds: deals.get(id) ?? [],
        }];
      });
    } catch {
      warnings.push(`${title} history unavailable; absence of follow-up cannot be confirmed.`);
      return [];
    }
  }))).flat();
  return { events, warnings };
}
