import path from 'node:path'
import { readdir, readFile } from 'node:fs/promises'
import { checkMeetings, feedbackFor, type MeetingRef } from './meeting-feedback.ts'
import { openWorkspace } from './workspace-sealed.ts'
import { isTrigger, triggerSources, type TriggerStamp, type TriggerKey } from './trigger-snapshot.ts'
import { SDR_OWNERS, type SdrKey } from './sdr-owners.ts'

const digest = /^[a-f0-9]{64}$/
const id = /^[1-9]\d{0,19}$/
const day = 86400000
type Channel = 'email' | 'linkedin' | 'whatsapp' | 'call'
type Crm = Pick<typeof import('./hubspot.ts'),'batchRead'|'readAssociations'>
export type TriggerFilter = {
  days: 7 | 14 | 30
  mature: boolean
  group: 'used' | 'recommended'
  channel?: Channel
  market?: string
}
type Touch = {
  owner: SdrKey; person: string; firm?: string; at: number; channel: Channel
  trigger?: TriggerStamp
}
type Event = Touch & {
  firm: string; reply: boolean; positive: boolean; booked: boolean
  held?: boolean; qualified?: boolean; pending?: boolean; notQualified?: boolean
  upcoming?: boolean; noShows?: boolean; changed?: boolean; unverified?: boolean
}
type Booking = MeetingRef & {event: Event}
type Group = TriggerKey | 'unknown'
const channels = new Set(['email','linkedin','whatsapp','call'])
const markets = new Set(['SA','AE','EG','KW','QA','BH','OM','LB','JO','OTHER'])
const safeMarket = (row:Touch) => markets.has(row.trigger?.market ?? '') ? row.trigger!.market : 'UNKNOWN'

async function files(dir:string) {
  return readdir(/* turbopackIgnore: true */ dir).catch(e=>{
    if(e.code==='ENOENT') return [] as string[]
    throw e
  })
}
async function get<T>(file:string) {
  return JSON.parse(await readFile(/* turbopackIgnore: true */ file,'utf8')) as T
}

// Compare adjacent equal-length periods by touch time. The attribution clock for
// replies and bookings originates in trackOutcome. Meeting attendance and sales
// feedback are verified against the original association as of the report read.
export async function triggerResults(owner:SdrKey, filter:TriggerFilter, crm:Crm, root?:string, now = Date.now()) {
  const end = now + 1 - (filter.mature ? 14*day : 0)
  const start = end - filter.days*day
  const prior = start - filter.days*day
  const folder = path.join(root ?? process.env.SDR_WORKSPACE_DIR ?? '/app/data/workspace','hooks-v1')
  const [sent,calls,events] = await Promise.all(['sent','connected','outcomes'].map(folderName=>files(path.join(folder,folderName))))
  const outcomes = new Set(events)
  const rows: Event[] = []
  const bookings: Booking[] = []
  const availableMarkets = new Set<string>()
  let missingCompany=0
  const groups = [['sent',sent],['connected',calls]] as const
  for(const [name,keys] of groups){
    for(let i=0;i<keys.length;i+=36){
      await Promise.all(keys.slice(i,i+36).filter(key=>digest.test(key)).map(async key=>{
        const row = await get<Touch>(path.join(folder,name,key))
        if (row.owner!==owner || !Number.isSafeInteger(row.at) || row.at<prior || row.at>=end ||
            !channels.has(row.channel) || (name==='connected')!==(row.channel==='call') ||
            (filter.channel && row.channel!==filter.channel)) return
        const market = safeMarket(row)
        availableMarkets.add(market)
        if (filter.market && market!==filter.market) return
        if (!row.firm || !digest.test(row.firm)) {missingCompany++;return}
        const positive = outcomes.has(key+'.positive')
        const event: Event = {
          ...row, firm: row.firm, positive, reply: positive || outcomes.has(key+'.reply'),
          booked: outcomes.has(key+'.meeting')
        }
        rows.push(event)
        if(!event.booked) return
        event.unverified = true
        if (!digest.test(row.person) || (owner!=='marita' && owner!=='daniel')) return
        try {
          const entry=await get<{at:number;link?:string}>(path.join(folder,'outcomes',key+'.meeting'))
          if(!entry.link || !Number.isSafeInteger(entry.at) || entry.at<row.at || entry.at>now || entry.at-row.at>14*day) return
          const ref = openWorkspace('hook-meeting:'+key,entry.link) as {id:string;ownerId:string}
          if(typeof ref?.id!=='string'||typeof ref.ownerId!=='string'||!id.test(ref.id)||!id.test(ref.ownerId))return
          bookings.push({owner,id:ref.id,ownerId:ref.ownerId,person:row.person,at:entry.at,event})
        } catch { /* The booking stays in the explicit verification backlog. */ }
      }))
    }
  }
  const checked = await checkMeetings(bookings,crm,now)
  for(const [booking,value] of checked){
    const event = booking.event
    event.unverified = false
    event[value.status] = true
    if(value.status!=='held') continue
    const result = await feedbackFor(booking,value.end,root).catch(()=>null)
    if(result?.decision==='qualified') event.qualified=true
    else if(!result || result.decision==='pending') event.pending=true
    else event.notQualified=true
  }
  return {
    owner, product: SDR_OWNERS[owner].brand, generatedAt:now, missingCompany,
    markets:[...availableMarkets].sort(),
    current:period(rows.filter(row=>row.at>=start),filter.group,start,end,now),
    previous:period(rows.filter(row=>row.at<start),filter.group,prior,start,now),
  }
}

function period(rows:Event[],group:'used'|'recommended',from:number,end:number,now:number) {
  const grouped = new Map<Group, Event[]>()
  const membership = new Map<string, Set<Group>>()
  for(const row of rows) {
    const candidate=row.trigger?.[group]?.key
    const key:Group=isTrigger(candidate)?candidate:'unknown'
    const bucket=grouped.get(key)??[]
    bucket.push(row)
    grouped.set(key,bucket)
    const keys=membership.get(row.firm)??new Set<Group>()
    keys.add(key)
    membership.set(row.firm,keys)
  }
  const groups=[...grouped].map(([key,list])=>{
    const sources = new Set<keyof typeof triggerSources>()
    let latest=0
    const recentJobs = new Set<string>()
    for(const row of list){
      const e=row.trigger?.[group]
      if(!e || !Object.hasOwn(triggerSources,e.source))continue
      sources.add(e.source)
      if(e.checkedAt && e.checkedAt<=row.at && Number.isSafeInteger(e.checkedAt)) latest=Math.max(latest,e.checkedAt)
      if(e.postedAt && e.postedAt<=row.at && row.at-e.postedAt<=7*day) recentJobs.add(row.firm)
    }
    return {key,...counts(list,now), sources:[...sources].sort(), latest, recentJobs:recentJobs.size}
  }).sort((a,b)=>b.companies-a.companies||a.key.localeCompare(b.key))
  return {from,to:end-1, totals:counts(rows,now),groups, multiple:[...membership.values()].filter(keys=>keys.size>1).length}
}

function counts(rows:Event[],now:number) {
  const firms = (test:(row:Event)=>unknown) => new Set(rows.filter(test).map(row=>row.firm)).size
  const count = (test:(row:Event)=>unknown) => rows.filter(test).length
  return {
    contacts: new Set(rows.map(row=>row.person)).size, touches:rows.length, companies:firms(()=>true),
    replied:firms(row=>row.reply), positive:firms(row=>row.positive), booked:firms(row=>row.booked),
    held:firms(row=>row.held), qualified:firms(row=>row.qualified),
    written:firms(row=>row.channel!=='call'), connected:firms(row=>row.channel==='call'),
    unverified:count(row=>row.unverified), noShows:count(row=>row.noShows), changed:count(row=>row.changed),
    upcoming:count(row=>row.upcoming), pending:count(row=>row.pending), notQualified:count(row=>row.notQualified),
    linkedBookings:count(row=>row.booked), linkedHeld:count(row=>row.held), linkedQualified:count(row=>row.qualified),
    matched:count(row=>row.trigger?.proof==='body'), declared:count(row=>row.trigger?.proof==='rep'),
    missing:count(row=>row.trigger?.proof==='missing'), legacy:count(row=>!row.trigger),
    unmatched:count(row=>row.trigger?.proof==='unmatched'),
    open:count(row=>row.at>now-14*day),
  }
}
export type TriggerReport = Awaited<ReturnType<typeof triggerResults>>
