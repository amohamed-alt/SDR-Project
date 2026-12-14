import "server-only";

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { listOwners } from "@/lib/hubspot";
import { readHostFreeBusy } from "@/lib/domain-freebusy";
import { workGoogleClient } from "@/lib/work-google-client";
import type { HubSpotOwner } from "@/lib/types";
import { organizerSalesIds, salesCalendars, schedulerEmail, validCalendarPair } from "@/lib/workspace-scheduler";
import {
  classifyFreeBusyResponse,
  classifyMeetingAvailability,
  type GoogleFreeBusyResponse,
} from "@/lib/calendar-availability";
import {
  calendarOrganizer,
  type CalendarOrganizerId,
} from "@/lib/calendar-organizers";
import {
  normalizeCalendarTokenStore,
  type CalendarTokenStore,
  type StoredCalendarConnection,
} from "@/lib/calendar-token-store";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";
const GOOGLE_CALENDAR_API = "https://www.googleapis.com/calendar/v3";
const TOKEN_STORE_PATH = process.env.GOOGLE_TOKEN_STORE_PATH ?? "/app/data/google-calendar.json";
const SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.events.freebusy",
];

interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  expectedEmail: string;
}

interface GoogleTokenResponse {
  access_token: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
}

interface GoogleUserInfo {
  email: string;
  verified_email?: boolean;
}

export interface CalendarConnectionStatus {
  configured: boolean;
  connected: boolean;
  email?: string;
  connectedAt?: string;
  shareOwnAvailability?: boolean;
}

export interface GoogleCalendarEvent {
  id: string;
  htmlLink: string;
  organizer?: { email?: string };
  hangoutLink?: string;
  conferenceData?: {
    entryPoints?: Array<{ entryPointType?: string; uri?: string }>;
    createRequest?: { status?: { statusCode?: string } };
  };
}

export interface CalendarDraftInput {
  requestId: string;
  title: string;
  description: string;
  startDateTime: string;
  endDateTime: string;
  timeZone: string;
  hubspotContactId: string;
  hubspotOwnerId: string;
  createGoogleMeet: boolean;
}

export interface CalendarAvailabilityInput {
  calendarId: string;
  ownerId: string;
  secondaryCalendarId?: string;
  skipOrganizer?: boolean;
  timeMin: string;
  timeMax: string;
  timeZone: string;
}

export class GoogleCalendarError extends Error {
  constructor(message: string, public readonly status = 500, public readonly details = "") {
    super(message);
    this.name = "GoogleCalendarError";
  }
}

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new GoogleCalendarError(`${name} is not configured`, 503);
  return value;
}

async function privateMap(filename: "calendar-pairs.json" | "google-identities.json", override?: string): Promise<Record<string, unknown>> {
  const path = join(process.env.SDR_WORKSPACE_DIR || "/app/data/workspace", filename);
  try {
    const map: unknown = JSON.parse(override?.trim() || await readFile(/* turbopackIgnore: true */ path, "utf8"));
    if (map && typeof map === "object" && !Array.isArray(map)) return map as Record<string, unknown>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
  }
  throw new GoogleCalendarError("The Google work account directory could not be verified.", 503);
}

export async function expectedGoogleEmail(organizerId: CalendarOrganizerId) {
  const organizer = calendarOrganizer(organizerId);
  let email = process.env[organizer.emailEnvironmentVariable]?.trim().toLowerCase() || organizer.email;
  if (!email && (organizerId === "zein" || organizerId === "ursula" || organizerId === "bassam")) {
    const configured = (await privateMap("google-identities.json"))[organizerId];
    if (configured === undefined) {
      const ownerId = organizerSalesIds[organizerId];
      email = salesCalendars(await listOwners()).find(owner => owner.id === ownerId)?.email ?? "";
    } else if (typeof configured === "string") {
      email = configured.trim().toLowerCase();
    }
  }
  if (!schedulerEmail(email)) throw new GoogleCalendarError("This work account could not be verified.", 503);
  return email;
}

export async function configuredSalesCalendars(owners: HubSpotOwner[], organizerId: CalendarOrganizerId) {
  const pairs = await privateMap("calendar-pairs.json", process.env.GOOGLE_CALENDAR_PAIRS);
  const ownId = organizerId === "zein" || organizerId === "ursula" || organizerId === "bassam"
    ? organizerSalesIds[organizerId] : undefined;
  return salesCalendars(owners, pairs).filter(owner => owner.id !== ownId);
}

export function calendarSelection(
  owner: Awaited<ReturnType<typeof configuredSalesCalendars>>[number], organizerEmail: string, secondary?: string,
) {
  const secondaryCalendarId = owner.secondaryEmail || secondary;
  const calendarId = owner.calendarEmail ?? owner.email;
  if (owner.pairInvalid || owner.email === organizerEmail || calendarId === organizerEmail || secondaryCalendarId === organizerEmail
    || (owner.secondaryEmail && secondary && owner.secondaryEmail !== secondary)
    || (secondaryCalendarId && !validCalendarPair(calendarId, secondaryCalendarId))) return null;
  return { calendarId, ownerId: owner.id, secondaryCalendarId };
}

async function config(organizerId: CalendarOrganizerId): Promise<GoogleConfig> {
  const expectedEmail = await expectedGoogleEmail(organizerId);
  const oauth = workGoogleClient(expectedEmail);
  if (!oauth) throw new GoogleCalendarError("The Google Calendar client is not configured for this work account.", 503);
  return {
    clientId: oauth.client,
    clientSecret: oauth.secret,
    redirectUri: required("GOOGLE_REDIRECT_URI"),
    expectedEmail,
  };
}

const clientFingerprint = (clientId: string) => createHash("sha256").update(clientId).digest("base64url");
function belongsToClient(connection: StoredCalendarConnection | undefined, settings: GoogleConfig): connection is StoredCalendarConnection {
  // Older credentials were issued only to the original Google client.
  return connection?.email === settings.expectedEmail && (connection.clientFingerprint === undefined
    ? settings.clientId === process.env.GOOGLE_CLIENT_ID?.trim()
    : connection.clientFingerprint === clientFingerprint(settings.clientId));
}

function encryptionKey() {
  const raw = required("GOOGLE_TOKEN_ENCRYPTION_KEY");
  const key = /^[a-f0-9]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (key.length !== 32) throw new GoogleCalendarError("GOOGLE_TOKEN_ENCRYPTION_KEY must contain 32 bytes", 503);
  return key;
}

function encrypt(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ciphertext].map((item) => item.toString("base64url")).join(".");
}

function decrypt(value: string) {
  const [ivRaw, tagRaw, ciphertextRaw] = value.split(".");
  if (!ivRaw || !tagRaw || !ciphertextRaw) throw new GoogleCalendarError("Stored Google credential is invalid", 503);
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivRaw, "base64url"));
  decipher.setAuthTag(Buffer.from(tagRaw, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextRaw, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

async function readStore(): Promise<CalendarTokenStore> {
  try {
    const parsed = normalizeCalendarTokenStore(JSON.parse(
      await readFile(/* turbopackIgnore: true */ TOKEN_STORE_PATH, "utf8"),
    ));
    if (!parsed) {
      throw new Error("Unsupported credential store version");
    }
    return parsed;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { version: 2, connections: {} };
    }
    throw new GoogleCalendarError("Unable to read the encrypted Google credential store", 503, error instanceof Error ? error.message : "Unknown error");
  }
}

let writeQueue = Promise.resolve();

function updateStore(change: (store: CalendarTokenStore) => void) {
  const action = async () => {
    // Serialize the complete read-modify-write, including simultaneous links.
    const store = await readStore();
    change(store);
    await mkdir(/* turbopackIgnore: true */ dirname(TOKEN_STORE_PATH), { recursive: true });
    const temporaryPath = `${TOKEN_STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(/* turbopackIgnore: true */ temporaryPath, JSON.stringify(store, null, 2), { encoding: "utf8", mode: 0o600 });
    await rename(/* turbopackIgnore: true */ temporaryPath, /* turbopackIgnore: true */ TOKEN_STORE_PATH);
  };
  writeQueue = writeQueue.then(action, action);
  return writeQueue;
}

export async function isGoogleCalendarConfigured(organizerId: CalendarOrganizerId) {
  try {
    await config(organizerId);
    encryptionKey();
    return true;
  } catch {
    return false;
  }
}

export async function calendarConnectionStatus(
  organizerId: CalendarOrganizerId,
): Promise<CalendarConnectionStatus> {
  if (!await isGoogleCalendarConfigured(organizerId)) {
    return { configured: false, connected: false };
  }
  const store = await readStore();
  const connection = store.connections[organizerId];
  return belongsToClient(connection, await config(organizerId))
    ? { configured: true, connected: true, email: connection.email, connectedAt: connection.connectedAt,
      shareOwnAvailability: connection.shareOwnAvailability === true }
    : { configured: true, connected: false };
}

export async function googleAuthorizationUrl(state: string, organizerId: CalendarOrganizerId) {
  const settings = await config(organizerId);
  const query = new URLSearchParams({
    client_id: settings.clientId,
    redirect_uri: settings.redirectUri,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "false",
    state,
  });
  if (settings.expectedEmail) query.set("login_hint", settings.expectedEmail);
  return `${GOOGLE_AUTH_URL}?${query.toString()}`;
}

async function tokenRequest(body: URLSearchParams) {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({})) as GoogleTokenResponse & { error?: string; error_description?: string };
  if (!response.ok || !payload.access_token) {
    throw new GoogleCalendarError("Google authorization failed", 502, payload.error_description || payload.error || `HTTP ${response.status}`);
  }
  return payload;
}

export async function connectGoogleCalendar(code: string, organizerId: CalendarOrganizerId) {
  const settings = await config(organizerId);
  const organizer = calendarOrganizer(organizerId);
  const tokens = await tokenRequest(new URLSearchParams({
    code,
    client_id: settings.clientId,
    client_secret: settings.clientSecret,
    redirect_uri: settings.redirectUri,
    grant_type: "authorization_code",
  }));
  const userResponse = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
    cache: "no-store",
  });
  const user = await userResponse.json().catch(() => ({})) as Partial<GoogleUserInfo>;
  if (!userResponse.ok || !user.email || user.verified_email !== true) {
    throw new GoogleCalendarError("Unable to verify the connected Google account", 502);
  }
  const email = user.email.toLowerCase();
  if (email !== settings.expectedEmail) {
    throw new GoogleCalendarError(
      `Connect the configured ${organizer.shortName} account (${settings.expectedEmail})`,
      403,
    );
  }
  await updateStore(store => {
    const existing = store.connections[organizerId];
    const prior = belongsToClient(existing, settings) ? existing : undefined;
    const refreshToken = tokens.refresh_token ?? (prior ? decrypt(prior.encryptedRefreshToken) : "");
    if (!refreshToken) {
      throw new GoogleCalendarError("Google did not return offline access. Revoke the app permission, then connect again.", 409);
    }
    const now = new Date().toISOString();
    store.connections[organizerId] = {
      email, encryptedRefreshToken: encrypt(refreshToken), clientFingerprint: clientFingerprint(settings.clientId),
      connectedAt: prior?.connectedAt ?? now, updatedAt: now,
    };
  });
  return { email };
}

export async function disconnectGoogleCalendar(organizerId: CalendarOrganizerId) {
  await updateStore(store => { delete store.connections[organizerId]; });
}

export async function setAvailabilitySharing(organizerId: CalendarOrganizerId, email: string, enabled: boolean) {
  const settings = await config(organizerId);
  if (!Object.hasOwn(organizerSalesIds, organizerId) || email !== settings.expectedEmail) {
    throw new GoogleCalendarError("Confirm the sales calendar before sharing.", 403);
  }
  await updateStore(store => {
    const connection = store.connections[organizerId];
    if (!belongsToClient(connection, settings)) throw new GoogleCalendarError("Reconnect this work calendar.", 409);
    connection.shareOwnAvailability = enabled;
    connection.updatedAt = new Date().toISOString();
  });
}

async function accessToken(organizerId: CalendarOrganizerId, sharedCalendar?: string) {
  const settings = await config(organizerId);
  const organizer = calendarOrganizer(organizerId);
  const store = await readStore();
  const connection = store.connections[organizerId];
  if (!belongsToClient(connection, settings)
      || (sharedCalendar && (connection.email !== sharedCalendar || connection.shareOwnAvailability !== true))) {
    throw new GoogleCalendarError(
      `${organizer.shortName} Google Calendar is not connected`,
      409,
    );
  }
  const tokens = await tokenRequest(new URLSearchParams({
    client_id: settings.clientId,
    client_secret: settings.clientSecret,
    refresh_token: decrypt(connection.encryptedRefreshToken),
    grant_type: "refresh_token",
  }));
  return tokens.access_token;
}

async function calendarRequest<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${GOOGLE_CALENDAR_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
    cache: "no-store",
  });
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  const payload = text ? JSON.parse(text) as T & { error?: { message?: string } } : undefined;
  if (!response.ok) {
    const details = payload && typeof payload === "object" && "error" in payload ? payload.error?.message : text;
    throw new GoogleCalendarError("Google Calendar request failed", 502, details || `HTTP ${response.status}`);
  }
  return payload as T;
}

function videoLink(event: GoogleCalendarEvent) {
  return event.hangoutLink
    ?? event.conferenceData?.entryPoints?.find((entry) => entry.entryPointType === "video")?.uri;
}

function eventsPath(calendarId: string) {
  if (calendarId !== "primary" && !schedulerEmail(calendarId)) {
    throw new GoogleCalendarError("Invalid work calendar.", 400);
  }
  return `/calendars/${encodeURIComponent(calendarId)}/events`;
}

// Check only the caller's effective role. Do not fetch event details, request
// additional scopes or use credentials granted for availability sharing.
export async function canWriteSalesCalendar(organizerId: CalendarOrganizerId, calendarId: string): Promise<boolean> {
  if (!schedulerEmail(calendarId)) return false;
  try {
    const token = await accessToken(organizerId);
    const { accessRole } = await calendarRequest<{ accessRole?: string }>(
      `${eventsPath(calendarId)}?fields=accessRole&maxResults=1`, token,
    );
    return accessRole === "writer" || accessRole === "writerWithoutPrivateAccess" || accessRole === "owner";
  } catch {
    return false;
  }
}

export async function checkCalendarAvailability(
  input: CalendarAvailabilityInput,
  organizerId: CalendarOrganizerId,
) {
  const token = await accessToken(organizerId);
  const host = await expectedGoogleEmail(organizerId);
  const calendars = input.secondaryCalendarId ? [input.calendarId, input.secondaryCalendarId] : [input.calendarId];
  const query = (credential: string, ids: string[]) => calendarRequest<GoogleFreeBusyResponse>(
    "/freeBusy",
    credential,
    {
      method: "POST",
      body: JSON.stringify({
        timeMin: input.timeMin,
        timeMax: input.timeMax,
        timeZone: input.timeZone,
        items: ids.map(id => ({ id })),
      }),
    },
  );
  const payload = await query(token, input.skipOrganizer ? calendars : [host, ...calendars]);
  // A host may opt into sharing their own availability across domains. Only
  // ask that account about itself and never forward its busy intervals.
  const rep = (Object.keys(organizerSalesIds) as Array<keyof typeof organizerSalesIds>)
    .find(key => organizerSalesIds[key] === input.ownerId);
  if (rep && rep !== organizerId) {
    const shared = (await readStore()).connections[rep];
    if (shared?.shareOwnAvailability === true && calendars.includes(shared.email)
      && classifyFreeBusyResponse(shared.email, payload).status === "unavailable") {
      try {
        const ownToken = await accessToken(rep, shared.email);
        const own = classifyFreeBusyResponse(shared.email, await query(ownToken, [shared.email]));
        if (own.status !== "unavailable") {
          payload.calendars ??= {};
          payload.calendars[shared.email] = {
            busy: own.status === "busy" ? [{ start: input.timeMin, end: input.timeMax }] : [],
          };
        }
      } catch {
        // A revoked or inaccessible sales credential must leave this calendar
        // unavailable without invalidating the organizer's own connection.
      }
    }
  }
  // A separate free/busy-only consent can cover the other work domain.
  // It cannot replace the organizer or override a known conflict.
  if (input.secondaryCalendarId) {
    await Promise.all(calendars.map(async id => {
      if (classifyFreeBusyResponse(id, payload).status !== "unavailable") return;
      const result = await readHostFreeBusy(input.ownerId, id, input.timeMin, input.timeMax);
      if (result !== "available" && result !== "busy") return;
      payload.calendars ??= {};
      payload.calendars[id] = {
        busy: result === "busy" ? [{ start: input.timeMin, end: input.timeMax }] : [],
      };
    }));
  }
  // If the person booking is not a guest, the only required calendars are
  // the sales host's. Never report an unchecked SDR calendar as free.
  if (input.skipOrganizer) {
    const result = classifyMeetingAvailability(input.calendarId, input.calendarId, payload, input.secondaryCalendarId);
    return { ...result, hostStatus: "skipped" as const,
      blockedBy: result.blockedBy === "organizer" ? "sales" : result.blockedBy };
  }
  return classifyMeetingAvailability(host, input.calendarId, payload, input.secondaryCalendarId);
}

export async function createCalendarDraft(
  input: CalendarDraftInput,
  organizerId: CalendarOrganizerId,
  calendarId = "primary",
) {
  const path = eventsPath(calendarId);
  const token = await accessToken(organizerId);
  const eventId = `sdr${input.requestId.replace(/-/g, "").toLowerCase()}`;
  const resource = {
    id: eventId,
    summary: input.title,
    description: input.description,
    start: { dateTime: input.startDateTime, timeZone: input.timeZone },
    end: { dateTime: input.endDateTime, timeZone: input.timeZone },
    reminders: { useDefault: true },
    extendedProperties: {
      private: {
        sdrProjectRequestId: input.requestId,
        hubspotContactId: input.hubspotContactId,
        hubspotOwnerId: input.hubspotOwnerId,
      },
    },
    ...(input.createGoogleMeet ? {
      conferenceData: {
        createRequest: {
          requestId: input.requestId,
          conferenceSolutionKey: { type: "hangoutsMeet" },
        },
      },
    } : {}),
  };
  const draft = await calendarRequest<GoogleCalendarEvent>(
    `${path}?conferenceDataVersion=1&sendUpdates=none`,
    token,
    { method: "POST", body: JSON.stringify(resource) },
  );
  function verifyHost(event: GoogleCalendarEvent) {
    if (calendarId !== "primary" && (event.id !== draft.id ||
      event.organizer?.email?.toLowerCase() !== calendarId.toLowerCase())) {
      throw new GoogleCalendarError("Google did not confirm the selected sales host as organizer.", 409);
    }
  }
  try {
    let event = draft;
    verifyHost(event);
    for (let attempt = 0; input.createGoogleMeet && !videoLink(event) && attempt < 5; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      event = await calendarRequest<GoogleCalendarEvent>(
        `${path}/${encodeURIComponent(draft.id)}?conferenceDataVersion=1`, token,
      );
      verifyHost(event);
    }
    if (input.createGoogleMeet && !videoLink(event)) {
      throw new GoogleCalendarError("Google Meet link could not be generated", 502);
    }
    return { event, accessToken: token, meetLink: videoLink(event) ?? "" };
  } catch (error) {
    await deleteCalendarEvent(draft.id, token, organizerId, calendarId).catch(() => undefined);
    throw error;
  }
}

export async function sendCalendarInvitations(eventId: string, attendees: string[], token: string, calendarId = "primary") {
  const uniqueAttendees = [...new Set(attendees.map((email) => email.trim().toLowerCase())
    .filter(email => email && email !== calendarId.toLowerCase()))];
  if (!uniqueAttendees.length) throw new GoogleCalendarError("At least one invitation recipient is required", 400);
  return calendarRequest<GoogleCalendarEvent>(
    `${eventsPath(calendarId)}/${encodeURIComponent(eventId)}?conferenceDataVersion=1&sendUpdates=all`,
    token,
    { method: "PATCH", body: JSON.stringify({ attendees: uniqueAttendees.map((email) => ({ email })) }) },
  );
}

export async function deleteCalendarEvent(
  eventId: string,
  token?: string,
  organizerId?: CalendarOrganizerId,
  calendarId = "primary",
) {
  const activeToken = token ?? await accessToken(organizerId ?? "marita");
  return calendarRequest<void>(
    `${eventsPath(calendarId)}/${encodeURIComponent(eventId)}?sendUpdates=all`,
    activeToken,
    { method: "DELETE" },
  );
}
