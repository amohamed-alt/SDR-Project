import {activityReadiness} from "./workspace-activity.ts";
import {checkPhoneSchema} from "./phone-records.ts";

type Crm=Parameters<typeof activityReadiness>[0]&Parameters<typeof checkPhoneSchema>[0];

async function checkFields(crm:Crm,type:"emails"|"contacts",fields:string[],enums:Record<string,string[]>){
  try{
    const defs=await crm.getPropertyDefinitions(type,fields);
    return fields.every(name=>{
      const def=defs.find(d=>d.name===name);
      return def&&!def.archived&&!def.modificationMetadata?.readOnlyValue&&(!enums[name]||
        def.type!=="enumeration"||enums[name].every(value=>def.options?.some(o=>o.value===value&&!o.hidden)));
    });
  }catch{return false;}
}

// Read-only capability checks. Never create a dummy contact, send or bill a lookup.
export async function workspaceCrmReadiness(crm:Crm){
  const [activity,fields,contact,company,mapping,phone]=await Promise.all([
    activityReadiness(crm),
    checkFields(crm,"emails",["hubspot_owner_id","hs_timestamp","hs_email_direction","hs_email_status","hs_email_subject",
      "hs_email_text","hs_email_headers"],{hs_email_direction:["EMAIL"],hs_email_status:["SENT"]}),
    crm.activityLink("emails","contacts").then(()=>true,()=>false),
    crm.activityLink("emails","companies").then(()=>true,()=>false),
    checkFields(crm,"contacts",["gtm_email_status"],{gtm_email_status:["valid","invalid","catch_all","unknown"]}),
    checkPhoneSchema(crm).then(()=>true,()=>false),
  ]);
  return {...activity,emails:{fields,contact,company},verification:{mapping},phones:{schema:phone}};
}
