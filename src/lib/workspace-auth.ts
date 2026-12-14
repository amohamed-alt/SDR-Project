import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { NextRequest } from "next/server";
import { SDR_OWNERS, type SdrKey } from "./sdr-owners.ts";

export type WorkspaceActor = "manager" | SdrKey;
export const SESSION = "sdr_workspace";
const actors:WorkspaceActor[]=["manager", ...Object.keys(SDR_OWNERS) as SdrKey[]];
const root = () => process.env.SDR_WORKSPACE_DIR || "/app/data/workspace";
const managerSecret = () => (process.env.SDR_ADMIN_PASSWORD || process.env.DASHBOARD_PASSWORD || "").trim();
// Reversible per-workspace switch. Existing sessions and the original PIN
// verifiers stay intact, including across container restarts.
const modeFile=()=>path.join(root(),"team-login-mode");
export const googleActor=(actor:WorkspaceActor)=>actor==="manager"||actor==="daniel"||actor==="marita";
export function pinsPaused():boolean {
  try {
    return readFileSync(/* turbopackIgnore: true */ modeFile(),"utf8").trim()!=="pin";
  } catch(error) {
    return (error as NodeJS.ErrnoException).code!=="ENOENT";
  }
}
export function setPinsPaused(paused:boolean){
  if(!managerSecret()||process.env.DEMO_MODE==="true")throw Error("Unavailable");
  mkdirSync(/* turbopackIgnore: true */ root(),{recursive:true,mode:0o700});
  const file=modeFile(), tmp=file+"."+randomBytes(12).toString("hex")+".next";
  writeFileSync(/* turbopackIgnore: true */ tmp,paused?"google":"pin",{mode:0o600,flag:"wx"});
  renameSync(/* turbopackIgnore: true */ tmp,file);
  if(readFileSync(/* turbopackIgnore: true */ file,"utf8")!==(paused?"google":"pin"))throw Error("Not saved");
}
export function validActor(value: unknown): value is WorkspaceActor {
  return typeof value === "string" && (value === "manager" || Object.hasOwn(SDR_OWNERS, value));
}
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const equal = (a: string,b: string) => timingSafeEqual(Buffer.from(hash(a)),Buffer.from(hash(b)));
// A copy of a verifier file alone must not enable guessing a short PIN.
// A fresh salt also prevents an old session reviving if a PIN is ever reused.
const pinRecord = /^pin-v2\$([a-f0-9]{32})\$[a-f0-9]{64}$/;
function pinVerifier(actor:WorkspaceActor, code:string, salt:string) {
  const digest=createHmac("sha256",managerSecret())
    .update(["workspace-pin-v2",actor,salt,code].join("|")).digest("hex");
  return "pin-v2$"+salt+"$"+digest;
}
function matchesCode(actor:WorkspaceActor, code:string, verifier:string) {
  const pin=pinRecord.exec(verifier);
  // Existing long codes remain usable until individually replaced.
  return equal(verifier,pin ? pinVerifier(actor,code,pin[1]) : hash(code));
}
function codeHash(actor: WorkspaceActor) {
  try {
    const data = readFileSync(/* turbopackIgnore: true */ path.join(root(),actor+".sha256"),"utf8").trim();
    return pinRecord.test(data)||/^[a-f0-9]{64}$/.test(data) ? data : "";
  } catch { return ""; }
}
// Both manager sign-in methods bind their session to the current workspace
// code. Rotating it invalidates sessions created with the recovery password too.
function fingerprint(actor:WorkspaceActor) {
  return codeHash(actor) || (actor==="manager" && managerSecret() ? hash(managerSecret()) : "");
}
export function workspaceAccess(): Record<WorkspaceActor,boolean> {
  return Object.fromEntries(actors.map(actor=>[actor,!!codeHash(actor)])) as Record<WorkspaceActor,boolean>;
}
// Only a manager may rotate a code. The old code and outstanding sessions stop working immediately.
export function rotateCode(actor: WorkspaceActor) {
  if(!validActor(actor)||!managerSecret()||(googleActor(actor)&&pinsPaused()))throw Error("owner");
  const active=actors.map(owner=>({owner,verifier:codeHash(owner)}));
  let code:string;
  do {
    code=String(randomInt(1_000_000)).padStart(6,"0");
  } while(equal(code,managerSecret()) || active.some(({owner,verifier})=>matchesCode(owner,code,verifier)));
  const verifier=pinVerifier(actor,code,randomBytes(16).toString("hex"));
  mkdirSync(/* turbopackIgnore: true */ root(),{recursive:true,mode:0o700});
  const file=path.join(root(),actor+".sha256");
  const tmp=file+"."+randomBytes(12).toString("hex")+".next";
  writeFileSync(/* turbopackIgnore: true */ tmp,verifier,{mode:0o600,flag:"wx"});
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
  if(!recovery&&((googleActor(actor)&&pinsPaused())||!matchesCode(actor,password,verifier)))return null;
  return signSession(actor,verifier);
}
// Called only after the sign-in callback verifies the preconfigured identity.
export function issueVerifiedSession(actor:WorkspaceActor):string|null {
  if(!validActor(actor)||!googleActor(actor)||!managerSecret()||!pinsPaused()||process.env.DEMO_MODE==="true")return null;
  return signSession(actor,fingerprint(actor));
}
function signSession(actor:WorkspaceActor,verifier:string) {
  if(!verifier)return null;
  const exp=String(Date.now()+8*3600000);
  return [actor,exp,signature(actor,exp,verifier)].join(".");
}
export function workspaceActor(request:NextRequest): WorkspaceActor|null {
  const [actor,exp,sig,extra]=(request.cookies.get(SESSION)?.value||"").split(".");
  if(!validActor(actor)||!managerSecret()||!sig||extra!==undefined||!/^\d{13}$/.test(exp)||Number(exp)<=Date.now())return null;
  const verifier=fingerprint(actor);
  return verifier && equal(signature(actor,exp,verifier),sig) ? actor : null;
}
