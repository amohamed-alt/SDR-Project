import {useState} from 'react'
import type {WorkSession} from './Gate'

const fields={firstname:'First name',lastname:'Last name',jobtitle:'Job title',company:'Company name in HubSpot',country:'Country',email:'Work email',phone:'Phone (+country code)'}
export function Planning({session,days,today,partial,openDay}:{session:WorkSession;days:string[];today:string;partial:boolean;openDay:(date:string)=>void}){
 const [view,set]=useState(''),[date,change]=useState(today),[week,toggle]=useState(false)
 const [busy,wait]=useState(false),[message,report]=useState(''),[created,save]=useState('')
 const start=new Date((week?date:date.slice(0,7)+'-01')+'T12:00:00Z')
 const offset=start.getUTCDay()
 const counts=new Map<string,number>()
 for(const day of days)counts.set(day,(counts.get(day)||0)+1)
 function move(step:number){
  if(week)start.setUTCDate(start.getUTCDate()+7*step)
  else start.setUTCMonth(start.getUTCMonth()+step)
  change(start.toISOString().slice(0,10))
 }
 return <section aria-label="Task planning" style={{padding:'6px 0',maxWidth:660}}>
  <button className="btn" disabled={busy} onClick={()=>set(view==='dates'?'':'dates')}>Task calendar</button>{' '}
  {!session.preview && session.actor!=='demo' && <button className="btn" disabled={busy} onClick={()=>{set(view==='new'?'':'new');report('');save('')}}>New contact</button>}
  {view==='dates'&&<div>
   <button className="btn" onClick={()=>move(-1)}>Previous</button> <b>{date.slice(0,7)}</b>{' '}
   <button className="btn" onClick={()=>move(1)}>Next</button>{' '}
   <button className="btn" onClick={()=>toggle(!week)}>{week?'Month':'Week'}</button>
   <p>Open tasks · Riyadh · Future daily limit 100 {partial?'· Still loading, counts incomplete':''}</p>
   <div style={{display:'grid',gridTemplateColumns:'repeat(7,minmax(0,1fr))',gap:3,textAlign:'center'}}>
   {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(s=><b key={s}>{s}</b>)}
   {Array.from({length:week?7:42},(_,i)=>{
    const day=new Date(+start+(i-offset)*86400000).toISOString().slice(0,10)
    const count=counts.get(day)||0
    return <button key={day} title={day} aria-label={day+' · '+count+' tasks'} style={{border:'1px solid #ccd6d2',borderRadius:6,padding:4,background:count>=100?'#ffe6ca':day===today?'#dcf7ed':'white',color:day.slice(0,7)===date.slice(0,7)?'#163c36':'#697779'}} onClick={()=>{change(day);openDay(day);set('')}}>{day.slice(-2)}<br/><b>{count}</b></button>
   })}</div>
  </div>}
  {view==='new'&&<form style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:10,padding:12}} onSubmit={async e=>{
   e.preventDefault()
   if(busy||created)return
   const body=Object.fromEntries(new FormData(e.currentTarget))
   wait(true);report('')
   try{
    const res=await fetch('/api/workspace/quick-contact',{method:'POST',headers:{...session.headers,'Content-Type':'application/json'},body:JSON.stringify({...body,confirm:true}),signal:AbortSignal.timeout(60000)})
    const data=await res.json()
    if(res.ok&&data.verified)save(data.id)
    else report(data.error||'Check HubSpot before retrying.')
   }catch{report('Unconfirmed. Check HubSpot before retrying.')}finally{wait(false)}
  }}>
   {Object.entries(fields).map(([name,label])=><label key={name}>{label}<input style={{display:'block',width:'100%',padding:7}} name={name} type={name==='email'?'email':'text'} required disabled={busy||!!created} maxLength={name==='email'?254:120} pattern={name==='phone'?'[+][1-9][0-9]{7,14}':undefined}/></label>)}
   <button className="btn" disabled={busy||!!created}>{busy?'Verifying…':'Create in HubSpot'}</button>
   <div role="status">{created?'Verified contact #'+created:message}</div>
  </form>}
 </section>
}
