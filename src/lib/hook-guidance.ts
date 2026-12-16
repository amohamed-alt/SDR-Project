import {caseIds} from "./conversation-examples.ts";
import {replyDraft} from "./draft-asks.ts";
import {exampleDraft} from "./example-draft.ts";
import type {HookRow} from "./workspace-hooks.ts";

// The report is descriptive. The threshold is a presentation choice, not a
// finding of statistical significance. Only rate rows with a full history.
export function replyRate(row:HookRow){
 const c=row.companies;
 if(row.sent<20||row.fullWindow!==row.sent||row.people!==row.sent||!c||c.known!==row.sent||
    c.single!==row.sent||c.overlap||c.incomplete||c.unknown||row.replies<0||row.replies>row.sent)return null;
 return Math.round(100*row.replies/row.sent);
}

type Review={id:string;title:string;detail:string};

// These are independent observations about an aggregate, never instructions
// to contact anyone. A booking and a labelled reply can concern different sends.
export function nextReview(r:HookRow):Review{
 const waiting=r.held-(r.qualified||0)-(r.notQualified||0);
 const e=r.evidence,asked=e?.meeting??0,unknown=e?.unknown??r.replies;
 if(r.unverified)return {id:"check",title:"Check the meeting evidence",
   detail:r.unverified+" of "+r.meetings+" bookings need a check. Verify the host, contact and outcome before judging the opening."};
 if(waiting>0)return {id:"feedback",title:"Review sales feedback",
   detail:waiting+" of "+r.held+" held meetings still need a sales decision. Check fit, the stated need and the agreed next step."};
 if(r.upcoming)return {id:"upcoming",title:"Wait for the meeting outcome",
   detail:r.upcoming+" upcoming. Attendance and sales feedback can arrive after the reply window closes."};
 if(r.noShows)return {id:"attendance",title:"Review attendance separately",
   detail:"Check the agreed time and handover for the no-show. It does not tell you whether the first message worked."};
 if(r.changed)return {id:"changed",title:"Check the new status",
   detail:"Canceled or rescheduled bookings count separately from held meetings. Verify the latest outcome before comparing."};
 if(r.notQualified)return {id:"fit",title:"Revisit buyer fit",
   detail:"Review the reason sales gave and the audience used. A held meeting on its own does not establish fit."};
 if(r.qualified)return {id:"qualified",title:"Review the need that sales confirmed",
   detail:"Compare the exercise with the need described to sales. A qualified meeting cannot by itself tell you which message mattered."};
 if(asked&&!r.meetings)return {id:"followup",title:"Check what happened after the reply",
   detail:asked+" of "+r.replies+" replies asked to meet. No linked booking is confirmed. Check those requests individually before changing the opening."};
 if(unknown*2>r.replies)return {id:"labels",title:"Review the unlabelled replies",
   detail:unknown+" of "+r.replies+" replies have no category. The labelled replies alone cannot describe the whole row."};
 if(e?.need)return {id:"need",title:"Compare the need with the exercise",
   detail:"A buyer named a need. Review the words used and the next step they accepted before changing the first message."};
 if(e?.price||e?.declined)return {id:"limits",title:"Separate price requests and refusals",
   detail:"Check the approved pricing response for price-only requests. Keep refusals stopped. These counts do not establish further interest."};
 if(e?.example||e?.process)return {id:"exercise",title:"Try one more specific question",
   detail:"In a rehearsal, keep the same role and situation. Ask which detail a reviewer needs or when they see it. A request for an example only covers that example."};
 if(r.fullWindow<r.sent)return {id:"wait",title:"Allow the response window to finish",
   detail:(r.sent-r.fullWindow)+" sends have had fewer than 14 days. Review older sends separately."};
 return {id:"audience",title:"Review the audience first",
   detail:"Check the role, market, channel and reason for the contact. Change one element at a time in a future test."};
}

// No real recipient, original wording or calls to a model. Always use a
// fictional name and the local reply-first version of one known exercise.
export function practiceDraft(r:HookRow){
 const {owner,example,lang,channel}=r;
 if(nextReview(r).id!=="exercise"||r.label==="Edited or local"||!example||!caseIds.includes(example)||
    (owner!=="daniel"&&owner!=="marita")||(lang!=="ar"&&lang!=="en")||
    !["email","whatsapp","linkedin"].includes(channel))return null;
 const country=/^(SA|AE|KW|QA|BH|EG|LB|JO|OM)$/.test(r.market)?r.market:"";
 const who={owner,country,firstName:lang==="ar"?"سامي":"Sami"};
 const draft=replyDraft(who,lang,exampleDraft(who,example,lang),undefined,example);
 return {subject:channel==="email"?draft.subject:"",text:draft[channel]};
}
