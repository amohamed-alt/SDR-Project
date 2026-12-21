import * as hubspot from "./hubspot.ts";
import { createWorkspaceTaskStore } from "./workspace-task-store.ts";
import { reserveDay } from "./day-capacity.ts";

const store = createWorkspaceTaskStore(hubspot, undefined, true);
export const workspaceTasks: typeof store = {
  ...store,
  assign: (owner,ids,date,confirm,...args) => confirm ? reserveDay(hubspot,owner,date+"T12:00:00+03:00","",
    ()=>store.assign(owner,ids,date,confirm,...args),ids.length) : store.assign(owner,ids,date,confirm,...args),
  reschedule: (owner,id,previous,due) => reserveDay(hubspot,owner,due,previous,
    ()=>store.reschedule(owner,id,previous,due)),
  nextCall: (owner,input) => reserveDay(hubspot,owner,input.due,'',()=>store.nextCall(owner,input))
};
export const getWorkspaceTask = workspaceTasks.get;
