import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { NextRequest } from "next/server";
import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";

export type WorkspaceActor = "manager" | SdrKey;
export const SESSION = "sdr_workspace";
const root = () => process.env.SDR_WORKSPACE_DIR || "/app/data/workspace";
const managerSecret = () => (process.env.SDR_ADMIN_PASSWORD || process.env.DASHBOARD_PASSWORD || "").trim();
export function validActor(value: unknown): value is WorkspaceActor {
  return typeof value === "string" && (value === "manager" || Object.hasOwn(SDR_OWNERS, value));
}
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const equal = (a: string,b: string) => timingSafeEqual(Buffer.from(hash(a)),Buffer.from(hash(b)));
function codeHash(actor: WorkspaceActor) {
  try {
    const data = readFileSync(/* turbopackIgnore: true */ path.join(root(),actor+".sha256"),"utf8").trim();
    return /^[a-f0-9]{64}$/.test(data) ? data : "";
  } catch { return ""; }
}
// Both manager sign-in methods bind their session to the current workspace
// code. Rotating it invalidates sessions created with the recovery password too.
function fingerprint(actor:WorkspaceActor) {
  return codeHash(actor) || (actor==="manager" && managerSecret() ? hash(managerSecret()) : "");
}
export function workspaceAccess(): Record<WorkspaceActor,boolean> {
  const actors:WorkspaceActor[]=["manager", ...Object.keys(SDR_OWNERS) as SdrKey[]];
  return Object.fromEntries(actors.map(actor=>[actor,!!codeHash(actor)])) as Record<WorkspaceActor,boolean>;
}
// Only a manager may rotate a code. The old code and outstanding sessions stop working immediately.
export function rotateCode(actor: WorkspaceActor) {
  if(!validActor(actor))throw Error("owner");
  const code = randomBytes(18).toString("base64url");
  mkdirSync(/* turbopackIgnore: true */ root(),{recursive:true,mode:0o700});
  const file=path.join(root(),actor+".sha256");
  const tmp=file+"."+randomBytes(12).toString("hex")+".next";
  writeFileSync(/* turbopackIgnore: true */ tmp,hash(code),{mode:0o600,flag:"wx"});
  renameSync(/* turbopackIgnore: true */ tmp,/* turbopackIgnore: true */ file);
  return code;
}
function signature(actor:WorkspaceActor, exp:string, verifier:string) {
  return createHmac("sha256",managerSecret()).update(["workspace-v1",actor,exp,verifier].join("|")).digest("base64url");
}
export function issueSession(actor:WorkspaceActor,password:string) {
  if(!validActor(actor)||!managerSecret()||!password)return null;
  const verifier=fingerprint(actor);
  const recovery=actor==="manager" && equal(managerSecret(),password);
  if(!verifier||(!equal(verifier,hash(password))&&!recovery))return null;
  const exp=String(Date.now()+8*3600000);
  return [actor,exp,signature(actor,exp,verifier)].join(".");
}
export function workspaceActor(request:NextRequest): WorkspaceActor|null {
  const [actor,exp,sig,extra]=(request.cookies.get(SESSION)?.value||"").split(".");
  if(!validActor(actor)||!managerSecret()||!sig||extra!==undefined||!/^\d{13}$/.test(exp)||Number(exp)<=Date.now())return null;
  const verifier=fingerprint(actor);
  return verifier && equal(signature(actor,exp,verifier),sig) ? actor : null;
}
