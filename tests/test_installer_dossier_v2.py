from datetime import datetime, timezone

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from backend.crm.clients_service_v1 import (
    build_installer_dossier_payload_v1,
    export_installer_dossier_v2,
    flush_installer_dossier_offline_sync_v2,
    generate_installer_dossier_v2,
    queue_installer_dossier_offline_sync_v2,
    update_installer_dossier_checklist_v2,
)
from backend.database import Base
from backend.models import CrmClientPlanning, CrmClientProfile, SupplierOrder, SupplierOrderItem
from backend.schemas import ClientCreate
from backend.services import create_client


def make_session() -> Session:
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    return Session(engine)


def seed_client_with_material(db: Session) -> str:
    client = create_client(
        db,
        ClientCreate(
            type_client="PARTICULIER",
            nom="Martin",
            prenom="Alice",
            email_principal="alice@example.com",
            telephone_principal="+33612345678",
        ),
    )

    profile = CrmClientProfile(
        client_id=client.id,
        workflow_status="Devis signé",
        supplier_order_status="commande validée",
        installation_date=datetime.now(timezone.utc),
        installer_name="Equipe A",
    )
    db.add(profile)

    planning = CrmClientPlanning(
        client_id=client.id,
        planned_date=datetime.now(timezone.utc),
        planned_time="08:30",
        estimated_duration_hours=6,
        team_name="Equipe A",
        vehicle_name="Camion 2",
        intervention_status="Planifiée",
    )
    db.add(planning)
    db.flush()

    order = SupplierOrder(
        supplier="wattuneed",
        supplier_order_id="WTN-POSEUR-001",
        supplier_order_reference="WTN-POSEUR-001",
        client_id=client.id,
        status="delivered",
        subtotal_excl_tax=3000,
        tax_amount=630,
        total_incl_tax=3630,
        raw_fingerprint="WTN-POSEUR-001",
    )
    db.add(order)
    db.flush()

    db.add(
        SupplierOrderItem(
            supplier_order_id=order.id,
            supplier_reference="PAN-500",
            product_name="Panneau Jinko 500 W",
            quantity=12,
            quantity_delivered=12,
            category="Panneaux photovoltaiques",
            product_status="livre",
        )
    )
    db.add(
        SupplierOrderItem(
            supplier_order_id=order.id,
            supplier_reference="INV-6K",
            product_name="Onduleur Deye 6kW",
            quantity=1,
            quantity_delivered=1,
            category="Onduleur",
            product_status="livre",
        )
    )
    db.commit()
    return client.id


def test_installer_dossier_auto_generated_when_quote_signed_or_order_validated() -> None:
    with make_session() as db:
        client_id = seed_client_with_material(db)

        payload = build_installer_dossier_payload_v1(db, client_id)

        assert payload["meta"]["version"] >= 1
        assert payload["meta"]["generatedAutomatically"] is True
        assert payload["meta"]["generationTrigger"] in {"DEVIS_SIGNE", "COMMANDE_FOURNISSEUR_VALIDEE"}


def test_installer_material_comparison_and_checklist() -> None:
    with make_session() as db:
        client_id = seed_client_with_material(db)
        payload = generate_installer_dossier_v2(db, client_id, actor_user="pytest", force=True, event_origin="test")

        assert len(payload["material"]["lines"]) >= 2
        comparison = payload["material"]["comparison"]
        assert "missing" in comparison
        assert "different" in comparison
        assert isinstance(payload["checklist"], list)

        updated = update_installer_dossier_checklist_v2(
            db,
            client_id,
            checklist=[{"key": "tests", "label": "Tests", "checked": True}],
            actor_user="pytest",
            event_origin="test",
        )
        assert updated["checklist"][0]["checked"] is True


def test_installer_export_pdf_and_zip() -> None:
    with make_session() as db:
        client_id = seed_client_with_material(db)
        generate_installer_dossier_v2(db, client_id, actor_user="pytest", force=True, event_origin="test")

        pdf_export = export_installer_dossier_v2(db, client_id, export_format="pdf", device="tablet", actor_user="pytest")
        zip_export = export_installer_dossier_v2(db, client_id, export_format="zip", device="phone", actor_user="pytest")

        assert pdf_export["format"] == "pdf"
        assert pdf_export["mimeType"] == "application/pdf"
        assert len(pdf_export["contentBase64"]) > 20

        assert zip_export["format"] == "zip"
        assert zip_export["mimeType"] == "application/zip"
        assert len(zip_export["contentBase64"]) > 20


def test_installer_offline_queue_and_sync() -> None:
    with make_session() as db:
        client_id = seed_client_with_material(db)
        generate_installer_dossier_v2(db, client_id, actor_user="pytest", force=True, event_origin="test")

        queued = queue_installer_dossier_offline_sync_v2(
            db,
            client_id,
            action="patch-checklist",
            payload={"key": "photos", "checked": True},
            actor_user="pytest",
        )
        assert queued["queued"] is True

        synced = flush_installer_dossier_offline_sync_v2(db, client_id, actor_user="pytest")
        assert synced["processed"] >= 1
        assert synced["status"] == "SYNCED"
