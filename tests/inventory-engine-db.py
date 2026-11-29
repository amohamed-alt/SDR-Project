"""Run against an isolated PostgreSQL DB; never against production."""
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from psycopg.types.json import Jsonb

if os.getenv("INVENTORY_TEST_DATABASE") != "true":
    raise RuntimeError("Set INVENTORY_TEST_DATABASE=true for an isolated database")
sys.path.insert(0, "/app" if Path("/app/inventory_engine.py").exists() else str(Path(__file__).resolve().parents[1] / "services/dashboard-cache"))
from app import usage_db
import inventory_engine as engine

with usage_db() as connection:
    engine.initialize_engine(connection)

def reserve(index):
    return engine.reserve_operation(engine.Reservation(key=f"enrichment:test-{index}", kind="enrichment", dailyLimit=10))

with ThreadPoolExecutor(max_workers=20) as pool:
    results = list(pool.map(reserve, range(25)))
assert sum(result["reserved"] for result in results) == 10, results
with usage_db() as connection:
    key = connection.execute("SELECT operation_key FROM inventory_operations ORDER BY operation_key LIMIT 1").fetchone()["operation_key"]
engine.operation_result(engine.OperationResult(key=key, state="completed", result={"verified": True}))
again = engine.reserve_operation(engine.Reservation(key=key, kind="enrichment", dailyLimit=10))
assert not again["reserved"] and again["state"] == "completed" and again["result"]["verified"]
with ThreadPoolExecutor(max_workers=10) as pool:
    duplicates = list(pool.map(lambda _: engine.reserve_operation(engine.Reservation(key="pipeline:same.example", kind="pipeline", dailyLimit=10)), range(10)))
assert sum(result["reserved"] for result in duplicates) == 1
print("PASS: concurrent daily budget, durable result reuse and one company reservation")

# Recovery is allowed only once for a proven pre-reveal failure. A pending
# person charge or CRM push blocks recovery even when the saved error matches.
safe_error = "No verified matching persona found; review the company/persona before retrying"
for domain in ["recover.example", "charged.example", "pushed.example"]:
    with usage_db() as connection:
        connection.execute("INSERT INTO acquisition_accounts(domain,name) VALUES (%s,%s)", (domain, domain))
        connection.execute("INSERT INTO acquisition_people(uid,account_domain) VALUES (%s,%s)", (domain, domain))
    engine.reserve_operation(engine.Reservation(key=f"pipeline:{domain}", kind="pipeline"))
    engine.operation_result(engine.OperationResult(key=f"pipeline:{domain}", state="review", result={"error": safe_error}))
    engine.reserve_operation(engine.Reservation(key=f"company_enrichment:{domain}", kind="company_enrichment"))
    engine.operation_result(engine.OperationResult(key=f"company_enrichment:{domain}", state="completed"))
with usage_db() as connection:
    connection.execute("INSERT INTO inventory_operations(operation_key,kind) VALUES ('enrichment:charged.example','enrichment'),('push:pushed.example','push')")
assert not engine.recover_pre_reveal(engine.PreRevealRecovery(domain="charged.example"))["recovered"]
assert not engine.recover_pre_reveal(engine.PreRevealRecovery(domain="pushed.example"))["recovered"]
assert engine.recover_pre_reveal(engine.PreRevealRecovery(domain="recover.example"))["recovered"]
assert not engine.recover_pre_reveal(engine.PreRevealRecovery(domain="recover.example"))["recovered"]
with ThreadPoolExecutor(max_workers=10) as pool:
    retried = list(pool.map(lambda _: engine.reserve_operation(engine.Reservation(key="pipeline:recover.example",kind="pipeline")), range(10)))
assert sum(row["reserved"] for row in retried) == 1
engine.operation_result(engine.OperationResult(key="pipeline:recover.example",state="review",result={"error":safe_error}))
assert not engine.recover_pre_reveal(engine.PreRevealRecovery(domain="recover.example"))["recovered"]
print("PASS: one pre-reveal recovery, concurrent recovery reservation, charge/write protection")

# A new ATS-policy pass can revisit completed old-policy reviews, but never a
# pending charge/write. Domain resolution review is eligible for research only.
domains = ["ats-review.example", "ats-pending.example", "ats-push.example", "ats-charge.example"]
with usage_db() as connection:
    for domain in domains:
        connection.execute("INSERT INTO acquisition_accounts(domain,name,exclusion_status,evidence) VALUES (%s,%s,'review','{\"saudi200\":true}')", (domain,domain))
    connection.execute("INSERT INTO inventory_operations(operation_key,kind,state) VALUES ('pipeline:ats-review.example','pipeline','review'),('pipeline:ats-pending.example','pipeline','reserved'),('push:ats-push.example','push','completed'),('enrichment:ats-charge','enrichment','reserved')")
    connection.execute("INSERT INTO acquisition_people(uid,account_domain) VALUES ('ats-charge','ats-charge.example')")
queue = engine.work_queue(limit=100)["domains"]
assert "ats-review.example" in queue, queue
for domain in domains[1:]: assert domain not in queue, queue
engine.reserve_operation(engine.Reservation(key="pipeline:ats-v2:ats-review.example",kind="pipeline",dailyLimit=100))
assert "ats-review.example" not in engine.work_queue(limit=100)["domains"]
print("PASS: ATS policy requalification respects uncertain charges, CRM reservations and one company pass")

# Only a known ATS-before-spend failure can be recovered from trusted new evidence.
ats_error = "ATS result is unknown; research required before routing or person spend"
for domain in ["ats-recover.example", "ats-unsafe.example"]:
    with usage_db() as connection:
        connection.execute("INSERT INTO acquisition_accounts(domain,name,evidence) VALUES (%s,%s,'{\"saudi200\":true,\"atsVerified\":true,\"inventoryAts\":{\"status\":\"detected\"}}')", (domain,domain))
    engine.reserve_operation(engine.Reservation(key=f"pipeline:ats-v2:{domain}",kind="pipeline",dailyLimit=100))
    engine.operation_result(engine.OperationResult(key=f"pipeline:ats-v2:{domain}",state="review",result={"error":ats_error}))
with usage_db() as connection:
    connection.execute("INSERT INTO inventory_operations(operation_key,kind) VALUES ('push:ats-unsafe.example','push')")
assert not engine.recover_verified_ats(engine.PreRevealRecovery(domain="ats-unsafe.example"))["recovered"]
assert engine.recover_verified_ats(engine.PreRevealRecovery(domain="ats-recover.example"))["recovered"]
assert "ats-recover.example" in engine.work_queue(limit=100)["domains"]
assert not engine.recover_verified_ats(engine.PreRevealRecovery(domain="ats-recover.example"))["recovered"]
assert engine.reserve_operation(engine.Reservation(key="pipeline:ats-v2:ats-recover.example",kind="pipeline",dailyLimit=100))["reserved"]
engine.operation_result(engine.OperationResult(key="pipeline:ats-v2:ats-recover.example",state="review",result={"error":ats_error}))
assert not engine.recover_verified_ats(engine.PreRevealRecovery(domain="ats-recover.example"))["recovered"]
print("PASS: ATS evidence recovery only once, no pending CRM write, same company slot")

# Execute the ATS evidence PATCH against PostgreSQL itself: evidence must merge,
# legacy vendor state must agree, and unrelated CRM/ownership state must survive.
research_domain = "ats-research-save.example"
research_key = f"ats-research-v1:2026-11-29:{research_domain}"
prior_evidence = {
    "inventoryAts": {"status": "detected", "vendor": "Workday", "checkedAt": "2026-09-01T00:00:00Z"},
    "businessLine": "Talentera",
    "unrelatedEvidence": {"verifiedPerson": "person-fixture", "source": "preserve"},
}
with usage_db() as connection:
    connection.execute("""INSERT INTO acquisition_accounts
        (domain,name,detected_ats,career_page_url,assigned_owner_id,hubspot_company_id,status,evidence)
        VALUES (%s,'ATS research fixture','Workday','https://old.example/careers',
                'owner-fixture','company-fixture','qualified',%s)""", (research_domain, Jsonb(prior_evidence)))
assert engine.reserve_operation(engine.Reservation(key=research_key, kind="ats_research", dailyLimit=100))["reserved"]
ats_evidence = {
    "status": "no_ats_observed", "vendor": "",
    "careerUrl": f"https://{research_domain}/careers",
    "evidenceUrl": f"https://{research_domain}/careers",
    "reason": "Fetched official career page accepts a direct CV application.",
    "checkedAt": "2026-11-29T10:00:00Z",
}
research_attempt = {
    "version": 1, "lastCheckedAt": ats_evidence["checkedAt"], "state": "verified",
    "description": ats_evidence["reason"], "checkedUrls": [ats_evidence["careerUrl"]],
    "fetchedPages": 1, "aiUsed": False, "aiCached": False, "model": "",
    "observation": ats_evidence,
}
saved_research = engine.save_ats_research(engine.AtsResearchWrite(
    domain=research_domain, operationKey=research_key, ats=ats_evidence, research=research_attempt))
assert saved_research == {"saved": True, "ats": ats_evidence, "research": research_attempt}, saved_research
with usage_db() as connection:
    account = connection.execute("""SELECT evidence, detected_ats, career_page_url,
        assigned_owner_id, hubspot_company_id, status FROM acquisition_accounts WHERE domain=%s""",
        (research_domain,)).fetchone()
    operation = connection.execute("SELECT state, result FROM inventory_operations WHERE operation_key=%s", (research_key,)).fetchone()
assert account["evidence"] == {**prior_evidence, "inventoryAts": ats_evidence, "atsDiscovery": research_attempt, "atsVerified": True}, account
assert account["detected_ats"] == "" and account["career_page_url"] == ats_evidence["careerUrl"], account
assert (account["assigned_owner_id"], account["hubspot_company_id"], account["status"]) == ("owner-fixture", "company-fixture", "qualified"), account
assert operation["state"] == "completed" and operation["result"] == {
    "domain": research_domain, "atsStatus": "no_ats_observed", "checkedAt": research_attempt["lastCheckedAt"],
}, operation
print("PASS: atomic ATS save/readback, unrelated evidence and CRM state preserved, stale vendor cleared")
