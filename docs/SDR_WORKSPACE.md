# Daily SDR workspace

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

Abdullah can open Team View from the Worklist sidebar or the Team tab. The activity panel uses signed identities. It records first and last use, latest area and approximate active foreground time, with a 90-second idle cutoff. Guests use a separate 20-minute session with synthetic data. Daily aggregates are encrypted in workspace storage. The rolling view covers 14 Riyadh dates and removes older entries at the next update. The manager can check both open queues on demand. Ownership flags and potential contact issues require review. Neither the check nor the balance suggestion modifies CRM data.

The AI panel counts draft attempts, reuse, failures and reported tokens. Its Luna estimate applies standard text rates before discounts. It excludes search, other tools and unreported tokens. Check the provider account for actual spend and remaining credit.

Under **Assign → Hook performance**, review the last 30 days of confirmed messages. The sender can mark a reply or positive response by channel before pausing outreach. Replies use the last confirmed message to the same recipient by the same SDR on that channel within 14 days. Workspace bookings use the latest qualifying message across channels. A booking alone does not imply a message reply. Duplicate acknowledgements do not increase counts. The tracker stores fingerprints and grouping labels without storing raw recipients or message text. Edited copy is grouped separately. The Gmail grant permits sending only. There is no inbox scan, retrospective reply import or inference that a particular hook caused a meeting.

## Conversations and sales review

See [the conversation guide](SDR_CONVERSATIONS.md) for the local examples, four-channel drafts, consent controls, callback timing, booking review and the exact definitions behind the manager's outcome report.
