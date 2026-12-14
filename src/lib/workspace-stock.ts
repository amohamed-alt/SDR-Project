import type { HubSpotRecord } from "./types.ts";
import { createHash } from "node:crypto";
import { taskKind } from "./workspace-task-kind.ts";

export const SOURCE_FIELDS = ["hs_created_by_user_id","hs_updated_by_user_id","hs_object_source_label","hs_object_source_detail_1"];
// Fingerprints of immutable Talentera portal creator user IDs, independently
// verified against the connector's user profile and task creation metadata.
// Do not substitute record owner IDs here. Unknown imports and edits fail closed.
const manager = "3147cd134abf3ec56a07e81ba715d8132fb204cab1fb34a211b6d761eedd4e6f";
const chatgpt = "8ec2bc38d2c7f73ba0dde033835d1d4b86fb459558d66d5509ec62548690e259";
const claude = "1e41721eff26f0783ece50a6c1590be5b663a323081cc662c2ce80db806f80e1";
const fingerprint=(id:string)=>createHash("sha256").update("sdr-connector:"+id).digest("hex");
const text = (s:string) => s.normalize("NFKC").replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/g," ").replace(/\s+/g," ").trim();

/** Positive evidence of managed sourcing AND an untouched first outreach task.
 * A subject prefix alone, even the exact dashboard prefix, never grants access. */
export function managedNew(row:HubSpotRecord):boolean {
  const field=(name:string)=>String(row.properties[name]??"").trim();
  const editor=field("hs_updated_by_user_id");
  if(row.archived || field("hs_task_status")!=="NOT_STARTED" ||
    editor && ![manager,chatgpt,claude].includes(fingerprint(editor))) return false;
  const creator=field("hs_created_by_user_id");
  const source=field("hs_object_source_label");
  const detail=field("hs_object_source_detail_1").toLowerCase();
  const machine=source==="INTEGRATION" && (
    (detail==="hubspot connector for chatgpt" && fingerprint(creator)===chatgpt) ||
    (detail==="hubspot connector for claude" && fingerprint(creator)===claude) ||
    (["extensive-lighter","abdullah muhammed"].includes(detail) && !creator)
  );
  const ownerMade=fingerprint(creator)===manager && ["CRM_UI","IMPORT","INTEGRATION"].includes(source);
  if(!machine && !ownerMade) return false;
  const subject=text(field("hs_task_subject")), body=text(field("hs_task_body"));
  if(!subject || /^(?:data qa|phone review|review|internal|new phone|verify|check number)\b/i.test(subject))return false;
  const kind=taskKind(field("hs_task_subject"), field("hs_task_body"));
  if(/\b(?:no[ _-]?answer|wrong[ _-]?number|left (?:a )?voicemail|call attempted|attempted (?:to )?(?:call|contact)|all trials|already contacted|email sent|whatsapp sent)\b|لم يرد|لا يوجد رد|بدون رد|رقم (?:غلط|خاطئ)/i.test(subject+" "+body))return false;
  if(/\b(?:spoke|promised|agreed to|prior conversation|reserved (?:a )?slot|asked (?:me |us )?to|talked (?:to|with)|previous (?:call|conversation)|ring (?:back|tomorrow))\b|بعد المكالم[ةه]|طلب التواصل|اتفقنا|تواصلنا|كلمت[هة]/i.test(subject+" "+body))return false;
  if(kind==="followup" || /\b(?:follow[\s-]*up|call[\s-]*back|call (?:again|later)|re[\s-]*schedule|retry|second (?:call|attempt)|already (?:met|called|spoke)|requested (?:a )?call|reconnect|reactivation|promised|spoke (?:with|to)|do not (?:contact|call))\b|متابع[ةه]|فولو\s*[اأ]ب|معاودة|اتصل تاني/i.test(subject+" "+body))return false;
  if(kind==="new")return true;
  // Legacy imports used a plain Call title with a structured campaign brief.
  // Exclude arbitrary tasks from the same app, including its data repair queues.
  if(!machine || field("hs_task_type")!=="CALL" || !/^Call\s+\S/i.test(subject)) return false;
  if(detail==="extensive-lighter")return /^(?:🎯\s*)?(?:AI SDR BRIEF|MARITA SALES INTELLIGENCE BRIEF|MARITA CALL BRIEF)\b/i.test(body);
  if(fingerprint(creator)===claude)return /^Call HR contact -/i.test(subject)&&/^Outbound call task\. Contact:/i.test(body);
  return fingerprint(creator)===chatgpt && /^Mobile:\s*\+?\d/i.test(body);
}
