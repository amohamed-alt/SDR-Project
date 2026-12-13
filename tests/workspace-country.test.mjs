import test from "node:test";
import assert from "node:assert/strict";
import { taskCountries } from "../src/lib/workspace-country.ts";

function fixture(){
  const links={contacts:{},companies:{}};
  const records={contacts:{},companies:{}};
  const reads=[],associations=[];
  const crm={
    async readAssociations(from,to,ids,options){
      assert.equal(from,"tasks");
      assert.deepEqual(options,{complete:true,allowMissingSources:true});
      associations.push({to,ids});
      // A validated missing source in a COMPLETE 207 has no map entry.
      return new Map(ids.filter(id=>links[to][id]!==undefined).map(id=>[id,links[to][id]]));
    },
    async batchRead(kind,ids,fields){
      assert.deepEqual([...fields].sort(),kind==="contacts"
        ?["associatedcompanyid","company_id","country"]:["country","gtm_country"]);
      reads.push({kind,ids});
      return ids.filter(id=>records[kind][id]).map(id=>({id,...records[kind][id]}));
    },
  };
  return {crm,links,records,reads,associations};
}

test("one authorized contact takes priority, then its primary company, then a single task company",async()=>{
  const {crm,links,records,reads,associations}=fixture();
  links.contacts={1:["11"],2:["12"],3:["13"],4:["14"],5:["11"]};
  links.companies={1:["20"],2:["20"],3:["20"],4:["21"]};
  records.contacts={
    11:{properties:{country:"السعودية",associatedcompanyid:"20"}},
    12:{properties:{country:"",associatedcompanyid:"21",company_id:"20"}},
    13:{properties:{company_id:"22"}},
    14:{properties:{country:"Unknown"}},
  };
  records.companies={
    20:{properties:{country:"Kuwait"}},
    21:{properties:{country:"U.A.E.",gtm_country:"KSA"}},
    22:{properties:{gtm_country:"مملكة البحرين"}},
  };
  const result=await taskCountries(crm,["1","2","3","4","5","1"]);
  assert.deepEqual(Object.fromEntries(result),{
    1:"Saudi Arabia",2:"United Arab Emirates",3:"Bahrain",4:"United Arab Emirates",5:"Saudi Arabia"
  });
  assert.deepEqual(associations,[
    {to:"contacts",ids:["1","2","3","4","5"]},{to:"companies",ids:["4"]}
  ]);
  assert.deepEqual(reads,[
    {kind:"contacts",ids:["11","12","13","14"]},{kind:"companies",ids:["21","22"]}
  ]);
});

test("accounted missing links and ambiguous contacts leave only explicit country evidence",async()=>{
  const {crm,links,records,reads}=fixture();
  links.contacts={1:["11","12"],2:["11","12"],4:["13"],5:["14"],6:["15"],7:["16"]};
  links.companies={1:["20"],2:["20","21"],3:["21"],4:["22"]};
  records.contacts={
    11:{properties:{country:"KSA"}},
    12:{properties:{country:"UAE"}},
    13:{archived:true,properties:{country:"Qatar"}},
    14:{properties:{country:"KSA / UAE"}},
    15:{properties:{country:"",phone:"+966"}},
    16:{properties:{country:"قطر"}}
  };
  records.companies={
    20:{properties:{country:"سلطنة عُمان"}},
    21:{properties:{gtm_country:"EG"}},
    22:{archived:true,properties:{country:"BH"}}
  };
  const result=await taskCountries(crm,["1","2","3","4","5","6","7","8"]);
  assert.deepEqual(Object.fromEntries(result),{
    1:"Oman",2:"",3:"Egypt",4:"",5:"",6:"",7:"Qatar",8:""
  });
  assert.deepEqual(reads[0].ids,["13","14","15","16"]);
});

test("an empty selection costs no reads and a later confirmation rechecks CRM directly",async()=>{
  const {crm,links,records,reads,associations}=fixture();
  assert.deepEqual(await taskCountries(crm,[]),new Map());
  assert.equal(associations.length+reads.length,0);
  links.contacts[1]=["11"];
  records.contacts[11]={properties:{country:"kuwait"}};
  assert.equal((await taskCountries(crm,["1"])).get("1"),"Kuwait");
  records.contacts[11].properties.country="الإمارات";
  assert.equal((await taskCountries(crm,["1"])).get("1"),"United Arab Emirates");
  assert.equal(associations.length,2);
  assert.equal(reads.length,2);
});

test("unverified CRM errors do not become unknown-country confirmations",async()=>{
  const {crm}=fixture();
  crm.readAssociations=async()=>{throw Error("Incomplete association batch")};
  await assert.rejects(taskCountries(crm,["1"]),/Incomplete association batch/);
});
