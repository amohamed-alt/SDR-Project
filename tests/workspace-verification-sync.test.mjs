import {test} from "node:test";
import assert from "node:assert/strict";
import {syncMailboxStatus} from "../src/lib/workspace-verification-sync.ts";
import {SDR_OWNERS} from "../src/lib/sdr-owners.ts";

const task={owner:"daniel",contactId:"37",email:"hello@example.test"};
const verdict=(result)=>({result,checkedAt:Date.now()-1_000,expiresAt:Date.now()+5_000});
function fixture(properties={},options=["valid","invalid","unknown","catch_all"]){
  const p={email:task.email,sdr_owner:SDR_OWNERS.daniel.ownerId,...properties};
  const calls=[];
  return {
    p,calls,async getPropertyDefinitions(){return [{name:"gtm_email_status",type:"enumeration",options:options.map(value=>({value}))}]},
    async readMailboxContact(){return {id:task.contactId,properties:{...p}}},
    async setMailboxStatusOnce(id,status){calls.push([id,status]);p.gtm_email_status=status},
  };
}
test("MillionVerifier writes one supported contact value and verifies it, even on a cached verdict",async()=>{
  for(const [result,status] of Object.entries({ok:"valid",catch_all:"catch_all",invalid:"invalid",disposable:"invalid",unknown:"unknown"})){
    const crm=fixture(),v=verdict(result);
    assert.equal(await syncMailboxStatus(task,v,crm),"saved");
    assert.equal(await syncMailboxStatus(task,v,crm),"current");
    assert.deepEqual(crm.calls,[[task.contactId,status]]);
  }
});
test("never erase a stronger result with unknown or an upstream failure, never update a moved contact",async()=>{
  for(const [r,props] of [["unknown",{gtm_email_status:"invalid"}],["error",{}],["ok",{email:"different@example.test"}],
      ["ok",{sdr_owner:SDR_OWNERS.marita.ownerId}],["invalid",{gtm_email_status:"unrecognized"}]]){
    const crm=fixture(props);
    assert.equal(await syncMailboxStatus(task,verdict(r),crm),"skipped");
    assert.deepEqual(crm.calls,[]);
  }
  const crm=fixture({},["invalid"]);
  assert.equal(await syncMailboxStatus(task,verdict("ok"),crm),"unconfirmed");
  assert.deepEqual(crm.calls,[]);
});
test("CRM write timeouts reconcile by reading, without a second patch or invented success",async()=>{
  for(const applied of [true,false]){
    const crm=fixture();
    let writes=0;
    crm.setMailboxStatusOnce=async()=>{writes++;if(applied)crm.p.gtm_email_status="valid";throw Error()};
    assert.equal(await syncMailboxStatus(task,verdict("ok"),crm),applied?"saved":"unconfirmed");
    assert.equal(writes,1);
  }
});
