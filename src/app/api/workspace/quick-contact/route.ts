import type { NextRequest } from 'next/server'
import { z } from 'zod'
import * as crm from '@/lib/hubspot'
import { SDR_OWNERS } from '@/lib/sdr-owners'
import { repApi } from '@/lib/workspace-delegation'
import { taskJson } from '@/lib/workspace-task-api'

const field=z.string().trim().min(1).max(120)
const form=z.object({
 firstname:field,lastname:field,jobtitle:field,country:field,
 phone:z.string().regex(/^\+[1-9]\d{7,14}$/),email:z.email().max(254).toLowerCase(),
 company:field,confirm:z.literal(true)
}).strict()
const busy=new Set<string>()
export function POST(req:NextRequest){
 return repApi(req,'phone',async ({owner,preview})=>{
  if(preview)return taskJson({error:'Live mode required'},403)
  const data=form.parse(await req.json())
  const {email,phone,company}=data
  if(busy.has(email)||busy.has(phone))return taskJson({error:'Creation already in progress.'},409)
  busy.add(email);busy.add(phone)
  try{
   const domain=email.split('@').pop()!
   const ownerId=SDR_OWNERS[owner].ownerId
   const found=await crm.searchWorkspacePage('companies',['name','domain','sdr_owner'],[
    {propertyName:'domain',operator:'EQ',value:domain}
   ],'hs_object_id',2)
   const account=found.results[0]
   if(found.total!==1||!account||account.archived||account.properties.sdr_owner!==ownerId||
      String(account.properties.domain).toLowerCase()!==domain||
      String(account.properties.name).trim().toLowerCase()!==company.toLowerCase())
    return taskJson({error:'Check the exact company name, email domain and SDR ownership in HubSpot. No unique owned match.'},409)
   const ids=await crm.searchPhoneContacts(['email','phone','mobilephone'].map(propertyName=>({
    propertyName,operator:'EQ' as const,value:propertyName==='email'?email:phone
   })))
   if(ids.length)return taskJson({error:'Email or phone already exists. Review HubSpot before proceeding.'},409)
   const created=await crm.createWorkContactOnce(data,ownerId,account.id)
   const [row]=await crm.batchRead('contacts',[created.id],['email','sdr_owner','associatedcompanyid'])
   if(!row||row.archived||row.id!==created.id||row.properties.email!==email||
      row.properties.sdr_owner!==ownerId||row.properties.associatedcompanyid!==account.id)
    return taskJson({error:'Contact submitted. Check HubSpot before retrying.'},502)
   return taskJson({id:created.id,verified:true})
  }finally{busy.delete(email);busy.delete(phone)}
 })
}
