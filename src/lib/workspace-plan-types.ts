import type {SdrKey} from "./sdr-owners";
import type {TaskKind} from "./workspace-task-kind";

export type PlanItem = {
  id:string;
  subject:string;
  country?:string;
  due:string;
  kind:TaskKind;
  priority:string;
  updated:string;
  overdue:boolean;
};
export type PlanList = {items:PlanItem[];total:number;after:string|null;owner:SdrKey;today:string};
export type PlanMove = PlanItem & {target:string;day:string};
export type PlanDay = {day:string;existing:number;followup:number;new:number;unknown:number};
export type PlanPreview = {moves:PlanMove[];days:PlanDay[];token:string};
export type PlanResult = {results:{id:string;status:"updated"|"unchanged"|"skipped"|"failed";reason?:string}[]};
