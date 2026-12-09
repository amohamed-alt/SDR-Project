'use client';
import Link from 'next/link';
import Image from 'next/image';
import { RmAccountRow } from './RmAccountRow';
import { RmMeetingTrackers } from './RmMeetingTrackers';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { preload } from 'react-dom';
import { ArrowLeft, ArrowUpRight, CalendarDays, CheckCircle2, Clock3, FileText, RefreshCw, Search, ShieldCheck, Users, X } from 'lucide-react';
import { RM_PROFILES } from '@/lib/rm-journey-core';
import { groupRmProspects, rmOwnerFor, summarizeRmMetrics, type RmFirstView } from '@/lib/rm-first-view';
import { latestAccountUpdate, isOpenDeal, followupHealth } from '@/lib/rm-workspace-summary';
import { journeyStatus } from '@/lib/rm-journey-status';
import type { JourneyRow, RmJourneyData } from '@/lib/rm-journey';
import type { JourneyDetail } from '@/lib/rm-journey-detail';
import styles from './RmJourneyWorkspace.module.css';
import { RmFollowupTaskForm } from './RmFollowupTaskForm';
const date=(s:string)=>s?new Date(s).toLocaleString('en-GB',{timeZone:'Asia/Riyadh',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'Not recorded';
import { RM_REPORTING_START, rmReportingToday } from '@/lib/rm-reporting-period';
type WorkspaceRow = JourneyRow & { notesTruncated?: boolean };
type WorkspaceData = RmJourneyData & { cache?: { stale: boolean; refreshing: boolean } };
type WorkspaceRead = { url: string; data: WorkspaceData; receivedAt: number; etag: string | null };
let recentWorkspace: WorkspaceRead | undefined;

function RmPreviewAccount({ account }: { account: RmFirstView['accounts'][number] }) {
 return <tr>
  <td><strong>{account.name}</strong><small>{account.meetingCount} meeting{account.meetingCount === 1 ? '' : 's'}</small></td>
  <td data-label="Latest update"><span className={styles.updateType}>{account.latestType || 'No update recorded'}</span>{account.latestAt && <small>{date(account.latestAt)}</small>}</td>
  <td data-label="Follow-up"><span className={styles.pill}>{account.followup}</span></td>
  <td data-label="Next action">{account.nextAction}{account.nextActionAt && <small>{date(account.nextActionAt)}</small>}</td>
  <td data-label="Open deal / stage">{account.openDeals ? `${account.openDeals} open deal${account.openDeals === 1 ? '' : 's'}` : 'No confirmed open deal'}</td>
  <td/>
 </tr>;
}

export function RmJourneyWorkspace({slug, initialTo, firstView}:{slug?:string; initialTo:string; firstView?:RmFirstView}){
 const profile=RM_PROFILES.find(p=>p.slug===slug);
 const from=RM_REPORTING_START; const [to,setTo]=useState(initialTo);
 const workspaceUrl = `/api/rm-journey?${new URLSearchParams({ from, to, view: 'workspace' })}`;
 if (typeof window === 'undefined') preload(workspaceUrl, { as: 'fetch', crossOrigin: 'anonymous' });
 useEffect(()=>{const tick=()=>setTo(rmReportingToday());tick();const timer=setInterval(tick,60000);window.addEventListener('focus',tick);return()=>{clearInterval(timer);window.removeEventListener('focus',tick);};},[]);
 const [workspace,setWorkspace]=useState<WorkspaceRead | undefined>(() => {
  const recent = recentWorkspace;
  return recent?.url === workspaceUrl && Date.now() - recent.receivedAt < 120_000 ? recent : undefined;
 });
 const data = workspace?.url === workspaceUrl ? workspace.data : null;
 const preview = !data && to === initialTo ? firstView : undefined;
 const [loading,setLoading]=useState(!data),[error,setError]=useState('');
 const [refreshKey,setRefreshKey]=useState(0);
 const [canEdit,setCanEdit]=useState(false);
 useEffect(()=>{const controller=new AbortController();void fetch('/api/sdr-admin',{signal:controller.signal,cache:'no-store'}).then(r=>r.json()).then(j=>setCanEdit(j.unlocked===true)).catch(()=>{});return()=>controller.abort();},[]);
 const [queue,setQueue]=useState('all');
 const [paging,setPaging]=useState({key:'',page:0});const listRef=useRef<HTMLElement|null>(null);
 const [query,setQuery]=useState(''),[sdr,setSdr]=useState(''),[attention,setAttention]=useState(false),[tab,setTab]=useState<'overview'|'history'|'evidence'|'update'>('overview');
 const [selected,setSelected]=useState<WorkspaceRow|null>(null),[detail,setDetail]=useState<JourneyDetail|null>(null),[detailError,setDetailError]=useState(''),[detailLoading,setDetailLoading]=useState(false);
 const [draft,setDraft]=useState<Record<string,string>>({}),[outcome,setOutcome]=useState(''),[saving,setSaving]=useState(false),[saveMessage,setSaveMessage]=useState('');
 const request=useRef<AbortController|null>(null),detailRequest=useRef<AbortController|null>(null);const returnFocus=useRef<HTMLButtonElement|null>(null);const closeRef=useRef<HTMLButtonElement|null>(null);
 const load = useCallback(async (refresh = false) => {
  if (!refresh && request.current) return;
  request.current?.abort();
  const previous = recentWorkspace?.url === workspaceUrl ? recentWorkspace : undefined;
  if (refresh) recentWorkspace = undefined;
  const controller = new AbortController();
  request.current = controller;
  if (refresh || !previous) setLoading(true);
  setError('');
  try {
   const response = await fetch(refresh ? `${workspaceUrl}&refresh=1` : workspaceUrl, {
    cache: refresh ? 'no-store' : 'default',
    headers: !refresh && previous?.etag ? { 'If-None-Match': previous.etag } : undefined,
    signal: controller.signal,
   });
   if (response.status === 304 && previous && !controller.signal.aborted) {
    const stale = response.headers.get('X-RM-Stale') === '1';
    const refreshing = response.headers.get('X-RM-Refreshing') === '1';
    const previousCache = previous.data.cache;
    const data = previousCache?.stale === stale && previousCache.refreshing === refreshing
     ? previous.data : { ...previous.data, cache: { ...previousCache, stale, refreshing } };
    recentWorkspace = { ...previous, data, receivedAt: Date.now() };
    if (data !== previous.data) setWorkspace(recentWorkspace);
    return;
   }
   const snapshot = await response.json();
   if (!response.ok) throw new Error(snapshot.error);
   if (!controller.signal.aborted) {
    recentWorkspace = { url: workspaceUrl, data: snapshot, receivedAt: Date.now(), etag: response.headers.get('ETag') };
    setWorkspace(recentWorkspace);
   }
  } catch (error) {
   if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Load failed');
  } finally {
   if (request.current === controller) {
    request.current = null;
    setLoading(false);
   }
  }
 }, [workspaceUrl]);
 useEffect(() => {
  const timer = setTimeout(() => {
   const recent = recentWorkspace;
   if (recent?.url === workspaceUrl && !recent.data.cache?.stale && Date.now() - recent.receivedAt < 15_000) return;
   void load();
  }, 0);
  return () => {
   clearTimeout(timer);
   request.current?.abort();
   request.current = null;
   detailRequest.current?.abort();
  };
 }, [load, workspaceUrl]);
 const updating = Boolean(data?.cache?.refreshing);
 useEffect(() => {
  if (selected || saving) return;
  const timer = setInterval(() => { if (!document.hidden) void load(); }, updating ? 3_000 : 120_000);
  return () => clearInterval(timer);
 }, [load, selected, saving, updating]);
 const snapshotStatus = data
  ? `${data.cache?.stale ? 'Last saved' : 'Updated'} ${date(data.updatedAt)} · Riyadh${updating ? ' · Updating from HubSpot' : ''}`
  : preview ? `${preview.stale ? 'Last saved' : 'Updated'} ${date(preview.updatedAt)} · Riyadh`
  : loading ? 'Reading HubSpot' : 'Connecting';
 const close=useCallback(()=>{detailRequest.current?.abort();setSelected(null);setDetail(null);setSaveMessage('');returnFocus.current?.focus();},[]);
 useEffect(()=>{if(!selected)return;closeRef.current?.focus();const handler=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!saving)close();};document.addEventListener('keydown',handler);return()=>document.removeEventListener('keydown',handler);},[selected,close,saving]);
 const rows=useMemo(()=>(data?.rows||[]).filter(r=>(!profile||r.people.rms.some(p=>p.id===profile.id))&&(!sdr||r.people.sdrs.some(p=>p.id===sdr))&&(!query||`${r.title} ${r.company?.name||''} ${r.contacts.map(c=>c.name).join(' ')}`.toLowerCase().includes(query.toLowerCase()))&&(!attention||r.people.rms.filter(p=>!profile||p.id===profile.id).some(p=>journeyStatus(r,p.id,data!.updatedAt).slaBreached))),[data,profile,sdr,query,attention]);
 const prospects = useMemo(() => groupRmProspects(rows), [rows]);
 const ownerFor = (row: JourneyRow) => profile || rmOwnerFor(row);
 const updatedAt = data?.updatedAt;
 const computedMetrics = useMemo(() => updatedAt ? summarizeRmMetrics(rows, prospects, updatedAt, profile?.id) : null, [rows, prospects, updatedAt, profile?.id]);
 const metrics = computedMetrics ?? preview?.metrics;
 const visibleProspects=prospects.filter(g=>{const st=journeyStatus(g[0],ownerFor(g[0]).id,data!.updatedAt);return queue==='all'||(queue==='idle'&&st.slaBreached)||(queue==='no-task'&&st.followupRequired&&st.responsible&&!st.future.length)||(queue==='overdue'&&st.overdue.length>0)||(queue==='open-deals'&&g.some(r=>r.deals.some(d=>(!profile||d.ownerId===profile.id)&&isOpenDeal(d))))||(queue==='stopped'&&!st.followupRequired);});
 const displayedCount = data ? visibleProspects.length : preview?.totalGroups;
 const pageKey=JSON.stringify([slug,query,sdr,attention,queue]);
 const pageCount=Math.max(1,Math.ceil(visibleProspects.length/20));
 const page=Math.min(paging.key===pageKey?paging.page:0,pageCount-1);
 const pageProspects=visibleProspects.slice(page*20,(page+1)*20);
 function changePage(next:number){setPaging({key:pageKey,page:next});listRef.current?.scrollIntoView({block:'start'});}
 const activeRm=profile||(selected?ownerFor(selected):undefined);
 const state=selected&&activeRm&&data?journeyStatus(selected,activeRm.id,data.updatedAt):null;
 const latest=selected&&activeRm&&data?latestAccountUpdate(data.rows.filter(r=>r.prospectKey===selected.prospectKey),activeRm.id,data.updatedAt):undefined;
 function open(row: WorkspaceRow, button: HTMLButtonElement, initialTab: 'overview' | 'update' = 'overview') {
  detailRequest.current?.abort();
  detailRequest.current = null;
  if (!selected) returnFocus.current = button;
  setSelected(row);
  setDetail(null);
  setDetailError('');
  setDetailLoading(false);
  setSaveMessage('');
  setTab(initialTab);
  setOutcome(row.outcome);
  const rm = ownerFor(row);
  const status = journeyStatus(row, rm.id, data!.updatedAt);
  setDraft(Object.fromEntries((data?.fields || []).map(field => [field.name, String(status.deal?.properties[field.name] || '').slice(0, field.type === 'date' ? 10 : 10000)])));
 }
 async function selectTab(next: typeof tab) {
  setTab(next);
  if ((next !== 'history' && next !== 'evidence') || !selected || !activeRm || detail || detailRequest.current) return;
  const controller = new AbortController();
  detailRequest.current = controller;
  setDetailError('');
  setDetailLoading(true);
  try {
   const query = new URLSearchParams({ meetingId: selected.id, rmId: activeRm.id });
   const response = await fetch(`/api/rm-journey/detail?${query}`, { signal: controller.signal, cache: 'no-store' });
   const result = await response.json();
   if (!response.ok) throw new Error(result.error);
   if (!controller.signal.aborted) setDetail(result);
  } catch (error) {
   if (!controller.signal.aborted) setDetailError(error instanceof Error ? error.message : 'History failed');
  } finally {
   if (detailRequest.current === controller) {
    detailRequest.current = null;
    setDetailLoading(false);
   }
  }
 }
 async function save(target:'meetings'|'deals'){
 if(!selected||!activeRm||!data)return;const deal=state?.deal;if(target==='deals'&&!deal)return;
 const properties=target==='meetings'?{hs_meeting_outcome:outcome}:Object.fromEntries(Object.entries(draft).filter(([k,v])=>v!==String(deal!.properties[k]||'').slice(0,k==='next_step_due_date'?10:10000)));
 if(!Object.keys(properties).length){setSaveMessage('No changes to save.');return;}
 if(!window.confirm(`Save ${target==='meetings'?'this meeting outcome':'these opportunity fields'} to HubSpot? No task or calendar invitation will be created.`))return;
 setSaving(true);setSaveMessage('');try{const r=await fetch('/api/meeting-followup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({target,id:target==='meetings'?selected.id:deal!.id,version:target==='meetings'?selected.version:deal!.properties.hs_lastmodifieddate,meetingId:selected.id,rmId:activeRm.id,properties})});const j=await r.json();if(!r.ok)throw new Error(j.error);setSaveMessage(`Saved and verified in HubSpot · ${target==='meetings'?'Meeting: '+selected.title:'Deal: '+deal!.name} · ${date(new Date().toISOString())}`);setSelected(prev=>prev?target==='meetings'?{...prev,outcome,version:String(j.record.properties.hs_lastmodifieddate)}:{...prev,deals:prev.deals.map(d=>d.id===deal!.id?{...d,properties:{...d.properties,...j.record.properties}}:d)}:prev);await load(true);}catch(e){setSaveMessage(e instanceof Error?e.message:'Save could not be confirmed');}finally{setSaving(false);}}
 return <div className={styles.shell}>
 <aside className={styles.sidebar}><Link className={styles.brand} href="/"><div><Image src="/talentera-logo-light.svg" alt="Talentera" width={170} height={46} priority/><small>REVENUE WORKSPACE</small></div></Link><Link className={styles.back} href="/"><ArrowLeft size={15}/>SDR command center</Link><div className={styles.navLabel}>SALES FOLLOW-UP</div><Link className={!profile?styles.active:''} href="/rm"><Users size={17}/>Team overview</Link><div className={styles.navLabel}>RELATIONSHIP MANAGERS</div><nav aria-label="Relationship managers">{RM_PROFILES.map(p=><Link aria-current={profile?.id===p.id?'page':undefined} className={profile?.id===p.id?styles.active:''} key={p.id} href={`/rm/${p.slug}`}><span className={styles.avatar}>{p.initials}</span><span>{p.short}</span><ArrowUpRight size={13}/></Link>)}</nav><div className={styles.sidebarFoot}><ShieldCheck size={18}/><span>Connected to HubSpot<small>Live account updates</small></span></div></aside>
 <main className={styles.main}><header className={styles.header}><div><div className={styles.eyebrow}>REVENUE OPERATIONS / {profile?'RM WORKSPACE':'TEAM OVERVIEW'}</div><h1>{profile?`${profile.short}’s workspace`:'Relationships, moving forward.'}</h1><p>{profile?'Accounts, follow-up and CRM updates in one place.':'Latest updates, open opportunities and the next follow-up. All in one place.'}</p></div><button aria-label="Refresh HubSpot" className={styles.primary} onClick={()=>{setRefreshKey(k=>k+1);void load(true);}} disabled={loading}><RefreshCw size={16} className={loading?styles.spin:''}/>{loading?'Refreshing…':'Refresh HubSpot'}</button></header>
 <div className={styles.periodBar}><div><CalendarDays size={20}/><span>REPORTING PERIOD<strong>13 July 2026 <span>→</span> {new Date(to+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})}</strong></span></div><span className={styles.periodNote}>Fixed start · updates through today · Riyadh</span></div>
 <section className={styles.filterBar} aria-label="Journey filters"><label><span>SDR involvement</span><select aria-label="SDR involvement" disabled={Boolean(preview)} value={sdr} onChange={e=>{setSdr(e.target.value);setPaging({key:"",page:0});}}><option value="">Marita + Daniel</option><option value="31644369">Marita</option><option value="37624223">Daniel</option></select></label><label className={styles.search}><Search size={15}/><input aria-label="Search prospects" disabled={Boolean(preview)} placeholder="Search company, contact or meeting" value={query} onChange={e=>{setQuery(e.target.value);setPaging({key:"",page:0});}}/></label><label className={styles.check}><input type="checkbox" disabled={Boolean(preview)} checked={attention} onChange={e=>{setAttention(e.target.checked);setPaging({key:"",page:0});}}/>SLA overdue</label></section>
 {error&&<div role="alert" className={styles.alert}>{error}{data?' Previously loaded data remains visible.':preview?' The saved preview remains visible.':''}</div>}
 {data?.warnings.map(w=><div key={w} role="status" className={styles.warning}>{w}</div>)}
 <section className={styles.metrics}><article><span>Linked CRM prospects</span><strong>{metrics?.linkedProspects ?? '—'}</strong><small>Unique company / contact groups</small></article><article><span>Open deals</span><strong>{metrics?.openDeals ?? '—'}</strong><small>Unique linked acquisition deals</small></article><article className={styles.actionMetric}><span>Overdue RM tasks</span><strong>{metrics?.overdueTasks ?? '—'}</strong><small>Open tasks past their due date</small></article><article className={styles.actionMetric}><span>21-day SLA overdue</span><strong>{metrics?.slaOverdue ?? '—'}</strong><small>Accounts without recent RM outreach</small></article></section>
 {!profile&&<section className={styles.teamGrid} aria-label="RM workspaces">{RM_PROFILES.map(p=>{const rs=rows.filter(r=>r.people.rms.some(rm=>rm.id===p.id));const accounts=new Set(rs.map(r=>r.prospectKey));const needs=new Set(rs.filter(r=>data&&journeyStatus(r,p.id,data.updatedAt).slaBreached).map(r=>r.prospectKey)).size;const deals=new Set(rs.flatMap(r=>r.deals.filter(d=>d.ownerId===p.id&&isOpenDeal(d)).map(d=>d.id))).size;return <Link href={`/rm/${p.slug}`} className={styles.rmCard} key={p.id}><div><span className={styles.largeAvatar}>{p.initials}</span><div><h2>{p.short}</h2><p>{data?accounts.size:'—'} accounts</p></div><ArrowUpRight size={18}/></div><footer><span>{data?deals:'—'} open deals</span><span className={needs?styles.danger:''}>{data?needs:'—'} overdue accounts</span></footer></Link>;})}</section>}

 <div className={styles.queueFilters} role="group" aria-label="Follow-up queues">{[["all","All CRM prospects"],["idle","21-day SLA overdue"],["overdue","Overdue tasks"],["no-task","No upcoming task"],["open-deals","Open deals"],["stopped","No follow-up required"]].map(([value,label])=><button key={value} disabled={Boolean(preview)} aria-pressed={queue===value} onClick={()=>{setQueue(value);setPaging({key:"",page:0});}}>{label}</button>)}</div>
 <section ref={listRef} className={styles.prospects}><div className={styles.sectionHead}><div><h2>{profile?'Prospect follow-up':'Team prospect journeys'}</h2><p>{displayedCount == null ? 'Loading accounts' : `${displayedCount} company / contact groups in this queue`}. {preview ? (error ? 'Refresh HubSpot to retry account details.' : 'Account details are loading.') : 'Open an account for its meetings and evidence.'}</p></div><span className={styles.live}><i/>{snapshotStatus}</span></div>
 {loading&&!data&&!preview?<div className={styles.empty}>Loading meeting participants, opportunities and follow-up evidence…</div>:!displayedCount?<div className={styles.empty}><Users size={28}/><h3>{error?'Data unavailable':'No matching prospect meetings'}</h3><p>{error?'Retry the live read.':'Remove search or queue filters. A zero here does not prove no meetings were booked.'}</p></div>:<div className={`${styles.tableWrap} ${styles.accountTable}`}><table><thead><tr><th>Account</th><th>Latest update</th><th>Follow-up</th><th>Next action</th><th>Open deal / stage</th><th>Actions</th></tr></thead><tbody>{preview ? preview.accounts.map((account, index) => <RmPreviewAccount key={index} account={account}/>) : pageProspects.map(group=><RmAccountRow key={group[0].prospectKey} group={group} teamView={!profile} partial={Boolean(data?.warnings.length)} canEdit={canEdit} rmId={ownerFor(group[0]).id} now={data!.updatedAt} onOpen={(r,b,t)=>void open(r,b,t)}/>)}</tbody></table></div>}
 {visibleProspects.length>20&&<nav className={styles.pagination} aria-label="Account pages"><span>Showing {page*20+1}–{Math.min((page+1)*20,visibleProspects.length)} of {visibleProspects.length} groups</span><div><button disabled={page===0} onClick={()=>changePage(page-1)}>Previous</button><span>Page {page+1} of {pageCount}</span><button disabled={page>=pageCount-1} onClick={()=>changePage(page+1)}>Next</button></div></nav>}
 </section>
 <RmMeetingTrackers from={from} to={to} rmId={profile?.id} sdr={sdr} query={query} crmRows={data?.rows||[]} refreshKey={refreshKey} onOpen={(r,b)=>void open(r,b)}/>
 <footer className={styles.footnote}>{data?.coverage||'Live HubSpot data. Meeting involvement and ownership are shown separately.'}<details><summary>How follow-up and SLA are evaluated</summary><p>Follow-up is due 21 calendar days after the latest recorded RM outreach, or the meeting end if no later outreach is recorded. Only the responsible RM is assessed. Tasks become overdue at their own due date, independently of the 21-day follow-up SLA. Recent outreach is an activity signal, not proof of engagement. A healthy follow-up also needs a scheduled task and no overdue tasks. Tracker counts are not added to CRM counts. A recorded call is an attempt; notes and task completion are not customer outreach. Contact-linked activity may relate to another opportunity. Optional task reminders are scheduled in HubSpot; delivery follows HubSpot notification settings. Unqualified / No need contacts and closed opportunities are excluded from follow-up SLA.</p></details></footer>
 </main>
 {selected&&activeRm&&state&&<div className={styles.backdrop} onClick={e=>{if(e.target===e.currentTarget&&!saving)close();}}><section className={styles.drawer} role="dialog" aria-modal="true" aria-labelledby="journey-title" onKeyDown={e=>{if(e.key!=='Tab')return;const nodes=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input,select,textarea,[tabindex="0"]')).filter(el=>el.getClientRects().length);const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}}>
 <header className={styles.drawerHeader}><div><div className={styles.eyebrow}>{activeRm.short.toUpperCase()} / PROSPECT JOURNEY</div><h2 id="journey-title">{selected.company?.name||selected.contacts[0]?.name||selected.title}</h2><p>{selected.title} · {date(selected.start)}</p></div><button ref={closeRef} aria-label="Close prospect journey" disabled={saving} onClick={close}><X size={20}/></button></header>
 <div className={styles.drawerTabs} role="tablist" aria-label="Prospect details">{(['overview','history','evidence','update'] as const).map(t=><button role="tab" disabled={saving} aria-selected={tab===t} key={t} onClick={()=>void selectTab(t)}>{({overview:'Overview',history:'Activity timeline',evidence:'Notes & transcript',update:'Update HubSpot'})[t]}</button>)}</div>
 <div className={styles.drawerBody}>{saveMessage&&<p role="status" className={styles.warning}>{saveMessage}</p>}
 {tab==='overview'&&<><div className={styles.journeySteps}>{['Meeting','Follow-up','Proposal','Contract','Cashing'].map((label,i)=>{const stage=String(state.deal?.properties.dealstage||'');const complete=[true,state.followups.length>0,['4571370698','decisionmakerboughtin','contractsent','closedwon'].includes(stage),['contractsent','closedwon'].includes(stage),stage==='closedwon'][i];return <div key={label} className={complete?styles.reached:''}><span>{complete?<CheckCircle2 size={16}/>:i+1}</span>{label}</div>;})}</div><p className={styles.muted}>Progress indicators reflect currently recorded evidence, not a reconstructed stage history.</p>
 <div className={styles.drawerActions}><button className={styles.primary} onClick={()=>setTab('update')}>Update HubSpot</button>{!state.followupRequired&&<span className={styles.good}>No follow-up required · {state.stopReason}</span>}</div><section className={styles.latestPanel}><span>Latest account update</span><h3>{latest?.title||'No recent update recorded'}</h3><p>{latest?.text||'Open the activity timeline to review the available history.'}</p><small>{date(latest?.at||'')}</small></section><div className={styles.detailCards}><article><span>Follow-up status</span><strong>{followupHealth(state,Boolean(data?.warnings.length))}</strong><p>{state.lastFollowupAt?'Last recorded outreach '+date(state.lastFollowupAt):'No RM outreach recorded after this meeting.'}</p></article><article><span>Opportunity</span><strong>{state.deal?(state.closed?'Closed deal':isOpenDeal(state.deal)?'Open deal':'Deal status unconfirmed'):'No single deal selected'}</strong><p>{state.deal?state.deal.name+' · '+state.stage:state.linkReview}</p></article></div><div className={styles.detailCards}><article><span>RM follow-up evidence</span><strong>{state.followups.length?'Recorded':'Not found in loaded history'}</strong><p>{state.followups.at(-1)?`Latest recorded action: ${date(state.followups.at(-1)!.at)} · ${state.followups.at(-1)!.type}`:'Check the timeline and coverage notes before concluding no outreach happened.'}</p></article><article><span>{state.overdue.length?`${state.overdue.length} overdue RM task(s)`:"Next RM task"}</span><strong>{state.overdue[0]?.title||state.future[0]?.title||'Not recorded'}</strong><p>{state.overdue[0]?`Overdue · ${date(state.overdue[0].due)}`:state.future[0]?date(state.future[0].due):'A next-step field does not create a task.'}</p></article></div>
 <div className={styles.detailCards}><article><span>Days without recorded RM outreach</span><strong>{!state.followupRequired?'Not required':state.idleDays??'Not elapsed'}</strong><p>{state.lastFollowupAt?`Last outreach ${date(state.lastFollowupAt)}`:'Counted from meeting end; no later RM outreach found.'}</p></article><article><span>Follow-up SLA · 21 calendar days</span><strong>{!state.followupRequired?"Exempt":!state.responsible?"Not assigned":state.slaBreached?"Overdue":state.slaApplicable?`${state.daysRemaining} days left`:"Meeting upcoming"}</strong><p>{state.slaApplicable?`Due ${date(state.slaDueAt)}`:"Only active accounts with assigned follow-up are assessed."}</p></article></div>
 <h3>Follow-up responsibility</h3><p className={styles.note}>{selected.responsibleRmNames?.length?`${selected.responsibleRmNames.join(' · ')} · ${selected.responsibilitySource}`:'No follow-up owner has been confirmed in CRM.'}{!state.responsible?' This RM is a meeting participant; attendance alone does not assign follow-up SLA.':''}</p><h3>Attention needed</h3>{state.issues.length?state.issues.map(i=><p className={styles.warning} key={i}><Clock3 size={15}/>{i}</p>):<p className={styles.good}>{!state.followupRequired?`No follow-up required · ${state.stopReason}`:state.responsible?'No detected SLA breach in the loaded evidence.':'No follow-up SLA assigned to this participant.'}</p>}{state.linkReview&&<p className={styles.warning}>{state.linkReview}. No opportunity is selected automatically when linkage is ambiguous.</p>}
 <h3>Contacts</h3>{selected.contacts.map(c=><a className={styles.record} href={c.url} target="_blank" rel="noreferrer" key={c.id}><strong>{c.name}</strong><small>{c.title} · {c.email}</small><small>Contact created {date(c.createdAt)} · {c.source||'Source not recorded'}</small><ArrowUpRight size={14}/></a>)}
 <h3>All matching meeting records</h3>{(data?.rows||[]).filter(r=>r.prospectKey===selected.prospectKey&&r.people.rms.some(p=>p.id===activeRm.id)).map(r=><button className={styles.meetingChoice} key={r.id} disabled={r.id===selected.id} onClick={e=>void open(r,e.currentTarget)}>{r.title}<small>{date(r.start)} · {r.outcome||'Outcome not recorded'}</small></button>)}
 <h3>Associated acquisition opportunities</h3>{selected.deals.map(d=><a className={styles.record} href={d.url} target="_blank" rel="noreferrer" key={d.id}><strong>{d.name}</strong><small>{d.owner} · {d.stage} · {d.direct?'Direct meeting link':'Contact-linked'}</small><ArrowUpRight size={14}/></a>)}</>}
 {tab==='history'&&<><h3>From first record to the latest action</h3>{detailLoading&&<p>Loading recorded activities…</p>}{detailError&&<p role="alert" className={styles.alert}>{detailError}</p>}{detail?.warnings.map(w=><p className={styles.warning} key={w}>{w}</p>)}{detail&&<p className={styles.muted}>{detail.coverage}</p>}<ol className={styles.timeline}>{detail?.events.map(e=><li key={`${e.type}:${e.id}`}><div className={styles.timelineDot}/><div><span className={styles.eventType}>{e.type} {e.followup&&<span className={styles.good}>· RM follow-up</span>}</span><strong>{e.title}</strong><small>{date(e.at)} · {e.owner} · {e.scope} · {e.status}</small>{e.body&&<details><summary>Read activity details</summary><p>{e.body}</p>{e.bodyTruncated&&<small>Text truncated; open the CRM record for full details.</small>}</details>}</div></li>)}</ol>{detail&&!detail.events.length&&<p>No associated activity records were returned. This is not proof no communication happened.</p>}</>}
 {tab==='evidence'&&<><h3>Who is connected to this meeting?</h3><div className={styles.evidence}><p><strong>CRM creator:</strong> {selected.creatorName}</p><p><strong>Assigned owner:</strong> {selected.assignedName}</p>{selected.people.sdrs.map(s=><p key={s.id}><strong>{s.name}:</strong> {s.roles.join(' · ')}{!s.booked?' · participation only; not booking credit':''}</p>)}{selected.people.rms.map(r=><p key={r.id}><strong>{r.short}:</strong> {r.roles.join(' · ')}</p>)}</div><h3>Meeting summary</h3><p className={styles.note}>{selected.summary||'No meeting summary was returned by HubSpot.'}</p><h3>Internal meeting notes</h3><p className={styles.note}>{(detail?.meetingNotes??selected.notes)||'No internal notes recorded.'}</p>{selected.notesTruncated&&detail?.meetingNotes===undefined&&<p role="status" className={styles.muted}>{detailLoading?'Loading full notes…':'Full notes unavailable. Open the meeting in HubSpot to read them.'}</p>}<h3>Transcript</h3><p>{selected.hasTranscript?'HubSpot reports that a transcript is available. Open the CRM record and select this meeting to review the authenticated transcript.':'No transcript availability flag was returned for this meeting. This does not establish whether an external recording exists.'}</p>{selected.recordUrl&&<a className={styles.openButton} href={selected.recordUrl} target="_blank" rel="noreferrer"><FileText size={15}/>Open meeting / transcript in HubSpot <ArrowUpRight size={15}/></a>}<p className={styles.muted}>The summary above is not the full transcript. Recording access remains subject to HubSpot permissions.</p></>}
 {tab==='update'&&!canEdit&&<section className={styles.saveDestination}><div><h3>Update in HubSpot</h3><p>Open the original record to add your latest update or schedule the next follow-up. Refresh this workspace after saving.</p><div className={styles.destinationLinks}>{selected.contacts.map(c=><a key={c.id} href={c.url} target="_blank" rel="noreferrer">{c.name} ↗</a>)}{selected.deals.map(d=><a key={d.id} href={d.url} target="_blank" rel="noreferrer">{d.name} ↗</a>)}</div></div></section>}
 {tab==='update'&&canEdit&&<fieldset className={styles.updateFields} disabled={saving}><section className={styles.saveDestination} aria-label="Where changes are saved"><ShieldCheck size={22}/><div><h3>Saved directly to HubSpot</h3><p>Opportunity fields → the deal. Meeting outcome → this meeting. Tasks and reminders → the assigned RM’s HubSpot task.</p><p>Each save is read back to verify it. The private trackers are not edited. To inspect earlier property changes, open the original record in HubSpot and view its property history.</p><div className={styles.destinationLinks}>{selected.contacts.map(c=><a key={c.id} href={c.url} target="_blank" rel="noreferrer">Contact: {c.name} ↗</a>)}{state.deal&&<a href={state.deal.url} target="_blank" rel="noreferrer">Deal: {state.deal.name} ↗</a>}{selected.recordUrl&&<a href={selected.recordUrl} target="_blank" rel="noreferrer">Original meeting ↗</a>}</div></div></section><h3>Update the original meeting</h3><label className={styles.formField}>Meeting outcome<select value={outcome} onChange={e=>setOutcome(e.target.value)}><option value="">Select outcome</option>{data?.outcomes.filter(o=>!o.hidden).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label><button className={styles.primary} disabled={saving||!outcome} onClick={()=>void save('meetings')}>Save & verify outcome</button><h3>Opportunity next step</h3>{state.deal?<><p className={styles.muted}>{state.deal.name} · {state.deal.direct?'Direct meeting link':'Contact-linked opportunity'} · {state.deal.owner}</p>{data?.fields.map(f=><label className={styles.formField} key={f.name}>{f.label}{f.type==='enumeration'?<select value={draft[f.name]||''} onChange={e=>setDraft({...draft,[f.name]:e.target.value})}><option value="">Not set</option>{f.options?.filter(o=>!o.hidden).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:f.type==='date'?<input type="date" value={draft[f.name]||''} onChange={e=>setDraft({...draft,[f.name]:e.target.value})}/>:<textarea value={draft[f.name]||''} onChange={e=>setDraft({...draft,[f.name]:e.target.value})}/>}</label>)}<button className={styles.primary} disabled={saving} onClick={()=>void save('deals')}>{saving?'Verifying…':'Save & verify in HubSpot'}</button></>:<p className={styles.warning}>Linkage needs review before editing an opportunity. Open the correct CRM opportunity first.</p>}<p className={styles.muted}>Updates are confirmed by reading HubSpot again. Saving a next step does not create a task or change calendar invitations.</p><RmFollowupTaskForm key={selected.id+activeRm.id} row={selected} rm={activeRm} dealId={state.deal?.id||''} enabled={state.responsible&&state.followupRequired&&selected.contacts.length>0&&(!selected.deals.length||Boolean(state.deal))&&!state.tasks.some(t=>t.status!=='COMPLETED')} onBusy={setSaving} onVerified={async task=>{setSelected(prev=>prev?{...prev,tasks:[...prev.tasks.filter(t=>t.id!==task.id),{id:task.id,title:task.properties.hs_task_subject,status:task.properties.hs_task_status,due:task.properties.hs_timestamp,completedAt:'',ownerId:activeRm.id,owner:activeRm.name,dealIds:state.deal?[state.deal.id]:[]}]}:prev);await load(true);}}/></fieldset>}
 </div></section></div>}
 </div>;
}
