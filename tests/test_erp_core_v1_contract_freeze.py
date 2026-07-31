from __future__ import annotations

from pathlib import Path

import backend.orchestrator as orchestrator_api
from backend.orchestrator.project_orchestrator_v1 import DEFAULT_STATE_TEMPLATE
from backend.orchestrator.project_orchestrator_v1 import generate_technical_documentation_v1
from backend.database import SessionLocal


REQUIRED_CANONICAL_EVENTS = [
    "CLIENT_UPDATED",
    "QUOTE_SIGNED",
    "ORDER_IMPORTED",
    "ORDER_MATCHED",
    "MATERIAL_RECEIVED",
    "INSTALL_PLANNED",
    "INSTALL_DONE",
    "INVOICE_CREATED",
    "PAYMENT_RECEIVED",
    "SAV_CREATED",
]

REQUIRED_PROJECTSTATE_KEYS = {
    "crm",
    "study",
    "layout",
    "production",
    "quotation",
    "pdfV2",
    "wattuneed",
    "material",
    "planning",
    "installation",
    "billing",
    "payments",
    "sav",
    "documents",
    "assistantIa",
    "metadata",
}

REQUIRED_CORE_ROUTES = [
    "GET /api/internal/projects/{project_id}/state",
    "PATCH /api/internal/projects/{project_id}/state",
    "POST /api/internal/projects/{project_id}/workflow/sign-quote",
    "GET /api/internal/projects/{project_id}/timeline",
    "GET /api/internal/projects/{project_id}/tasks",
    "GET /api/internal/projects/{project_id}/notifications",
    "GET /api/internal/dashboard/direction",
]


def test_freeze_event_catalog_contains_required_canonical_events() -> None:
    content = Path("docs/ERP_CORE_V1_EVENTBUS.md").read_text(encoding="utf-8")
    for event_name in REQUIRED_CANONICAL_EVENTS:
        assert event_name in content


def test_freeze_projectstate_minimum_structure_unchanged() -> None:
    assert REQUIRED_PROJECTSTATE_KEYS.issubset(set(DEFAULT_STATE_TEMPLATE.keys()))


def test_freeze_core_routes_still_documented() -> None:
    with SessionLocal() as db:
        payload = generate_technical_documentation_v1(db)

    documented_routes = set(payload.get("api", []))
    for route in REQUIRED_CORE_ROUTES:
        assert route in documented_routes


def test_freeze_orchestrator_is_importable() -> None:
    assert hasattr(orchestrator_api, "get_project_state_v1")
    assert hasattr(orchestrator_api, "apply_project_state_patch_v1")
    assert hasattr(orchestrator_api, "sign_quote_workflow_v1")


def test_freeze_tag_and_documents_coherent() -> None:
    audit_doc = Path("docs/ERP_CORE_V1_FREEZE_AUDIT.md").read_text(encoding="utf-8")
    module_limits_doc = Path("docs/ERP_CORE_V1_MODULE_LIMITS.md")
    projectstate_doc = Path("docs/ERP_CORE_V1_PROJECTSTATE.md")
    eventbus_doc = Path("docs/ERP_CORE_V1_EVENTBUS.md")

    assert "erp-core-v1" in audit_doc
    assert module_limits_doc.exists()
    assert projectstate_doc.exists()
    assert eventbus_doc.exists()
