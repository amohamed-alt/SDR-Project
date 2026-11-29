import { LeadOperationsWorkspace } from "@/components/LeadOperationsWorkspace";
import { ToolAccessGate } from "@/components/ToolAccessGate";

export default function LeadOperationsPage() {
  return <ToolAccessGate><LeadOperationsWorkspace /></ToolAccessGate>;
}
