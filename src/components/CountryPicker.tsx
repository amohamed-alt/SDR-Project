"use client";
import {useId} from "react";
import {Globe2,ListChecks} from "lucide-react";
import {KSA,UAE,countryLabel,shares,type CountryRule} from "@/lib/country-mix";
import {normalizeCountry} from "@/lib/country-normalization";
import s from "./CountryPicker.module.css";

type Props={rule:CountryRule;onChange:(rule:CountryRule)=>void;onPick:()=>void;max:number;countries:(string|undefined)[];disabled?:boolean;pickDisabled?:boolean};
export function CountryPicker({rule,onChange,onPick,max,countries,disabled,pickDisabled}:Props){
  const title=useId(),all=rule.mode==="all",mix=rule.mode==="mix";
  const known=countries.map(name=>normalizeCountry(name||"")).filter(c=>!!c&&!/^(unknown|n\/a|not set|unspecified)$/i.test(c));
  const choices=[...new Set([KSA,UAE,"Egypt","Kuwait","Qatar","Bahrain","Oman","Jordan","Lebanon",rule.primary,rule.secondary,...known])].filter(Boolean);
  const patch=(values:Partial<CountryRule>)=>onChange({...rule,...values});
  const preset=all?"All countries":mix?"Country mix":rule.primary===KSA?"Saudi only":rule.primary===UAE?"UAE only":"Other";
  const setPreset=(label:string)=>{
    if(label==="All countries")patch({mode:"all"});
    else if(label==="Country mix")patch({mode:"mix",primary:KSA,secondary:UAE,percentage:rule.percentage||70});
    else patch({mode:"single",primary:label==="Saudi only"?KSA:label==="UAE only"?UAE:choices[2]});
  };
  const select=(key:"primary"|"secondary",label:string)=><label>{label}
    <select value={rule[key]} onChange={e=>patch({[key]:e.target.value})}>
      {choices.map(name=><option key={name} value={name} disabled={mix&&name===rule[key==="primary"?"secondary":"primary"]}>{name===UAE?"UAE":name}</option>)}
    </select></label>;
  const valid=Number.isInteger(rule.count)&&rule.count>0&&rule.count<=max&&(!mix||(rule.percentage>0&&rule.percentage<100&&Number.isInteger(rule.percentage)&&rule.primary!==rule.secondary));
  return <fieldset className={s.box} disabled={disabled} aria-labelledby={title}>
    <div className={s.head}><strong id={title}><Globe2 size={15}/>Country</strong>
    <span>{known.length} with country · {countries.length-known.length} unknown</span></div>
    <div className={s.presets}>{["All countries","Saudi only","UAE only","Country mix","Other"].map(name=>
      <button type="button" key={name} aria-pressed={name===preset} onClick={()=>setPreset(name)}>{name}</button>)}</div>
    {!all&&<>
      <div className={s.inputs}>
        {mix&&select("primary","First country")}
        {mix&&select("secondary","Second country")}
        {preset==="Other"&&select("primary","Country to select")}
        <label>Total to select<input min={1} max={max} type="number" inputMode="numeric" value={rule.count||""} onChange={e=>patch({count:Number(e.target.value)})}/></label>
        {mix&&<label>First country share<input min={1} max={99} type="number" inputMode="numeric" value={rule.percentage||""} onChange={e=>patch({percentage:Number(e.target.value)})}/></label>}
      </div>
      {mix&&<div className={s.ratio}><span>{countryLabel(rule.primary)} {rule.percentage}%</span>
        <input type="range" min={1} max={99} value={rule.percentage} aria-label="Adjust country split" onChange={e=>patch({percentage:Number(e.target.value)})}/>
        <span>{countryLabel(rule.secondary)} {Math.max(0,100-rule.percentage)}%</span></div>}
      <div className={s.action}>
        <div aria-live="polite">{valid?shares(rule).map(({country,count})=>
          <span key={country}><b>{count} {countryLabel(country)}</b> · {known.filter(x=>x===country).length} loaded</span>):<span>Choose 1–{max} records{mix?" and a share of 1–99%":""}.</span>}</div>
        <button className={s.pick} type="button" onClick={onPick} disabled={!valid||pickDisabled}><ListChecks size={15}/>Select by country</button>
      </div>
    </>}
  </fieldset>;
}
