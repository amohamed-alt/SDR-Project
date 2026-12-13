export function POST() {
  return Response.json({
    error: "Use Assign in the manager workspace to plan managed tasks and move whole companies.",
    workspace: "/?signin=manager",
  }, { status: 410, headers: { "Cache-Control": "private, no-store" } });
}
