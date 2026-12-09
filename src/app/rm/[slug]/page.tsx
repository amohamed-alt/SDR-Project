import { notFound } from 'next/navigation';
import { RmJourneyWorkspace } from '@/components/RmJourneyWorkspace';
import { RM_PROFILES } from '@/lib/rm-journey-core';
import { rmReportingToday } from '@/lib/rm-reporting-period';
import { readRmFirstView } from '../read-first-view';

export const dynamic = 'force-dynamic';

export default async function Page({params}:{params:Promise<{slug:string}>}) {
 const {slug} = await params;
 const profile = RM_PROFILES.find(r => r.slug === slug);
 if (!profile) notFound();
 const to = rmReportingToday();
 return <RmJourneyWorkspace key={slug} slug={slug} initialTo={to} firstView={await readRmFirstView(to, profile.id)}/>;
}
