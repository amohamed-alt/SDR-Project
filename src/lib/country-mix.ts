import {normalizeCountry} from "./country-normalization.ts";

export const KSA="Saudi Arabia", UAE="United Arab Emirates";
export type CountryRule={mode:"all"|"single"|"mix";primary:string;secondary:string;percentage:number;count:number};
export const defaultRule=(count=75):CountryRule=>({mode:"all",primary:KSA,secondary:UAE,percentage:70,count});
type Row={country?:string;kind?:string;due?:string};
export const oldestDue=(a:Row,b:Row)=>Number(!a.due)-Number(!b.due)||(a.due||"").localeCompare(b.due||"");
export const countryLabel=(value?:string)=>{
  const country=normalizeCountry(value||"");
  return country===KSA?"Saudi":country===UAE?"UAE":country||"Unknown";
};
export function shares(rule:CountryRule){
  if(rule.mode==="all")return [];
  if(rule.mode==="single")return [{country:rule.primary,count:rule.count}];
  const first=Math.round(rule.count*rule.percentage/100);
  return [{country:rule.primary,count:first},{country:rule.secondary,count:rule.count-first}];
}
export function matchesCountry(rule:CountryRule,value?:string){
  if(rule.mode==="all")return true;
  const country=normalizeCountry(value||"");
  return !!country&&(country===rule.primary||rule.mode==="mix"&&country===rule.secondary);
}
export function mixSummary(rows:readonly Row[]){
  const counts=new Map<string,number>();
  for(const row of rows){
    const label=countryLabel(row.country);
    counts.set(label,(counts.get(label)??0)+1);
  }
  return [...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).map(([name,count])=>name+" "+count).join(" · ");
}
export function pickByCountry<T extends Row>(rule:CountryRule,items:readonly T[]){
  const count=rule.count;
  if(!Number.isInteger(count)||count<1||count>500||rule.mode!=="all"&&!rule.primary||
    rule.mode==="mix"&&(!rule.secondary||rule.primary===rule.secondary||!Number.isInteger(rule.percentage)||rule.percentage<0||rule.percentage>100)){
    return {picked:[] as T[],missing:Math.max(1,count||0),shortfall:"Check countries, total and shares."};
  }
  const priority=(row:Row)=>row.kind==="followup"?0:row.kind==="new"?1:2;
  const ordered=[...items].sort((a,b)=>priority(a)-priority(b)||oldestDue(a,b));
  if(rule.mode==="all"){
    const picked=ordered.slice(0,count);
    return {picked,missing:count-picked.length,shortfall:picked.length<count?(count-picked.length)+" more needed":""};
  }
  const picked:T[]=[],gaps:string[]=[];
  for(const target of shares(rule)){
    const matching=ordered.filter(row=>normalizeCountry(row.country||"")===target.country).slice(0,target.count);
    picked.push(...matching);
    if(matching.length<target.count)gaps.push(countryLabel(target.country)+" short by "+(target.count-matching.length));
  }
  return {picked,missing:count-picked.length,shortfall:gaps.join(" · ")};
}

// A one-day template for existing tasks. Split the two task types inside
// the country quotas. Vary their allocation to handle uneven inventories
// without ever borrowing from another country or adding unclassified rows.
export function pickDaily75<T extends Row>(rule:CountryRule,items:readonly T[]){
  const plan={...rule,count:75};
  const targets=rule.mode==="all"?[{country:"",count:75}]:shares(plan);
  const groups=targets.map(({country,count})=>{
    const rows=items.filter(row=>!country||normalizeCountry(row.country||"")===country)
      .sort(oldestDue);
    return {country,count,follow:rows.filter(r=>r.kind==="followup"),fresh:rows.filter(r=>r.kind==="new")};
  });
  let best={filled:-1,follow:-1,error:Infinity,firstFollow:0,firstNew:0};
  const [a,b]=groups;
  for(let f=0;f<=Math.min(25,a.follow.length,a.count);f++){
    for(let n=0;n<=Math.min(50,a.fresh.length,a.count-f);n++){
      const f2=b?Math.min(25-f,b.follow.length,b.count):0;
      const n2=b?Math.min(50-n,b.fresh.length,b.count-f2):0;
      const filled=f+n+f2+n2,follow=f+f2,error=Math.abs(3*f-a.count);
      if(filled>best.filled||filled===best.filled&&(follow>best.follow||follow===best.follow&&error<best.error)){
        best={filled,follow,error,firstFollow:f,firstNew:n};
      }
    }
  }
  const first=best.firstFollow+best.firstNew;
  const picked=[...a.follow.slice(0,best.firstFollow),...a.fresh.slice(0,best.firstNew)];
  if(b)picked.push(...b.follow.slice(0,best.follow-best.firstFollow),...b.fresh.slice(0,best.filled-best.follow-best.firstNew));
  const gaps:string[]=[];
  if(best.follow<25)gaps.push("Follow-up short by "+(25-best.follow));
  if(best.filled-best.follow<50)gaps.push("New short by "+(50-best.filled+best.follow));
  if(a.country&&first<a.count)gaps.push(countryLabel(a.country)+" short by "+(a.count-first));
  if(b&&best.filled-first<b.count)gaps.push(countryLabel(b.country)+" short by "+(b.count-best.filled+first));
  return {picked,missing:75-best.filled,shortfall:gaps.join(" · ")};
}
