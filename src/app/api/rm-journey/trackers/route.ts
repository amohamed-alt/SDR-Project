import { validRmReportingRange } from '@/lib/rm-reporting-period';
import { NextRequest,NextResponse } from 'next/server';
import { readMeetingSheet } from '@/lib/meeting-sheet';
import { SDR_PROFILES } from '@/lib/rm-journey-core';
import { trackerMeetingId,trackerRmId } from '@/lib/rm-tracker-core';
import { scopeMeetingSheet } from '@/lib/meeting-sheet-data';
import { sdrAdminAuthorized } from '@/lib/sdr-admin-auth';
export const runtime='nodejs';
export async function GET(req:NextRequest){
 const headers={'Cache-Control':'private, no-store'};
 const from=req.nextUrl.searchParams.get('from')||'',to=req.nextUrl.searchParams.get('to')||'';
 if(!validRmReportingRange(from,to))return NextResponse.json({error:'Choose dates from 13 July 2026 through today.'},{status:400,headers});
 const evidence=sdrAdminAuthorized(req);
 const sources=await Promise.all(SDR_PROFILES.map(async s=>{
   const source=await readMeetingSheet(s.id,req.nextUrl.searchParams.get('refresh')==='1',evidence);
   const sheet=source&&scopeMeetingSheet(source,from,to);
   const restricted=sheet?.status==='ready'&&!sheet.url;
   const rows=restricted?[]:(sheet?.rows||[]);
   return {...sheet,owner:s.name,ownerId:s.id,restrictedCount:restricted?sheet.rows.length:undefined,
     rows:rows.map(r=>({...r,rmId:trackerRmId(r.salesRep),meetingId:trackerMeetingId(r.hubspotUrl),sdrId:s.id,sdr:s.name}))};
 }));
 return NextResponse.json({sources}, {headers});
}
