import type { HubSpotOwner, HubSpotRecord } from "@/lib/types";

const API_BASE = "https://api.hubapi.com";
const MAX_RETRIES = 3;
const REQUEST_TIMEOUT_MS = 12_000;
const SEARCH_PAGE_SIZE = 200;
// HubSpot Search allows 5 requests/second. Stay below that ceiling so other
// requests on the same portal still have headroom while reducing cold-build time.
const SEARCH_INTERVAL_MS = 250;
const BATCH_SIZE = 100;
const BATCH_CONCURRENCY = 6;
const COMPLETE_ASSOCIATION_BATCH_SIZE = 300;
const REFERENCE_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

let searchQueue: Promise<void> = Promise.resolve();
let nextSearchAt = 0;

type ReferenceCacheEntry<T> = {
  value?: T;
  expiresAt: number;
  inflight?: Promise<T>;
};

const referenceCache = new Map<string, ReferenceCacheEntry<unknown>>();

export interface SearchFilter {
  propertyName: string;
  operator: string;
  value?: string;
  highValue?: string;
  values?: string[];
}

interface SearchResponse {
  results: HubSpotRecord[];
  total: number;
  paging?: { next?: { after?: string } };
}

interface BatchResponse {
  results: HubSpotRecord[];
}

interface AssociationResponse {
  results: Array<{
    from: { id: string };
    to: Array<{
      toObjectId?: string | number;
      id?: string;
      associationTypes?: Array<{ category: string; typeId: number }>;
    }>;
    paging?: { next?: { after?: string } };
  }>;
  errors?: Array<{ status?: string; category?: string; context?: { fromObjectId?: string[] } }>;
  numErrors?: number;
  status?: string;
}

interface CompleteAssociationOptions {
  complete: true;
  hubspotDefinedTypeId?: number;
  allowLegacyFallback?: boolean;
  allowMissingSources?: boolean;
  requireEverySource?: boolean;
}

type AssociationInput = { id: string; after?: string };

interface OwnersResponse {
  results: Array<{
    id: string;
    userId?: number;
    userIdIncludingInactive?: number;
    email?: string;
    firstName?: string;
    lastName?: string;
  }>;
  paging?: { next?: { after?: string } };
}

interface PipelinesResponse {
  results: Array<{
    id: string;
    label: string;
    stages: Array<{ id: string; label: string }>;
  }>;
}

export interface HubSpotPropertyDefinition {
  name: string;
  label: string;
  type: string;
  externalOptions?: boolean;
  referencedObjectType?: string;
  calculated?: boolean;
  archived?: boolean;
  modificationMetadata?: { readOnlyValue?: boolean };
  options?: Array<{ value: string; label: string; hidden?: boolean }>;
}

export class HubSpotApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly details: string,
  ) {
    super(message);
    this.name = "HubSpotApiError";
  }
}

function getToken() {
  const token = process.env.HUBSPOT_PRIVATE_APP_TOKEN;
  if (!token) throw new HubSpotApiError("HUBSPOT_PRIVATE_APP_TOKEN is not configured", 503, "Missing server environment variable");
  return token;
}

function chunks<T>(items: T[], size = BATCH_SIZE) {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

async function mapConcurrent<T, R>(items: T[], concurrency: number, action: (item: T, index: number) => Promise<R>) {
  if (!items.length) return [] as R[];
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function worker() {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      results[index] = await action(items[index], index);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker()),
  );
  return results;
}

function scheduleSearch<T>(action: () => Promise<T>): Promise<T> {
  const scheduledStart = searchQueue.then(async () => {
    const delay = Math.max(0, nextSearchAt - Date.now());
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    nextSearchAt = Date.now() + SEARCH_INTERVAL_MS;
  });

  searchQueue = scheduledStart.then(
    () => undefined,
    () => undefined,
  );

  return scheduledStart.then(action);
}

async function cachedReference<T>(key: string, loader: () => Promise<T>, ttlMs = REFERENCE_CACHE_TTL_MS): Promise<T> {
  const now = Date.now();
  const existing = referenceCache.get(key) as ReferenceCacheEntry<T> | undefined;
  if (existing?.value !== undefined && existing.expiresAt > now) return existing.value;
  if (existing?.inflight) return existing.inflight;

  const inflight = loader()
    .then((value) => {
      referenceCache.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    })
    .catch((error) => {
      if (existing?.value !== undefined) {
        referenceCache.set(key, { value: existing.value, expiresAt: Date.now() + Math.min(ttlMs, 30 * 60 * 1000) });
        return existing.value;
      }
      referenceCache.delete(key);
      throw error;
    });

  referenceCache.set(key, {
    value: existing?.value,
    expiresAt: existing?.expiresAt ?? 0,
    inflight,
  });
  return inflight;
}

type OutreachObject = "calls" | "communications" | "emails" | "notes";

// Resolve the direction-specific, unlabeled type in this portal. Never reuse
// reverse association IDs or attach to a convenient first custom label.
export async function activityLink(from: OutreachObject | "meetings", to: "contacts" | "companies") {
  return cachedReference("outreach-link:" + from + ":" + to, async () => {
    const path = "/crm/v4/associations/" + from + "/" + to + "/labels";
    const {results} = await hubspotRequest<{results: {category:string; label:string|null; typeId:number}[]}>(path);
    const defaults = results.filter(r=>r.category==="HUBSPOT_DEFINED" && !r.label && Number.isSafeInteger(r.typeId) && r.typeId>0);
    if (defaults.length!==1) throw Error("Unverified HubSpot association");
    return defaults[0].typeId;
  });
}

export async function activityIds(from:"contacts"|"tasks", id:string, to:OutreachObject|"companies"|"contacts") {
  const page=await hubspotRequest<{results:{toObjectId:string|number}[];paging?:{next?:unknown}}>(
    "/crm/v4/objects/"+from+"/"+id+"/associations/"+to+"?limit=500");
  if (page.paging?.next) throw Error("Incomplete activity history");
  return page.results.map(r=>String(r.toObjectId));
}

export async function createActivityOnce(kind:OutreachObject, properties:Record<string,string>, links:{id:string;typeId:number}[]) {
  const associations=links.map(({id,typeId})=>({to:{id}, types:[{associationCategory:"HUBSPOT_DEFINED",associationTypeId:typeId}]}));
  return hubspotRequest<HubSpotRecord>("/crm/v3/objects/"+kind, {
    method:"POST", body: JSON.stringify({properties,associations}),
  },0);
}

// A call body is shared with the dialer. Never retry an old body over a later edit.
export async function updateCallBodyOnce(id: string, body: string) {
  if (!/^[1-9]\d{0,19}$/.test(id) || !body.trim()) throw Error("Invalid call comment");
  await hubspotRequest("/crm/v3/objects/calls/" + id, {
    method:"PATCH", body:JSON.stringify({properties:{hs_call_body:body}}),
  },0);
}

export async function readActivity(kind:OutreachObject|"meetings",id:string,fields:string[]) {
  const query=new URLSearchParams({properties:fields.join(","),associations:"contacts,companies"});
  return hubspotRequest<HubSpotRecord & {associations?: Record<string,{results:{id:string}[]}>}>(
    "/crm/v3/objects/"+kind+"/"+id+"?"+query.toString());
}

function logHubSpotFailure(path: string, response: Response) {
  console.warn("HubSpot API request failed", {
    path,
    status: response.status,
    correlationId: response.headers.get("x-hubspot-correlation-id") || undefined,
    rateLimitRemaining: response.headers.get("x-hubspot-ratelimit-remaining") || undefined,
    rateLimitMax: response.headers.get("x-hubspot-ratelimit-max") || undefined,
    rateLimitIntervalMs: response.headers.get("x-hubspot-ratelimit-interval-milliseconds") || undefined,
    retryAfter: response.headers.get("retry-after") || undefined,
  });
}

async function hubspotRequest<T>(path: string, init: RequestInit = {}, retries = MAX_RETRIES): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(`${API_BASE}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${getToken()}`,
          "Content-Type": "application/json",
          ...init.headers,
        },
        cache: "no-store",
        signal: init.signal
          ? AbortSignal.any([init.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
          : AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (response.ok) {
        if (response.status === 204) return undefined as T;
        const body = await response.text();
        if (!body.trim()) return undefined as T;
        try {
          return JSON.parse(body) as T;
        } catch {
          if (attempt < retries) {
            await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
            continue;
          }
          throw new HubSpotApiError(
            `HubSpot returned a non-JSON response: ${path}`,
            502,
            body.slice(0, 1_000),
          );
        }
      }

      const body = await response.text();
      if ((response.status === 429 || response.status >= 500) && attempt < retries) {
        const retryAfter = Number(response.headers.get("retry-after") ?? "0");
        const delay = retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** attempt;
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }

      logHubSpotFailure(path, response);
      throw new HubSpotApiError(`HubSpot request failed: ${path}`, response.status, body.slice(0, 1_000));
    } catch (error) {
      lastError = error;
      if (error instanceof HubSpotApiError || attempt === retries) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Unknown HubSpot API error");
}

export async function searchAll(
  objectType: string,
  properties: readonly string[],
  filters: SearchFilter[],
  sorts: string[] = [],
): Promise<HubSpotRecord[]> {
  const records: HubSpotRecord[] = [];
  let after: string | undefined;

  do {
    const response = await scheduleSearch(() =>
      hubspotRequest<SearchResponse>(`/crm/v3/objects/${objectType}/search`, {
        method: "POST",
        body: JSON.stringify({
          filterGroups: filters.length ? [{ filters }] : [],
          properties,
          sorts,
          limit: SEARCH_PAGE_SIZE,
          ...(after ? { after } : {}),
        }),
      }),
    );

    records.push(...response.results);
    after = response.paging?.next?.after;
  } while (after);

  return records;
}

/** A bounded page using the same portal-wide search throttle as the dashboard. */
export function searchWorkspacePage(
  objectType: "tasks" | "contacts" | "companies" | "calls",
  properties: readonly string[],
  filters: SearchFilter[],
  sort: "hs_timestamp" | "hs_object_id" | "-hs_timestamp" | "-hs_object_id",
  limit: number,
  after?: string,
) {
  return scheduleSearch(() => hubspotRequest<SearchResponse>(`/crm/v3/objects/${objectType}/search`, {
    method: "POST",
    body: JSON.stringify({
      properties, filterGroups: [{ filters }], sorts: [sort], limit,
      ...(after ? { after: Number(after) } : {}),
    }),
  }));
}

export async function batchRead(
  objectType: string,
  ids: string[],
  properties: readonly string[],
): Promise<HubSpotRecord[]> {
  if (!ids.length) return [];
  const uniqueIds = [...new Set(ids)];
  const responses = await mapConcurrent(
    chunks(uniqueIds),
    BATCH_CONCURRENCY,
    (batch) => hubspotRequest<BatchResponse>(`/crm/v3/objects/${objectType}/batch/read`, {
      method: "POST",
      body: JSON.stringify({
        archived: false,
        properties,
        inputs: batch.map((id) => ({ id })),
      }),
    }),
  );
  return responses.flatMap((response) => response.results);
}

function onlyMissingAssociationSources(response: AssociationResponse, batch: AssociationInput[]) {
  const { errors, numErrors, results, status } = response;
  if (status !== 'COMPLETE' || !Array.isArray(errors) || errors.length !== numErrors || !Array.isArray(results)) return false;

  const remaining = new Map(batch.map(input => [input.id, input.after]));
  for (const result of results) {
    if (!remaining.delete(String(result.from.id))) return false;
  }
  for (const error of errors) {
    const ids = error?.context?.fromObjectId;
    if (error?.status !== 'error' || error.category !== 'OBJECT_NOT_FOUND' || !Array.isArray(ids) || ids.length !== 1) return false;
    const [id] = ids;
    if (typeof id !== 'string' || remaining.get(id) !== undefined || !remaining.delete(id)) return false;
  }
  return remaining.size === 0;
}

// A batch OBJECT_NOT_FOUND is not evidence of zero calls. Check one source
// directly before accepting an empty history for an assignment.
export async function confirmEmptyHistory(from:"companies"|"contacts"|"tasks",to:OutreachObject|"meetings"|"tasks"|"companies"|"contacts"|"notes"|"deals",id:string) {
  if (!/^[1-9]\d*$/.test(id)) return false;
  const data = await hubspotRequest<{results?:unknown[]; paging?:unknown; errors?:unknown[]; numErrors?:number; status?:string}>(
    `/crm/v4/objects/${from}/${id}/associations/${to}?limit=1`, {}, 0,
  );
  return Array.isArray(data?.results) && data.results.length === 0 && !data.paging &&
    !data.errors?.length && !data.numErrors && (!data.status || data.status === "COMPLETE");
}

async function readCompleteAssociationPath(path: string, fromIds: string[], batchSize: number, options: CompleteAssociationOptions) {
  const { hubspotDefinedTypeId, allowMissingSources } = options;
  const associationMap = new Map<string, string[]>();
  const visited = new Set<string>();
  let inputs: AssociationInput[] = [...new Set(fromIds)].map((id) => ({ id }));
  while (inputs.length) {
    const responses = await mapConcurrent(chunks(inputs, batchSize), BATCH_CONCURRENCY, async (batch) => ({
      batch,
      response: await hubspotRequest<AssociationResponse>(path, {
        method: "POST",
        body: JSON.stringify({ inputs: batch }),
      }),
    }));
    inputs = [];
    for (const { batch, response } of responses) {
      if (options.requireEverySource && (
        response.status !== "COMPLETE" || response.errors?.length ||
        batch.some(input => !response.results.some(row => String(row.from.id) === input.id && Array.isArray(row.to)))
      )) throw new HubSpotApiError("Unconfirmed HubSpot association history", 502, path);
      const batchErrors = response.numErrors || (allowMissingSources && response.errors?.length);
      if (allowMissingSources && !options.allowLegacyFallback && (
        response.status !== "COMPLETE" || !Array.isArray(response.results) ||
        response.results.some(row => !Array.isArray(row.to) || row.to.some(t => !(t.toObjectId ?? t.id))) ||
        (!batchErrors && batch.some(input => !response.results.some(row => String(row.from.id) === input.id)))
      )) throw new HubSpotApiError("Unconfirmed HubSpot association response", 502, path);
      if ((response.status && response.status !== "COMPLETE") || (batchErrors && !(allowMissingSources && onlyMissingAssociationSources(response, batch)))) {
        throw new HubSpotApiError("Incomplete HubSpot association batch", 502, path);
      }
      for (const { from, to, paging } of response.results) {
        const id = String(from.id);
        const targets = (to ?? []).filter((target) =>
          hubspotDefinedTypeId === undefined || target.associationTypes?.some((type) =>
            type.category === "HUBSPOT_DEFINED" && type.typeId === hubspotDefinedTypeId),
        );
        const values = targets.map((target) => String(target.toObjectId ?? target.id ?? "")).filter(Boolean);
        associationMap.set(id, [...new Set([...(associationMap.get(id) ?? []), ...values])]);
        const after = paging?.next?.after;
        if (after) {
          const cursor = `${id}:${after}`;
          if (visited.has(cursor)) throw new HubSpotApiError("Repeated HubSpot association cursor", 502, path);
          visited.add(cursor);
          inputs.push({ id, after });
        }
      }
    }
  }
  return associationMap;
}

export async function readAssociations(
  fromObjectType: string,
  toObjectType: string,
  fromIds: string[],
  options?: CompleteAssociationOptions,
): Promise<Map<string, string[]>> {
  const associationMap = new Map<string, string[]>();
  if (!fromIds.length) return associationMap;
  const paths = [
    `/crm/v4/associations/${fromObjectType}/${toObjectType}/batch/read`,
    `/crm/associations/2026-03/${fromObjectType}/${toObjectType}/batch/read`,
    `/crm/v3/associations/${fromObjectType}/${toObjectType}/batch/read`,
  ];
  if (options?.complete) {
    if (!options.allowLegacyFallback) {
      return readCompleteAssociationPath(paths[0], fromIds, COMPLETE_ASSOCIATION_BATCH_SIZE, options);
    }
    for (const path of paths.slice(0, -1)) {
      try {
        return await readCompleteAssociationPath(path, fromIds, COMPLETE_ASSOCIATION_BATCH_SIZE, options);
      } catch (error) {
        // Incomplete data, missing permissions, and exhausted rate-limit retries must remain visible.
        if (!(error instanceof HubSpotApiError) || ![400, 404, 405].includes(error.status)) throw error;
      }
    }
    return readCompleteAssociationPath(paths[2], fromIds, BATCH_SIZE, options);
  }

  const readBatch = async (batch: string[]) => {
    const body = JSON.stringify({ inputs: batch.map((id) => ({ id })) });
    let lastError: unknown;
    for (const path of paths) {
      try {
        return await hubspotRequest<AssociationResponse>(path, { method: "POST", body });
      } catch (error) {
        lastError = error;
        if (!(error instanceof HubSpotApiError)) throw error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error("Unable to read HubSpot associations");
  };

  const responses = await mapConcurrent(
    chunks([...new Set(fromIds)]),
    BATCH_CONCURRENCY,
    readBatch,
  );

  for (const response of responses) {
    for (const item of response.results ?? []) {
      associationMap.set(
      item.from.id,
      (item.to ?? [])
        .map((target) => String(target.toObjectId || target.id || ""))
        .filter(Boolean),
    );
    }
  }

  return associationMap;
}

export async function listOwners(): Promise<HubSpotOwner[]> {
  return cachedReference("owners", async () => {
    const owners: HubSpotOwner[] = [];
    let after: string | undefined;

    do {
      const query = new URLSearchParams({ limit: "500", archived: "false" });
      if (after) query.set("after", after);
      const response = await hubspotRequest<OwnersResponse>(`/crm/v3/owners/?${query.toString()}`);
      owners.push(
        ...response.results.map((owner) => ({
          id: String(owner.id),
          name: [owner.firstName, owner.lastName].filter(Boolean).join(" ") || owner.email || String(owner.id),
          email: owner.email,
          userId: owner.userId != null ? String(owner.userId) : owner.userIdIncludingInactive != null ? String(owner.userIdIncludingInactive) : undefined,
        })),
      );
      after = response.paging?.next?.after;
    } while (after);

    return owners;
  });
}

export async function listDealStages(): Promise<Map<string, string>> {
  return cachedReference("deal-stages", async () => {
    const response = await hubspotRequest<PipelinesResponse>("/crm/v3/pipelines/deals");
    const stages = new Map<string, string>();
    for (const pipeline of response.results) {
      for (const stage of pipeline.stages) stages.set(stage.id, stage.label);
    }
    return stages;
  });
}

export async function getPropertyDefinitions(
  objectType: string,
  propertyNames: readonly string[],
): Promise<HubSpotPropertyDefinition[]> {
  const names = [...new Set(propertyNames)].sort();
  return cachedReference(`properties:${objectType}:${names.join(",")}`, () =>
    mapConcurrent(
      names,
      BATCH_CONCURRENCY,
        async (propertyName) => {
          const field = await hubspotRequest<HubSpotPropertyDefinition>(
            `/crm/v3/properties/${objectType}/${encodeURIComponent(propertyName)}`,
          );
          // Calls use external disposition IDs. The property definition can
          // legitimately have zero inline options even for an active outcome.
          if (objectType !== "calls" || propertyName !== "hs_call_disposition" ||
              field.name !== propertyName || !field.externalOptions) return field;
          const rows = await hubspotRequest<Array<{id:string;label:string;deleted:boolean}>>("/calling/v1/dispositions");
          if (!Array.isArray(rows)) throw Error("Unable to verify call outcomes");
          const options = rows.filter(r => r.deleted === false && typeof r.id === "string" && typeof r.label === "string")
            .map(r => ({value:r.id, label:r.label, hidden:false}));
          return {...field,options};
        },
    ),
  );
}

// Discover optional mappings once per reference-cache window. Missing custom
// properties are normal and should not break a dashboard contact search.
export type PropertyLabels = Map<string, ReadonlyMap<string, string>>;
export async function availablePropertyNames(objectType: string, labels?: PropertyLabels): Promise<Set<string>> {
  const catalog = await cachedReference(`property-names:${objectType}`, async () => {
    const response = await hubspotRequest<{ results: HubSpotPropertyDefinition[] }>(`/crm/v3/properties/${objectType}`);
    // Reuse the discovery response for display only. Never use this cache to authorize a write.
    const options: PropertyLabels = new Map();
    for (const field of response.results) {
      if (field.options?.length) options.set(field.name, new Map(field.options.map(o => [o.value, o.label])));
    }
    return { names: response.results.map(property => property.name), options };
  });
  if (labels) for (const [name, options] of catalog.options) labels.set(name, options);
  return new Set(catalog.names);
}

export interface CreateMeetingInput {
  contactIds: string[];
  ownerId: string;
  title: string;
  body: string;
  internalNotes: string;
  startAt: string;
  endAt: string;
  externalUrl: string;
  location: string;
}

export async function createMeeting(input: CreateMeetingInput): Promise<HubSpotRecord> {
  const contactIds = [...new Set(input.contactIds)];
  const associationTypeId = contactIds.length ? await activityLink("meetings", "contacts") : undefined;
  const associations = contactIds.map((contactId) => ({
    to: { id: contactId },
    types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId }],
  }));

  return hubspotRequest<HubSpotRecord>("/crm/v3/objects/meetings", {
    method: "POST",
    body: JSON.stringify({
      properties: {
        hs_timestamp: input.startAt,
        hubspot_owner_id: input.ownerId,
        hs_meeting_title: input.title,
        hs_meeting_body: input.body,
        hs_internal_meeting_notes: input.internalNotes,
        hs_meeting_external_url: input.externalUrl,
        hs_meeting_location: input.location,
        hs_meeting_start_time: input.startAt,
        hs_meeting_end_time: input.endAt,
        hs_meeting_outcome: "SCHEDULED",
      },
      ...(associations.length ? { associations } : {}),
    }),
  }, 0); // Retrying an ambiguous create can duplicate a real meeting.
}

export async function archiveMeeting(meetingId: string): Promise<void> {
  await hubspotRequest<void>(`/crm/v3/objects/meetings/${encodeURIComponent(meetingId)}`, { method: "DELETE" });
}

export type FollowupTaskInput = {
  contactId: string; dealId: string; ownerId: string; companyId?: string;
  title: string; dueAt: string; type: 'CALL' | 'EMAIL' | 'TODO' | 'LINKED_IN'; reminderAt?:string; priority?: 'HIGH'; body?:string;
};

export async function createFollowupTaskOnce(input: FollowupTaskInput): Promise<HubSpotRecord> {
  const targets = [{ object: 'contacts', id: input.contactId },
    ...(input.dealId ? [{ object: 'deals', id: input.dealId }] : []),
    ...(input.companyId ? [{ object: 'companies', id: input.companyId }] : [])];
  const associations = await Promise.all(targets.map(async target => {
    const labels = await hubspotRequest<{ results: { category: string; typeId: number; label: string | null }[] }>(`/crm/v4/associations/tasks/${target.object}/labels`);
    const association = labels.results.find(a => a.category === 'HUBSPOT_DEFINED' && a.label === null);
    if (!association) throw new Error('Task association definition unavailable');
    return { to: { id: target.id }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: association.typeId }] };
  }));
  // No automatic retry: a timeout or 5xx can occur after HubSpot committed.
  return hubspotRequest<HubSpotRecord>('/crm/v3/objects/tasks', {
    method: 'POST', body: JSON.stringify({ properties: {
      hs_task_subject: input.title, hs_timestamp: input.dueAt,
      hubspot_owner_id: input.ownerId, hs_task_type: input.type,
      hs_task_status: 'NOT_STARTED',
      ...(input.priority ? {hs_task_priority: input.priority} : {}),
      ...(input.body ? {hs_task_body: input.body} : {}),
      ...(input.reminderAt?{hs_task_reminders:String(Date.parse(input.reminderAt))}:{}),
    }, associations }),
  }, 0);
}

// Do not retry a status change after a timeout. Task ownership might have changed.
export async function completeTaskOnce(id: string) {
  await hubspotRequest<HubSpotRecord>(`/crm/v3/objects/tasks/${encodeURIComponent(id)}`, {
    method: "PATCH", body: JSON.stringify({ properties: { hs_task_status: "COMPLETED" } }),
  }, 0);
}

/** Move existing task deadlines only. The planner verifies each item with a fresh read, even on a timeout. */
export async function updateTaskDueDatesOnce(changes: {id:string;target:string}[]) {
  if (!changes.length || changes.length > 25 || new Set(changes.map(c=>c.id)).size !== changes.length ||
      changes.some(c=>!/^\d+$/.test(c.id) || !Number.isFinite(Date.parse(c.target)))) {
    throw new Error("Invalid task date batch");
  }
  await hubspotRequest("/crm/v3/objects/tasks/batch/update", {
    method: "POST",
    body: JSON.stringify({inputs:changes.map(({id,target})=>({id,properties:{hs_timestamp:target}}))}),
  }, 0);
}

// Only the SDR portfolio field moves on CRM records. Sales / RM ownership stays unchanged.
export async function updatePortfolioOnce(kind:"companies"|"contacts"|"tasks", rows:{id:string;owner:string}[]) {
  if(!rows.length || rows.length>100 || rows.some(r=>!/^[1-9]\d*$/.test(r.id) || (r.owner!==""&&!/^[1-9]\d*$/.test(r.owner)))) {
    throw new Error("Invalid portfolio batch");
  }
  const field=kind==="tasks"?"hubspot_owner_id":"sdr_owner";
  await hubspotRequest("/crm/v3/objects/"+kind+"/batch/update", {
    method:"POST",body:JSON.stringify({inputs:rows.map(({id,owner})=>({id,properties:{[field]:owner}}))})
  },0);
}

// Return success only after a fresh CRM read confirms every submitted value.
export async function updateRecordVerified(objectType: 'deals' | 'meetings' | 'contacts', id: string, properties: Record<string, string>): Promise<HubSpotRecord> {
  await hubspotRequest<HubSpotRecord>(`/crm/v3/objects/${objectType}/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ properties }) });
  const [record] = await batchRead(objectType, [id], [...Object.keys(properties), objectType==='contacts'?'lastmodifieddate':'hs_lastmodifieddate']);
  if (!record || Object.entries(properties).some(([key, value]) => {
    const actual = String(record.properties[key] ?? '');
    return ['next_step_due_date','rm_next_followup_date'].includes(key) && value ? actual.slice(0, 10) !== value : actual !== value;
  })) throw new Error('HubSpot write could not be verified');
  return record;
}

// Contact lookups use OR groups, with a small upper bound. Never treat a
// partial search page as proof that a profile or number is unique.
export async function searchPhoneContacts(filters:SearchFilter[]){
  if(!filters.length||filters.length>5||filters.some(f=>!["IN","EQ","CONTAINS_TOKEN"].includes(f.operator)))
    throw Error("Invalid contact lookup");
  const body=JSON.stringify({filterGroups:filters.map(f=>({filters:[f]})),properties:["hs_object_id"],limit:100});
  if(body.length>3000)throw Error("Profile too long for a complete search");
  const page=await scheduleSearch(()=>hubspotRequest<SearchResponse>("/crm/v3/objects/contacts/search",{
    method:"POST",body,
  }));
  if(page.paging?.next||page.total!==page.results.length||page.results.some(r=>r.archived||!r.id))
    throw Error("Incomplete contact matches");
  return page.results.map(r=>r.id);
}

// Only called for a verified contact with zero company associations. Use
// default associations so an existing primary can never be overwritten.
export async function associateWorkCompanyOnce(contactId:string,companyId:string) {
  if (![contactId,companyId].every(id=>/^[1-9]\d{0,19}$/.test(id))) throw Error("Invalid company link");
  await hubspotRequest("/crm/v4/objects/contacts/"+contactId+"/associations/default/companies/"+companyId,
    {method:"PUT"},0);
}

export function primaryContactCompanyType(){
  return cachedReference("contact-primary-company-type",async()=>{
    const data=await hubspotRequest<{results:Array<{category:string;typeId:number}>}>("/crm/v4/associations/contacts/companies/labels");
    const primary=data.results.find(r=>r.category==="HUBSPOT_DEFINED"&&r.typeId===1);
    if(!primary)throw Error("Primary company association unavailable");
    return primary.typeId;
  });
}

export async function createPhoneContactOnce(properties:Record<string,string>,companyId:string,typeId:number){
  const allowed=["firstname","lastname","jobtitle","phone","gtm_linkedin_url","company","sdr_owner"];
  if(!/^[1-9]\d{0,19}$/.test(companyId)||typeId!==1||!properties.firstname||!properties.lastname||
     !properties.sdr_owner||!properties.gtm_linkedin_url||!/^\+[1-9]\d{7,14}$/.test(properties.phone)||
     Object.keys(properties).some(k=>!allowed.includes(k)))throw Error("Invalid contact fields");
  return hubspotRequest<HubSpotRecord>("/crm/v3/objects/contacts",{
    method:"POST",body:JSON.stringify({properties,associations:[{to:{id:companyId},
      types:[{associationCategory:"HUBSPOT_DEFINED",associationTypeId:typeId}]}]}),
  },0);
}

export async function fillPhoneOnce(id:string,phone:string){
  if(!/^[1-9]\d{0,19}$/.test(id)||!/^\+[1-9]\d{7,14}$/.test(phone))throw Error("Invalid contact details");
  await hubspotRequest("/crm/v3/objects/contacts/"+id,{method:"PATCH",body:JSON.stringify({properties:{phone}})},0);
}

// The reference catalog may be stale for hours. Check the live contact enum
// for the editor, especially before accepting a previously displayed option.
export function contactLeadStatusDefinition() {
  return hubspotRequest<HubSpotPropertyDefinition>("/crm/v3/properties/contacts/hs_lead_status");
}

export async function setContactLeadStatusOnce(id: string, status: string) {
  if (!/^[1-9]\d{0,19}$/.test(id) || !status.trim()) throw Error("Invalid contact status");
  await hubspotRequest("/crm/v3/objects/contacts/" + id, {
    method: "PATCH", body: JSON.stringify({ properties: { hs_lead_status: status } }),
  }, 0);
}

export async function setMailboxStatusOnce(id:string, status:string) {
  if (!/^[1-9]\d{0,19}$/.test(id) || !["valid","invalid","unknown","catch_all"].includes(status))
    throw Error("Invalid MillionVerifier status");
  await hubspotRequest("/crm/v3/objects/contacts/"+id,{
    method:"PATCH",body:JSON.stringify({properties:{gtm_email_status:status}}),
  },0);
}

export function readMailboxContact(id:string) {
  if (!/^[1-9]\d{0,19}$/.test(id)) throw Error("Invalid contact");
  return hubspotRequest<HubSpotRecord & {propertiesWithHistory?:{gtm_email_status?:{timestamp:string}[]}}>(
    "/crm/v3/objects/contacts/"+id+"?properties=email,sdr_owner,gtm_email_status&propertiesWithHistory=gtm_email_status");
}

// Company research writes are fill-only. A timeout must go to the caller's
// fresh read, never to a blind PATCH retry after an intervening CRM change.
export async function updateWorkspaceAtsOnce(id: string, properties: Record<string, string>) {
  const allowed = new Set(["career_page_url", "career_page_status", "detected_ats", "ats_status",
    "ats_confidence", "ats_evidence_url", "ats_evidence_reason"]);
  if (!/^[1-9]\d{0,19}$/.test(id) || !Object.keys(properties).length ||
      Object.entries(properties).some(([key, value]) => !allowed.has(key) || !value?.trim())) {
    throw Error("Invalid ATS changes");
  }
  await hubspotRequest("/crm/v3/objects/companies/" + id, {
    method: "PATCH", body: JSON.stringify({ properties }),
  }, 0);
}

// Separate from the interactive ATS editor. No creation, deletion or ownership fields.
export async function fillHiringCompanyOnce(id:string,properties:Record<string,string>){
 const allowed = new Set(["career_page_url","detected_ats","ats_status","ats_confidence","ats_evidence_url",
  "ats_evidence_reason","career_portal_type","gtm_job_posting_channels","gtm_job_application_channels",
  "gtm_hiring_channel_evidence","public_application_method"])
 if(!/^[1-9]\d{0,19}$/.test(id)||!Object.keys(properties).length||
  Object.entries(properties).some(([k,v])=>!allowed.has(k)||!v?.trim()||v.length>3000))throw Error("Invalid company fill")
 await hubspotRequest("/crm/v3/objects/companies/"+id,{method:"PATCH",body:JSON.stringify({properties})},0)
}

// Bounded, user-triggered company lookup; candidates never establish meeting identity.
export async function searchCompanyCandidates(query:string) {
 return scheduleSearch(()=>hubspotRequest<SearchResponse>('/crm/v3/objects/companies/search',{
  method:'POST',body:JSON.stringify({query,properties:['name','domain'],limit:20}),
 }));
}

export async function createWorkContactOnce(fields: {
 firstname:string;lastname:string;jobtitle:string;country:string;email:string;phone:string
},ownerId:string,companyId:string) {
 const {firstname,lastname,jobtitle,country,email,phone}=fields;
 const typeId=await primaryContactCompanyType();
 return hubspotRequest<HubSpotRecord>('/crm/v3/objects/contacts',{
  method:'POST',body:JSON.stringify({
   properties:{firstname,lastname,jobtitle,country,email,phone,sdr_owner:ownerId},
   associations:[{to:{id:companyId},types:[{associationCategory:'HUBSPOT_DEFINED',associationTypeId:typeId}]}]
  })
 },0);
}
