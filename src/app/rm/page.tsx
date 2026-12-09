import { RmJourneyWorkspace } from '@/components/RmJourneyWorkspace';
import { rmReportingToday } from '@/lib/rm-reporting-period';
import { readRmFirstView } from './read-first-view';

export const dynamic = 'force-dynamic';

export default async function Page() {
 const to = rmReportingToday();
 return <RmJourneyWorkspace initialTo={to} firstView={await readRmFirstView(to)}/>;
}
