# Outreach and phone lookup

## Rep workflow

In Worklist or Outreach, open a task assigned to you. Keep your Maqsam dialer online. A single click on **Call via Maqsam** requests a live call on the named rep's dialer. A successful request does not prove a call was answered. The existing sync reconciles final outcomes against HubSpot. A pending or uncertain request must be checked before redialing.

The first time you use **Email**, choose **Set up Gmail** from your own task. Pick your work account and approve sending in the new tab. Return to your draft and choose **Check Gmail connection** if it has not refreshed. You can also connect or disconnect in **Scheduler**. Choose the optional manager permission only if you want Abdullah to send individual emails for you.

Open **Email** and choose **Review email**. A current MillionVerifier verdict is required even when the HubSpot contact already has a status. The workspace writes the result to the contact's **MillionVerifier Status** field and verifies it by reading it back. The portal maps the provider's values as follows.

| MillionVerifier | HubSpot value | Can send |
| --- | --- | --- |
| ok, good quality | valid | Yes, subject to task permissions and Gmail connection |
| invalid or disposable | invalid | No |
| catch_all | catch_all | No |
| unknown | unknown if no stronger status exists | No |
| provider or protocol error | unchanged | No |

Only a current address on the same eligible task may be verified. A cached result cannot undo a newer field change. The cache lasts seven days for valid results, one day for invalid or disposable addresses, two hours for catch-all, fifteen minutes for unknown and one minute for service errors.

A connected Gmail account sends an individual email after review. Dashboard sends require a Gmail message ID before recording an email against both the contact and the company. **Retry HubSpot log only** uses the encrypted pending message attached to the original receipt. It cannot send mail. The encrypted content is removed after a verified log. If the delivery status is unknown, check Sent before taking any other action. An external Gmail compose link supplies no delivery receipt to the dashboard.

Open WhatsApp or LinkedIn from the task. Check the sending account, recipient and message in that app. On return, select **Not sent** to dismiss the prompt, or expand **Review or edit the sent text** and choose **I sent it · Log in HubSpot**. This records an SDR-confirmed activity. These links supply no provider delivery or read receipts. A confirmation is tied to the rep, manager context, task, contact, company, channel and destination for 30 minutes. WhatsApp consent and outreach restrictions still apply.

## Finding a number

1. Select **Find phone from LinkedIn** in an eligible Marita or Daniel task. Paste a public LinkedIn person profile belonging to the selected company. A recognized profile on the task is prefilled.
2. **Check saved results · Free** checks HubSpot and previous lookups. It never starts a paid job. When a verified existing contact has a usable number, open that record.
3. **Find phone · 20 credits** requests only the phone workflow. A pending request reserves 20 credits. **Check progress · Free** checks the same job. Reopening the same profile resumes that check. Other lemlist workflows and campaigns are outside this integration.
4. Check the person's name, job title and company. The phone workflow may return only a number. Enter missing details from the profile before choosing **Create contact in HubSpot**. For a matching record with an empty phone, **Add missing phone to existing contact** fills the empty field after review. An existing populated number or a possible duplicate requires manual review.

No task is closed, reassigned or scheduled by a phone lookup. Existing phone results are reused for 90 days, and confirmed empty results for seven days. An empty result releases the reservation. An ambiguous provider response keeps the reservation and blocks automatic resubmission. If indexing or associations are incomplete, check the contact in HubSpot with the manager.

## Manager controls

In **Assign**, Abdullah can connect or disconnect lemlist, check the team balance, pause individual users and adjust daily caps in increments of 20 up to 100. Each rep starts with 100 credits a day. The counter follows the dashboard day in Riyadh and includes delegated live actions. Simulation and performance-only roles cannot access paid lookup. No credit is spent by a connection check.

Confirm the current tariff in lemlist credit history before enabling the key. The phone price depends on the account. The balance endpoint does not quote a maximum cost per request. If an unexpected higher charge is detected, new searches pause. Check the team history before reconnecting. Disable paid lookup before changing plans. The dashboard cap covers requests from this dashboard only.

The workspace stores credentials and lookup records in an authenticated encrypted file in its persistent workspace volume. Disconnect removes the saved credential and retains usage and cached results. Revoke a retired key in lemlist. Do not put credentials in client configuration, URLs, logs, screenshots or issues.

**Check CRM fields** checks property metadata, both active SDR owners for external HubSpot owner fields, primary company associations and the two Gmail connection states. A rep with no connection can use **Set up Gmail** from an email task. The check does not test live delivery, billed lookup or HubSpot write permissions. Use the contact timeline and the returned read-back confirmation for each real activity.

References include the [lemlist enrichment contract](https://developer.lemlist.com/api-reference/endpoints/enrich/enrich-data), [result states](https://developer.lemlist.com/api-reference/endpoints/enrich/get-enrichment-result), [credit policy](https://help.lemlist.com/en/articles/8944295-credits-how-they-work) and [HubSpot association types](https://developers.hubspot.com/docs/api-reference/crm-associations-v4/guide).
