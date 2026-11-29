"""Persistent Saudi coverage and at-most-once external-operation reservations."""
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
from typing import Any, Literal
from fastapi import HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from psycopg.types.json import Jsonb
from app import app, usage_db


def initialize_engine(connection):
    connection.execute("""CREATE TABLE IF NOT EXISTS inventory_coverage (
        domain TEXT PRIMARY KEY REFERENCES acquisition_accounts(domain),
        snapshot JSONB NOT NULL, observations JSONB NOT NULL,
        checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW())""")
    connection.execute("""CREATE TABLE IF NOT EXISTS inventory_operations (
        operation_key TEXT PRIMARY KEY, kind TEXT NOT NULL,
        state TEXT NOT NULL DEFAULT 'reserved', result JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())""")


class CoverageWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")
    domain: str = Field(min_length=3, max_length=255)
    snapshot: dict[str, Any]
    observations: list[dict[str, Any]] = Field(max_length=10000)


class Reservation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: str = Field(min_length=3, max_length=500)
    kind: Literal["enrichment", "person_identity", "company_enrichment", "pipeline", "push", "ats_research"]
    dailyLimit: int = Field(default=10, ge=1, le=100)


class OperationResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: str = Field(min_length=3, max_length=500)
    state: Literal["completed", "review"]
    result: dict[str, Any] = Field(default_factory=dict)


@app.post("/v2/inventory/reserve")
def reserve_operation(body: Reservation):
    with usage_db() as connection:
        initialize_engine(connection)
        # A transaction plus a shared advisory lock makes the daily ceiling atomic.
        with connection.transaction():
            connection.execute("SELECT pg_advisory_xact_lock(704200250)")
            day = datetime.now(timezone.utc).astimezone(ZoneInfo('Asia/Riyadh')).date().isoformat()
            existing = connection.execute("SELECT state, result, (created_at AT TIME ZONE 'Asia/Riyadh')::date=%s::date AS same_day FROM inventory_operations WHERE operation_key=%s", (day, body.key)).fetchone()
            if existing:
                if body.kind == "pipeline" and existing["state"] == "retry_ready" and existing["same_day"]:
                    connection.execute("UPDATE inventory_operations SET state='reserved' WHERE operation_key=%s", (body.key,))
                    return {"reserved": True, "state": "reserved", "recovered": True}
                return {"reserved": False, "state": existing["state"], "result": existing["result"]}
            used = connection.execute("SELECT COUNT(*) AS n FROM inventory_operations WHERE kind=%s AND (created_at AT TIME ZONE 'Asia/Riyadh')::date=%s::date", (body.kind, day)).fetchone()["n"]
            if used >= body.dailyLimit:
                return {"reserved": False, "state": "budget_exhausted", "used": used}
            connection.execute("INSERT INTO inventory_operations(operation_key, kind) VALUES (%s,%s)", (body.key, body.kind))
            return {"reserved": True, "state": "reserved", "used": used + 1}


@app.post("/v2/inventory/operation-result")
def operation_result(body: OperationResult):
    with usage_db() as connection:
        initialize_engine(connection)
        row = connection.execute("UPDATE inventory_operations SET state=%s, result=(result-'error') || %s WHERE operation_key=%s RETURNING operation_key", (body.state, Jsonb(body.result), body.key)).fetchone()
        if not row:
            raise HTTPException(409, "Operation was not reserved")
    return {"saved": True}


class AtsResearchEvidence(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["detected", "no_ats_observed", "unknown"]
    vendor: str = Field(max_length=200)
    careerUrl: str = Field(max_length=2000)
    evidenceUrl: str = Field(max_length=2000)
    reason: str = Field(max_length=2500)
    checkedAt: str = Field(max_length=40)


class AtsResearchAttempt(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: Literal[1]
    lastCheckedAt: str = Field(max_length=40)
    state: Literal["verified", "unknown"]
    description: str = Field(max_length=2500)
    checkedUrls: list[str] = Field(max_length=4)
    fetchedPages: int = Field(ge=0, le=4)
    aiUsed: bool
    aiCached: bool
    model: str = Field(max_length=200)
    observation: AtsResearchEvidence


class AtsResearchWrite(BaseModel):
    model_config = ConfigDict(extra="forbid")
    domain: str = Field(min_length=3, max_length=255)
    operationKey: str = Field(min_length=3, max_length=500)
    ats: AtsResearchEvidence
    research: AtsResearchAttempt


@app.get("/v2/inventory/ats-research/budget")
def ats_research_budget():
    with usage_db() as connection:
        initialize_engine(connection)
        count = connection.execute("""SELECT COUNT(*) AS n FROM inventory_operations
            WHERE kind='ats_research'
            AND (created_at AT TIME ZONE 'Asia/Riyadh')::date=(NOW() AT TIME ZONE 'Asia/Riyadh')::date""").fetchone()
    return {"dailyLimit": 100, "used": int(count["n"])}


@app.patch("/v2/inventory/ats-research")
def save_ats_research(body: AtsResearchWrite):
    # Internal data API only: the authenticated Next route supplies crawled
    # evidence. Patch just these evidence keys under a row lock, preserving
    # concurrent people, owner, CRM, exclusion and other research changes.
    domain = body.domain.lower().strip()
    if not body.operationKey.endswith(":" + domain):
        raise HTTPException(409, "Research reservation does not match the account")
    with usage_db() as connection:
        initialize_engine(connection)
        with connection.transaction():
            operation = connection.execute("SELECT state FROM inventory_operations WHERE operation_key=%s AND kind='ats_research' FOR UPDATE", (body.operationKey,)).fetchone()
            if not operation or operation["state"] != "reserved":
                raise HTTPException(409, "An active research reservation is required")
            row = connection.execute("SELECT evidence, exclusion_status FROM acquisition_accounts WHERE domain=%s FOR UPDATE", (domain,)).fetchone()
            if not row:
                raise HTTPException(404, "Account no longer exists")
            if row["exclusion_status"] == "excluded":
                raise HTTPException(409, "Account was excluded during research")
            previous = (row["evidence"] or {}).get("inventoryAts", {})
            ats = body.ats.model_dump()
            if ats["status"] == "unknown" and previous.get("status") in ("detected", "no_ats_observed"):
                ats = previous
            evidence = {"inventoryAts": ats, "atsDiscovery": body.research.model_dump(), "atsVerified": body.ats.status != "unknown"}
            connection.execute("""UPDATE acquisition_accounts SET
                evidence=evidence || %s,
                career_page_url=CASE WHEN %s <> '' THEN %s ELSE career_page_url END,
                detected_ats=CASE WHEN %s='detected' THEN %s WHEN %s='no_ats_observed' THEN '' ELSE detected_ats END,
                updated_at=NOW()
                WHERE domain=%s""", (Jsonb(evidence), body.ats.careerUrl, body.ats.careerUrl,
                                      body.ats.status, body.ats.vendor, body.ats.status, domain))
            connection.execute("UPDATE inventory_operations SET state='completed', result=%s WHERE operation_key=%s",
                               (Jsonb({"domain": domain, "atsStatus": body.ats.status, "checkedAt": body.research.lastCheckedAt}), body.operationKey))
            verified = connection.execute("SELECT evidence->'inventoryAts' AS ats, evidence->'atsDiscovery' AS research FROM acquisition_accounts WHERE domain=%s", (domain,)).fetchone()
    return {"saved": True, "ats": verified["ats"], "research": verified["research"]}


class PreRevealRecovery(BaseModel):
    domain: str = Field(min_length=3, max_length=255)


@app.post("/v2/inventory/recover-pre-reveal")
def recover_pre_reveal(body: PreRevealRecovery):
    with usage_db() as connection:
        initialize_engine(connection)
        with connection.transaction():
            connection.execute("SELECT pg_advisory_xact_lock(704200250)")
            row = connection.execute("""UPDATE inventory_operations o SET state='retry_ready',
                result=result || '{"preRevealRecovered":true}'::jsonb
                WHERE operation_key=%s AND kind='pipeline' AND state='review'
                AND NOT (result ? 'preRevealRecovered')
                AND (created_at AT TIME ZONE 'Asia/Riyadh')::date=(NOW() AT TIME ZONE 'Asia/Riyadh')::date
                AND result->>'error' IN (
                    'No verified matching persona found; review the company/persona before retrying',
                    'Enriched company profile is outside the Saudi 200+ policy; no person reveal')
                AND EXISTS(SELECT 1 FROM inventory_operations c WHERE c.operation_key=%s AND c.state='completed')
                AND NOT EXISTS(SELECT 1 FROM inventory_operations p WHERE p.operation_key=%s)
                AND NOT EXISTS(SELECT 1 FROM inventory_operations e JOIN acquisition_people p
                    ON e.operation_key='enrichment:'||p.uid WHERE p.account_domain=%s)
                RETURNING operation_key""", (f"pipeline:{body.domain}", f"company_enrichment:{body.domain}", f"push:{body.domain}", body.domain)).fetchone()
    return {"recovered": bool(row)}


@app.put("/v2/inventory/coverage")
def write_coverage(body: CoverageWrite):
    with usage_db() as connection:
        initialize_engine(connection)
        connection.execute("""INSERT INTO inventory_coverage(domain,snapshot,observations)
            VALUES (%s,%s,%s) ON CONFLICT(domain) DO UPDATE SET
            snapshot=EXCLUDED.snapshot, observations=EXCLUDED.observations, checked_at=NOW()""",
            (body.domain, Jsonb(body.snapshot), Jsonb(body.observations)))
    return {"saved": True}


@app.get("/v2/inventory/coverage")
def read_coverage(response: Response):
    with usage_db() as connection:
        initialize_engine(connection)
        rows = connection.execute("""SELECT c.snapshot,c.observations FROM inventory_coverage c
            JOIN acquisition_accounts a ON a.domain=c.domain WHERE a.evidence->>'saudi200'='true'""").fetchall()
        operations = connection.execute("""SELECT kind,state,COUNT(*) AS count FROM inventory_operations
            WHERE created_at >= NOW()-INTERVAL '1 day' GROUP BY kind,state""").fetchall()
        reviews = connection.execute("""SELECT operation_key AS key, kind, state, result FROM inventory_operations
            WHERE state='review' ORDER BY created_at DESC LIMIT 30""").fetchall()
    response.headers["Cache-Control"] = "no-store"
    return {"reviews": reviews, "snapshots": [r["snapshot"] for r in rows], "observations": [o for r in rows for o in r["observations"]], "operations": operations}


@app.get("/v2/inventory/sync-queue")
def sync_queue(limit: int = Query(default=20, ge=1, le=50)):
    with usage_db() as connection:
        initialize_engine(connection)
        rows = connection.execute("""SELECT a.domain FROM acquisition_accounts a
            LEFT JOIN inventory_coverage c ON c.domain=a.domain
            WHERE a.evidence->>'saudi200'='true' AND a.hubspot_company_id<>''
            ORDER BY c.checked_at ASC NULLS FIRST,a.domain LIMIT %s""", (limit,)).fetchall()
    return {"domains": [r["domain"] for r in rows]}


@app.get("/v2/inventory/work-queue")
def work_queue(limit: int = Query(default=100, ge=1, le=500)):
    with usage_db() as connection:
        initialize_engine(connection)
        rows = connection.execute("""SELECT a.domain FROM acquisition_accounts a
            WHERE a.evidence->>'saudi200'='true' AND a.exclusion_status IN ('eligible','review')
            AND a.hubspot_company_id='' AND a.status<>'pushed' AND RIGHT(a.domain,8)<>'.invalid'
            AND NOT EXISTS(SELECT 1 FROM inventory_operations o WHERE o.operation_key='pipeline:ats-v2:'||a.domain AND o.state<>'retry_ready')
            AND NOT EXISTS(SELECT 1 FROM inventory_operations o WHERE o.operation_key='push:'||a.domain)
            AND NOT EXISTS(SELECT 1 FROM inventory_operations o WHERE o.operation_key='pipeline:'||a.domain AND o.state='reserved')
            AND NOT EXISTS(SELECT 1 FROM inventory_operations o JOIN acquisition_people p
                ON o.operation_key='enrichment:'||p.uid WHERE p.account_domain=a.domain AND o.state<>'completed')
            ORDER BY CASE WHEN a.evidence->'recentActivity'->>'kind'='linkedin_recent_post' THEN 0 ELSE 1 END,
            CASE WHEN a.employee_count>=250 THEN 0 WHEN a.employee_count>=200 THEN 1 ELSE 2 END,
            a.gtm_score DESC,a.domain LIMIT %s""", (limit,)).fetchall()
    return {"domains": [r["domain"] for r in rows]}


@app.post("/v2/inventory/recover-verified-ats")
def recover_verified_ats(body: PreRevealRecovery):
    with usage_db() as connection:
        initialize_engine(connection)
        with connection.transaction():
            connection.execute("SELECT pg_advisory_xact_lock(704200250)")
            row = connection.execute("""UPDATE inventory_operations o SET state='retry_ready',
                result=result || '{"atsResearchRecovered":true}'::jsonb
                WHERE operation_key=%s AND kind='pipeline' AND state='review'
                AND NOT (result ? 'atsResearchRecovered')
                AND result->>'error'='ATS result is unknown; research required before routing or person spend'
                AND (created_at AT TIME ZONE 'Asia/Riyadh')::date=(NOW() AT TIME ZONE 'Asia/Riyadh')::date
                AND EXISTS(SELECT 1 FROM acquisition_accounts a WHERE a.domain=%s
                    AND a.hubspot_company_id='' AND a.evidence->>'atsVerified'='true'
                    AND a.evidence->'inventoryAts'->>'status' IN ('detected','no_ats_observed'))
                AND NOT EXISTS(SELECT 1 FROM inventory_operations p WHERE p.operation_key=%s)
                AND NOT EXISTS(SELECT 1 FROM inventory_operations e JOIN acquisition_people p
                    ON e.operation_key='enrichment:'||p.uid WHERE p.account_domain=%s AND e.state<>'completed')
                RETURNING operation_key""", (f"pipeline:ats-v2:{body.domain}",body.domain,f"push:{body.domain}",body.domain)).fetchone()
    return {"recovered": bool(row)}
