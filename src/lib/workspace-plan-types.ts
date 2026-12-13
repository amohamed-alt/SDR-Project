import type {SdrKey} from "./sdr-owners";
import type {TaskKind} from "./workspace-task-kind";

export type PlanItem = {
  id:string;
  subject:string;
  country?:string;
  companyId?:string;
  due:string;
  kind:TaskKind;
  priority:string;
  updated:string;
  overdue:boolean;
};
export type PlanList = {items:PlanItem[];total:number;after:string|null;owner:SdrKey;today:string;protectedCount:number};
export type PlanMove = PlanItem & {target:string;day:string};
export type PlanDay = {day:string;existing:number;followup:number;new:number;unknown:number};
export type PlanPreview = {moves:PlanMove[];days:PlanDay[];token:string;shortfall?:string};
export type PlanResult = {results:{id:string;status:"updated"|"unchanged"|"skipped"|"failed";reason?:string}[]};
export type AccountReview = {
  from:SdrKey;to:SdrKey;
  accounts:{id:string;name:string;contacts:number;tasks:number;countries:string[];token:string}[];
  blocked:{id:string;reason:string}[];
};
export type AccountResult = {id:string;status:"moved"|"blocked"|"reverted"|"unconfirmed";reason:string};
