import { FollowupTaskError } from "./rm-task-journal.ts";
import type { HubSpotRecord } from "./types.ts";

type SearchPage = { results:HubSpotRecord[]; total:number; paging?:{next?:{after?:string}} };

// Search offsets move on completion and are capped at 10k. Use the last
// scanned object ID, including rows removed by the subsequent ownership check.
export function nextObjectId(page:SearchPage, previous?:string) {
  let last = previous || "0";
  for (const {id} of page.results) {
    if (!/^[1-9]\d{0,19}$/.test(id) || BigInt(id) <= BigInt(last)) {
      throw new FollowupTaskError("HubSpot returned an inconsistent page. Refresh the list.",502);
    }
    last = id;
  }
  if (!page.paging?.next && page.total <= page.results.length) return null;
  if (!page.results.length) throw new FollowupTaskError("HubSpot did not return the next page. Refresh the list.",502);
  return last;
}
