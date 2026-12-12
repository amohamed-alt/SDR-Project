"""Transaction-boundary tests; no external database or provider is contacted."""
import importlib.util
from contextlib import contextmanager
from pathlib import Path
import sys
import types
import unittest

from fastapi import FastAPI, HTTPException


class Jsonb:
    def __init__(self, value):
        self.obj = value


class Cursor:
    def __init__(self, value=None):
        self.value = value

    def fetchone(self):
        return self.value


class Connection:
    def __init__(self, prior=None, excluded=False, reserved=True):
        self.prior = prior or {}
        self.excluded = excluded
        self.reserved = reserved
        self.evidence_patch = None
        self.operation_result = None
        self.account_write = None
        self.locked = False

    @contextmanager
    def transaction(self):
        self.locked = True
        yield
        self.locked = False

    def execute(self, sql, params=()):
        if sql.startswith("CREATE TABLE"):
            return Cursor()
        if sql.startswith("SELECT state"):
            assert self.locked and "FOR UPDATE" in sql
            return Cursor({"state": "reserved"} if self.reserved else None)
        if sql.startswith("SELECT evidence,"):
            assert self.locked and "FOR UPDATE" in sql
            return Cursor({"evidence": self.prior, "exclusion_status": "excluded" if self.excluded else "eligible"})
        if sql.startswith("UPDATE acquisition_accounts"):
            assert self.locked
            # The DB command must merge evidence, not send a replacement account
            # or an owner/CRM/status mutation with a stale fetched snapshot.
            assert "evidence=evidence ||" in sql
            for protected in ("assigned_owner_id=", "status=", "hubspot_company_id=", "employee_count="):
                assert protected not in sql
            self.evidence_patch = params[0].obj
            self.account_write = (sql, params)
            return Cursor()
        if sql.startswith("UPDATE inventory_operations"):
            self.operation_result = params[0].obj
            return Cursor()
        if sql.startswith("SELECT evidence->"):
            return Cursor({"ats": self.evidence_patch["inventoryAts"], "research": self.evidence_patch["atsDiscovery"]})
        raise AssertionError("Unexpected database operation")


class AtsResearchStorageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.replaced = {name: sys.modules.get(name) for name in ("app", "psycopg", "psycopg.types", "psycopg.types.json")}
        fake_app = types.ModuleType("app")
        fake_app.app = FastAPI()
        fake_app.usage_db = lambda: None
        json_module = types.ModuleType("psycopg.types.json")
        json_module.Jsonb = Jsonb
        sys.modules.update({"app": fake_app, "psycopg": types.ModuleType("psycopg"), "psycopg.types": types.ModuleType("psycopg.types"), "psycopg.types.json": json_module})
        spec = importlib.util.spec_from_file_location("ats_inventory_fixture", Path(__file__).with_name("inventory_engine.py"))
        cls.module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.module)

    @classmethod
    def tearDownClass(cls):
        for name, original in cls.replaced.items():
            if original is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = original

    def fixture(self, connection):
        @contextmanager
        def db():
            yield connection
        self.module.usage_db = db
        ats = {"status": "unknown", "vendor": "", "careerUrl": "https://company.example/careers", "evidenceUrl": "https://company.example/careers", "reason": "Application system remains unknown", "checkedAt": "2026-11-29T10:00:00Z"}
        return self.module.AtsResearchWrite(domain="company.example", operationKey="ats-research-v1:2026-11-29:company.example", ats=ats,
            research={"version": 1, "lastCheckedAt": ats["checkedAt"], "state": "unknown", "description": ats["reason"], "checkedUrls": [ats["careerUrl"]], "fetchedPages": 1, "aiUsed": False, "aiCached": False, "model": "", "observation": ats})

    def test_retains_historical_ats_and_separate_latest_unknown_observation(self):
        prior = {"status": "detected", "vendor": "Workday", "checkedAt": "2026-09-01T00:00:00Z"}
        connection = Connection({"inventoryAts": prior, "businessLine": "Evalufy", "unrelatedEvidence": {"source": "preserve"}})
        result = self.module.save_ats_research(self.fixture(connection))
        self.assertTrue(result["saved"])
        self.assertEqual(result["ats"], prior)
        self.assertEqual(result["research"]["observation"]["status"], "unknown")
        self.assertNotIn("businessLine", connection.evidence_patch)
        self.assertNotIn("unrelatedEvidence", connection.evidence_patch)
        self.assertFalse(connection.evidence_patch["atsVerified"])
        self.assertEqual(connection.operation_result["atsStatus"], "unknown")

    def test_excluded_account_cannot_be_written_after_research(self):
        connection = Connection(excluded=True)
        with self.assertRaises(HTTPException) as error:
            self.module.save_ats_research(self.fixture(connection))
        self.assertEqual(error.exception.status_code, 409)
        self.assertIsNone(connection.evidence_patch)

    def test_direct_application_clears_legacy_vendor_in_the_same_atomic_write(self):
        connection = Connection({"inventoryAts": {"status": "detected", "vendor": "Workday"}})
        body = self.fixture(connection)
        body.ats.status = "no_ats_observed"
        body.research.state = "verified"
        body.research.observation.status = "no_ats_observed"
        result = self.module.save_ats_research(body)
        self.assertEqual(result["ats"]["status"], "no_ats_observed")
        self.assertEqual(result["ats"]["vendor"], "")
        self.assertTrue(connection.evidence_patch["atsVerified"])
        sql, params = connection.account_write
        self.assertIn("WHEN %s='no_ats_observed' THEN ''", sql)
        self.assertEqual(params[5], "no_ats_observed")

    def test_unreserved_or_mismatched_operation_cannot_save_evidence(self):
        connection = Connection(reserved=False)
        with self.assertRaises(HTTPException):
            self.module.save_ats_research(self.fixture(connection))
        self.assertIsNone(connection.evidence_patch)
        body = self.fixture(Connection())
        body.operationKey = "ats-research-v1:2026-11-29:other.example"
        with self.assertRaises(HTTPException):
            self.module.save_ats_research(body)


if __name__ == "__main__":
    unittest.main()
