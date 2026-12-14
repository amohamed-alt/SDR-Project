import type { NextRequest } from "next/server";
import { z } from "zod";
import { crmId, ownerKey, taskApi, taskJson } from "@/lib/workspace-task-api";
import { workspaceTasks } from "@/lib/workspace-tasks";
import { workspaceRequests } from "@/lib/workspace-requests";
import { canonicalCountry } from "@/lib/workspace-country";

export const runtime = "nodejs";
export const maxDuration = 300;
const schema = z.object({
  owner:ownerKey, contactIds:z.array(crmId).min(1).max(25), due:z.iso.date(), confirm:z.boolean(), requestId:z.uuid().optional(),
  newNumbers:z.record(crmId,z.string().regex(/^\d{8,15}$/)).optional(),
  countries:z.record(crmId,z.string().min(1).max(80).refine(c=>canonicalCountry(c)===c)).optional(),
}).strict().refine(({contactIds,countries})=>!countries || (
  Object.keys(countries).length===contactIds.length && new Set(contactIds).size===contactIds.length &&
  contactIds.every(id=>Object.hasOwn(countries,id))
));

export function POST(req:NextRequest) {
  return taskApi(req, "manager", async () => {
    const body = schema.parse(await req.json());
    const run=()=>workspaceTasks.assign(body.owner,body.contactIds,body.due,body.confirm,body.countries,
      ...(body.newNumbers?[body.newNumbers] as const:[] as const));
    return taskJson(body.requestId
      ? await workspaceRequests.fulfill(body.owner,body.requestId,body.contactIds.length,body.confirm,run)
      : await run());
  });
}
