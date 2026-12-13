import "server-only";
import { createSign } from "node:crypto";
import type { MeetingSheetSource } from "./meeting-sheet-data";
import { loadMeetingTracker, meetingProjection, meetingTracker } from "./meeting-sheet-tracker";
const TTL=120_000;
const state=globalThis as typeof globalThis & {__sdrMeetingSheets?: {cached:Map<string,{snapshot:MeetingSheetSource;expires:number}>;pending:Map<string,Promise<MeetingSheetSource>>}};
const {cached,pending}=state.__sdrMeetingSheets ??= {cached:new Map(),pending:new Map()};
let token:{value:string;expires:number}|undefined;
function credentials() {
  const raw=process.env.GOOGLE_SHEETS_SERVICE_ACCOUNT_B64;
  if (!raw) throw new Error("Google Sheets connection is not configured");
  let c: {client_email:string;private_key:string};
  try { c=JSON.parse(Buffer.from(raw,"base64").toString("utf8")); } catch { throw new Error("Google Sheets credentials are invalid"); }
  if(!c.client_email||!c.private_key) throw new Error("Google Sheets credentials are invalid");
  return c;
}
async function accessToken() {
  if(token&&token.expires>Date.now()) return token.value;
  const c=credentials(), now=Math.floor(Date.now()/1000);
  const enc=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString("base64url");
  const input=`${enc({alg:"RS256",typ:"JWT"})}.${enc({iss:c.client_email,scope:"https://www.googleapis.com/auth/spreadsheets.readonly",aud:"https://oauth2.googleapis.com/token",iat:now,exp:now+3600})}`;
  const signature=createSign("RSA-SHA256").update(input).end().sign(c.private_key,"base64url");
  const response=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:`${input}.${signature}`}),cache:"no-store",signal:AbortSignal.timeout(10_000)});
  if(!response.ok) throw new Error(`Google Sheets authentication failed (${response.status})`);
  const body=await response.json() as {access_token:string;expires_in:number};
  if(!body.access_token) throw new Error("Google Sheets token missing");
  token={value:body.access_token,expires:Date.now()+Math.max(0,body.expires_in-60)*1000};return token.value;
}
async function googleRead(path:string) {
  const response=await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${path}`,{headers:{Authorization:`Bearer ${await accessToken()}`},cache:"no-store",signal:AbortSignal.timeout(15_000)});
  if(!response.ok) {
    if(response.status===401) token=undefined;
    throw new Error(response.status===403||response.status===404?`Tracker access unavailable (${response.status}). Check the configured viewer permissions.`:`Google Sheets read failed (${response.status})`);
  }
  return response.json();
}
export async function readMeetingSheet(ownerId: string, force = false, evidence = false): Promise<MeetingSheetSource | null> {
  const config = meetingTracker(ownerId);
  if (!config) return null;
  const key = JSON.stringify([ownerId, config.id, config.archive]);
  const project = (source: MeetingSheetSource) => meetingProjection(source, config.owner, evidence);
  const previous = cached.get(key);
  if (!force && previous && previous.expires > Date.now()) return project(previous.snapshot);
  const inflight = pending.get(key);
  if (inflight) return project(!force && previous ? previous.snapshot : await inflight);

  const job = (async (): Promise<MeetingSheetSource> => {
    try {
      const snapshot = await loadMeetingTracker(config, googleRead);
      cached.set(key, {snapshot, expires: Date.now() + TTL});
      return snapshot;
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Unable to read tracker";
      const snapshot: MeetingSheetSource = previous?.snapshot.status === "ready"
        ? { ...previous.snapshot, warnings: [`Last successful sheet snapshot retained. Refresh failed. ${reason}`] }
        : { status: "unavailable", url: "", syncedAt: "", rows: [], warnings: [], error: reason };
      cached.set(key, {snapshot, expires: Date.now() + 30_000});
      return snapshot;
    }
  })().finally(() => pending.delete(key));
  pending.set(key,job);
  // Warm polls may use the previous version. A manual refresh awaits the new result.
  return project(!force && previous ? previous.snapshot : await job);
}
