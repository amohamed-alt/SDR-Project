import { createHash } from 'node:crypto';
import { validRmReportingRange } from '@/lib/rm-reporting-period';
import { NextRequest, NextResponse } from 'next/server';
import { loadRmJourney, loadRmWorkspace } from '@/lib/rm-journey';
export const runtime='nodejs';
export const maxDuration=60;
const workspaceEtags = new WeakMap<object, string>();

function workspaceEtag(data: object) {
 let etag = workspaceEtags.get(data);
 if (!etag) {
  etag = `W/"${createHash('sha256').update(JSON.stringify(data)).digest('base64url')}"`;
  workspaceEtags.set(data, etag);
 }
 return etag;
}

export async function GET(req:NextRequest){
 const headers={'Cache-Control':'private, no-store'};
 const from=req.nextUrl.searchParams.get('from')||'',to=req.nextUrl.searchParams.get('to')||'';
 if(!validRmReportingRange(from,to))return NextResponse.json({error:'Choose dates from 13 July 2026 through today.'},{status:400,headers});
 try {
  const started = performance.now();
  const refresh = req.nextUrl.searchParams.get('refresh') === '1';
  if (req.nextUrl.searchParams.get('view') === 'workspace') {
   const { data, cache } = await loadRmWorkspace(from, to, refresh);
   const etag = workspaceEtag(data);
   const workspaceHeaders = {
    ...headers,
    ETag: etag,
    'Server-Timing': `rm_snapshot;dur=${(performance.now() - started).toFixed(1)}`,
    'X-RM-Cache': cache.source,
    'X-RM-Snapshot-Age': String(cache.ageSeconds),
    'X-RM-Refreshing': cache.refreshing ? '1' : '0',
    'X-RM-Stale': cache.stale ? '1' : '0',
   };
   const validators = req.headers.get('if-none-match')?.split(',').map(value => value.trim().replace(/^W\//, ''));
   if (!refresh && validators?.some(value => value === '*' || value === etag.slice(2))) {
    return new NextResponse(null, { status: 304, headers: workspaceHeaders });
   }
   return NextResponse.json({ ...data, cache }, { headers: workspaceHeaders });
  }
  const body = await loadRmJourney(from, to, refresh);
  return NextResponse.json(body, { headers: { ...headers, 'Server-Timing': `rm_snapshot;dur=${(performance.now() - started).toFixed(1)}` } });
 }
 catch{return NextResponse.json({error:'HubSpot journey data is unavailable. No synthetic or empty results have been substituted.'},{status:502,headers});}
}
