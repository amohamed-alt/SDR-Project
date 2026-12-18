# Daily SDR workspace

Open **[/worklist](https://sdr.dashboardtalentera.tech/worklist)** to sign in. Saved daily links resolve to this same screen. A manager chooses a rep and either preview or live access. A performance-only account opens reporting directly. The guest simulation uses sample data.

- **Call coverage** shows distinct numbers in the loaded daily queue. Choose **Distinct calls** or **Replies** to narrow the list. Wait for a full sync before starting the call list.
- **Contact tools** opens preferences, reply review, research, phone lookup, calendar and scheduling for the selected person. **Reschedule** offers an eligible caller the option to finish today and schedule another call.
- **Notes → Save to HubSpot** verifies the selected task and both CRM associations. Practice notes stay local. **Check sends** is available for unresolved handoffs and eligible Gmail log repairs. A handoff or a skipped task does not count as a send.
- **Team View** and **Assign** are manager tools. Delegated calls, email and bookings remain tied to the selected rep, mode and sender permissions.


## Review the inventory

Abdullah can open **Assign → Inventory review → Review open tasks and net-new companies**. Keep the section open during a scan. Reopening it resumes from the last completed batch. **Run again** starts a fresh scan. The report reads both open portfolios and keeps the last complete snapshot on the dashboard server. It does not edit, reassign or reschedule records.

The filter starts on tasks without an explicit first-touch or follow-up label. The worklist calls this **Check history**. Use the evidence chips to count these tasks by company history. The totals above the filters cover all open work. Company IDs are deduplicated across owners. A shared account can appear in both individual totals.

| Measure | Interpretation |
| --- | --- |
| No connected call | No confirmed conversation on the company or its linked people in the available call sources. Includes unsuccessful attempts. |
| Attempted | The available calls show an attempt without a connection. Avoid a first-touch pitch. |
| Untouched | No recorded call, attempt, outreach, sales activity, note or scheduled follow-up in the checked sources. Protected customers and suppressed contacts are excluded. |
| Eligible | An untouched company with unambiguous managed ownership. Moving it still requires the normal transfer checks. |
| Incomplete | A source, association, disposition or ownership check could not establish the history. Verify the flagged evidence before acting. |

The morning target counts distinct eligible numbers once per working morning. **Today** counts the remaining open tasks, which may include other task types and repeated numbers. Existing appointments keep their dates. New ordering in Outreach changes what is shown first, without updating CRM due dates.

## Work one contact

Read the latest personal call note and CRM note above the channels. Company-linked calls on the card are direct links only. The inventory review checks the other linked contacts as well. Review negative feedback, requested callback times and opt-outs before acting.

On a returning second attempt after one unanswered call, focus on **Call** and **WhatsApp**. Use WhatsApp only with permission. A confirmed WhatsApp activity carried over from the previous task prevents a duplicate prompt. Opening a channel does not log a send. [Follow-up scheduling and call quality](QUALITY_MONITOR.md) covers the two rescheduling choices and the exceptions that need attention.

## Personalization, controls and measurement

The live contact card prepares the opener, email subject and body, WhatsApp and LinkedIn together after navigation settles. Select Arabic or English and review each channel. **New angle** rotates among six approaches per product. **Find news & draft** checks the employer site, supported news publishers and publicly indexed company posts when the search provider is enabled. It does not access private profiles. An unverified scenario stays a question. Fallback copy is labelled.

Workspace requests have their own counter. Set `OPENAI_WORKSPACE_DAILY_LIMIT` to override the default 600 uncached draft attempts per Riyadh day across the team. A limit of 0 disables new generation. The existing global kill switch still applies. Ask and other AI requests retain their own limits. Equivalent workspace generations can be reused for up to 30 days. A context, model, angle, language or source change can trigger another request. The shared web allowance is 15 daily searches. Verified search results can be reused for seven days and empty results for six hours.

### Team View

Abdullah can open Team View from the Worklist sidebar or the manager menu. The activity panel uses signed identities. It records first and last use, latest area and approximate active foreground time, with a 90-second idle cutoff. Guests use a separate 20-minute session with synthetic data. Daily aggregates are encrypted in workspace storage. The rolling view covers 14 Riyadh dates and removes older entries at the next update. The manager can check both open queues on demand. Ownership flags and potential contact issues require review. Neither the check nor the balance suggestion modifies CRM data.

The AI panel counts draft attempts, reuse, failures and reported tokens. Its Luna estimate applies standard text rates before discounts. It excludes search, other tools and unreported tokens. Check the provider account for actual spend and remaining credit.

### Preparing a contact

Select a person in a live Daniel or Marita worklist. Contact brief shows the Task note, source when verified, and a suggested way into the conversation. The first row shown automatically does not start a paid request. The selection must stay visible for 650 ms. Pause stops new automatic preparations in this worklist. Changing the language may use another generation. Late results require review when a rep has already edited the draft. Outreach and CRM actions still require their usual confirmations.

The server re-reads the owned task and checks stops before preparation. Business cues are derived locally from the first 800 characters of task notes. The model receives controlled themes, a role perspective and company evidence. No raw CRM notes or private LinkedIn data are sent. Prefer dated vacancies verified by the careers worker. Otherwise try cached or bounded public search, including indexed LinkedIn company posts and a direct check for dated employer announcements. Treat a missing source as an invitation to test a hypothesis. No automatic phone or email enrichment runs when a task opens.

All OpenAI text paths in the deployed dashboard share a conservative USD 30 allocation per Riyadh calendar month from installation. A persistent ledger reserves before each request, then releases unused funds on receipt of coherent standard Luna usage. A missing receipt leaves the full reservation held. Unpriced models and storage errors stop new requests. Preserve the persistent workspace volume. The allocation excludes earlier spend, other clients, external enrichment and search, and separate CI probes. Set SDR_AUTO_PREP=false to stop the automatic flow.

### Reviewing results

The daily brief compares Maqsam dials and pickups with HubSpot logs, dispositions, and meetings booked that day. The suggested hour uses the previous 28 full Riyadh days when evidence is sufficient. Review no-shows only after checking for a rebooking. In Quality & sync, open a conversation to run Coach this call. Only ordered cue categories leave the server. Check the original wording and speaker before any human review. This action does not change scores or send messages.

The existing authenticated morning reader can also read a fixed numeric projection of the daily brief with no query parameters or workspace session. The first row is Marita and the second is Daniel. Missing metrics stay null. The day follows Riyadh time. The projection excludes contacts, phone numbers, email addresses, company details, hook labels and transcript text.

Under **Assign → Hook performance**, review the last 30 days of confirmed messages. The sender can mark a reply or positive response by channel before pausing outreach. Replies use the last confirmed message to the same recipient by the same SDR on that channel within 14 days. Workspace bookings use the latest qualifying message across channels. A booking alone does not imply a message reply. Duplicate acknowledgements do not increase counts. The tracker stores fingerprints and grouping labels without storing raw recipients or message text. Edited copy is grouped separately. The Gmail grant permits sending only. There is no inbox scan, retrospective reply import or inference that a particular hook caused a meeting.

## Conversations and sales review

See [the conversation guide](SDR_CONVERSATIONS.md) for the local examples, four-channel drafts, consent controls, callback timing, booking review and the exact definitions behind the manager's outcome report.
