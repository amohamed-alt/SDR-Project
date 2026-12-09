import { connection } from 'next/server';
import { RmJourneyWorkspace } from '@/components/RmJourneyWorkspace';
import { rmReportingToday } from '@/lib/rm-reporting-period';

export default async function Page() {
 await connection();
 return <RmJourneyWorkspace initialTo={rmReportingToday()}/>;
}
