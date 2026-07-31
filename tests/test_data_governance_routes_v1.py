from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import backend.crm.data_governance_service_v1 as governance
import backend.routes as routes
from backend.app import app
from backend.database import Base, get_db
from backend.models import SupplierOrder
from backend.orchestrator.project_orchestrator_v1 import apply_project_state_patch_v1
from backend.schemas import ClientCreate
from backend.services import create_client


@pytest.fixture()
def client_and_session_factory(monkeypatch, tmp_path):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False)
    Base.metadata.create_all(engine)

    monkeypatch.setattr(governance, "DEBUG_PURGE_DIR", tmp_path / "debug" / "data_purge")
    monkeypatch.setattr(governance, "DEBUG_QUOTE_DIR", tmp_path / "debug" / "quote_persistence")
    monkeypatch.setattr(governance, "TRASH_STORE_FILE", tmp_path / "debug" / "data_purge" / "trash_store.json")

    def _override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_get_db
    with TestClient(app) as test_client:
        yield test_client, TestingSessionLocal
    app.dependency_overrides.clear()


def _seed_project_with_quote(
    session_factory,
    *,
    quote_id: str = "DEV-ROUTE-001",
    quote_version: int = 1,
    quote_status: str = "validated",
    with_dp_state: bool = False,
):
    with session_factory() as db:
        client = create_client(
            db,
            ClientCreate(
                type_client="PARTICULIER",
                nom="Route",
                prenom="Tester",
                email_principal="route.tester@example.com",
                telephone_principal="+33612345678",
            ),
        )
        project_id = client.etudes[0].projet.id

        changes = {
            "crm": {"clientId": client.id},
            "quotation": {
                "quoteId": quote_id,
                "quoteNumber": quote_id,
                "quoteVersion": quote_version,
                "status": quote_status,
                "savedQuotes": [
                    {
                        "quoteId": quote_id,
                        "quoteNumber": quote_id,
                        "quoteVersion": quote_version,
                        "status": quote_status,
                        "totals": {"totalHt": 1000, "totalVat": 100, "totalTtc": 1100},
                        "summary": {"panelCount": 6, "powerKwc": 3.0},
                        "items": [],
                        "updatedAt": datetime.now(timezone.utc).isoformat(),
                    }
                ],
            },
        }
        if with_dp_state:
            changes["dpMairieV1"] = {"status": "BROUILLON", "label": "DP test"}

        apply_project_state_patch_v1(
            db,
            project_id=project_id,
            source_module="quotation",
            event_type="quotation.validated",
            actor="pytest-user",
            changes=changes,
            payload={"quoteId": quote_id, "quoteVersion": quote_version, "validated": True},
        )
        return {
            "client_id": client.id,
            "project_id": project_id,
            "quote_id": quote_id,
            "quote_version": quote_version,
        }


def _headers_read():
    return {"x-sctd-permissions": "crm.clients.read"}


def _headers_update():
    return {"x-sctd-permissions": "crm.clients.update"}


def test_diagnostic_inventory_and_backup_routes(client_and_session_factory, monkeypatch) -> None:
    client, session_factory = client_and_session_factory
    seeded = _seed_project_with_quote(session_factory, quote_status="validated")

    diagnostic = client.post(
        "/api/crm/maintenance/quote-persistence/diagnostic",
        headers=_headers_read(),
        json={"projectId": seeded["project_id"]},
    )
    assert diagnostic.status_code == 200
    diagnostic_body = diagnostic.json()
    assert diagnostic_body["projectId"] == seeded["project_id"]
    assert diagnostic_body["quoteId"] == seeded["quote_id"]
    assert diagnostic_body["statusNormalized"] == "validated"
    assert diagnostic_body["presentInPersistentSource"] is True
    assert diagnostic_body["presentInSavedQuotesQuery"] is True
    assert diagnostic_body["presentInDpQuery"] is True
    assert diagnostic_body["artifactsCreated"] is True

    inventory = client.get(
        "/api/crm/maintenance/data-purge/inventory",
        headers=_headers_read(),
    )
    assert inventory.status_code == 200
    inventory_body = inventory.json()
    assert "tables" in inventory_body
    assert "supplierProtection" in inventory_body

    monkeypatch.setattr(
        routes,
        "create_backup_snapshot_v1",
        lambda actor: {
            "createdAt": datetime.now(timezone.utc).isoformat(),
            "createdBy": actor,
            "databasePath": "sqlite:///fake.db",
            "backupPath": "database/backups/fake.db",
            "sizeBytes": 123,
            "sha256": "abc",
        },
    )
    backup = client.post(
        "/api/crm/maintenance/data-purge/backup",
        headers=_headers_update(),
        json={"actor": "pytest-backup"},
    )
    assert backup.status_code == 200
    assert backup.json()["createdBy"] == "pytest-backup"


def test_dry_run_and_execute_blocked_by_supplier_protection(client_and_session_factory) -> None:
    client, session_factory = client_and_session_factory
    seeded = _seed_project_with_quote(session_factory, quote_status="validated")

    with session_factory() as db:
        db.add(
            SupplierOrder(
                supplier="wattuneed",
                supplier_order_reference="WTN-ROUTE-001",
                client_id=seeded["client_id"],
                project_id=seeded["project_id"],
                currency="EUR",
                raw_fingerprint="WTN-ROUTE-001",
                imported_at=datetime.now(timezone.utc),
                last_synced_at=datetime.now(timezone.utc),
                match_status="UNMATCHED",
            )
        )
        db.commit()

    dry_run = client.post(
        "/api/crm/maintenance/data-purge/dry-run",
        headers=_headers_update(),
        json={
            "actor": "pytest-user",
            "operations": ["quotes", "dp", "project", "client"],
            "projectIds": [seeded["project_id"]],
            "clientIds": [seeded["client_id"]],
        },
    )
    assert dry_run.status_code == 200
    dry_run_body = dry_run.json()
    assert dry_run_body["canExecute"] is False
    assert any(item.get("code") == "SUPPLIER_DATA_PROTECTED" for item in dry_run_body["blockers"])

    execute = client.post(
        "/api/crm/maintenance/data-purge/execute",
        headers=_headers_update(),
        json={
            "actor": "pytest-user",
            "operations": ["quotes", "dp", "project", "client"],
            "projectIds": [seeded["project_id"]],
            "clientIds": [seeded["client_id"]],
            "confirmationPhrase": "CONFIRMER_PURGE",
        },
    )
    assert execute.status_code == 200
    execute_body = execute.json()
    assert execute_body["executed"] is False
    assert execute_body["reason"] == "SUPPLIER_DATA_PROTECTED"


def test_execute_route_rejects_invalid_confirmation(client_and_session_factory) -> None:
    client, session_factory = client_and_session_factory
    seeded = _seed_project_with_quote(session_factory, quote_status="validated")

    execute = client.post(
        "/api/crm/maintenance/data-purge/execute",
        headers=_headers_update(),
        json={
            "actor": "pytest-user",
            "operations": ["quotes"],
            "projectIds": [seeded["project_id"]],
            "clientIds": [seeded["client_id"]],
            "confirmationPhrase": "WRONG",
        },
    )
    assert execute.status_code == 400
    assert "CONFIRMER_PURGE" in execute.json().get("detail", "")


def test_business_delete_and_restore_routes(client_and_session_factory) -> None:
    client, session_factory = client_and_session_factory
    seeded = _seed_project_with_quote(session_factory, quote_status="validated", with_dp_state=True)

    delete_quote = client.post(
        "/api/crm/maintenance/business-delete/quote",
        headers=_headers_update(),
        json={
            "projectId": seeded["project_id"],
            "quoteId": seeded["quote_id"],
            "quoteVersion": seeded["quote_version"],
            "actor": "pytest-user",
            "dryRun": False,
        },
    )
    assert delete_quote.status_code == 200
    assert delete_quote.json()["removedCount"] == 1

    restore_quote = client.post(
        "/api/crm/maintenance/business-delete/quote/restore",
        headers=_headers_update(),
        json={
            "projectId": seeded["project_id"],
            "quoteId": seeded["quote_id"],
            "quoteVersion": seeded["quote_version"],
            "actor": "pytest-user",
        },
    )
    assert restore_quote.status_code == 200
    assert restore_quote.json()["restored"] is True

    delete_dp = client.post(
        "/api/crm/maintenance/business-delete/dp",
        headers=_headers_update(),
        json={
            "projectId": seeded["project_id"],
            "actor": "pytest-user",
            "dryRun": False,
        },
    )
    assert delete_dp.status_code == 200
    assert delete_dp.json()["deleted"] is True

    delete_project = client.post(
        "/api/crm/maintenance/business-delete/project",
        headers=_headers_update(),
        json={
            "projectId": seeded["project_id"],
            "actor": "pytest-user",
            "dryRun": False,
        },
    )
    assert delete_project.status_code == 200
    assert delete_project.json()["deleted"] is True

    restore_project = client.post(
        "/api/crm/maintenance/business-delete/project/restore",
        headers=_headers_update(),
        json={
            "projectId": seeded["project_id"],
            "actor": "pytest-user",
        },
    )
    assert restore_project.status_code == 200
    assert restore_project.json()["restored"] is True

    delete_client = client.post(
        "/api/crm/maintenance/business-delete/client",
        headers=_headers_update(),
        json={
            "clientId": seeded["client_id"],
            "actor": "pytest-user",
            "dryRun": False,
        },
    )
    assert delete_client.status_code == 200
    assert delete_client.json()["deleted"] is True

    restore_client = client.post(
        "/api/crm/maintenance/business-delete/client/restore",
        headers=_headers_update(),
        json={
            "clientId": seeded["client_id"],
            "actor": "pytest-user",
        },
    )
    assert restore_client.status_code == 200
    assert restore_client.json()["restored"] is True
