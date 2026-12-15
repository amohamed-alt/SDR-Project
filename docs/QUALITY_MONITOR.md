# HubSpot sync and Maqsam call review

Abdullah can open **Assign → Quality & sync → Check sync & quality**. Choose **Today** or **Last 7 days**. Both ranges end at the time of the check and use Riyadh dates. The report only reads existing records. It never places calls, sends messages, downloads recordings, requests transcription or repairs HubSpot.

## Reading the numbers

* Maqsam counts unique stored outbound call IDs for Daniel and Marita, including unanswered attempts. Its worker normally polls every ten minutes. Check the checkpoint and warning banner before relying on coverage. Unknown agents and inbound records do not count.
* HubSpot counts every distinct call activity owned by the selected rep, including manual entries with no number or direction. Totals break down into outbound, inbound and unknown direction. Explicit inbound calls are excluded from matching.
* A confirmed match requires the same rep, outbound direction and normalized phone within 90 seconds. Both records must have just one candidate. A unique timed match on a shared contact or number with incomplete number or direction is **Probable**. Conflicting candidates, incomplete evidence and other same-day entries on the same contact go to **Needs review**. A later manual entry never establishes a timed match. The monitor gives an unmatched call ten minutes after its recorded duration for sync. Open the contact timeline and check before adding anything. A synced note alone never confirms a call.
* Answered calls require a completed provider state and positive duration. For booking rates, count a linked person once per rep. Look for a subsequent HubSpot meeting created during the range with that person, attributed by the explicit booking marker or the SDR’s creator ID. Only scheduled, rescheduled and completed outcomes qualify. One meeting may follow several calls. Timing alone cannot determine which call led to the booking.
* Negative labels come from Maqsam sentiment or tags. Review prompts surface phrases from available transcripts, summaries or HubSpot call notes. Read the excerpt in context before coaching. Copying a prompt puts it on the local clipboard. It does not notify the rep. The detailed transcript opens on demand, masks common contact details and truncates long conversations. Use Maqsam history for the source.
* Gmail counts delivery receipts created by the dashboard. An unconfirmed delivery is excluded from sent totals. Check Gmail Sent first. A sent email with an unresolved CRM entry can be retried using **Retry HubSpot log only** on the original task.
* WhatsApp and LinkedIn count explicit user send confirmations recorded after this feature was installed. Opening an external app leaves no receipt. Provider delivery cannot be independently verified. The local confirmation index stores only the task-key hash, channel, owner and time. The dashboard checks the original write journal to see whether HubSpot acknowledged each log. Message totals cover all worklists, including older unattributed Gmail receipts. Removed CRM records or entries added by other tools after the original acknowledgment are outside this count.

## Planning a follow-up

**Reschedule** shows the next seven days of HubSpot workload when available. A suggested day is a choice, never an automatic change. The date and time fields remain available if the workload check fails.

**Move this task** updates only its due time. **Done today + schedule next call** asks for separate confirmation on eligible live calls. The server checks for existing calls, verifies the new follow-up with the same contact, company and owner, and then completes the current task. No phone call is placed. If either update remains uncertain, refresh the worklist and check both tasks in HubSpot before retrying.
