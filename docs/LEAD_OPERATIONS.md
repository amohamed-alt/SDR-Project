# Lead Operations: daily allocation and career / ATS evidence

## Purpose and scope

`/lead-operations` is the manager's operating view for Marita and Daniel. It uses the existing HubSpot portal **145742477**, company inventory and task journal. The sidebar and command palette link to it; the existing Meeting Creator contact-recovery workflow remains available.

The current user decision is **75 new companies plus 25 follow-up companies per SDR per Saudi workday**. This replaces the previous planner's 100-candidate target with an optional reactivation fallback. These are independent targets: excess new companies cannot fill a follow-up shortfall.

Counts are **distinct companies**, with normalized-domain deduplication across both SDRs. Company-level history is inspected across associated contacts. Companies without contacts or suitable numbers enter the research queue. An untouched alternate person at a previously worked account is not automatically a genuine follow-up.

## Daily operation

1. Open Lead Operations and unlock the existing SDR tools session.
2. Choose the workday. Scheduling follows Asia/Riyadh and Sunday–Thursday working days.
3. Review each SDR's new-company and follow-up coverage. The dark progress segment is existing scheduled work; the lighter segment is reviewed candidates. Neither segment means that a call has been completed.
4. Open and reuse an existing task where one already covers the company. The task is counted once even if several contacts/tasks exist.
5. Scan more inventory when the source reports partial coverage. The bounded preview accumulates recently reviewed pages and shows its coverage limitations.
6. Select up to 25 ready companies, review the proposed mix, then prepare the tasks. Requests are processed in batches of five. Each write rechecks CRM eligibility and capacity and verifies the created task and its associations.

The write journal uses stable company/day identity. Unknown write outcomes require reconciliation; they do not count as confirmed task creation. The interface displays created, reused, blocked and uncertain results separately. It does not send messages.

### Eligibility and ownership

- Current acquisition scope: Saudi Arabia, 250+ employees and the approved business/account exclusions.
- Existing SDR ownership and active relationships are preserved. Customers, active opportunities, conflicting owners and incomplete company evidence do not become new outbound tasks.
- New company outreach requires clear company-wide history. A suitable phone's format is labelled separately from an explicitly verified CRM phone status.
- Follow-ups require evidence of previous contact with the selected person under the same SDR; wrong-number replacement is a research action.
- The 75/25 limits include existing work. The writer checks company identity and workload again immediately before creating a task.

## Career pages and ATS research

The Career pages & ATS tab works on saved company inventory. Import additional company domains through the existing Lead Inventory preview-and-save flow.

- List reads and page navigation do not start paid research.
- Select up to 15 companies for a run. The interface sends sequential batches of at most three; stopping finishes and saves the current batch.
- The server reserves work in the existing persistent operation ledger before research. Daily research limits and concurrent-request protection use the existing inventory store.
- Fresh evidence is reused. Current policy is 30 days for qualifying verified evidence and a 24-hour retry pause for unknown results.
- The crawler verifies public official-site and supported recruiting links. DNS/address checks, pinned connection lookup, redirect checks and response limits prevent arbitrary internal-network fetches.
- CommandCode may rank links actually observed on the company's website. Model-generated URLs, ATS names and unsupported assertions are not accepted as evidence.
- A verified career page is retained even if its ATS remains unknown. Generic provider/footer links do not prove a company's ATS.
- `detected`, `no_ats_observed` and `unknown` remain separate evidence states. Unknown is not evidence of no ATS.
- Results are merged atomically into the existing account's `evidence.inventoryAts` and `evidence.atsDiscovery`. Other inventory evidence and concurrent enrichment are preserved.
- Website research can continue when CommandCode is unavailable. A rejected credential stops further model attempts in the run and is shown explicitly.

Research usage counts are application operations/requests. They are not a dollar estimate or the balance of the CommandCode account. Missing usage storage is shown as unavailable.

## CommandCode credential and diagnosis

Primary GitHub Actions secret:

```text
COMMANDCODE_API
```

`COMMANDCODE_API_KEY` is a fallback only. If the primary secret is present but invalid, adding the fallback does not override it. Replace the primary value with the **raw token**, without a `Bearer ` prefix, at:

https://github.com/amohamed-alt/SDR-Project/settings/secrets/actions

The canonical deployment propagates GitHub secrets into the runtime container. Updating a GitHub secret alone does not update an already running process. Retain the existing `.github/workflows/deploy-hostinger.yml` and `docker-compose.yml` deployment route.

The **Check connection** action makes one small synthetic completion and records a sanitized result. Configuration alone is not healthy connectivity. Authentication, access, billing, throttling, model availability and network failures are differentiated without revealing credentials or raw provider responses. Rotating the credential invalidates the old credential's diagnostic circuit state.

The last verified pre-change deployment attempt, on **2026-11-22 at 11:08:45 UTC**, returned **HTTP 401**, `Invalid 'Authorization' header or token.`:

https://github.com/amohamed-alt/SDR-Project/actions/runs/45015632197/job/137187234737

That is evidence of rejected authentication at that time, not proof of exhausted credit or the current key's status. The existing deploy smoke was non-blocking; its green job therefore did not prove provider health. Keep the PR provider-contract check and verify a real successful completion after a credential update.

## Release and recovery

Run lint, type checking, unit tests, the production build and relevant browser tests. The browser fixtures are synthetic and do not create CRM records or consume provider credits.

After the canonical deployment, read `/api/health` and verify its exact `buildRef`. Then use the authenticated connection check and a small reviewed company sample. Only observed saved evidence and verified task readbacks count as production completion.

The local implementation does not itself mean that 150 new companies, 50 follow-ups or any additional contact records have been created. Those totals must be established from the live operation results.
