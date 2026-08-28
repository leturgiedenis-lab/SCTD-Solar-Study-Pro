"""HTTP routes for the Sprint 1 foundation."""

import json
import logging
import re
import subprocess
import sys
import base64
from urllib.parse import urlparse
from uuid import uuid4
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from backend.database import get_db
from backend.config import settings
from backend.integrations.brevo_transactional_service import (
    BrevoServiceError,
    get_brevo_transactional_service,
)
from backend.models import Client, CrmClientProfile, Projet, StudyTransmissionV1
from backend.simulator_sync_service import (
    fetch_remote_simulator_prospects,
    get_last_simulator_sync_at,
    get_last_simulator_sync_attempt_at,
    mark_simulator_sync_attempt_success,
    sync_remote_simulator_prospects,
)
from backend.crm.clients_service_v1 import (
    add_crm_client_document_v1,
    add_crm_client_payment_v1,
    add_crm_client_planning_v1,
    add_crm_client_sav_ticket_v1,
    build_installer_dossier_payload_v1,
    delete_crm_client_v1,
    export_installer_dossier_v2,
    flush_installer_dossier_offline_sync_v2,
    generate_installer_dossier_v2,
    get_crm_client_folder_v1,
    get_crm_clients_table_v1,
    get_saved_quotes_table_v1,
    list_installer_dossier_history_v2,
    queue_installer_dossier_offline_sync_v2,
    update_installer_dossier_checklist_v2,
    update_crm_client_profile_v1,
    update_crm_client_status_v1,
)
from backend.crm.edition_leads_service import (
    create_edition_lead,
    create_study_from_edition_lead,
    delete_edition_lead,
    get_edition_lead,
    list_active_edition_leads,
    update_edition_lead,
)
from backend.crm.workflow_v4_service import (
    capture_permission_snapshot_v4,
    create_invoice_placeholder_v4,
    create_payment_link_v4,
    get_backup_status_v4,
    get_client_timeline_v4,
    get_direction_dashboard_v4,
    get_reports_overview_v4,
    get_security_journal_v4,
    list_reminders_v4,
    register_backup_snapshot_v4,
    trigger_signed_quote_workflow_v4,
)
from backend.crm.imported_data_repair import (
    billing_overview,
    maintenance_runs_history,
    repair_crm_imported_document_classification,
)
from backend.extensions.crm_v2.client_sheet_service_v2 import get_client_sheet_v2, patch_client_sheet_tab_v2
from backend.extensions.crm_v2.schemas_v2 import (
    ClientSheetReadResponseV2,
    ClientSheetTabPatchRequestV2,
    ClientSheetTabPatchResponseV2,
)
from backend.extensions.single_line_diagram_v2 import (
    build_digital_twin_electrical_v1,
    explain_digital_twin_v1,
    get_digital_twin_equipment_v1,
    patch_digital_twin_overrides_v1,
)
from backend.extensions.single_line_diagram_v2.deliverables_integration_v1 import (
    build_digital_twin_deliverables_v1,
    validate_digital_twin_single_source_v1,
)
from backend.extensions.single_line_diagram_v2.validation_center_v1 import (
    batch_decide_validation_rows_v1,
    build_final_validation_report_v1,
    decide_validation_row_v1,
    get_validation_history_v1,
    list_validation_rows_v1,
)
from backend.extensions.dp_mairie_v1 import generate_dp_mairie_v1
from backend.extensions.dp_mairie_v1.predictive_preparation_v1 import run_predictive_dp_preparation_v1
from backend.extensions.single_line_diagram_v2.schemas_v2 import (
    SingleLineTwinBuildResponseV1,
    SingleLineTwinDeliverablesIntegrationResponseV1,
    SingleLineTwinEquipmentResponseV1,
    SingleLineTwinExplainRequestV1,
    SingleLineTwinExplainResponseV1,
    SingleLineTwinSingleSourceValidationResponseV1,
    SingleLineTwinOverridePatchRequestV1,
    SingleLineTwinOverridePatchResponseV1,
)
from backend.excel_online import (
    ExcelOAuthConfigError,
    create_excel_connect_url,
    disconnect_excel,
    excel_sync_history,
    excel_connection_status,
    handle_excel_oauth_callback,
    list_excel_files,
    list_excel_sources,
    preview_excel_source,
    save_excel_source_connection,
    sync_both_excel_sources_to_crm,
    sync_excel_source_to_crm,
    sync_excel_clients_to_crm,
    sync_excel_table,
    workbook_metadata,
)
from backend.integrations.wattuneed import (
    connect_wattuneed_account_v1,
    disconnect_wattuneed_v1,
    get_wattuneed_match_details_v1,
    get_wattuneed_order_detail_v1,
    get_wattuneed_orders_v1,
    get_wattuneed_reconciliation_center_v1,
    get_wattuneed_reconciliation_journal_v1,
    get_wattuneed_status_v1,
    import_wattuneed_manual_detail_v1,
    import_wattuneed_preview_v1,
    refresh_wattuneed_order_detail_v1,
    sync_wattuneed_orders_v1,
)
from backend.integrations.google_sheets_prospects import (
    GoogleSheetsProspectsError,
    convert_prospect_to_client,
    delete_prospect_request,
    get_first_response_snapshot,
    get_prospect,
    get_sheet_status,
    list_new_prospects,
    prospects_counts,
    update_prospect_status,
)
from backend.orchestrator import (
    apply_project_state_patch_v1,
    build_accounting_dashboard_v1,
    build_direction_dashboard_v1,
    build_installer_dashboard_v1,
    generate_technical_documentation_v1,
    get_project_notifications_v1,
    get_project_state_v1,
    get_project_tasks_v1,
    get_project_timeline_v1,
    sign_quote_workflow_v1,
)
from backend.products.catalog_service_v1 import (
    build_photo_workspace_summary_v1,
    create_product_v1,
    delete_product_v1,
    find_missing_photo_products_v1,
    import_product_datasheet_v1,
    import_product_photo_v1,
    list_products_v1,
    remove_product_datasheet_v1,
    remove_product_photo_v1,
    resolve_product_datasheet_path_v1,
    resolve_product_image_path_v1,
    update_product_v1,
)
from backend.gmail_oauth import (
    GmailOAuthConfigError,
    connection_status,
    create_clients_from_searched_mail_documents,
    create_connect_url,
    disconnect_gmail,
    get_gmail_sync_insights,
    handle_oauth_callback,
    refresh_authorization,
    sync_gmail_signed_quotes,
)
from backend.google_drive_documents import (
    create_google_drive_connect_url,
    detach_google_drive_document,
    disconnect_google_drive,
    google_drive_connection_status,
    handle_google_drive_oauth_callback,
    refresh_google_drive_document,
    sync_google_drive_documents_folder,
)
from backend.schemas import (
    AddressUpdate,
    CrmEditionLeadCreateRequest,
    CrmEditionLeadCreateStudyRequest,
    CrmEditionLeadListResponse,
    CrmEditionLeadRead,
    CrmEditionLeadUpdateRequest,
    CrmClientFolderResponseV1,
    CrmClientsTableResponseV1,
    CrmClientDocumentCreateRequest,
    ClientCreate,
    ClientRead,
    GmailConnectResponse,
    GmailEmailStatusRead,
    GmailInsightsRead,
    GmailSyncResponse,
    ExcelConnectResponse,
    ExcelFilesListResponse,
    ExcelWorkbookMetadataResponse,
    ExcelSourcesResponse,
    ExcelSourceUpsertRequest,
    ExcelSourceConnectionRead,
    ExcelSourcePreviewRequest,
    ExcelSourcePreviewResponse,
    ExcelSourceSyncRequest,
    ExcelSourceSyncResponse,
    ExcelSyncBothRequest,
    ExcelSyncBothResponse,
    ExcelSyncHistoryResponse,
    ExcelStatusRead,
    ExcelSyncRequest,
    ExcelSyncTableResponse,
    ExcelClientSyncResponse,
    GpsUpdate,
    GmailAssistantCreateClientsRequest,
    GmailAssistantCreateClientsResponse,
    CrmBillingOverviewResponse,
    CrmMaintenanceRepairRequest,
    CrmMaintenanceRepairResponse,
    CrmMaintenanceRunsHistoryResponse,
    ValidationCenterBatchDecisionRequest,
    ValidationCenterBatchDecisionResponse,
    ValidationCenterDecisionRequest,
    ValidationCenterDecisionResponse,
    ValidationCenterHistoryResponse,
    ValidationCenterReportResponse,
    ValidationCenterRowsResponse,
    CrmClientPaymentCreateRequest,
    CrmClientPlanningCreateRequest,
    CrmClientProfileUpdateRequest,
    CrmClientSavCreateRequest,
    CrmClientStatusUpdateRequest,
    CrmInstallerDossierChecklistRequest,
    CrmInstallerDossierExportRequest,
    CrmInstallerDossierGenerateRequest,
    CrmInstallerDossierOfflineQueueRequest,
    CrmV4BackupRegisterRequest,
    CrmV4BackupRegisterResponse,
    CrmV4BackupStatusResponse,
    CrmV4CreateInvoiceRequest,
    CrmV4CreateInvoiceResponse,
    CrmV4CreatePaymentLinkRequest,
    CrmV4CreatePaymentLinkResponse,
    CrmV4DirectionDashboardResponse,
    CrmV4PermissionSnapshotRequest,
    CrmV4PermissionSnapshotResponse,
    CrmV4RemindersResponse,
    CrmV4ReportResponse,
    CrmV4SecurityJournalResponse,
    CrmV4TimelineResponse,
    CrmV4TriggerWorkflowRequest,
    CrmV4TriggerWorkflowResponse,
    WattuneedImportRequest,
    WattuneedImportResultRead,
    WattuneedMatchDetailsRead,
    WattuneedOrderDetailRead,
    WattuneedOrderDetailRefreshRequest,
    WattuneedOrderManualImportRequest,
    WattuneedOrdersListRead,
    WattuneedReconciliationCenterRead,
    WattuneedReconciliationJournalRead,
    WattuneedStatusRead,
    WattuneedSyncRequest,
    WattuneedSyncSummaryRead,
    ProjectDashboardAccountingResponseV1,
    ProjectDashboardDirectionResponseV1,
    ProjectDashboardInstallerResponseV1,
    ProjectNotificationsResponseV1,
    ProjectOrchestratorActionResponseV1,
    ProjectStatePatchRequestV1,
    ProjectStateResponseV1,
    ProjectTasksResponseV1,
    ProjectTechnicalDocumentationResponseV1,
    ProjectTimelineResponseV1,
    ProjectRead,
)
from backend.services import (
    correct_project_gps,
    create_client,
    get_client,
    get_project,
    update_project_address,
    validate_project_gps,
)

router = APIRouter()
logger = logging.getLogger(__name__)
PROJECT_UUID_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$")

_PROJECT_ROOT = Path(__file__).resolve().parent.parent
_HUMAN_INPUTS_PATH = _PROJECT_ROOT / "debug" / "digital_twin_real_validation_v1" / "human_validation_inputs_v1.json"
_CLOSURE_REPORT_PATH = _PROJECT_ROOT / "debug" / "digital_twin_real_validation_v1" / "validation_closure_report_v1.json"
_HUMAN_REPORT_JSON_PATH = _PROJECT_ROOT / "debug" / "digital_twin_real_validation_v1" / "human_validation_report_v1.json"
_HUMAN_REPORT_MD_PATH = _PROJECT_ROOT / "debug" / "digital_twin_real_validation_v1" / "human_validation_report_v1.md"

_ALLOWED_HUMAN_STATUSES = {
    "Valide conforme",
    "Valid├® conforme",
    "Correction technique approuvee",
    "Correction technique approuv├®e",
    "En attente fiche technique",
    "En attente fournisseur",
    "En attente visite chantier",
    "Bloquant maintenu",
}

_ALLOWED_RETAINED_SOURCES = {
    "ElectricalGraph",
    "devis",
    "Wattuneed",
    "CRM",
    "PDF",
    "dossier_poseur",
    "Consuel",
}


class ProspectStatusUpdateRequest(BaseModel):
    status: str = Field(min_length=1, max_length=80)
    note: str | None = Field(default=None, max_length=1200)


class ProspectConvertRequest(BaseModel):
    forceCreate: bool = False


class AddProspectToEditionRequest(BaseModel):
    sourceType: str = Field(min_length=1, max_length=80)
    sourceProspectId: str = Field(min_length=1, max_length=120)
    firstName: str | None = None
    lastName: str | None = None
    phone: str | None = None
    email: str | None = None
    address: str | None = None
    postalCode: str | None = None
    city: str | None = None
    annualConsumptionKwh: int | None = None
    electricalPhase: str | None = None
    batteryRequired: str | None = None
    batteryCapacityKwh: float | None = None
    desiredPowerKwc: float | None = None
    roofType: str | None = None
    roofOrientation: str | None = None
    roofSlope: str | None = None
    notes: str | None = None
    callbackDate: str | None = None
    callbackTime: str | None = None
    status: str | None = "Nouveau"

_ACCEPTED_STATUSES = {
    "Valide conforme",
    "Valid├® conforme",
    "Correction technique approuvee",
    "Correction technique approuv├®e",
}

_WAITING_STATUSES = {
    "En attente fiche technique",
    "En attente fournisseur",
    "En attente visite chantier",
}

_CRITICAL_FIELD_HINTS = (
    "strings",
    "mppt",
    "tension_dc",
    "courant_dc",
    "protection",
    "section",
    "cable",
    "batterie",
    "backup",
    "terre",
)


def _load_json_file(path: Path) -> dict[str, Any]:
    if not path.exists():
        raise HTTPException(status_code=404, detail=f"Fichier introuvable: {path}")
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        raise HTTPException(status_code=500, detail=f"JSON invalide dans {path.name}: {error}") from None
    if not isinstance(payload, dict):
        raise HTTPException(status_code=500, detail=f"Format JSON inattendu pour {path.name}")
    return payload


def _save_json_file(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=True, indent=2), encoding="utf-8")


def _status_display(status_value: str) -> str:
    lowered = str(status_value or "").strip().lower()
    if lowered == "valide conforme":
        return "Valid├® conforme"
    if lowered == "correction technique approuvee":
        return "Correction technique approuv├®e"
    return str(status_value or "").strip()


def _is_critical_case(field: str, component: str) -> bool:
    merged = f"{field} {component}".lower().replace("├®", "e").replace("├¿", "e").replace("├á", "a")
    return any(hint in merged for hint in _CRITICAL_FIELD_HINTS)


def _compute_progress(rows: list[dict[str, Any]]) -> dict[str, int]:
    accepted = 0
    waiting = 0
    maintained = 0
    for row in rows:
        status_value = _status_display(str(row.get("finalStatus") or ""))
        if status_value in {"Valid├® conforme", "Correction technique approuv├®e"}:
            accepted += 1
        elif status_value in _WAITING_STATUSES:
            waiting += 1
        elif status_value == "Bloquant maintenu":
            maintained += 1
    return {
        "accepted": accepted,
        "waiting": waiting,
        "maintained": maintained,
        "total": len(rows),
    }


def _validate_case_form(row: dict[str, Any], *, strict: bool) -> list[str]:
    errors: list[str] = []
    source = str(row.get("retainedSource") or "").strip()
    status_value = str(row.get("finalStatus") or "").strip()
    justification = str(row.get("justification") or "").strip()
    reference_document = str(row.get("referenceDocument") or "").strip()
    validator_name = str(row.get("validatorName") or "").strip()
    validation_date = str(row.get("validationDate") or "").strip()
    validated_value = row.get("validatedValue")
    field = str(row.get("field") or "")
    component = str(row.get("component") or "")

    if strict and not source:
        errors.append("source retenue obligatoire")
    if source and source not in _ALLOWED_RETAINED_SOURCES:
        errors.append("source retenue invalide")

    if strict and not status_value:
        errors.append("statut final obligatoire")
    if status_value and status_value not in _ALLOWED_HUMAN_STATUSES:
        errors.append("statut final invalide")

    if strict and not justification:
        errors.append("justification obligatoire")
    if strict and not reference_document:
        errors.append("document de reference obligatoire")
    if strict and not validator_name:
        errors.append("nom du validateur obligatoire")
    if strict and not validation_date:
        errors.append("date de validation obligatoire")

    if _status_display(status_value) in {"Valid├® conforme", "Correction technique approuv├®e"}:
        if validated_value in (None, ""):
            errors.append("valeur validee obligatoire pour un statut approuve")

    if strict and _is_critical_case(field, component) and not reference_document:
        errors.append("document de reference obligatoire pour un champ critique")

    return errors


def _closure_index_by_row_id() -> dict[str, dict[str, Any]]:
    closure = _load_json_file(_CLOSURE_REPORT_PATH)
    rows = [
        row
        for row in list(closure.get("treatedRows") or [])
        if str(row.get("priority") or "") == "A"
        and str(row.get("niveau") or "").lower() == "bloquant"
        and str(row.get("gapType") or "") == "technique"
    ]
    return {str(row.get("rowId") or ""): row for row in rows}


def _default_rule_for_field(field: str) -> str:
    rules = {
        "nombre_panneaux": "Verifier la coherence du comptage panneaux entre ElectricalGraph, devis et livrables.",
        "puissance_totale_kwc": "Verifier la coherence de puissance DC/AC avec le dimensionnement valide.",
        "affectation_mppt": "Verifier la conformite de l affectation MPPT avec le schema de cablage onduleur.",
    }
    return rules.get(field, "Validation technique manuelle obligatoire.")


def _default_required_doc_for_field(field: str) -> str:
    docs = {
        "nombre_panneaux": "Plan de calepinage + extrait devis signe (ligne panneaux) + preuve de comptage.",
        "puissance_totale_kwc": "Note de calcul puissance + fiche technique modules + extrait devis signe.",
        "affectation_mppt": "Schema unifilaire valide + fiche technique onduleur (table MPPT).",
    }
    return docs.get(field, "Document technique justificatif obligatoire.")


def _enrich_row(row: dict[str, Any], source_row: dict[str, Any] | None) -> dict[str, Any]:
    source_row = source_row or {}
    sources = source_row.get("sources") if isinstance(source_row.get("sources"), dict) else {}
    source_snapshot = row.get("sourceSnapshot") if isinstance(row.get("sourceSnapshot"), dict) else {}

    enriched = dict(row)
    enriched["projectId"] = row.get("projectId")
    enriched["dossierReference"] = row.get("dossierReference") or source_row.get("dossier")
    enriched["client"] = row.get("client") or source_row.get("client") or "Client non renseigne"
    enriched["component"] = row.get("component") or source_row.get("categorie") or ""
    enriched["field"] = row.get("field") or source_row.get("champ") or ""
    enriched["retainedSource"] = str(row.get("retainedSource") or "")
    enriched["validatedValue"] = row.get("validatedValue")
    enriched["justification"] = str(row.get("justification") or "")
    enriched["referenceDocument"] = str(row.get("referenceDocument") or "")
    enriched["validatorName"] = str(row.get("validatorName") or "")
    enriched["validationDate"] = str(row.get("validationDate") or "")
    enriched["finalStatus"] = str(row.get("finalStatus") or "")
    enriched["propagationConfirmed"] = bool(row.get("propagationConfirmed") is True)
    enriched["ruleConcerned"] = str(row.get("ruleConcerned") or _default_rule_for_field(str(enriched.get("field") or "")))
    enriched["expectedDocument"] = str(
        row.get("expectedDocument") or _default_required_doc_for_field(str(enriched.get("field") or ""))
    )
    enriched["sourceSnapshot"] = {
        "graphValue": source_snapshot.get("graphValue", sources.get("electricalGraph")),
        "quoteValue": source_snapshot.get("quoteValue", sources.get("devis")),
        "wattuneedValue": source_snapshot.get("wattuneedValue", sources.get("wattuneed")),
    }
    return enriched


def _load_human_rows() -> tuple[dict[str, Any], list[dict[str, Any]]]:
    payload = _load_json_file(_HUMAN_INPUTS_PATH)
    rows = list(payload.get("rows") or [])
    source_index = _closure_index_by_row_id()
    enriched_rows = [_enrich_row(row, source_index.get(str(row.get("rowId") or ""))) for row in rows]
    payload["rows"] = enriched_rows
    return payload, enriched_rows


def _persist_rows(base_payload: dict[str, Any], rows: list[dict[str, Any]]) -> None:
    base_payload["rows"] = rows
    base_payload["generatedAt"] = datetime.now(timezone.utc).isoformat()
    _save_json_file(_HUMAN_INPUTS_PATH, base_payload)


@router.get("/products/v1", tags=["products-v1"])
def list_products_route_v1(include_inactive: bool = Query(True)) -> dict[str, Any]:
    items = list_products_v1(include_inactive=include_inactive)
    return {"items": items, "count": len(items)}


@router.get("/products/v1/summary", tags=["products-v1"])
def products_summary_route_v1() -> dict[str, Any]:
    summary = dict(build_photo_workspace_summary_v1())
    summary.setdefault("photosToVerify", int(summary.get("productsPendingVerification", 0) or 0))
    return summary


@router.get("/products/v1/missing-photo", tags=["products-v1"])
def products_missing_photo_route_v1() -> dict[str, Any]:
    items = find_missing_photo_products_v1()
    return {"items": items, "count": len(items)}


@router.post("/products/v1", tags=["products-v1"])
def create_product_route_v1(request: dict[str, Any]) -> dict[str, Any]:
    actor = str(request.get("actor") or "system").strip() or "system"
    return create_product_v1(request, actor=actor)


@router.patch("/products/v1/{product_id}", tags=["products-v1"])
def update_product_route_v1(product_id: str, request: dict[str, Any]) -> dict[str, Any]:
    payload = dict(request or {})
    actor = str(payload.pop("actor", "system") or "system").strip() or "system"
    return update_product_v1(product_id, payload, actor=actor)


@router.delete("/products/v1/{product_id}", tags=["products-v1"])
def delete_product_route_v1(product_id: str, actor: str = Query("system")) -> dict[str, Any]:
    return delete_product_v1(product_id, actor=actor)


@router.post("/products/v1/{product_id}/photo", tags=["products-v1"])
def upload_product_photo_route_v1(
    product_id: str,
    image: UploadFile = File(...),
    source: str = Form("manual"),
    source_url: str = Form(""),
    license_label: str = Form(""),
    actor: str = Form("system"),
    slot: str = Form("main"),
) -> dict[str, Any]:
    return import_product_photo_v1(
        product_id,
        image,
        source=source,
        source_url=source_url,
        license_label=license_label,
        actor=actor,
        slot=slot,
    )


@router.delete("/products/v1/{product_id}/photo", tags=["products-v1"])
def delete_product_photo_route_v1(product_id: str, actor: str = Query("system")) -> dict[str, Any]:
    return remove_product_photo_v1(product_id, actor=actor)


@router.post("/products/v1/{product_id}/datasheet", tags=["products-v1"])
def upload_product_datasheet_route_v1(
    product_id: str,
    file: UploadFile = File(...),
    actor: str = Form("system"),
) -> dict[str, Any]:
    return import_product_datasheet_v1(product_id, file, actor=actor)


@router.delete("/products/v1/{product_id}/datasheet", tags=["products-v1"])
def delete_product_datasheet_route_v1(product_id: str, actor: str = Query("system")) -> dict[str, Any]:
    return remove_product_datasheet_v1(product_id, actor=actor)


@router.get("/products/v1/{product_id}/images/{filename}", tags=["products-v1"])
def download_product_image_route_v1(product_id: str, filename: str) -> FileResponse:
    image_path = resolve_product_image_path_v1(product_id, filename)
    return FileResponse(path=image_path, filename=image_path.name)


@router.get("/products/v1/{product_id}/datasheet/{filename}", tags=["products-v1"])
def download_product_datasheet_route_v1(product_id: str, filename: str) -> FileResponse:
    datasheet_path = resolve_product_datasheet_path_v1(product_id, filename)
    return FileResponse(path=datasheet_path, media_type="application/pdf", filename=datasheet_path.name)


@router.get("/products/v1/resources/google-drive/status", tags=["products-v1"])
def google_drive_documents_status_route_v1() -> dict[str, Any]:
    return google_drive_connection_status()


@router.get("/products/v1/resources/google-drive/connect", tags=["products-v1"])
def google_drive_documents_connect_route_v1() -> dict[str, Any]:
    return create_google_drive_connect_url()


@router.get("/products/v1/resources/google-drive/callback", response_class=HTMLResponse, tags=["products-v1"])
def google_drive_documents_callback_route_v1(
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
) -> HTMLResponse:
    if error:
        message_payload = json.dumps({"type": "google-drive-oauth", "ok": False, "error": error}, ensure_ascii=True)
        html = (
            "<html><body><script>"
            "window.opener&&window.opener.postMessage(" + message_payload + ",'*');"
            "window.close();"
            "</script><p>Connexion Google Drive refusee. Vous pouvez fermer cette fenetre.</p></body></html>"
        )
        return HTMLResponse(content=html, status_code=400)

    if not code or not state:
        message_payload = json.dumps(
            {"type": "google-drive-oauth", "ok": False, "error": "missing_code_or_state"}, ensure_ascii=True
        )
        return HTMLResponse(
            content=(
                "<html><body><script>"
                "window.opener&&window.opener.postMessage(" + message_payload + ",'*');"
                "window.close();"
                "</script><p>Parametres OAuth manquants. Vous pouvez fermer cette fenetre.</p></body></html>"
            ),
            status_code=400,
        )

    try:
        payload = handle_google_drive_oauth_callback(code=code, state_token=state)
        status_value = str(payload.get("status") or "CONNECTED")
        message_payload = json.dumps({"type": "google-drive-oauth", "ok": True, "status": status_value}, ensure_ascii=True)
        html = (
            "<html><body><script>"
            "window.opener&&window.opener.postMessage(" + message_payload + ",'*');"
            "window.close();"
            "</script><p>Connexion Google Drive reussie. Vous pouvez fermer cette fenetre.</p></body></html>"
        )
        return HTMLResponse(content=html)
    except Exception as callback_error:
        detail = str(callback_error)
        message_payload = json.dumps({"type": "google-drive-oauth", "ok": False, "error": detail}, ensure_ascii=True)
        html = (
            "<html><body><script>"
            "window.opener&&window.opener.postMessage(" + message_payload + ",'*');"
            "window.close();"
            "</script><p>Echec de la connexion Google Drive. Vous pouvez fermer cette fenetre.</p></body></html>"
        )
        return HTMLResponse(content=html, status_code=400)


@router.post("/products/v1/resources/google-drive/disconnect", tags=["products-v1"])
def google_drive_documents_disconnect_route_v1() -> dict[str, Any]:
    return disconnect_google_drive()


@router.post("/products/v1/resources/google-drive/sync", tags=["products-v1"])
def google_drive_documents_sync_route_v1() -> dict[str, Any]:
    return sync_google_drive_documents_folder(actor="products-ui")


@router.post("/products/v1/{product_id}/google-drive/refresh", tags=["products-v1"])
def refresh_google_drive_document_route_v1(product_id: str) -> dict[str, Any]:
    try:
        return refresh_google_drive_document(product_id, actor="products-ui")
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.post("/products/v1/{product_id}/google-drive/detach", tags=["products-v1"])
def detach_google_drive_document_route_v1(product_id: str) -> dict[str, Any]:
    try:
        return detach_google_drive_document(product_id, actor="products-ui")
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.get("/tools/human-validation/v1/payload", tags=["human-validation-v1"])
def human_validation_payload_v1() -> dict[str, Any]:
    payload, rows = _load_human_rows()
    dossier_order = sorted({str(row.get("dossierReference") or "-") for row in rows})
    return {
        "title": "Validation humaine des bloquants techniques",
        "rows": rows,
        "dossierOrder": dossier_order,
        "allowedStatuses": [
            "Valid├® conforme",
            "Correction technique approuv├®e",
            "En attente fiche technique",
            "En attente fournisseur",
            "En attente visite chantier",
            "Bloquant maintenu",
        ],
        "allowedSources": sorted(_ALLOWED_RETAINED_SOURCES),
        "progress": _compute_progress(rows),
        "updatedAt": str(payload.get("generatedAt") or ""),
    }


@router.post("/tools/human-validation/v1/cases/{row_id}/draft", tags=["human-validation-v1"])
def human_validation_save_draft_v1(row_id: str, request: dict[str, Any]) -> dict[str, Any]:
    payload, rows = _load_human_rows()
    updated = False
    editable_fields = {
        "retainedSource",
        "validatedValue",
        "justification",
        "referenceDocument",
        "validatorName",
        "validationDate",
        "finalStatus",
        "propagationConfirmed",
    }
    for row in rows:
        if str(row.get("rowId") or "") != row_id:
            continue
        for key in editable_fields:
            if key in request:
                row[key] = request.get(key)
        updated = True
        break

    if not updated:
        raise HTTPException(status_code=404, detail=f"Cas introuvable: {row_id}")

    _persist_rows(payload, rows)
    return {
        "ok": True,
        "message": "Brouillon enregistre.",
        "progress": _compute_progress(rows),
    }


@router.post("/tools/human-validation/v1/cases/{row_id}/validate", tags=["human-validation-v1"])
def human_validation_validate_case_v1(row_id: str, request: dict[str, Any]) -> dict[str, Any]:
    payload, rows = _load_human_rows()
    target: dict[str, Any] | None = None
    editable_fields = {
        "retainedSource",
        "validatedValue",
        "justification",
        "referenceDocument",
        "validatorName",
        "validationDate",
        "finalStatus",
        "propagationConfirmed",
    }
    for row in rows:
        if str(row.get("rowId") or "") != row_id:
            continue
        for key in editable_fields:
            if key in request:
                row[key] = request.get(key)
        target = row
        break

    if target is None:
        raise HTTPException(status_code=404, detail=f"Cas introuvable: {row_id}")

    errors = _validate_case_form(target, strict=True)
    if errors:
        raise HTTPException(status_code=400, detail={"rowId": row_id, "errors": errors})

    _persist_rows(payload, rows)
    return {
        "ok": True,
        "message": "Cas valide.",
        "progress": _compute_progress(rows),
    }


@router.post("/tools/human-validation/v1/finalize", tags=["human-validation-v1"])
def human_validation_finalize_v1() -> dict[str, Any]:
    payload, rows = _load_human_rows()
    if len(rows) != 12:
        raise HTTPException(status_code=400, detail=f"Le fichier doit contenir exactement 12 cas. Trouves: {len(rows)}")

    issues: list[dict[str, Any]] = []
    for row in rows:
        row_id = str(row.get("rowId") or "")
        errors = _validate_case_form(row, strict=True)
        if errors:
            issues.append({"rowId": row_id, "errors": errors})

    if issues:
        raise HTTPException(
            status_code=400,
            detail={
                "message": "Les 12 cas doivent etre renseignes et valides avant l execution finale.",
                "issues": issues,
            },
        )

    _persist_rows(payload, rows)

    result = subprocess.run(
        [sys.executable, str(_PROJECT_ROOT / "scripts" / "human_validate_blockers_v1.py")],
        cwd=str(_PROJECT_ROOT),
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode != 0:
        raise HTTPException(
            status_code=500,
            detail={
                "message": "Execution du script de validation humaine echouee.",
                "stdout": result.stdout,
                "stderr": result.stderr,
            },
        )

    report = _load_json_file(_HUMAN_REPORT_JSON_PATH)
    history = list(report.get("history") or [])
    accepted = 0
    refused = 0
    documents_missing = 0
    propagations_executed = 0

    for item in history:
        status_value = _status_display(str(item.get("statutFinal") or ""))
        if status_value in {"Valid├® conforme", "Correction technique approuv├®e"}:
            accepted += 1
        if status_value == "Bloquant maintenu":
            refused += 1
        if not str(item.get("documentReference") or "").strip() or str(item.get("documentReference") or "") == "-":
            documents_missing += 1
        propagation = item.get("propagation") if isinstance(item.get("propagation"), dict) else {}
        if bool(propagation.get("enabled") is True):
            propagations_executed += 1

    return {
        "ok": True,
        "summary": {
            "validationsAcceptees": accepted,
            "validationsRefusees": refused,
            "documentsManquants": documents_missing,
            "propagationsExecutees": propagations_executed,
            "remainingTechnicalBlockers": int(report.get("remainingTechnicalBlockers") or 0),
        },
        "reportFiles": {
            "json": str(_HUMAN_REPORT_JSON_PATH),
            "md": str(_HUMAN_REPORT_MD_PATH),
        },
        "script": {
            "stdout": result.stdout,
            "stderr": result.stderr,
            "returnCode": result.returncode,
        },
    }


def _human_excel_error(detail: str) -> str:
    lowered = str(detail or "").lower()
    if "aadsts50020" in lowered:
        return (
            "AADSTS50020: le compte Microsoft personnel n'est pas accepte par la configuration actuelle. "
            "Verifiez que le Client ID correspond a l'application 'SCTD Solar Study Pro Excel Connector', "
            "que signInAudience=AzureADandPersonalMicrosoftAccount, "
            "et que l'URL OAuth utilise /common/."
        )
    return str(detail or "Erreur OAuth Microsoft inconnue.")


def _raise_mapped_email_error(error: Exception) -> None:
    if isinstance(error, GmailOAuthConfigError):
        raise HTTPException(status_code=500, detail=str(error)) from None
    if isinstance(error, ValueError):
        raise HTTPException(status_code=400, detail=str(error)) from None
    if isinstance(error, RuntimeError):
        raise HTTPException(status_code=400, detail=str(error)) from None
    if isinstance(error, LookupError):
        raise HTTPException(status_code=404, detail=str(error)) from None
    logger.exception("Erreur OAuth Gmail non mapp├®e", exc_info=error)
    raise HTTPException(status_code=502, detail="Erreur technique OAuth Gmail.") from None


def _raise_mapped_excel_error(error: Exception) -> None:
    if isinstance(error, ExcelOAuthConfigError):
        raise HTTPException(status_code=500, detail=str(error)) from None
    if isinstance(error, ValueError):
        raise HTTPException(status_code=400, detail=_human_excel_error(str(error))) from None
    if isinstance(error, RuntimeError):
        raise HTTPException(status_code=400, detail=_human_excel_error(str(error))) from None
    if isinstance(error, LookupError):
        raise HTTPException(status_code=404, detail=str(error)) from None
    logger.exception("Erreur OAuth Excel non mapp├®e", exc_info=error)
    raise HTTPException(status_code=502, detail="Erreur technique OAuth Excel Online.") from None


def _wattuneed_user_and_permission(
    x_sctd_user_id: str | None = Header(default=None),
    x_sctd_permissions: str | None = Header(default=None),
) -> str:
    permissions = [part.strip() for part in str(x_sctd_permissions or "").split(",") if part.strip()]
    if "supplier.wattuneed.read" not in permissions:
        raise HTTPException(status_code=403, detail="Permission supplier.wattuneed.read requise.")
    return str(x_sctd_user_id or "local-user")


def _require_permission(required: str, raw_permissions: str | None) -> None:
    permissions = [part.strip() for part in str(raw_permissions or "").split(",") if part.strip()]
    if required not in permissions:
        raise HTTPException(status_code=403, detail=f"Permission {required} requise.")


@router.post("/clients", response_model=ClientRead, status_code=status.HTTP_201_CREATED, tags=["clients"])
def create_client_route(payload: ClientCreate, db: Session = Depends(get_db)) -> ClientRead:
    try:
        return create_client(db, payload)
    except IntegrityError:
        raise HTTPException(status_code=409, detail="Un client similaire existe d├®j├á.") from None


@router.get("/clients/{client_id}", response_model=ClientRead, tags=["clients"])
def read_client(client_id: str, db: Session = Depends(get_db)) -> ClientRead:
    try:
        return get_client(db, client_id)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.get("/crm/clients/v1", response_model=CrmClientsTableResponseV1, tags=["crm-clients"])
def read_crm_clients_v1(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    search: str = Query(default=""),
    search_name: str | None = Query(default=None),
    search_phone: str | None = Query(default=None),
    search_address: str | None = Query(default=None),
    search_dossier_ref: str | None = Query(default=None),
    search_wattuneed_ref: str | None = Query(default=None),
    status_filter: str | None = Query(default=None),
    city: str | None = Query(default=None),
    department: str | None = Query(default=None),
    vat_rate: float | None = Query(default=None),
    with_battery: bool | None = Query(default=None),
    min_power_kwc: float | None = Query(default=None),
    max_power_kwc: float | None = Query(default=None),
    installer: str | None = Query(default=None),
    payment_state: str | None = Query(default=None),
    supplier_state: str | None = Query(default=None),
    installation_date_from: str | None = Query(default=None),
    installation_date_to: str | None = Query(default=None),
    quick_filter: str | None = Query(default=None),
    include_archived: bool = Query(default=False),
    sort_by: str = Query(default="updatedAt"),
    sort_dir: str = Query(default="desc"),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmClientsTableResponseV1:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = get_crm_clients_table_v1(
        db,
        page=page,
        page_size=page_size,
        search=search,
        search_name=search_name,
        search_phone=search_phone,
        search_address=search_address,
        search_dossier_ref=search_dossier_ref,
        search_wattuneed_ref=search_wattuneed_ref,
        status=status_filter,
        city=city,
        department=department,
        vat_rate=vat_rate,
        with_battery=with_battery,
        min_power_kwc=min_power_kwc,
        max_power_kwc=max_power_kwc,
        installer=installer,
        payment_state=payment_state,
        supplier_state=supplier_state,
        include_archived=include_archived,
        installation_date_from=installation_date_from,
        installation_date_to=installation_date_to,
        quick_filter=quick_filter,
        sort_by=sort_by,
        sort_dir=sort_dir,
    )
    return CrmClientsTableResponseV1(**payload)


@router.get("/geocoding/reverse", tags=["geocoding"])
async def reverse_geocoding_route(
    latitude: float = Query(...),
    longitude: float = Query(...),
) -> dict[str, Any]:
    """Proxy IGN reverse geocoding so browser CORS cannot drop postal/city data."""
    url = "https://data.geopf.fr/geocodage/reverse"
    params = {"lon": longitude, "lat": latitude, "index": "address", "limit": 1}
    async with httpx.AsyncClient(timeout=12) as client:
        response = await client.get(url, params=params, headers={"Accept": "application/json"})
        response.raise_for_status()
    features = response.json().get("features") or []
    properties = features[0].get("properties") if features and isinstance(features[0], dict) else {}
    properties = properties if isinstance(properties, dict) else {}
    return {
        "address": properties.get("street") or properties.get("name") or properties.get("label") or "",
        "postalCode": properties.get("postcode") or "",
        "city": properties.get("city") or properties.get("postal_town") or properties.get("administrative_area_level_3") or "",
        "latitude": latitude,
        "longitude": longitude,
        "label": properties.get("label") or "",
        "score": properties.get("score"),
        "distance": properties.get("distance"),
    }


@router.get("/crm/clients/v1/{client_id}", response_model=CrmClientFolderResponseV1, tags=["crm-clients"])
def read_crm_client_folder_v1(
    client_id: str,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmClientFolderResponseV1:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = get_crm_client_folder_v1(db, client_id)
        return CrmClientFolderResponseV1(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.get("/quotes", tags=["saved-quotes"])
def read_saved_quotes_v1(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=30, ge=1, le=200),
    search: str = Query(default=""),
    archived: bool = Query(default=False),
    sort_dir: str = Query(default="desc"),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _require_permission("crm.clients.read", x_sctd_permissions)
    return get_saved_quotes_table_v1(
        db,
        page=page,
        page_size=page_size,
        search=search,
        archived=archived,
        sort_dir=sort_dir,
    )


@router.get("/crm/edition", response_model=CrmEditionLeadListResponse, tags=["crm-edition"])
def list_crm_edition_leads_route(
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmEditionLeadListResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    return CrmEditionLeadListResponse(**list_active_edition_leads(db))


@router.post("/crm/edition", response_model=CrmEditionLeadRead, tags=["crm-edition"])
def create_crm_edition_lead_route(
    request: CrmEditionLeadCreateRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmEditionLeadRead:
    _require_permission("crm.clients.update", x_sctd_permissions)
    return CrmEditionLeadRead(**create_edition_lead(db, request.model_dump()))


@router.get("/crm/edition/{lead_id}", response_model=CrmEditionLeadRead, tags=["crm-edition"])
def get_crm_edition_lead_route(
    lead_id: str,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmEditionLeadRead:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        return CrmEditionLeadRead(**get_edition_lead(db, lead_id))
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.patch("/crm/edition/{lead_id}", response_model=CrmEditionLeadRead, tags=["crm-edition"])
def update_crm_edition_lead_route(
    lead_id: str,
    request: CrmEditionLeadUpdateRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmEditionLeadRead:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        return CrmEditionLeadRead(**update_edition_lead(db, lead_id, request.model_dump()))
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.delete("/crm/edition/{lead_id}", tags=["crm-edition"])
def delete_crm_edition_lead_route(
    lead_id: str,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        return delete_edition_lead(db, lead_id)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.post("/crm/edition/{lead_id}/create-study", tags=["crm-edition"])
def create_study_from_crm_edition_lead_route(
    lead_id: str,
    request: CrmEditionLeadCreateStudyRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _require_permission("crm.clients.create", x_sctd_permissions)
    try:
        force_error = bool(request.forceError) and settings.sctd_env != "production"
        return create_study_from_edition_lead(db, lead_id, actor_user=request.actorUser, force_error=force_error)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None
    except RuntimeError as error:
        raise HTTPException(status_code=500, detail=str(error)) from None


@router.post("/crm/edition/from-prospect", response_model=CrmEditionLeadRead, tags=["crm-edition"])
def add_prospect_to_crm_edition_route(
    request: AddProspectToEditionRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmEditionLeadRead:
    _require_permission("crm.clients.update", x_sctd_permissions)
    return CrmEditionLeadRead(**create_edition_lead(db, request.model_dump()))


@router.patch("/crm/clients/v1/{client_id}/status", tags=["crm-clients"])
def update_crm_client_status_route(
    client_id: str,
    request: CrmClientStatusUpdateRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        return update_crm_client_status_v1(db, client_id, status_label=request.status, user_name=request.userName)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.patch("/crm/clients/v1/{client_id}/profile", tags=["crm-clients"])
def update_crm_client_profile_route(
    client_id: str,
    request: CrmClientProfileUpdateRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = request.model_dump()
        user_name = payload.pop("userName", "Utilisateur")
        return update_crm_client_profile_v1(db, client_id, payload=payload, user_name=user_name)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.post("/crm/clients/v1/{client_id}/planning", tags=["crm-clients"])
def add_crm_client_planning_route(
    client_id: str,
    request: CrmClientPlanningCreateRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = request.model_dump()
        user_name = payload.pop("userName", "Utilisateur")
        return add_crm_client_planning_v1(db, client_id, payload=payload, user_name=user_name)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.post("/crm/clients/v1/{client_id}/payments", tags=["crm-clients"])
def add_crm_client_payment_route(
    client_id: str,
    request: CrmClientPaymentCreateRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = request.model_dump()
        user_name = payload.pop("userName", "Utilisateur")
        return add_crm_client_payment_v1(db, client_id, payload=payload, user_name=user_name)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.post("/crm/clients/v1/{client_id}/sav", tags=["crm-clients"])
def add_crm_client_sav_route(
    client_id: str,
    request: CrmClientSavCreateRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = request.model_dump()
        user_name = payload.pop("userName", "Utilisateur")
        return add_crm_client_sav_ticket_v1(db, client_id, payload=payload, user_name=user_name)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.post("/crm/clients/v1/{client_id}/documents", tags=["crm-clients"])
def add_crm_client_document_route(
    client_id: str,
    request: CrmClientDocumentCreateRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = request.model_dump()
        user_name = payload.pop("userName", "Utilisateur")
        return add_crm_client_document_v1(db, client_id, payload=payload, user_name=user_name)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.get("/crm/clients/v1/{client_id}/installer-dossier", tags=["crm-clients"])
def get_installer_dossier_route(
    client_id: str,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        return build_installer_dossier_payload_v1(db, client_id)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.post("/crm/clients/v1/{client_id}/installer-dossier/generate", tags=["crm-clients"])
def generate_installer_dossier_route(
    client_id: str,
    request: CrmInstallerDossierGenerateRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        return generate_installer_dossier_v2(
            db,
            client_id,
            actor_user=request.actorUser,
            force=bool(request.force),
            event_origin="manual-route",
        )
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None


@router.post("/crm/clients/v1/{client_id}/installer-dossier/checklist", tags=["crm-clients"])
def update_installer_dossier_checklist_route(
    client_id: str,
    request: CrmInstallerDossierChecklistRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        return update_installer_dossier_checklist_v2(
            db,
            client_id,
            checklist=request.checklist,
            actor_user=request.actorUser,
            event_origin="checklist-route",
        )
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None


@router.post("/crm/clients/v1/{client_id}/installer-dossier/export", tags=["crm-clients"])
def export_installer_dossier_route(
    client_id: str,
    request: CrmInstallerDossierExportRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        return export_installer_dossier_v2(
            db,
            client_id,
            export_format=request.format,
            device=request.device,
            actor_user=request.actorUser,
        )
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None


@router.post("/crm/clients/v1/{client_id}/installer-dossier/offline-queue", tags=["crm-clients"])
def queue_installer_dossier_offline_route(
    client_id: str,
    request: CrmInstallerDossierOfflineQueueRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        return queue_installer_dossier_offline_sync_v2(
            db,
            client_id,
            action=request.action,
            payload=request.payload,
            actor_user=request.actorUser,
        )
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.post("/crm/clients/v1/{client_id}/installer-dossier/offline-sync", tags=["crm-clients"])
def flush_installer_dossier_offline_route(
    client_id: str,
    actor_user: str = Query(default="system", alias="actorUser"),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        return flush_installer_dossier_offline_sync_v2(db, client_id, actor_user=actor_user)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.get("/crm/clients/v1/{client_id}/installer-dossier/history", tags=["crm-clients"])
def list_installer_dossier_history_route(
    client_id: str,
    limit: int = Query(default=200, ge=1, le=500),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    _require_permission("crm.clients.read", x_sctd_permissions)
    return {"rows": list_installer_dossier_history_v2(db, client_id, limit=limit)}


@router.delete("/crm/clients/v1/{client_id}", tags=["crm-clients"])
def delete_crm_client_route(
    client_id: str,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        return delete_crm_client_v1(db, client_id)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.get("/prospects/google-sheets/status", tags=["prospects"])
def prospects_google_sheets_status_route(
    x_sctd_permissions: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        return get_sheet_status()
    except GoogleSheetsProspectsError as error:
        raise HTTPException(status_code=502, detail=str(error)) from None


@router.get("/prospects/google-sheets/first-response", tags=["prospects"])
def prospects_google_sheets_first_response_route(
    x_sctd_permissions: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        return get_first_response_snapshot()
    except GoogleSheetsProspectsError as error:
        raise HTTPException(status_code=502, detail=str(error)) from None


@router.get("/prospects", tags=["prospects"])
def list_prospects_route(
    status_filter: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    x_sctd_permissions: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        return list_new_prospects(status_filter=status_filter, limit=limit)
    except GoogleSheetsProspectsError as error:
        raise HTTPException(status_code=502, detail=str(error)) from None


@router.get("/prospects/counts", tags=["prospects"])
def prospects_counts_route(
    x_sctd_permissions: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        return prospects_counts()
    except GoogleSheetsProspectsError as error:
        raise HTTPException(status_code=502, detail=str(error)) from None


@router.get("/prospects/{prospect_id}", tags=["prospects"])
def get_prospect_route(
    prospect_id: str,
    x_sctd_permissions: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        return get_prospect(prospect_id)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None
    except GoogleSheetsProspectsError as error:
        raise HTTPException(status_code=502, detail=str(error)) from None


@router.post("/prospects/{prospect_id}/status", tags=["prospects"])
def update_prospect_status_route(
    prospect_id: str,
    request: ProspectStatusUpdateRequest,
    x_sctd_permissions: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        return update_prospect_status(
            prospect_id,
            status_value=request.status,
            note=request.note,
        )
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None
    except GoogleSheetsProspectsError as error:
        raise HTTPException(status_code=502, detail=str(error)) from None


@router.delete("/prospects/{prospect_id}", tags=["prospects"])
def delete_prospect_route(
    prospect_id: str,
    x_sctd_permissions: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        return {
            "ok": True,
            "deleted": True,
            "prospect": delete_prospect_request(prospect_id),
        }
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None
    except GoogleSheetsProspectsError as error:
        raise HTTPException(status_code=502, detail=str(error)) from None


@router.post("/prospects/{prospect_id}/convert", tags=["prospects"])
def convert_prospect_route(
    prospect_id: str,
    request: ProspectConvertRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _require_permission("crm.clients.create", x_sctd_permissions)
    try:
        return convert_prospect_to_client(
            db,
            prospect_id=prospect_id,
            force_create=bool(request.forceCreate),
        )
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None
    except GoogleSheetsProspectsError as error:
        raise HTTPException(status_code=502, detail=str(error)) from None


@router.post("/prospects/sync", tags=["prospects"])
def sync_prospects_route(
    x_sctd_permissions: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        recent = list_new_prospects(limit=20)
        counts = prospects_counts()
        return {
            "ok": True,
            "syncedAt": counts.get("syncedAt") or recent.get("syncedAt"),
            "counts": counts.get("counts") or {},
            "recent": recent.get("rows") or [],
        }
    except GoogleSheetsProspectsError as error:
        raise HTTPException(status_code=502, detail=str(error)) from None


# ---------------------------------------------------------------------------
# Simulateur Prospect Public — endpoints d'enregistrement et liste
# ---------------------------------------------------------------------------

@router.get("/simulator/prospects", tags=["simulator"])
async def simulator_prospects_list_route(
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Liste les prospects créés via le simulateur public (source = simulateur-solaire)."""
    import json as _json
    from backend.models import Client, CrmClientProfile, Projet
    from sqlalchemy import or_, select
    from sqlalchemy.orm import joinedload

    # Les demandes "converties" ou "sans suite" ne doivent plus apparaître
    # dans l'onglet Demandes simulateur (archivees dans Devis enregistres).
    excluded_statuses = ["Sans suite", "Converti", "CONVERTIE", "Convertie", "Étude créée", "Etude creee"]

    rows_q = (
        db.execute(
            select(Client, CrmClientProfile)
            .join(CrmClientProfile, CrmClientProfile.client_id == Client.id)
            .where(CrmClientProfile.lead_origin == "simulateur-solaire")
            .where(
                or_(
                    CrmClientProfile.workflow_status.is_(None),
                    ~CrmClientProfile.workflow_status.in_(excluded_statuses),
                )
            )
            .order_by(CrmClientProfile.date_creation.desc())
            .limit(200)
        )
        .all()
    )

    client_ids = [client.id for client, _profile in rows_q]
    project_id_by_client_id: dict[str, str] = {}
    if client_ids:
        project_rows = db.execute(
            select(Projet.client_id, Projet.id).where(Projet.client_id.in_(client_ids))
        ).all()
        for existing_client_id, existing_project_id in project_rows:
            # Garde le premier projet trouve par client (ordre non garanti utile ici).
            project_id_by_client_id.setdefault(existing_client_id, existing_project_id)

    prospects = []
    for client, profile in rows_q:
        sim_data: dict = {}
        if profile.validated_fields_json:
            try:
                sim_data = _json.loads(profile.validated_fields_json)
            except Exception:
                pass

        callback = sim_data.get("callbackRequested", False)
        status_val = "À rappeler" if callback else "Nouveau"
        if profile.workflow_status and profile.workflow_status not in ("Prospect",):
            status_val = profile.workflow_status

        prospects.append({
            "id": f"sim-{client.id}",
            "clientId": client.id,
            "source": "simulateur-solaire",
            "created_at": profile.date_creation.isoformat() if profile.date_creation else None,
            "status": status_val,
            "first_name": client.prenom or "",
            "last_name": client.nom or "",
            "name": f"{client.prenom or ''} {client.nom or ''}".strip(),
            "email": client.email_principal or "",
            "phone": client.telephone_principal or "",
            "address": sim_data.get("address", ""),
            "postal_code": sim_data.get("postalCode", ""),
            "city": sim_data.get("city", ""),
            "annual_consumption_kwh": sim_data.get("annualConsumptionKwh"),
            "monthly_electricity_bill_euro": sim_data.get("monthlyElectricityBillEuro", 0),
            "roof_type": sim_data.get("roofType", ""),
            "electrical_phase": "Monophasee" if sim_data.get("phasing") == "mono" else "Triphasee" if sim_data.get("phasing") == "tri" else "",
            "comment": profile.notes or "",
            "callback_requested": callback,
            "study_sent_to_client": bool(sim_data.get("studySentToClient")),
            "imported_into_sctd": profile.workflow_status not in ("Prospect", None),
            "sctd_client_id": client.id,
            "sctd_project_id": project_id_by_client_id.get(client.id),
            "pdl_prm": sim_data.get("pdlPrm") or "",
            "enedis_consent": bool(sim_data.get("enedisConsent")),
            "enedis_consent_at": sim_data.get("enedisConsentAt"),
            "simulation_snapshot": sim_data,
        })

    return {
        "rows": prospects,
        "count": len(prospects),
        "source": "simulateur-solaire",
        "lastSimulatorSyncAt": get_last_simulator_sync_attempt_at(db),
        "syncedAt": get_last_simulator_sync_attempt_at(db),
    }


@router.post("/crm/simulator/sync", tags=["crm"])
async def crm_simulator_sync_route(
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    since = get_last_simulator_sync_at(db)
    try:
        remote_payload = await fetch_remote_simulator_prospects(since=since, limit=200)
    except PermissionError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except httpx.HTTPError as error:
        raise HTTPException(status_code=502, detail=f"Synchronisation Render indisponible: {error}") from error

    sync_payload = sync_remote_simulator_prospects(db, remote_payload)
    synced_at = mark_simulator_sync_attempt_success(db)
    rows_payload = await simulator_prospects_list_route(db)
    return {
        "ok": bool(sync_payload.get("ok", True)),
        "fetched": int(sync_payload.get("fetched", sync_payload.get("count", 0)) or 0),
        "created": int(sync_payload.get("created", sync_payload.get("imported", 0)) or 0),
        "existing": int(sync_payload.get("existing", sync_payload.get("unchanged", 0)) or 0),
        "updated": int(sync_payload.get("updated", 0) or 0),
        "unchanged": int(sync_payload.get("unchanged", 0) or 0),
        "ignored_deleted": int(sync_payload.get("ignored_deleted", 0) or 0),
        "errors": int(sync_payload.get("errors", 0) or 0),
        "count": int(sync_payload.get("count", 0) or 0),
        "lastSimulatorSyncAt": synced_at,
        "rows": rows_payload.get("rows", []),
        "syncedAt": synced_at,
    }


@router.post("/simulator/prospect/status", tags=["simulator"])
async def simulator_prospect_status_route(
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Met à jour le statut d'un prospect simulateur."""
    import json as _json
    from backend.models import CrmClientProfile
    from sqlalchemy import select

    body = await request.json()
    client_id = str(body.get("clientId") or "").strip()
    new_status = str(body.get("status") or "").strip()
    mark_study_sent = body.get("studySentToClient") is True
    if not client_id or (not new_status and not mark_study_sent):
        raise HTTPException(status_code=422, detail="clientId requis et status ou studySentToClient attendu.")

    profile = db.execute(
        select(CrmClientProfile).where(CrmClientProfile.client_id == client_id).limit(1)
    ).scalar_one_or_none()
    if not profile:
        raise HTTPException(status_code=404, detail="Profil non trouvé.")

    if new_status:
        profile.workflow_status = new_status

    if mark_study_sent:
        sim_data: dict[str, Any] = {}
        if profile.validated_fields_json:
            try:
                sim_data = _json.loads(profile.validated_fields_json)
            except Exception:
                sim_data = {}
        sim_data["studySentToClient"] = True
        profile.validated_fields_json = _json.dumps(sim_data, ensure_ascii=False)

    from datetime import datetime, timezone
    profile.date_modification = datetime.now(timezone.utc)
    db.commit()
    return {
        "ok": True,
        "clientId": client_id,
        "status": profile.workflow_status,
        "studySentToClient": mark_study_sent or False,
    }


@router.post("/simulator/prospect/study-sent", tags=["simulator"])
async def simulator_prospect_study_sent_route(
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Marque définitivement qu'une étude a été envoyée au client."""
    import json as _json
    from backend.models import CrmClientProfile
    from sqlalchemy import select

    body = await request.json()
    client_id = str(body.get("clientId") or "").strip()
    checked = body.get("checked") is True
    if not client_id:
        raise HTTPException(status_code=422, detail="clientId requis.")
    if not checked:
        raise HTTPException(status_code=422, detail="La coche etude envoyee ne peut etre activee qu'a true.")

    profile = db.execute(
        select(CrmClientProfile).where(CrmClientProfile.client_id == client_id).limit(1)
    ).scalar_one_or_none()
    if not profile:
        raise HTTPException(status_code=404, detail="Profil non trouvé.")

    sim_data: dict[str, Any] = {}
    if profile.validated_fields_json:
        try:
            sim_data = _json.loads(profile.validated_fields_json)
        except Exception:
            sim_data = {}

    if sim_data.get("studySentToClient") is True:
        return {"ok": True, "clientId": client_id, "studySentToClient": True, "locked": True}

    sim_data["studySentToClient"] = True
    profile.validated_fields_json = _json.dumps(sim_data, ensure_ascii=False)
    from datetime import datetime, timezone
    profile.date_modification = datetime.now(timezone.utc)
    db.commit()
    return {"ok": True, "clientId": client_id, "studySentToClient": True, "locked": True}


@router.delete("/simulator/prospect/{client_id}", tags=["simulator"])
async def simulator_prospect_delete_route(
    client_id: str,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Suppression CRM simulateur persistante: tombstone remote_id + masquage local."""
    import json as _json
    from datetime import datetime, timezone
    from sqlalchemy import select
    from backend.models import CrmClientProfile, SimulatorDeletedProspectV1

    target_client_id = str(client_id or "").strip()
    if not target_client_id:
        raise HTTPException(status_code=422, detail="client_id requis.")

    profile = db.execute(
        select(CrmClientProfile)
        .where(CrmClientProfile.client_id == target_client_id)
        .where(CrmClientProfile.lead_origin == "simulateur-solaire")
        .limit(1)
    ).scalar_one_or_none()
    if not profile:
        raise HTTPException(status_code=404, detail="Prospect simulateur non trouvé.")

    sim_data: dict[str, Any] = {}
    if profile.validated_fields_json:
        try:
            sim_data = _json.loads(profile.validated_fields_json)
        except Exception:
            sim_data = {}

    remote_id = str(sim_data.get("remoteSimulatorProspectId") or "").strip()
    # Sans identifiant distant certain, on ne pose aucun tombstone: suppression locale uniquement.
    if remote_id:
        tombstone = db.execute(
            select(SimulatorDeletedProspectV1)
            .where(SimulatorDeletedProspectV1.remote_prospect_id == remote_id)
            .limit(1)
        ).scalar_one_or_none()
        if tombstone is None:
            tombstone = SimulatorDeletedProspectV1(
                remote_prospect_id=remote_id,
                local_client_id=target_client_id,
                deleted_source="crm-manual-delete",
            )
            db.add(tombstone)

    profile.workflow_status = "Sans suite"
    profile.last_updated_by = "simulator-delete"
    profile.date_modification = datetime.now(timezone.utc)
    db.commit()

    return {
        "ok": True,
        "deleted": True,
        "clientId": target_client_id,
        "status": "Sans suite",
        "scope": "remote+local" if remote_id else "local",
        "ignored_future_sync": bool(remote_id),
        "message": "Prospect supprimé définitivement du CRM (ne sera plus réimporté)."
        if remote_id
        else "Prospect supprimé du CRM.",
    }


@router.get("/simulator/health", tags=["simulator"])
def simulator_health_check() -> dict[str, str]:
    """Health check public du simulateur — aucune donnée sensible."""
    return {"status": "ok", "service": "sctd-public-simulator"}


# ============================================================
# API INTERNE — récupération prospects simulateur par le logiciel SCTD
# Authentification Bearer token (INTERNAL_API_TOKEN en variable d'env)
# JAMAIS exposée dans simulator.html — usage serveur à serveur uniquement
# ============================================================
def _require_internal_token(request: Request) -> None:
    """Vérifie le token d'API interne. Lève 401 si invalide ou absent."""
    from backend.config import settings
    expected = getattr(settings, "internal_api_token", "") or ""
    if not expected:
        # Token non configuré → route désactivée
        raise HTTPException(status_code=503, detail="API interne non configurée.")
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer ") or auth[7:] != expected:
        raise HTTPException(
            status_code=401,
            detail="Token d'accès invalide.",
            headers={"WWW-Authenticate": "Bearer"},
        )


@router.get("/internal/simulator/prospects", tags=["internal"], include_in_schema=False)
async def internal_simulator_prospects_route(
    request: Request,
    since: str | None = Query(default=None, description="ISO datetime — récupère seulement les prospects plus récents"),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """
    API serveur-à-serveur — SCTD interne lit les prospects simulateur depuis Render.
    Nécessite : Authorization: Bearer <INTERNAL_API_TOKEN>
    Non listée dans le schéma OpenAPI public.
    """
    _require_internal_token(request)

    import json as _json
    from datetime import datetime, timezone
    from backend.models import Client, CrmClientProfile
    from sqlalchemy import select

    stmt = (
        select(Client, CrmClientProfile)
        .join(CrmClientProfile, CrmClientProfile.client_id == Client.id)
        .where(CrmClientProfile.lead_origin == "simulateur-solaire")
        .order_by(CrmClientProfile.date_creation.desc())
        .limit(limit)
    )
    if since:
        try:
            since_dt = datetime.fromisoformat(since).replace(tzinfo=timezone.utc)
            stmt = stmt.where(CrmClientProfile.date_creation >= since_dt)
        except ValueError:
            raise HTTPException(status_code=422, detail="Paramètre 'since' invalide (format ISO attendu).")

    rows = db.execute(stmt).all()
    prospects = []
    for client, profile in rows:
        sim_data: dict = {}
        if profile.validated_fields_json:
            try:
                sim_data = _json.loads(profile.validated_fields_json)
            except Exception:
                pass
        prospects.append({
            "clientId": client.id,
            "firstName": client.prenom or "",
            "lastName": client.nom or "",
            "email": client.email_principal or "",
            "phone": client.telephone_principal or "",
            "status": profile.workflow_status or "Nouveau",
            "callbackRequested": sim_data.get("callbackRequested", False),
            "createdAt": profile.date_creation.isoformat() if profile.date_creation else None,
            "simulation": {
                "address": sim_data.get("address"),
                "powerKwc": sim_data.get("powerKwc"),
                "annualProductionKwh": sim_data.get("annualProductionKwh"),
                "saving": sim_data.get("saving"),
                "priceTtc": sim_data.get("priceTtc"),
                "azimuthDeg": sim_data.get("azimuthDeg"),
                "azimuthLabel": sim_data.get("azimuthLabel"),
                "roofAzimuth": sim_data.get("roofAzimuth") or sim_data.get("azimuthDeg"),
                "roofOrientation": sim_data.get("roofOrientation") or sim_data.get("azimuthLabel"),
                "tiltDeg": sim_data.get("tiltDeg"),
                "phasing": sim_data.get("phasing"),
                "batteryEnabled": sim_data.get("batteryEnabled"),
                "roofType": sim_data.get("roofType"),
                "annualConsumptionKwh": sim_data.get("annualConsumptionKwh"),
                "latitude": sim_data.get("latitude"),
                "longitude": sim_data.get("longitude"),
                "roofLatitude": sim_data.get("roofLatitude"),
                "roofLongitude": sim_data.get("roofLongitude"),
                "remoteSimulatorProspectId": sim_data.get("remoteSimulatorProspectId"),
            },
        })
    return {"ok": True, "count": len(prospects), "prospects": prospects}


# Limite de fréquence simple par IP (en mémoire — remis à zéro au redémarrage)
import time as _time
_PROSPECT_IP_RATE: dict[str, list[float]] = {}
_PROSPECT_RATE_WINDOW_S = 300   # 5 minutes
_PROSPECT_RATE_MAX = 5          # max 5 soumissions par IP par fenêtre


def _check_rate_limit(client_ip: str) -> bool:
    """Retourne True si l'IP dépasse la limite. Thread-safe par GIL Python."""
    now = _time.monotonic()
    timestamps = [t for t in _PROSPECT_IP_RATE.get(client_ip, []) if now - t < _PROSPECT_RATE_WINDOW_S]
    if len(timestamps) >= _PROSPECT_RATE_MAX:
        return True
    timestamps.append(now)
    _PROSPECT_IP_RATE[client_ip] = timestamps
    return False


def _mask_phone_v1(phone: str) -> str:
    digits = re.sub(r"\D", "", str(phone or ""))
    if digits.startswith("33") and len(digits) >= 10:
        return f"+33{digits[2:6]}****{digits[-4:]}"
    if digits.startswith("0") and len(digits) >= 10:
        return f"+33{digits[1:5]}****{digits[-4:]}"
    return "[redacted]"


def _trigger_simulator_sms_v1(*, submission_id: str, phone: str, first_name: str) -> dict[str, Any]:
    service = get_brevo_transactional_service()
    masked_phone = _mask_phone_v1(phone)
    if not phone:
        result = {"status": "skipped", "reason": "phone_missing"}
        logger.warning("[SMS_TRIGGER] %s triggered=false reason=phone_missing", submission_id)
        return result
    content = f"Bonjour {first_name}, votre demande SCTD a bien ete recue. Notre equipe vous recontactera prochainement."
    logger.info("[SMS_TRIGGER] %s triggered=true provider=Brevo phone=%s", submission_id, masked_phone)
    try:
        result = service.send_transactional_sms(to_phone=phone, content=content)
        logger.info(
            "[SMS_PROVIDER_RESPONSE] %s provider=Brevo httpStatus=%s providerMessageId=%s providerStatus=%s errorCode=%s",
            submission_id,
            result.get("providerHttpStatus"),
            result.get("messageId") or "",
            result.get("providerStatus") or result.get("status") or "",
            result.get("errorCode") or "",
        )
        return result
    except BrevoServiceError as error:
        logger.error("[SMS_PROVIDER_RESPONSE] %s provider=Brevo httpStatus=%s providerMessageId= providerStatus=failed errorCode=%s errorMessage=%s", submission_id, error.status_code, error.code, str(error))
        return {"status": "failed", "errorCode": error.code, "errorMessage": str(error), "provider": "Brevo", "providerHttpStatus": error.status_code}
    except Exception as error:
        logger.exception("[SMS_PROVIDER_RESPONSE] %s provider=Brevo providerStatus=failed errorCode=UNEXPECTED_SMS_ERROR errorMessage=%s", submission_id, str(error))
        return {"status": "failed", "errorCode": "UNEXPECTED_SMS_ERROR", "errorMessage": str(error), "provider": "Brevo"}


def _persist_simulator_sms_result_v1(db: Session, client_id: str, result: dict[str, Any]) -> None:
    message_id = str(result.get("messageId") or "").strip()
    if not message_id or not client_id:
        return
    profile = db.execute(
        select(CrmClientProfile).where(CrmClientProfile.client_id == client_id).limit(1)
    ).scalar_one_or_none()
    if not profile:
        return
    try:
        snapshot = json.loads(profile.validated_fields_json or "{}")
    except (TypeError, ValueError):
        snapshot = {}
    snapshot["smsProviderMessageId"] = message_id
    snapshot["smsProvider"] = "Brevo"
    snapshot["smsStatus"] = str(result.get("status") or "sent")
    snapshot["smsSender"] = get_brevo_transactional_service().sms_sender
    snapshot["smsRecipient"] = str(result.get("actualRecipient") or "").strip()
    profile.validated_fields_json = json.dumps(snapshot, ensure_ascii=False)
    db.commit()


def _normalize_brevo_sms_status_v1(value: Any) -> str:
    status_value = str(value or "").strip().lower()
    return {
        "ok": "delivered",
        "delivered": "delivered",
        "sent": "sent",
        "queued": "queued",
        "pending": "queued",
        "failed": "failed",
        "hard_bounce": "failed",
        "soft_bounce": "failed",
        "rej": "rejected",
        "rejected": "rejected",
        "expired": "expired",
    }.get(status_value, status_value or "unknown")


@router.post("/webhooks/brevo/sms", tags=["webhooks"])
def brevo_sms_delivery_webhook(payload: dict[str, Any], db: Session = Depends(get_db)) -> dict[str, Any]:
    message_id = str(payload.get("messageId") or payload.get("message_id") or "").strip()
    status_value = _normalize_brevo_sms_status_v1(payload.get("msg_status") or payload.get("status"))
    if not message_id:
        raise HTTPException(status_code=422, detail="messageId Brevo manquant.")
    failure_code = str(payload.get("failureCode") or payload.get("errorCode") or payload.get("code") or "").strip() or None
    failure_reason = str(payload.get("description") or payload.get("errorMessage") or payload.get("message") or "").strip() or None
    delivered_at = payload.get("ts_event") or payload.get("date") or datetime.now(timezone.utc).isoformat()
    updated = 0

    transmission = db.execute(
        select(StudyTransmissionV1).where(StudyTransmissionV1.brevo_sms_message_id == message_id).limit(1)
    ).scalar_one_or_none()
    if transmission:
        transmission.sms_status = status_value
        transmission.error_code = failure_code
        transmission.error_message = failure_reason
        transmission.metadata_json = json.dumps({
            "smsDelivery": {
                "provider": "Brevo",
                "providerMessageId": message_id,
                "status": status_value,
                "deliveredAt": delivered_at,
                "failureCode": failure_code,
                "failureReason": failure_reason,
                "sender": payload.get("sender"),
                "recipient": payload.get("to") or payload.get("recipient"),
                "creditsUsed": payload.get("credits_used"),
                "remainingCredit": payload.get("remaining_credit"),
            }
        }, ensure_ascii=False)
        updated += 1

    for profile in db.execute(select(CrmClientProfile)).scalars().all():
        try:
            snapshot = json.loads(profile.validated_fields_json or "{}")
        except (TypeError, ValueError):
            snapshot = {}
        if str(snapshot.get("smsProviderMessageId") or "") != message_id:
            continue
        snapshot["smsDelivery"] = {
            "provider": "Brevo",
            "providerMessageId": message_id,
            "status": status_value,
            "deliveredAt": delivered_at,
            "failureCode": failure_code,
            "failureReason": failure_reason,
            "sender": payload.get("sender"),
            "recipient": payload.get("to") or payload.get("recipient"),
            "creditsUsed": payload.get("credits_used"),
            "remainingCredit": payload.get("remaining_credit"),
        }
        profile.validated_fields_json = json.dumps(snapshot, ensure_ascii=False)
        updated += 1

    db.commit()
    logger.info("[SMS_DELIVERY_WEBHOOK] provider=Brevo providerMessageId=%s status=%s deliveredAt=%s failureCode=%s updated=%s", message_id, status_value, delivered_at, failure_code or "", updated)
    return {"ok": True, "provider": "Brevo", "providerMessageId": message_id, "status": status_value, "updated": updated}


@router.get("/communications/sms/{message_id}/status", tags=["communications"])
def brevo_sms_status_route(message_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    safe_message_id = str(message_id or "").strip()
    transmission = db.execute(
        select(StudyTransmissionV1).where(StudyTransmissionV1.brevo_sms_message_id == safe_message_id).limit(1)
    ).scalar_one_or_none()
    profile_delivery = None
    if not transmission:
        for profile in db.execute(select(CrmClientProfile)).scalars().all():
            try:
                snapshot = json.loads(profile.validated_fields_json or "{}")
            except (TypeError, ValueError):
                continue
            if str(snapshot.get("smsProviderMessageId") or "") == safe_message_id:
                profile_delivery = snapshot.get("smsDelivery") or {
                    "provider": "Brevo",
                    "providerMessageId": safe_message_id,
                    "status": snapshot.get("smsStatus") or "unknown",
                    "sender": snapshot.get("smsSender"),
                    "recipient": snapshot.get("smsRecipient"),
                }
                break
    delivery = profile_delivery or (
        json.loads(transmission.metadata_json or "{}").get("smsDelivery", {})
        if transmission and transmission.metadata_json
        else None
    )
    return {
        "ok": bool(transmission or profile_delivery),
        "provider": "Brevo",
        "providerMessageId": safe_message_id,
        "status": transmission.sms_status if transmission else (delivery or {}).get("status", "unknown"),
        "delivered": transmission.sms_status == "delivered" if transmission else (delivery or {}).get("status") == "delivered",
        "recipient": transmission.actual_sms_recipient if transmission else (delivery or {}).get("recipient"),
        "errorCode": transmission.error_code if transmission else (delivery or {}).get("failureCode"),
        "errorMessage": transmission.error_message if transmission else (delivery or {}).get("failureReason"),
        "metadata": delivery,
    }


@router.post("/simulator/prospect", tags=["simulator"], status_code=201)
async def simulator_prospect_route(
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """
    Enregistre un prospect issu du simulateur public dans le CRM SCTD.
    Toutes les données de simulation (production, tarif, orientation, GPS…)
    sont conservées pour pré-remplir l'étude commerciale.
    """
    submission_id = f"SIM-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}-{uuid4().hex[:10]}"
    # Limitation de fréquence par IP
    client_ip = request.client.host if request.client else "unknown"
    if _check_rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Trop de soumissions. Réessayez dans quelques minutes.")

    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=422, detail="Corps JSON invalide.") from None

    # Protection taille payload
    if len(str(body)) > 8000:
        raise HTTPException(status_code=413, detail="Payload trop volumineux.")

    # Honeypot anti-bot : champ invisible que les humains ne remplissent pas
    if body.get("website") or body.get("url") or body.get("_hp"):
        raise HTTPException(status_code=422, detail="Soumission refusée.")

    first_name = str(body.get("firstName") or "").strip()[:80]
    last_name = str(body.get("lastName") or "").strip()[:80]
    phone = str(body.get("phone") or "").strip()[:30]
    email = str(body.get("email") or "").strip()[:120] or None
    address = str(body.get("address") or "").strip()[:200]
    postal_code = str(body.get("postalCode") or "").strip()[:16] or None
    city = str(body.get("city") or "").strip()[:120] or None
    callback_requested = bool(body.get("callbackRequested"))
    pdl_prm = str(body.get("pdlPrm") or body.get("pdl_prm") or "").strip()[:64] or None
    enedis_consent = bool(body.get("enedisConsent") or body.get("enedis_consent"))
    enedis_consent_at = datetime.now(timezone.utc).isoformat() if enedis_consent else None
    client_comment = str(
        body.get("comment")
        or body.get("clientComment")
        or body.get("commentaire")
        or body.get("message")
        or ""
    ).strip()[:2000]
    import re as _re
    if phone and not _re.search(r'\d{6,}', phone.replace(" ", "").replace("-", "").replace(".", "")):
        raise HTTPException(status_code=422, detail="Numéro de téléphone invalide.")

    # Validation email basique
    if email and not _re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]{2,}", email):
        raise HTTPException(status_code=422, detail="Adresse email invalide.")

    if not first_name or not last_name or not phone:
        raise HTTPException(status_code=422, detail="firstName, lastName et phone sont obligatoires.")

    import json as _json
    import re

    def _compose_full_address_line(base_address: str, cp: str | None, locality: str | None) -> str:
        base = str(base_address or "").strip()
        normalized_cp = str(cp or "").strip()
        normalized_city = str(locality or "").strip()
        if not base:
            return " ".join([part for part in (normalized_cp, normalized_city) if part]).strip()
        if not normalized_cp and not normalized_city:
            return base
        tail = f"{normalized_cp} {normalized_city}".strip()
        if tail and tail.lower() in base.lower():
            return base
        return f"{base}, {tail}".strip().strip(",")

    # Snapshot complet de la simulation (pour affichage CRM)
    simulation_snapshot = {
        "createdAt": body.get("createdAt"),
        "clientComment": client_comment,
        "address": address,
        "latitude": body.get("latitude"),
        "longitude": body.get("longitude"),
        "roofLatitude": body.get("roofLatitude") or body.get("latitude"),
        "roofLongitude": body.get("roofLongitude") or body.get("longitude"),
        "roofAzimuthDegrees": body.get("roofAzimuthDegrees"),
        "roofOrientationLabel": body.get("roofOrientationLabel"),
        "roofAzimuth": body.get("roofAzimuth") or body.get("roofAzimuthDegrees") or body.get("azimuthDeg"),
        "roofOrientation": body.get("roofOrientation") or body.get("roofOrientationLabel") or body.get("azimuthLabel"),
        "roofPitchDegrees": body.get("roofPitchDegrees"),
        "roofSurface": body.get("roofSurface"),
        "annualConsumptionKwh": 0 if body.get("annualConsumptionKwh") in (None, "") else body.get("annualConsumptionKwh"),
        "monthlyElectricityBillEuro": 0 if body.get("monthlyElectricityBillEuro") in (None, "") else body.get("monthlyElectricityBillEuro"),
        "phasing": body.get("phasing"),
        "roofType": body.get("roofType"),
        "batteryEnabled": body.get("batteryEnabled"),
        "recommendedPowerKwc": body.get("recommendedPowerKwc"),
        "panelProductId": body.get("panelProductId"),
        "panelWp": body.get("panelWp", 500),
        "panelCount": body.get("panelCount"),
        "estimatedProductionKwhYear": body.get("estimatedProductionKwhYear"),
        "energyValueEurPerKwh": body.get("energyValueEurPerKwh", 0.24),
        "potentialAnnualSavingEur": body.get("potentialAnnualSavingEur"),
        "estimatedPriceTtc": body.get("estimatedPriceTtc"),
        "productionSource": body.get("productionSource"),
        "callbackRequested": callback_requested,
        "utmSource": body.get("utmSource"),
        "utmCampaign": body.get("utmCampaign"),
        "utmMedium": body.get("utmMedium"),
        "utmContent": body.get("utmContent"),
        "utmTerm": body.get("utmTerm"),
        "remoteSimulatorProspectId": body.get("prospectId"),
        # Compat ancien format
        "powerKwc": body.get("powerKwc") or body.get("recommendedPowerKwc"),
        "annualProductionKwh": body.get("annualProductionKwh") or body.get("estimatedProductionKwhYear"),
        "priceTtc": body.get("priceTtc") or body.get("estimatedPriceTtc"),
        "azimuthDeg": body.get("azimuthDeg") or body.get("roofAzimuthDegrees"),
        "azimuthLabel": body.get("azimuthLabel") or body.get("roofOrientationLabel"),
        "tiltDeg": body.get("tiltDeg") or body.get("roofPitchDegrees"),
        "saving": body.get("saving") or body.get("annualSavingEuro") or body.get("potentialAnnualSavingEur"),
        "postalCode": postal_code,
        "city": city,
        "pdlPrm": pdl_prm,
        "enedisConsent": enedis_consent,
        "enedisConsentAt": enedis_consent_at,
    }

    # Extraire code postal / ville depuis l'adresse si non fournis explicitement.
    if not simulation_snapshot.get("postalCode") or not simulation_snapshot.get("city"):
        m = re.search(r"\b(\d{5})\b\s*([A-Za-zÀ-ÖØ-öø-ÿ'\- ]+)$", address)
        if m:
            simulation_snapshot["postalCode"] = simulation_snapshot.get("postalCode") or m.group(1)
            simulation_snapshot["city"] = simulation_snapshot.get("city") or m.group(2).strip()

    simulation_snapshot["address"] = _compose_full_address_line(
        simulation_snapshot.get("address") or address,
        simulation_snapshot.get("postalCode"),
        simulation_snapshot.get("city"),
    )[:200]
    address = str(simulation_snapshot.get("address") or "").strip()[:200]

    sim_notes = (
        f"=== SIMULATION SCTD V40 ===\n"
        f"Source: simulateur-solaire\n"
        f"Projet: {client_comment or 'Non communiqué'}\n"
        f"Adresse: {address or 'Non renseignée'}\n"
        f"GPS adresse: {body.get('latitude')}, {body.get('longitude')}\n"
        f"GPS toiture: {simulation_snapshot.get('roofLatitude')}, {simulation_snapshot.get('roofLongitude')}\n"
        f"Orientation: {simulation_snapshot.get('azimuthLabel')} ({simulation_snapshot.get('azimuthDeg')}°)\n"
        f"Inclinaison: {simulation_snapshot.get('tiltDeg')}°\n"
        f"Puissance: {simulation_snapshot.get('powerKwc')} kWc — {simulation_snapshot.get('panelCount')} panneaux × {simulation_snapshot.get('panelWp')} Wc\n"
        f"Production: {simulation_snapshot.get('annualProductionKwh')} kWh/an\n"
        f"Économie potentielle: {simulation_snapshot.get('saving')} €/an (base 0,24 €/kWh)\n"
        f"Prix TTC estimatif: {simulation_snapshot.get('priceTtc')} €\n"
        f"Consommation: {simulation_snapshot.get('annualConsumptionKwh')} kWh/an\n"
        f"Branchement: {simulation_snapshot.get('phasing')}\n"
        f"Batterie: {'Oui (15,36 kWh)' if simulation_snapshot.get('batteryEnabled') else 'Non'}\n"
        f"Toiture: {simulation_snapshot.get('roofType')}\n"
        f"Rappel demandé: {'OUI' if callback_requested else 'Non'}\n"
        f"Source PVGIS: {body.get('productionSource', 'SCTD-engine')}"
    )

    # Vérification doublons (même email ou même téléphone)
    from backend.models import Client, CrmClientProfile
    from sqlalchemy import select, or_

    duplicate_client_id: str | None = None
    if email or phone:
        conditions = []
        if email:
            conditions.append(Client.email_principal == email)
        if phone:
            conditions.append(Client.telephone_principal == phone)
        existing = db.execute(
            select(Client).where(or_(*conditions)).limit(1)
        ).scalar_one_or_none()
        if existing:
            duplicate_client_id = existing.id

    if duplicate_client_id:
        # Ajouter une simulation supplémentaire au profil existant
        try:
            profile = db.execute(
                select(CrmClientProfile).where(CrmClientProfile.client_id == duplicate_client_id).limit(1)
            ).scalar_one_or_none()
            if profile is None:
                profile = CrmClientProfile(client_id=duplicate_client_id)
                db.add(profile)
            existing_json = {}
            if profile.validated_fields_json:
                try:
                    existing_json = _json.loads(profile.validated_fields_json)
                except Exception:
                    pass
            sims = existing_json.get("simulations", [])
            sims.append(simulation_snapshot)
            existing_json["simulations"] = sims
            previous_comment = str(existing_json.get("clientComment") or "").strip()
            existing_json["remoteSimulatorProspectId"] = str(
                existing_json.get("remoteSimulatorProspectId")
                or simulation_snapshot.get("remoteSimulatorProspectId")
                or duplicate_client_id
            )
            existing_json.update({k: v for k, v in simulation_snapshot.items() if k != "simulations"})
            annual_consumption = simulation_snapshot.get("annualConsumptionKwh")
            profile.annual_consumption_kwh = 0 if annual_consumption in (None, "") else int(annual_consumption)
            # Un commentaire prospect deja stocke ne doit jamais etre efface par une soumission sans commentaire.
            if not client_comment and previous_comment:
                existing_json["clientComment"] = previous_comment
            profile.validated_fields_json = _json.dumps(existing_json, ensure_ascii=False)
            profile.lead_origin = "simulateur-solaire"  # garantit l'indexation CRM
            profile.last_updated_by = "simulator-v1"
            if callback_requested:
                profile.workflow_status = "À rappeler"
            elif not profile.workflow_status or profile.workflow_status in ("Prospect",):
                profile.workflow_status = "Nouveau"
            profile.notes = sim_notes.replace(
                f"Projet: {client_comment or 'Non communiqué'}",
                f"Projet: {existing_json.get('clientComment') or 'Non communiqué'}",
                1,
            )
            profile.date_modification = datetime.now(timezone.utc)
            db.commit()
        except Exception:
            pass
        sms_result = _trigger_simulator_sms_v1(submission_id=submission_id, phone=phone, first_name=first_name)
        _persist_simulator_sms_result_v1(db, duplicate_client_id, sms_result)
        logger.info("[SIMULATOR_SUBMISSION] submissionId=%s created=true phonePresent=%s phoneNormalized=%s crmSync=true smsRequested=%s", submission_id, bool(phone), _mask_phone_v1(phone), sms_result.get("status") not in {"skipped"})
        return {
            "ok": True,
            "clientId": duplicate_client_id,
            "projectId": None,  # le projet existant sera trouvé par l'endpoint CRM
            "isDuplicate": True,
            "submissionId": submission_id,
            "sms": sms_result,
            "message": f"Simulation ajoutée au prospect existant ({first_name} {last_name}).",
        }

    # Créer le client CRM
    from backend.schemas import ClientCreate
    from backend.services import create_client
    from backend.models import ClientType as _ClientType

    client_data = ClientCreate(
        prenom=first_name,
        nom=last_name,
        telephone_principal=phone,
        email_principal=email,
        type_client=_ClientType.PARTICULIER,
    )
    try:
        result = create_client(db, client_data)
    except Exception as err:
        raise HTTPException(status_code=500, detail=f"Erreur création prospect CRM: {err}") from None

    # result est un objet ORM Client
    client_id = result.id
    project_id: str | None = None
    try:
        project_id = result.etudes[0].projet.id if result.etudes else None
    except Exception:
        pass

    # Mettre à jour l'adresse si disponible
    if address and client_id:
        try:
            from backend.services import update_project_address
            from backend.schemas import AddressUpdate

            postal_code = simulation_snapshot.get("postalCode")
            city = simulation_snapshot.get("city")
            addr_update = AddressUpdate(
                ligne_principale=address,
                code_postal=postal_code,
                commune=city,
                latitude=float(body.get("latitude") or 0) or None,
                longitude=float(body.get("longitude") or 0) or None,
            )
            if project_id:
                update_project_address(db, project_id, addr_update)
        except Exception:
            pass  # Adresse non bloquante

    # Stocker le snapshot simulation dans validated_fields_json + profil CRM
    if client_id:
        try:
            import json as _json2
            profile = db.execute(
                select(CrmClientProfile).where(CrmClientProfile.client_id == client_id).limit(1)
            ).scalar_one_or_none()
            if profile is None:
                profile = CrmClientProfile(client_id=client_id)
                db.add(profile)
            annual_consumption = simulation_snapshot.get("annualConsumptionKwh")
            profile.annual_consumption_kwh = 0 if annual_consumption in (None, "") else int(annual_consumption)
            profile.housing_type = str(simulation_snapshot.get("roofType") or "").capitalize() or None
            profile.meter_type = "Monophasee" if simulation_snapshot.get("phasing") == "mono" else "Triphasee" if simulation_snapshot.get("phasing") == "tri" else None
            profile.notes = sim_notes
            profile.lead_origin = "simulateur-solaire"
            profile.last_updated_by = "simulator-v1"
            profile.workflow_status = "À rappeler" if callback_requested else "Nouveau"
            simulation_snapshot["remoteSimulatorProspectId"] = str(
                simulation_snapshot.get("remoteSimulatorProspectId") or client_id
            )
            # Stocker le snapshot JSON complet (avec historique simulations)
            profile.validated_fields_json = _json2.dumps(
                {**simulation_snapshot, "simulations": [simulation_snapshot]},
                ensure_ascii=False
            )
            profile.date_modification = datetime.now(timezone.utc)
            db.commit()
        except Exception:
            pass  # Profil non bloquant

    sms_result = _trigger_simulator_sms_v1(submission_id=submission_id, phone=phone, first_name=first_name)
    _persist_simulator_sms_result_v1(db, client_id, sms_result)
    logger.info("[SIMULATOR_SUBMISSION] submissionId=%s created=true phonePresent=%s phoneNormalized=%s crmSync=true smsRequested=%s", submission_id, bool(phone), _mask_phone_v1(phone), sms_result.get("status") not in {"skipped"})
    return {
        "ok": True,
        "clientId": client_id,
        "projectId": project_id,
        "isDuplicate": False,
        "submissionId": submission_id,
        "sms": sms_result,
        "message": f"Prospect {first_name} {last_name} enregistré avec succès.",
        "simulationData": {
            "powerKwc": simulation_snapshot.get("powerKwc"),
            "annualProductionKwh": simulation_snapshot.get("annualProductionKwh"),
            "priceTtc": simulation_snapshot.get("priceTtc"),
        },
    }


@router.post(
    "/crm/workflow/v4/clients/{client_id}/trigger-signed-quote",
    response_model=CrmV4TriggerWorkflowResponse,
    tags=["crm-workflow-v4"],
)
def trigger_signed_quote_workflow_route(
    client_id: str,
    request: CrmV4TriggerWorkflowRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmV4TriggerWorkflowResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = trigger_signed_quote_workflow_v4(
            db,
            client_id=client_id,
            user_name=request.userName,
            source="CRM_V4_MANUAL",
        )
        return CrmV4TriggerWorkflowResponse(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.get(
    "/crm/workflow/v4/clients/{client_id}/timeline",
    response_model=CrmV4TimelineResponse,
    tags=["crm-workflow-v4"],
)
def crm_timeline_v4_route(
    client_id: str,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmV4TimelineResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = get_client_timeline_v4(db, client_id)
        return CrmV4TimelineResponse(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.get("/crm/workflow/v4/reminders", response_model=CrmV4RemindersResponse, tags=["crm-workflow-v4"])
def crm_reminders_v4_route(
    client_id: str | None = Query(default=None),
    status_filter: str | None = Query(default=None),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmV4RemindersResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = list_reminders_v4(db, client_id=client_id, status=status_filter)
    return CrmV4RemindersResponse(**payload)


@router.post(
    "/crm/workflow/v4/clients/{client_id}/payment-link",
    response_model=CrmV4CreatePaymentLinkResponse,
    tags=["crm-workflow-v4"],
)
def crm_payment_link_v4_route(
    client_id: str,
    request: CrmV4CreatePaymentLinkRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmV4CreatePaymentLinkResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = create_payment_link_v4(
            db,
            client_id=client_id,
            amount=request.amount,
            channel=request.channel,
            payment_id=request.paymentId,
        )
        return CrmV4CreatePaymentLinkResponse(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.post(
    "/crm/workflow/v4/clients/{client_id}/invoice-placeholder",
    response_model=CrmV4CreateInvoiceResponse,
    tags=["crm-workflow-v4"],
)
def crm_invoice_placeholder_v4_route(
    client_id: str,
    request: CrmV4CreateInvoiceRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmV4CreateInvoiceResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = create_invoice_placeholder_v4(
            db,
            client_id=client_id,
            invoice_type=request.invoiceType,
            amount_ttc=request.amountTtc,
            amount_ht=request.amountHt,
        )
        return CrmV4CreateInvoiceResponse(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.get("/crm/workflow/v4/dashboard/direction", response_model=CrmV4DirectionDashboardResponse, tags=["crm-workflow-v4"])
def crm_direction_dashboard_v4_route(
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmV4DirectionDashboardResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = get_direction_dashboard_v4(db)
    return CrmV4DirectionDashboardResponse(**payload)


@router.get("/crm/workflow/v4/reports/{report_type}", response_model=CrmV4ReportResponse, tags=["crm-workflow-v4"])
def crm_reports_v4_route(
    report_type: str,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmV4ReportResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = get_reports_overview_v4(db, report_type)
        return CrmV4ReportResponse(**payload)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None


@router.post("/crm/workflow/v4/security/permission-snapshot", response_model=CrmV4PermissionSnapshotResponse, tags=["crm-workflow-v4"])
def crm_permission_snapshot_v4_route(
    request: CrmV4PermissionSnapshotRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmV4PermissionSnapshotResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = capture_permission_snapshot_v4(db, actor=request.actor, permissions=request.permissions)
    return CrmV4PermissionSnapshotResponse(**payload)


@router.get("/crm/workflow/v4/security/journal", response_model=CrmV4SecurityJournalResponse, tags=["crm-workflow-v4"])
def crm_security_journal_v4_route(
    limit: int = Query(default=50, ge=1, le=200),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmV4SecurityJournalResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = get_security_journal_v4(db, limit=limit)
    return CrmV4SecurityJournalResponse(**payload)


@router.post("/crm/workflow/v4/security/backup", response_model=CrmV4BackupRegisterResponse, tags=["crm-workflow-v4"])
def crm_backup_register_v4_route(
    request: CrmV4BackupRegisterRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmV4BackupRegisterResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    payload = register_backup_snapshot_v4(
        db,
        created_by=request.createdBy,
        file_path=request.filePath,
        file_size_bytes=request.fileSizeBytes,
    )
    return CrmV4BackupRegisterResponse(**payload)


@router.get("/crm/workflow/v4/security/backup", response_model=CrmV4BackupStatusResponse, tags=["crm-workflow-v4"])
def crm_backup_status_v4_route(
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmV4BackupStatusResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = get_backup_status_v4(db)
    return CrmV4BackupStatusResponse(**payload)


@router.get("/crm/billing/overview", response_model=CrmBillingOverviewResponse, tags=["crm-billing"])
def crm_billing_overview_route(
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmBillingOverviewResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = billing_overview(db)
    return CrmBillingOverviewResponse(**payload)


@router.post("/crm/maintenance/classification/repair", response_model=CrmMaintenanceRepairResponse, tags=["crm-maintenance"])
def crm_maintenance_repair_route(
    request: CrmMaintenanceRepairRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmMaintenanceRepairResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    payload = repair_crm_imported_document_classification(db, dry_run=bool(request.dryRun))
    return CrmMaintenanceRepairResponse(**payload)


@router.get("/crm/maintenance/classification/history", response_model=CrmMaintenanceRunsHistoryResponse, tags=["crm-maintenance"])
def crm_maintenance_history_route(
    limit: int = Query(default=20, ge=1, le=100),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> CrmMaintenanceRunsHistoryResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = maintenance_runs_history(db, limit=limit)
    return CrmMaintenanceRunsHistoryResponse(**payload)


@router.get("/crm/digital-twin/validation-center/v1/rows", response_model=ValidationCenterRowsResponse, tags=["crm-digital-twin-validation"])
def crm_digital_twin_validation_rows_route(
    severity: str | None = Query(default=None),
    dossier: str | None = Query(default=None),
    composant: str | None = Query(default=None),
    source: str | None = Query(default=None),
    gap_type: str | None = Query(default=None, alias="gapType"),
    validation_status: str | None = Query(default=None, alias="validationStatus"),
    x_sctd_permissions: str | None = Header(default=None),
) -> ValidationCenterRowsResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = list_validation_rows_v1(
        {
            "severity": severity,
            "dossier": dossier,
            "composant": composant,
            "source": source,
            "gapType": gap_type,
            "validationStatus": validation_status,
        }
    )
    return ValidationCenterRowsResponse(**payload)


@router.post("/crm/digital-twin/validation-center/v1/rows/{row_id}/decision", response_model=ValidationCenterDecisionResponse, tags=["crm-digital-twin-validation"])
def crm_digital_twin_validation_decision_route(
    row_id: str,
    request: ValidationCenterDecisionRequest,
    x_sctd_permissions: str | None = Header(default=None),
) -> ValidationCenterDecisionResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = decide_validation_row_v1(row_id, request.model_dump())
        return ValidationCenterDecisionResponse(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None


@router.post("/crm/digital-twin/validation-center/v1/batch-decision", response_model=ValidationCenterBatchDecisionResponse, tags=["crm-digital-twin-validation"])
def crm_digital_twin_validation_batch_decision_route(
    request: ValidationCenterBatchDecisionRequest,
    x_sctd_permissions: str | None = Header(default=None),
) -> ValidationCenterBatchDecisionResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = batch_decide_validation_rows_v1(request.model_dump())
        return ValidationCenterBatchDecisionResponse(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None


@router.get("/crm/digital-twin/validation-center/v1/history", response_model=ValidationCenterHistoryResponse, tags=["crm-digital-twin-validation"])
def crm_digital_twin_validation_history_route(
    limit: int = Query(default=200, ge=1, le=2000),
    x_sctd_permissions: str | None = Header(default=None),
) -> ValidationCenterHistoryResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = get_validation_history_v1(limit=limit)
    return ValidationCenterHistoryResponse(**payload)


@router.get("/crm/digital-twin/validation-center/v1/report", response_model=ValidationCenterReportResponse, tags=["crm-digital-twin-validation"])
def crm_digital_twin_validation_report_route(
    format_name: str = Query(default="json", alias="format"),
    x_sctd_permissions: str | None = Header(default=None),
) -> ValidationCenterReportResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = build_final_validation_report_v1(format_name)
        return ValidationCenterReportResponse(**payload)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None


@router.get("/projets/{project_id}", response_model=ProjectRead, tags=["projets"])
def read_project(project_id: str, db: Session = Depends(get_db)) -> ProjectRead:
    try:
        return get_project(db, project_id)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.patch("/projets/{project_id}/adresse", response_model=ProjectRead, tags=["projets"])
def update_address(project_id: str, payload: AddressUpdate, db: Session = Depends(get_db)) -> ProjectRead:
    try:
        return update_project_address(db, project_id, payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.put("/projets/{project_id}/gps/correction", response_model=ProjectRead, tags=["cartographie"])
def correct_gps(project_id: str, payload: GpsUpdate, db: Session = Depends(get_db)) -> ProjectRead:
    try:
        return correct_project_gps(db, project_id, payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.post("/projets/{project_id}/gps/validation", response_model=ProjectRead, tags=["cartographie"])
def validate_gps(project_id: str, db: Session = Depends(get_db)) -> ProjectRead:
    try:
        return validate_project_gps(db, project_id)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None


@router.get("/internal/projects/{project_id}/state", response_model=ProjectStateResponseV1, tags=["project-orchestrator-v1"])
def internal_project_state_route(
    project_id: str,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ProjectStateResponseV1:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = get_project_state_v1(db, project_id)
        return ProjectStateResponseV1(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.patch("/internal/projects/{project_id}/state", response_model=ProjectOrchestratorActionResponseV1, tags=["project-orchestrator-v1"])
def internal_project_patch_route(
    project_id: str,
    request: ProjectStatePatchRequestV1,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ProjectOrchestratorActionResponseV1:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = apply_project_state_patch_v1(
            db,
            project_id=project_id,
            source_module=request.sourceModule,
            event_type=request.eventType,
            actor=request.actor,
            changes=request.changes,
            payload=request.payload,
        )
        return ProjectOrchestratorActionResponseV1(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.post("/internal/projects/{project_id}/pdf-generated", tags=["project-orchestrator-v1"])
def internal_project_pdf_generated_route(
    project_id: str,
    actor: str = Query(default="system"),
    quote_id: str = Query(default=""),
    quote_reference: str = Query(default=""),
    quote_version: int = Query(default=1, ge=1),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Enregistre qu'un dossier PDF vient d'etre genere pour ce projet (classement Devis enregistres)."""
    _require_permission("crm.clients.update", x_sctd_permissions)
    from backend.models import ProjectEventV1

    project = db.execute(select(Projet).where(Projet.id == project_id).limit(1)).scalar_one_or_none()
    if project is None:
        raise HTTPException(status_code=404, detail="Projet introuvable.")

    event = ProjectEventV1(
        project_id=project_id,
        event_type="pdf.generated",
        source_module="pdf-engine",
        actor=actor,
        payload_json=json.dumps({
            "quoteId": str(quote_id or "").strip(),
            "quoteReference": str(quote_reference or "").strip(),
            "quoteVersion": int(quote_version),
        }),
        state_version=0,
    )
    db.add(event)
    db.commit()
    db.refresh(event)
    return {"ok": True, "projectId": project_id, "generatedAt": event.created_at.isoformat()}


@router.post("/internal/projects/{project_id}/workflow/sign-quote", response_model=ProjectOrchestratorActionResponseV1, tags=["project-orchestrator-v1"])
def internal_sign_quote_route(
    project_id: str,
    actor: str = Query(default="system"),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ProjectOrchestratorActionResponseV1:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = sign_quote_workflow_v1(db, project_id=project_id, actor=actor)
        return ProjectOrchestratorActionResponseV1(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.get("/internal/projects/{project_id}/timeline", response_model=ProjectTimelineResponseV1, tags=["project-orchestrator-v1"])
def internal_timeline_route(
    project_id: str,
    limit: int = Query(default=200, ge=1, le=500),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ProjectTimelineResponseV1:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = get_project_timeline_v1(db, project_id, limit=limit)
    return ProjectTimelineResponseV1(**payload)


@router.get("/internal/projects/{project_id}/tasks", response_model=ProjectTasksResponseV1, tags=["project-orchestrator-v1"])
def internal_tasks_route(
    project_id: str,
    role: str | None = Query(default=None),
    user_id: str | None = Query(default=None),
    include_closed: bool = Query(default=False),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ProjectTasksResponseV1:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = get_project_tasks_v1(
        db,
        project_id=project_id,
        role=role,
        user_id=user_id,
        include_closed=include_closed,
    )
    return ProjectTasksResponseV1(**payload)


@router.get("/internal/projects/{project_id}/notifications", response_model=ProjectNotificationsResponseV1, tags=["project-orchestrator-v1"])
def internal_notifications_route(
    project_id: str,
    role: str | None = Query(default=None),
    user_id: str | None = Query(default=None),
    only_unread: bool = Query(default=True),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ProjectNotificationsResponseV1:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = get_project_notifications_v1(
        db,
        project_id=project_id,
        role=role,
        user_id=user_id,
        only_unread=only_unread,
    )
    return ProjectNotificationsResponseV1(**payload)


@router.get("/internal/dashboard/direction", response_model=ProjectDashboardDirectionResponseV1, tags=["project-orchestrator-v1"])
def internal_direction_dashboard_route(
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ProjectDashboardDirectionResponseV1:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = build_direction_dashboard_v1(db)
    return ProjectDashboardDirectionResponseV1(**payload)


@router.get("/internal/projects/{project_id}/dashboard/poseur", response_model=ProjectDashboardInstallerResponseV1, tags=["project-orchestrator-v1"])
def internal_installer_dashboard_route(
    project_id: str,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ProjectDashboardInstallerResponseV1:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = build_installer_dashboard_v1(db, project_id)
        return ProjectDashboardInstallerResponseV1(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.get("/internal/projects/{project_id}/dashboard/comptabilite", response_model=ProjectDashboardAccountingResponseV1, tags=["project-orchestrator-v1"])
def internal_accounting_dashboard_route(
    project_id: str,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ProjectDashboardAccountingResponseV1:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = build_accounting_dashboard_v1(db, project_id)
        return ProjectDashboardAccountingResponseV1(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.get("/internal/docs/technical", response_model=ProjectTechnicalDocumentationResponseV1, tags=["project-orchestrator-v1"])
def internal_technical_docs_route(
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ProjectTechnicalDocumentationResponseV1:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = generate_technical_documentation_v1(db)
    return ProjectTechnicalDocumentationResponseV1(**payload)


@router.get("/extensions/crm-v2/projects/{project_id}/client-sheet", response_model=ClientSheetReadResponseV2, tags=["erp-v2-extensions"])
def crm_v2_client_sheet_route(
    project_id: str,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ClientSheetReadResponseV2:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = get_client_sheet_v2(db, project_id)
        return ClientSheetReadResponseV2(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.patch("/extensions/crm-v2/projects/{project_id}/client-sheet/{tab_key}", response_model=ClientSheetTabPatchResponseV2, tags=["erp-v2-extensions"])
def crm_v2_client_sheet_patch_route(
    project_id: str,
    tab_key: str,
    request: ClientSheetTabPatchRequestV2,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ClientSheetTabPatchResponseV2:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = patch_client_sheet_tab_v2(
            db,
            project_id=project_id,
            tab_key=tab_key,
            actor=request.actor,
            payload=request.payload,
        )
        return ClientSheetTabPatchResponseV2(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None


@router.get(
    "/extensions/single-line-v2/projects/{project_id}/digital-twin",
    response_model=SingleLineTwinBuildResponseV1,
    tags=["erp-v2-extensions"],
)
def single_line_v2_build_route(
    project_id: str,
    rebuild: bool = Query(default=False),
    actor: str = Query(default="system"),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> SingleLineTwinBuildResponseV1:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = build_digital_twin_electrical_v1(db, project_id=project_id, actor=actor, rebuild=bool(rebuild))
        return SingleLineTwinBuildResponseV1(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.post(
    "/extensions/single-line-v2/projects/{project_id}/ai/explain",
    response_model=SingleLineTwinExplainResponseV1,
    tags=["erp-v2-extensions"],
)
def single_line_v2_explain_route(
    project_id: str,
    request: SingleLineTwinExplainRequestV1,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> SingleLineTwinExplainResponseV1:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = explain_digital_twin_v1(
        db,
        project_id=project_id,
        equipment_id=request.equipmentId,
        question=request.question,
        actor=request.actor,
    )
    return SingleLineTwinExplainResponseV1(**payload)


@router.patch(
    "/extensions/single-line-v2/projects/{project_id}/overrides",
    response_model=SingleLineTwinOverridePatchResponseV1,
    tags=["erp-v2-extensions"],
)
def single_line_v2_overrides_route(
    project_id: str,
    request: SingleLineTwinOverridePatchRequestV1,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> SingleLineTwinOverridePatchResponseV1:
    _require_permission("crm.clients.update", x_sctd_permissions)
    payload = patch_digital_twin_overrides_v1(
        db,
        project_id=project_id,
        actor=request.actor,
        overrides=request.overrides,
    )
    return SingleLineTwinOverridePatchResponseV1(**payload)


@router.get(
    "/extensions/single-line-v2/projects/{project_id}/equipment/{equipment_id}",
    response_model=SingleLineTwinEquipmentResponseV1,
    tags=["erp-v2-extensions"],
)
def single_line_v2_equipment_route(
    project_id: str,
    equipment_id: str,
    actor: str = Query(default="system"),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> SingleLineTwinEquipmentResponseV1:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = get_digital_twin_equipment_v1(db, project_id=project_id, equipment_id=equipment_id, actor=actor)
        return SingleLineTwinEquipmentResponseV1(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.get(
    "/extensions/single-line-v2/projects/{project_id}/deliverables-integration",
    response_model=SingleLineTwinDeliverablesIntegrationResponseV1,
    tags=["erp-v2-extensions"],
)
def single_line_v2_deliverables_integration_route(
    project_id: str,
    rebuild: bool = Query(default=False),
    actor: str = Query(default="system"),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> SingleLineTwinDeliverablesIntegrationResponseV1:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = build_digital_twin_deliverables_v1(db, project_id=project_id, actor=actor, rebuild=bool(rebuild))
    return SingleLineTwinDeliverablesIntegrationResponseV1(**payload)


@router.get(
    "/extensions/single-line-v2/projects/{project_id}/single-source-validation",
    response_model=SingleLineTwinSingleSourceValidationResponseV1,
    tags=["erp-v2-extensions"],
)
def single_line_v2_single_source_validation_route(
    project_id: str,
    rebuild: bool = Query(default=False),
    actor: str = Query(default="system"),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> SingleLineTwinSingleSourceValidationResponseV1:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = validate_digital_twin_single_source_v1(db, project_id=project_id, actor=actor, rebuild=bool(rebuild))
    return SingleLineTwinSingleSourceValidationResponseV1(**payload)


@router.post(
    "/extensions/dp-mairie-v1/projects/{project_id}/prepare",
    tags=["erp-v2-extensions"],
)
def dp_mairie_v1_prepare_route(
    project_id: str,
    payload: dict[str, Any] | None = None,
    actor: str = Query(default="system"),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    body = payload if isinstance(payload, dict) else {}
    try:
        preparation = run_predictive_dp_preparation_v1(
            db,
            project_id=project_id,
            actor=actor,
            reason=str(body.get("reason") or "manual-prepare"),
            force=bool(body.get("force") is True),
        )
        return {
            "ok": True,
            "projectId": project_id,
            "preparation": preparation,
        }
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.post(
    "/extensions/dp-mairie-v1/projects/{project_id}/generate",
    tags=["erp-v2-extensions"],
)
def dp_mairie_v1_generate_route(
    project_id: str,
    actor: str = Query(default="system"),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        return generate_dp_mairie_v1(db, project_id=project_id, actor=actor)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


def _raise_mapped_communication_error(error: Exception) -> None:
    if isinstance(error, BrevoServiceError):
        raise HTTPException(status_code=error.status_code, detail={"code": error.code, "message": str(error)}) from None
    if isinstance(error, ValueError):
        raise HTTPException(status_code=400, detail=str(error)) from None
    logger.exception("Erreur communications sortantes", exc_info=error)
    raise HTTPException(status_code=502, detail="Erreur technique communications sortantes.") from None


def _clean_string(value: Any) -> str:
    return str(value or "").strip()


def _to_int(value: Any, fallback: int = 0) -> int:
    try:
        return int(value)
    except Exception:
        return fallback


def _to_bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    return str(value or "").strip().lower() in {"1", "true", "yes", "on"}


def _build_study_preview_payload(payload: dict[str, Any]) -> dict[str, Any]:
    service = get_brevo_transactional_service()
    config_payload = service.config_status().to_public_payload()

    client_name = _clean_string(payload.get("clientName"))
    client_email = _clean_string(payload.get("clientEmail")).lower()
    client_phone = _clean_string(payload.get("clientPhone"))
    quote_reference = _clean_string(payload.get("quoteReference"))
    quote_version = max(1, _to_int(payload.get("quoteVersion"), 1))
    pdf_filename = _clean_string(payload.get("pdfFilename"))
    pdf_size = max(0, _to_int(payload.get("pdfSize"), 0))
    pdf_mime_type = _clean_string(payload.get("pdfMimeType") or "application/pdf")
    email_subject = _clean_string(payload.get("emailSubject"))
    email_text = _clean_string(payload.get("emailText"))
    sms_text = _clean_string(payload.get("smsText"))
    send_email = _to_bool(payload.get("sendEmail", True))
    send_sms_after_email = _to_bool(payload.get("sendSmsAfterEmail", True))

    warnings: list[str] = []
    blockers: list[str] = []

    if not pdf_filename:
        blockers.append("PDF manquant: nom de fichier introuvable.")
    if pdf_size <= 0:
        blockers.append("PDF manquant ou vide: taille invalide.")
    if pdf_mime_type.lower() != "application/pdf":
        blockers.append("MIME PDF invalide: application/pdf requis.")
    if not quote_reference:
        blockers.append("Référence devis manquante.")
    if not client_email:
        warnings.append("Adresse e-mail client non renseignée: canal e-mail désactivé.")
        send_email = False
    if not client_phone:
        warnings.append("Téléphone client non renseigné: canal SMS désactivé.")
        send_sms_after_email = False

    sms_metrics = service.build_sms_metrics(sms_text)
    if send_sms_after_email and sms_metrics["length"] <= 0:
        warnings.append("Texte SMS vide: le SMS sera désactivé.")
        send_sms_after_email = False

    return {
        "ok": len(blockers) == 0,
        "blockers": blockers,
        "warnings": warnings,
        "config": config_payload,
        "preview": {
            "clientName": client_name,
            "clientEmail": client_email,
            "clientPhone": client_phone,
            "quoteReference": quote_reference,
            "quoteVersion": quote_version,
            "pdfFilename": pdf_filename,
            "pdfSize": pdf_size,
            "pdfMimeType": pdf_mime_type,
            "emailSubject": email_subject,
            "emailText": email_text,
            "smsText": sms_text,
            "sendEmail": send_email,
            "sendSmsAfterEmail": send_sms_after_email,
            "smsMetrics": sms_metrics,
        },
    }


def _serialize_transmission_row(row: StudyTransmissionV1) -> dict[str, Any]:
    return {
        "sendId": row.send_id,
        "projectId": row.project_id,
        "clientId": row.client_id,
        "quoteReference": row.quote_reference,
        "quoteVersion": row.quote_version,
        "pdfFilename": row.pdf_filename,
        "pdfSha256": row.pdf_sha256,
        "originalEmailRecipient": row.original_email_recipient,
        "actualEmailRecipient": row.actual_email_recipient,
        "emailSubject": row.email_subject,
        "emailStatus": row.email_status,
        "brevoEmailMessageId": row.brevo_email_message_id,
        "originalSmsRecipient": row.original_sms_recipient,
        "actualSmsRecipient": row.actual_sms_recipient,
        "smsStatus": row.sms_status,
        "brevoSmsMessageId": row.brevo_sms_message_id,
        "communicationMode": row.communication_mode,
        "sentAt": row.sent_at.isoformat() if row.sent_at else None,
        "sentBy": row.sent_by,
        "errorCode": row.error_code,
        "errorMessage": row.error_message,
    }


@router.get("/communications/config/status", tags=["communications"])
def communications_config_status_route(
    x_sctd_permissions: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_permission("crm.clients.read", x_sctd_permissions)
    service = get_brevo_transactional_service()
    return service.status_snapshot()


def _is_local_hostname(value: str) -> bool:
    host = _clean_string(value).lower()
    return host in {"", "127.0.0.1", "localhost"}


def _resolve_public_simulator_url() -> str:
    configured = _clean_string(getattr(settings, "public_simulator_url", ""))
    if configured and not (configured.startswith("http://127.0.0.1") or configured.startswith("http://localhost") or configured.startswith("https://127.0.0.1") or configured.startswith("https://localhost")):
        return configured

    base = _clean_string(getattr(settings, "frontend_base_url", ""))
    if base:
        try:
            parsed = urlparse(base)
            if parsed.scheme in {"http", "https"} and not _is_local_hostname(parsed.hostname or ""):
                return f"{base.rstrip('/')}/simulateur"
        except Exception:
            pass

    return "https://sctd-simulateur.onrender.com/simulateur"


def _build_direct_message(civility: str, simulator_url: str) -> str:
    greeting = "Bonjour,"
    if civility == "Monsieur":
        greeting = "Monsieur,"
    elif civility == "Madame":
        greeting = "Madame,"

    return "\n".join([
        greeting,
        "",
        "Voici le lien nous permettant de récupérer les informations nécessaires à la réalisation de votre étude-devis :",
        "",
        simulator_url,
        "",
        "Cordialement,",
        "Denis",
        "contact@sctd.fr",
        "06 50 55 99 98",
    ])


def _build_direct_sms_message(civility: str, simulator_url: str) -> str:
    greeting = "Bonjour,"
    if civility == "Monsieur":
        greeting = "Monsieur,"
    elif civility == "Madame":
        greeting = "Madame,"

    return "\n".join([
        greeting,
        "",
        "Voici le lien pour nous transmettre les informations nécessaires à votre étude-devis :",
        simulator_url,
        "",
        "Cordialement,",
        "Denis - SCTD",
        "06 50 55 99 98",
    ])


@router.get("/communications/direct/config", tags=["communications"])
def communications_direct_config_route(
    x_sctd_permissions: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_permission("crm.clients.read", x_sctd_permissions)
    service = get_brevo_transactional_service()
    snapshot = service.status_snapshot()
    simulator_url = _resolve_public_simulator_url()
    return {
        "ok": True,
        "publicSimulatorUrl": simulator_url,
        "emailApiAvailable": bool(snapshot.get("emailEnabled") and snapshot.get("senderCheck", {}).get("verified")),
        "smsApiAvailable": bool(snapshot.get("smsEnabled") and snapshot.get("smsAvailable")),
        "communicationMode": _clean_string(snapshot.get("communicationMode") or ""),
    }


@router.post("/communications/direct/send", tags=["communications"])
def communications_direct_send_route(
    payload: dict[str, Any],
    x_sctd_permissions: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    service = get_brevo_transactional_service()

    civility = _clean_string(payload.get("civility"))
    email = _clean_string(payload.get("email"))
    phone = _clean_string(payload.get("phone"))
    send_email = _to_bool(payload.get("sendEmail", False))
    send_sms = _to_bool(payload.get("sendSms", False))

    if not send_email and not send_sms:
        raise BrevoServiceError("Aucun canal sélectionné.", "NO_CHANNEL_SELECTED", 400)

    simulator_url = _resolve_public_simulator_url()
    if not simulator_url:
        raise BrevoServiceError("L'URL publique du simulateur SCTD n'est pas configurée.", "PUBLIC_SIMULATOR_URL_MISSING", 400)

    message = _build_direct_message(civility, simulator_url)
    sms_message = _build_direct_sms_message(civility, simulator_url)
    service.assert_no_local_url(message, "Message direct")
    service.assert_no_local_url(sms_message, "Message SMS direct")

    email_result: dict[str, Any] = {
        "status": "not_requested",
        "message": "Canal e-mail non sélectionné.",
    }
    sms_result: dict[str, Any] = {
        "status": "not_requested",
        "message": "Canal SMS non sélectionné.",
    }

    if send_email:
        if not email:
            raise BrevoServiceError("Adresse e-mail manquante.", "EMAIL_MISSING", 400)
        email_result = service.send_simple_email(
            to_email=email,
            subject="Votre étude-devis photovoltaïque SCTD",
            text_content=message,
        )

    if send_sms:
        if not phone:
            raise BrevoServiceError("Numéro de téléphone manquant.", "PHONE_MISSING", 400)
        sms_result = service.send_transactional_sms(
            to_phone=phone,
            content=sms_message,
        )

    return {
        "ok": True,
        "publicSimulatorUrl": simulator_url,
        "email": email_result,
        "sms": sms_result,
        "communicationMode": service.communication_mode,
    }


@router.post("/direct-send/email", tags=["communications"])
def direct_send_email_route(
    payload: dict[str, Any],
    x_sctd_permissions: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    service = get_brevo_transactional_service()

    civility = _clean_string(payload.get("civility"))
    email = _clean_string(payload.get("email"))
    if not email:
        raise BrevoServiceError("Adresse e-mail manquante.", "EMAIL_MISSING", 400)

    simulator_url = _resolve_public_simulator_url()
    if not simulator_url:
        raise BrevoServiceError("L'URL publique du simulateur SCTD n'est pas configurée.", "PUBLIC_SIMULATOR_URL_MISSING", 400)

    message = _build_direct_message(civility, simulator_url)
    service.assert_no_local_url(message, "Message direct")

    email_result = service.send_simple_email(
        to_email=email,
        subject="Votre étude-devis photovoltaïque SCTD",
        text_content=message,
    )

    return {
        "ok": True,
        "publicSimulatorUrl": simulator_url,
        "email": email_result,
        "communicationMode": service.communication_mode,
    }


@router.post("/direct-send/sms", tags=["communications"])
def direct_send_sms_route(
    payload: dict[str, Any],
    x_sctd_permissions: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    service = get_brevo_transactional_service()

    civility = _clean_string(payload.get("civility"))
    phone = _clean_string(payload.get("phone"))
    if not phone:
        raise BrevoServiceError("Numéro de téléphone manquant.", "PHONE_MISSING", 400)

    simulator_url = _resolve_public_simulator_url()
    if not simulator_url:
        raise BrevoServiceError("L'URL publique du simulateur SCTD n'est pas configurée.", "PUBLIC_SIMULATOR_URL_MISSING", 400)

    sms_message = _build_direct_sms_message(civility, simulator_url)
    service.assert_no_local_url(sms_message, "Message SMS direct")

    sms_result = service.send_transactional_sms(
        to_phone=phone,
        content=sms_message,
    )

    return {
        "ok": True,
        "publicSimulatorUrl": simulator_url,
        "sms": sms_result,
        "communicationMode": service.communication_mode,
    }


@router.post("/communications/study/preview", tags=["communications"])
def communications_study_preview_route(
    payload: dict[str, Any],
    x_sctd_permissions: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_permission("crm.clients.read", x_sctd_permissions)
    return _build_study_preview_payload(payload)


@router.get("/communications/projects/{project_id}/history", tags=["communications"])
def communications_project_history_route(
    project_id: str,
    limit: int = Query(default=50, ge=1, le=200),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _require_permission("crm.clients.read", x_sctd_permissions)
    rows = db.execute(
        select(StudyTransmissionV1)
        .where(StudyTransmissionV1.project_id == project_id)
        .order_by(StudyTransmissionV1.sent_at.desc())
        .limit(limit)
    ).scalars().all()
    return {
        "items": [_serialize_transmission_row(row) for row in rows],
    }


@router.post("/communications/study/send", tags=["communications"])
def communications_study_send_route(
    payload: dict[str, Any],
    x_sctd_user_id: str | None = Header(default=None),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    actor = _clean_string(x_sctd_user_id or "study-quote-ui") or "study-quote-ui"
    service = get_brevo_transactional_service()

    try:
        preview = _build_study_preview_payload(payload)
        if not preview.get("ok"):
            raise BrevoServiceError("Prévisualisation invalide: corrigez les champs bloquants.", "PREVIEW_BLOCKED", 400)

        preview_data = preview["preview"]
        raw_project_id = _clean_string(payload.get("projectId"))
        raw_quote_id = _clean_string(payload.get("quoteId"))
        raw_quote_reference = _clean_string(payload.get("quoteReference"))
        raw_pdf_filename = _clean_string(payload.get("pdfFilename"))
        project_id = raw_project_id or None
        client_id = _clean_string(payload.get("clientId")) or None

        logger.info(
            "[COMM SEND DEBUG][BACK] received payload projectId=%s quoteId=%s quoteReference=%s clientId=%s pdfFilename=%s",
            raw_project_id or "<empty>",
            raw_quote_id or "<empty>",
            raw_quote_reference or "<empty>",
            client_id or "<empty>",
            raw_pdf_filename or "<empty>",
        )

        project: Projet | None = None
        project_lookup_method = "none"
        if project_id:
            looks_like_uuid = bool(PROJECT_UUID_RE.match(project_id))
            project_lookup_method = "id"
            project = db.execute(
                select(Projet)
                .options(joinedload(Projet.client))
                .where(Projet.id == project_id)
            ).scalar_one_or_none()
            logger.info(
                "[COMM SEND DEBUG][BACK] lookup method=%s projectId=%s found=%s",
                project_lookup_method,
                project_id,
                bool(project),
            )

            if project is None and not looks_like_uuid:
                project_lookup_method = "reference"
                project = db.execute(
                    select(Projet)
                    .options(joinedload(Projet.client))
                    .where(Projet.reference == project_id)
                ).scalar_one_or_none()
                logger.info(
                    "[COMM SEND DEBUG][BACK] lookup method=%s reference=%s found=%s",
                    project_lookup_method,
                    project_id,
                    bool(project),
                )
                if project is not None:
                    project_id = str(project.id)

            if project is None:
                reason = "projectId not found by id"
                if not looks_like_uuid:
                    reason = "projectId is not UUID and no project matched by reference"
                logger.warning(
                    "[COMM SEND DEBUG][BACK] project not found projectId=%s method=%s reason=%s",
                    raw_project_id,
                    project_lookup_method,
                    reason,
                )
                raise BrevoServiceError(
                    f"Projet introuvable ({reason}).",
                    "PROJECT_NOT_FOUND",
                    404,
                )
        else:
            logger.warning("[COMM SEND DEBUG][BACK] projectId missing (null/undefined/empty)")

        client: Client | None = None
        if client_id:
            client = db.execute(select(Client).where(Client.id == client_id)).scalar_one_or_none()
            if client is None:
                raise BrevoServiceError("Client introuvable.", "CLIENT_NOT_FOUND", 404)

        if project and client and str(project.client_id) != str(client.id):
            raise BrevoServiceError("Le client ne correspond pas au dossier projet.", "CLIENT_PROJECT_MISMATCH", 400)

        if project and client is None:
            client = project.client
            client_id = str(project.client_id)

        pdf_b64 = _clean_string(payload.get("pdfBase64"))
        if not pdf_b64:
            raise BrevoServiceError("PDF manquant: impossible d'envoyer l'étude.", "PDF_MISSING", 400)
        try:
            pdf_bytes = base64.b64decode(pdf_b64, validate=True)
        except Exception as error:
            raise BrevoServiceError("PDF invalide: base64 illisible.", "PDF_BASE64_INVALID", 400) from error
        if not pdf_bytes:
            raise BrevoServiceError("PDF vide: envoi bloqué.", "PDF_EMPTY", 400)
        if not bytes(pdf_bytes[:5]).startswith(b"%PDF-"):
            raise BrevoServiceError("Le fichier joint n'est pas un PDF valide.", "PDF_SIGNATURE_INVALID", 400)

        pdf_mime_type = _clean_string(preview_data.get("pdfMimeType") or payload.get("pdfMimeType") or "application/pdf")
        if pdf_mime_type.lower() != "application/pdf":
            raise BrevoServiceError("MIME PDF invalide: application/pdf requis.", "PDF_MIME_INVALID", 400)

        quote_reference = _clean_string(preview_data.get("quoteReference"))
        quote_version = max(1, _to_int(preview_data.get("quoteVersion"), 1))
        if not quote_reference:
            raise BrevoServiceError("Référence devis manquante.", "QUOTE_REFERENCE_MISSING", 400)

        email_subject = _clean_string(preview_data.get("emailSubject"))
        email_text = _clean_string(preview_data.get("emailText"))
        email_html = _clean_string(payload.get("emailHtml") or "").strip() or f"<p>{email_text}</p>"
        sms_text = _clean_string(preview_data.get("smsText"))

        service.assert_no_local_url(email_html, "Corps e-mail")
        service.assert_no_local_url(email_text, "Texte e-mail")
        service.assert_no_local_url(sms_text, "Texte SMS")
        for raw_url in payload.get("documentLinks") or []:
            service.assert_no_local_url(_clean_string(raw_url), "Lien documentaire")

        send_email = _to_bool(preview_data.get("sendEmail"))
        send_sms_after_email = _to_bool(preview_data.get("sendSmsAfterEmail"))

        client_email = _clean_string(preview_data.get("clientEmail") or (client.email_principal if client else ""))
        client_phone = _clean_string(preview_data.get("clientPhone") or (client.telephone_principal if client else ""))

        if not send_email and not send_sms_after_email:
            raise BrevoServiceError("Aucun canal sélectionné.", "NO_CHANNEL_SELECTED", 400)

        pdf_sha256 = service.compute_pdf_sha256(pdf_bytes)
        recipient_for_key = client_email if send_email else client_phone
        channel_for_key = "email+sms" if (send_email and send_sms_after_email) else ("email" if send_email else "sms")
        idempotency_key = _clean_string(payload.get("idempotencyKey"))
        if not idempotency_key:
            idempotency_key = "|".join([
                _clean_string(project_id or ""),
                str(quote_version),
                pdf_sha256,
                _clean_string(recipient_for_key),
                channel_for_key,
            ])

        force_resend = _to_bool(payload.get("forceResend", False))
        if force_resend:
            idempotency_key = f"{idempotency_key}|resend|{uuid4().hex[:8]}"

        existing = db.execute(
            select(StudyTransmissionV1).where(StudyTransmissionV1.idempotency_key == idempotency_key)
        ).scalar_one_or_none()
        if existing is not None:
            return {
                "ok": False,
                "alreadySent": True,
                "message": "Cette version a déjà été envoyée. Confirmez un nouvel envoi.",
                "history": _serialize_transmission_row(existing),
            }

        send_id = f"SEND-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}-{uuid4().hex[:8]}"
        pending = StudyTransmissionV1(
            send_id=send_id,
            project_id=project_id,
            client_id=client_id,
            quote_reference=quote_reference,
            quote_version=quote_version,
            pdf_filename=_clean_string(preview_data.get("pdfFilename") or "etude.pdf"),
            pdf_sha256=pdf_sha256,
            original_email_recipient=client_email or None,
            actual_email_recipient=None,
            email_subject=email_subject or None,
            email_status="pending" if send_email else "not_requested",
            original_sms_recipient=client_phone or None,
            actual_sms_recipient=None,
            sms_status="pending" if send_sms_after_email else "not_requested",
            communication_mode=service.communication_mode,
            sent_at=datetime.now(timezone.utc),
            sent_by=actor,
            idempotency_key=idempotency_key,
            metadata_json=json.dumps(
                {
                    "quoteReference": quote_reference,
                    "quoteVersion": quote_version,
                    "pdfMimeType": pdf_mime_type,
                    "smsText": sms_text,
                },
                ensure_ascii=False,
            ),
        )
        db.add(pending)
        db.commit()
        db.refresh(pending)

        email_result: dict[str, Any] = {
            "status": "not_requested",
            "message": "Canal e-mail non sélectionné.",
            "messageId": None,
        }
        sms_result: dict[str, Any] = {
            "status": "not_requested",
            "message": "Canal SMS non sélectionné.",
            "messageId": None,
        }

        if send_email:
            study_copy_email = _clean_string(payload.get("studyCopyEmail") or getattr(settings, "brevo_study_copy_email", "") or "")
            copy_enabled = bool(_to_bool(payload.get("studyCopyEnabled")) or bool(_to_bool(getattr(settings, "brevo_study_copy_email_enabled", False))) )
            if copy_enabled and study_copy_email:
                bcc_email = study_copy_email
            elif copy_enabled and getattr(settings, "brevo_study_copy_email", ""):
                bcc_email = _clean_string(getattr(settings, "brevo_study_copy_email", ""))
            else:
                bcc_email = None
            email_result = service.send_transactional_email(
                to_email=client_email,
                subject=email_subject,
                html_content=email_html,
                text_content=email_text,
                pdf_bytes=pdf_bytes,
                pdf_filename=_clean_string(preview_data.get("pdfFilename") or "etude.pdf"),
                bcc_email=bcc_email,
            )
            pending.email_status = _clean_string(email_result.get("status") or "failed")
            pending.brevo_email_message_id = _clean_string(email_result.get("messageId")) or None
            pending.actual_email_recipient = _clean_string(email_result.get("actualRecipient")) or None

        if send_sms_after_email:
            if send_email and pending.email_status != "sent":
                sms_result = {
                    "status": "skipped",
                    "message": "SMS non envoyé car l'e-mail a échoué.",
                    "messageId": None,
                }
            else:
                sms_result = service.send_transactional_sms(
                    to_phone=client_phone,
                    content=sms_text,
                )
            pending.sms_status = _clean_string(sms_result.get("status") or "failed")
            pending.brevo_sms_message_id = _clean_string(sms_result.get("messageId")) or None
            pending.actual_sms_recipient = _clean_string(sms_result.get("actualRecipient")) or None

        if send_email and pending.email_status != "sent":
            pending.error_code = "EMAIL_SEND_FAILED"
            pending.error_message = _clean_string(email_result.get("message") or "Envoi e-mail échoué")
        elif send_sms_after_email and pending.sms_status not in {"sent", "not_requested", "skipped"}:
            pending.error_code = _clean_string(sms_result.get("errorCode") or "SMS_SEND_FAILED")
            pending.error_message = _clean_string(sms_result.get("message") or "Envoi SMS échoué")
        else:
            pending.error_code = None
            pending.error_message = None

        db.add(pending)
        db.commit()
        db.refresh(pending)

        if send_email and pending.email_status != "sent":
            raise BrevoServiceError(
                _clean_string(email_result.get("message") or "Envoi e-mail échoué."),
                "EMAIL_SEND_FAILED",
                400,
            )

        return {
            "ok": True,
            "sendId": pending.send_id,
            "communicationMode": pending.communication_mode,
            "email": email_result,
            "sms": sms_result,
            "history": _serialize_transmission_row(pending),
        }
    except Exception as error:
        _raise_mapped_communication_error(error)


@router.post("/communications/study/resend-sms", tags=["communications"])
def communications_study_resend_sms_route(
    payload: dict[str, Any],
    x_sctd_user_id: str | None = Header(default=None),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _require_permission("crm.clients.update", x_sctd_permissions)
    _ = _clean_string(x_sctd_user_id or "study-quote-ui")
    service = get_brevo_transactional_service()

    try:
        send_id = _clean_string(payload.get("sendId"))
        if not send_id:
            raise BrevoServiceError("sendId manquant.", "SEND_ID_MISSING", 400)
        row = db.execute(select(StudyTransmissionV1).where(StudyTransmissionV1.send_id == send_id)).scalar_one_or_none()
        if row is None:
            raise BrevoServiceError("Transmission introuvable.", "TRANSMISSION_NOT_FOUND", 404)

        if row.email_status not in {"sent", "not_requested"}:
            raise BrevoServiceError(
                "Impossible de renvoyer le SMS tant que l'e-mail principal n'est pas en succès.",
                "SMS_RESEND_BLOCKED",
                400,
            )

        sms_text = _clean_string(payload.get("smsText"))
        if not sms_text:
            sms_text = "Bonjour, votre étude photovoltaïque SCTD Industries vient de vous être envoyée par e-mail. Pensez à vérifier vos courriers indésirables. Nous restons disponibles au 04 84 80 01 28."

        sms_result = service.send_transactional_sms(
            to_phone=_clean_string(row.original_sms_recipient or row.actual_sms_recipient),
            content=sms_text,
        )
        row.sms_status = _clean_string(sms_result.get("status") or "failed")
        row.brevo_sms_message_id = _clean_string(sms_result.get("messageId")) or None
        row.actual_sms_recipient = _clean_string(sms_result.get("actualRecipient")) or row.actual_sms_recipient
        if row.sms_status == "sent":
            row.error_code = None
            row.error_message = None
        else:
            row.error_code = _clean_string(sms_result.get("errorCode") or "SMS_SEND_FAILED")
            row.error_message = _clean_string(sms_result.get("message") or "Envoi SMS échoué")
        db.add(row)
        db.commit()
        db.refresh(row)

        return {
            "ok": True,
            "sendId": row.send_id,
            "sms": sms_result,
            "history": _serialize_transmission_row(row),
        }
    except Exception as error:
        _raise_mapped_communication_error(error)


@router.get("/health", tags=["system"])
def health_check() -> dict[str, str]:
    """Return a lightweight status response for monitoring and local checks."""
    return {
        "status": "ok",
        "service": "sctd-solar-study-pro",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/production/pvgis-v1/calc", tags=["production"])
async def production_pvgis_v1_calc_route(
    lat: float = Query(..., ge=-90, le=90),
    lon: float = Query(..., ge=-180, le=180),
    peakpower: float = Query(..., gt=0),
    loss: float = Query(default=5, ge=0, le=100),
    angle: float = Query(..., ge=0, le=90),
    aspect: float = Query(..., ge=-180, le=180),
    pvtechchoice: str = Query(default="crystSi"),
    mountingplace: str = Query(default="building"),
    raddatabase: str = Query(default="PVGIS-SARAH2"),
    usehorizon: int = Query(default=1, ge=0, le=1),
    optimalinclination: int = Query(default=0, ge=0, le=1),
    optimalangles: int = Query(default=0, ge=0, le=1),
    outputformat: str = Query(default="json"),
) -> dict[str, Any]:
    endpoint = "https://re.jrc.ec.europa.eu/api/v5_2/PVcalc"
    candidate_databases: list[str] = []
    for value in [raddatabase, "PVGIS-SARAH2", "PVGIS-ERA5"]:
        normalized = str(value or "").strip()
        if normalized and normalized not in candidate_databases:
            candidate_databases.append(normalized)

    attempts: list[dict[str, Any]] = []
    async with httpx.AsyncClient(timeout=25.0) as client:
        for db_name in candidate_databases:
            params = {
                "lat": f"{lat:.6f}",
                "lon": f"{lon:.6f}",
                "peakpower": f"{peakpower:.4f}",
                "loss": f"{loss:.2f}",
                "angle": f"{angle:.2f}",
                "aspect": f"{aspect:.2f}",
                "pvtechchoice": pvtechchoice,
                "mountingplace": mountingplace,
                "raddatabase": db_name,
                "usehorizon": str(int(usehorizon)),
                "optimalinclination": str(int(optimalinclination)),
                "optimalangles": str(int(optimalangles)),
                "outputformat": outputformat,
            }
            try:
                response = await client.get(endpoint, params=params)
                payload = response.json()
            except Exception as error:
                attempts.append({"database": db_name, "ok": False, "error": str(error)})
                continue

            if response.status_code == 200:
                return {
                    "endpoint": endpoint,
                    "params": params,
                    "meta": {
                        "databaseRequested": raddatabase,
                        "databaseUsed": db_name,
                        "attempts": attempts,
                    },
                    "response": payload,
                }

            message = payload.get("message") if isinstance(payload, dict) else None
            attempts.append(
                {
                    "database": db_name,
                    "ok": False,
                    "status": response.status_code,
                    "message": message or response.text[:300],
                }
            )

    raise HTTPException(
        status_code=502,
        detail={
            "error": "PVGIS request failed for all supported databases.",
            "endpoint": endpoint,
            "attempts": attempts,
        },
    )


@router.get("/crm/email/google/connect", response_model=GmailConnectResponse, tags=["crm-email"])
def gmail_connect(db: Session = Depends(get_db)) -> GmailConnectResponse:
    try:
        payload = create_connect_url(db)
        return GmailConnectResponse(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.get("/crm/excel/connect", response_model=ExcelConnectResponse, tags=["crm-excel"])
def excel_connect(db: Session = Depends(get_db)) -> ExcelConnectResponse:
    try:
        payload = create_excel_connect_url(db)
        return ExcelConnectResponse(**payload)
    except Exception as error:
        _raise_mapped_excel_error(error)


@router.get("/crm/excel/callback", response_class=HTMLResponse, tags=["crm-excel"])
@router.get("/integrations/microsoft/callback", response_class=HTMLResponse, tags=["crm-excel"])
def excel_callback(
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> HTMLResponse:
    if error:
        message_payload = json.dumps({"type": "excel-oauth", "ok": False, "error": _human_excel_error(error)}, ensure_ascii=True)
        html = (
            "<html><body><script>"
            "window.opener&&window.opener.postMessage(" + message_payload + ",'*');"
            "window.close();"
            "</script><p>Connexion Excel Online refusee. Vous pouvez fermer cette fenetre.</p></body></html>"
        )
        return HTMLResponse(content=html, status_code=400)

    if not code or not state:
        message_payload = json.dumps(
            {"type": "excel-oauth", "ok": False, "error": "missing_code_or_state"}, ensure_ascii=True
        )
        return HTMLResponse(
            content=(
                "<html><body><script>"
                "window.opener&&window.opener.postMessage(" + message_payload + ",'*');"
                "window.close();"
                "</script><p>Parametres OAuth manquants. Vous pouvez fermer cette fenetre.</p></body></html>"
            ),
            status_code=400,
        )

    try:
        payload = handle_excel_oauth_callback(db, code=code, state=state)
        status_value = str(payload.get("status") or "CONNECTED")
        message_payload = json.dumps({"type": "excel-oauth", "ok": True, "status": status_value}, ensure_ascii=True)
        html = (
            "<html><body><script>"
            "window.opener&&window.opener.postMessage(" + message_payload + ",'*');"
            "window.close();"
            "</script><p>Connexion Excel Online reussie. Vous pouvez fermer cette fenetre.</p></body></html>"
        )
        return HTMLResponse(content=html)
    except Exception as callback_error:
        detail = _human_excel_error(str(callback_error))
        message_payload = json.dumps({"type": "excel-oauth", "ok": False, "error": detail}, ensure_ascii=True)
        html = (
            "<html><body><script>"
            "window.opener&&window.opener.postMessage(" + message_payload + ",'*');"
            "window.close();"
            "</script><p>Echec de la connexion Excel Online. Vous pouvez fermer cette fenetre.</p></body></html>"
        )
        return HTMLResponse(content=html, status_code=400)


@router.get("/crm/excel/status", response_model=ExcelStatusRead, tags=["crm-excel"])
def excel_status(
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ExcelStatusRead:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = excel_connection_status(db)
        return ExcelStatusRead(**payload)
    except Exception as error:
        _raise_mapped_excel_error(error)


@router.get("/crm/excel/files", response_model=ExcelFilesListResponse, tags=["crm-excel"])
def excel_files_route(
    top: int = Query(default=100, ge=10, le=200),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ExcelFilesListResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = list_excel_files(db, top=top)
        return ExcelFilesListResponse(**payload)
    except Exception as error:
        _raise_mapped_excel_error(error)


@router.get("/crm/excel/workbook-metadata", response_model=ExcelWorkbookMetadataResponse, tags=["crm-excel"])
def excel_workbook_metadata_route(
    item_id: str = Query(min_length=1, alias="itemId"),
    drive_id: str | None = Query(default=None, alias="driveId"),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ExcelWorkbookMetadataResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = workbook_metadata(db, drive_id=drive_id, item_id=item_id)
        return ExcelWorkbookMetadataResponse(**payload)
    except Exception as error:
        _raise_mapped_excel_error(error)


@router.get("/crm/excel/sources", response_model=ExcelSourcesResponse, tags=["crm-excel"])
def excel_sources_route(
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ExcelSourcesResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = list_excel_sources(db)
        return ExcelSourcesResponse(**payload)
    except Exception as error:
        _raise_mapped_excel_error(error)


@router.put("/crm/excel/sources/{source_key}", response_model=ExcelSourceConnectionRead, tags=["crm-excel"])
def excel_source_upsert_route(
    source_key: str,
    request: ExcelSourceUpsertRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ExcelSourceConnectionRead:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = save_excel_source_connection(
            db,
            source_key=source_key,
            label=request.label,
            drive_id=request.driveId,
            item_id=request.itemId,
            workbook_name=request.workbookName,
            worksheet_name=request.worksheetName,
            table_name=request.tableName,
            enabled=request.enabled,
            column_mapping=request.columnMapping,
        )
        return ExcelSourceConnectionRead(**payload)
    except Exception as error:
        _raise_mapped_excel_error(error)


@router.post("/crm/excel/sources/{source_key}/preview", response_model=ExcelSourcePreviewResponse, tags=["crm-excel"])
def excel_source_preview_route(
    source_key: str,
    request: ExcelSourcePreviewRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ExcelSourcePreviewResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = preview_excel_source(
            db,
            source_key=source_key,
            top=request.top,
            has_header=request.hasHeader,
            column_map=request.columnMap,
        )
        return ExcelSourcePreviewResponse(**payload)
    except Exception as error:
        _raise_mapped_excel_error(error)


@router.post("/crm/excel/sources/{source_key}/sync", response_model=ExcelSourceSyncResponse, tags=["crm-excel"])
def excel_source_sync_route(
    source_key: str,
    request: ExcelSourceSyncRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ExcelSourceSyncResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = sync_excel_source_to_crm(
            db,
            source_key=source_key,
            top=request.top,
            has_header=request.hasHeader,
            column_map=request.columnMap,
            decisions=[item.model_dump() for item in request.decisions],
            allow_conflict_overwrite=request.allowConflictOverwrite,
        )
        return ExcelSourceSyncResponse(**payload)
    except Exception as error:
        _raise_mapped_excel_error(error)


@router.post("/crm/excel/sources/sync-both", response_model=ExcelSyncBothResponse, tags=["crm-excel"])
def excel_sync_both_route(
    request: ExcelSyncBothRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ExcelSyncBothResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = sync_both_excel_sources_to_crm(
            db,
            top=request.top,
            has_header=request.hasHeader,
            allow_conflict_overwrite=request.allowConflictOverwrite,
        )
        return ExcelSyncBothResponse(**payload)
    except Exception as error:
        _raise_mapped_excel_error(error)


@router.get("/crm/excel/history", response_model=ExcelSyncHistoryResponse, tags=["crm-excel"])
def excel_sync_history_route(
    limit: int = Query(default=30, ge=1, le=100),
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ExcelSyncHistoryResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = excel_sync_history(db, limit=limit)
        return ExcelSyncHistoryResponse(**payload)
    except Exception as error:
        _raise_mapped_excel_error(error)


@router.post("/crm/excel/sync-table", response_model=ExcelSyncTableResponse, tags=["crm-excel"])
def excel_sync_table_route(
    request: ExcelSyncRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ExcelSyncTableResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = sync_excel_table(
            db,
            workbook_item_id=request.workbookItemId,
            table_name=request.tableName,
            top=request.top,
        )
        return ExcelSyncTableResponse(**payload)
    except Exception as error:
        _raise_mapped_excel_error(error)


@router.post("/crm/excel/sync-clients", response_model=ExcelClientSyncResponse, tags=["crm-excel"])
def excel_sync_clients_route(
    request: ExcelSyncRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ExcelClientSyncResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = sync_excel_clients_to_crm(
            db,
            workbook_item_id=request.workbookItemId,
            table_name=request.tableName,
            top=request.top,
            has_header=request.hasHeader,
            column_map=request.columnMap,
        )
        return ExcelClientSyncResponse(**payload)
    except Exception as error:
        _raise_mapped_excel_error(error)


@router.post("/crm/excel/disconnect", response_model=ExcelStatusRead, tags=["crm-excel"])
def excel_disconnect_route(
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> ExcelStatusRead:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = disconnect_excel(db)
        return ExcelStatusRead(**payload)
    except Exception as error:
        _raise_mapped_excel_error(error)


@router.get("/crm/email/google/callback", response_class=HTMLResponse, tags=["crm-email"])
def gmail_callback(
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> HTMLResponse:
    if error:
        message_payload = json.dumps({"type": "gmail-oauth", "ok": False, "error": error}, ensure_ascii=True)
        html = (
            "<html><body><script>"
            "window.opener&&window.opener.postMessage(" + message_payload + ",'*');"
            "window.close();"
            "</script><p>Connexion Gmail refusee. Vous pouvez fermer cette fenetre.</p></body></html>"
        )
        return HTMLResponse(content=html, status_code=400)

    if not code or not state:
        message_payload = json.dumps(
            {"type": "gmail-oauth", "ok": False, "error": "missing_code_or_state"}, ensure_ascii=True
        )
        return HTMLResponse(
            content=(
                "<html><body><script>"
                "window.opener&&window.opener.postMessage(" + message_payload + ",'*');"
                "window.close();"
                "</script><p>Parametres OAuth manquants. Vous pouvez fermer cette fenetre.</p></body></html>"
            ),
            status_code=400,
        )

    try:
        payload = handle_oauth_callback(db, code=code, state=state)
        status_value = str(payload.get("status") or "CONNECTED")
        message_payload = json.dumps({"type": "gmail-oauth", "ok": True, "status": status_value}, ensure_ascii=True)
        html = (
            "<html><body><script>"
            "window.opener&&window.opener.postMessage(" + message_payload + ",'*');"
            "window.close();"
            "</script><p>Connexion Gmail reussie. Vous pouvez fermer cette fenetre.</p></body></html>"
        )
        return HTMLResponse(content=html)
    except Exception as callback_error:
        detail = str(callback_error)
        message_payload = json.dumps({"type": "gmail-oauth", "ok": False, "error": detail}, ensure_ascii=True)
        html = (
            "<html><body><script>"
            "window.opener&&window.opener.postMessage(" + message_payload + ",'*');"
            "window.close();"
            "</script><p>Echec de la connexion Gmail. Vous pouvez fermer cette fenetre.</p></body></html>"
        )
        return HTMLResponse(content=html, status_code=400)


@router.get("/crm/email/status", response_model=GmailEmailStatusRead, tags=["crm-email"])
def gmail_status(db: Session = Depends(get_db)) -> GmailEmailStatusRead:
    try:
        payload = connection_status(db)
        return GmailEmailStatusRead(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.post("/crm/email/sync", response_model=GmailSyncResponse, tags=["crm-email"])
def gmail_sync(db: Session = Depends(get_db)) -> GmailSyncResponse:
    try:
        payload = sync_gmail_signed_quotes(db)
        return GmailSyncResponse(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.post("/crm/email/refresh", response_model=GmailEmailStatusRead, tags=["crm-email"])
def gmail_refresh(db: Session = Depends(get_db)) -> GmailEmailStatusRead:
    try:
        payload = refresh_authorization(db)
        return GmailEmailStatusRead(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.post("/crm/email/disconnect", response_model=GmailEmailStatusRead, tags=["crm-email"])
def gmail_disconnect(db: Session = Depends(get_db)) -> GmailEmailStatusRead:
    try:
        payload = disconnect_gmail(db)
        return GmailEmailStatusRead(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.get("/crm/email/insights", response_model=GmailInsightsRead, tags=["crm-email"])
def gmail_insights(db: Session = Depends(get_db)) -> GmailInsightsRead:
    try:
        payload = get_gmail_sync_insights(db)
        return GmailInsightsRead(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.post("/crm/email/assistant/create-clients", response_model=GmailAssistantCreateClientsResponse, tags=["crm-email"])
def gmail_assistant_create_clients(
    payload: GmailAssistantCreateClientsRequest,
    db: Session = Depends(get_db),
) -> GmailAssistantCreateClientsResponse:
    try:
        data = create_clients_from_searched_mail_documents(
            db,
            search_query=payload.search_query,
            max_documents=payload.max_documents,
        )
        return GmailAssistantCreateClientsResponse(**data)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.post("/integrations/wattuneed/connect", response_model=WattuneedStatusRead, tags=["wattuneed"])
def wattuneed_connect(
    db: Session = Depends(get_db),
    user_id: str = Depends(_wattuneed_user_and_permission),
) -> WattuneedStatusRead:
    try:
        payload = connect_wattuneed_account_v1(db, user_id)
        return WattuneedStatusRead(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.get("/integrations/wattuneed/status", response_model=WattuneedStatusRead, tags=["wattuneed"])
def wattuneed_status(
    db: Session = Depends(get_db),
    user_id: str = Depends(_wattuneed_user_and_permission),
) -> WattuneedStatusRead:
    try:
        payload = get_wattuneed_status_v1(db, user_id)
        return WattuneedStatusRead(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.post("/integrations/wattuneed/sync", response_model=WattuneedSyncSummaryRead, tags=["wattuneed"])
def wattuneed_sync(
    request: WattuneedSyncRequest,
    db: Session = Depends(get_db),
    user_id: str = Depends(_wattuneed_user_and_permission),
) -> WattuneedSyncSummaryRead:
    try:
        payload = sync_wattuneed_orders_v1(db, user_id=user_id, limit=request.limit, dry_run=request.dryRun)
        return WattuneedSyncSummaryRead(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.post("/integrations/wattuneed/import", response_model=WattuneedImportResultRead, tags=["wattuneed"])
def wattuneed_import(
    request: WattuneedImportRequest,
    db: Session = Depends(get_db),
    user_id: str = Depends(_wattuneed_user_and_permission),
) -> WattuneedImportResultRead:
    try:
        payload = import_wattuneed_preview_v1(
            db,
            user_id=user_id,
            run_id=request.runId,
            decisions=[decision.model_dump() for decision in request.decisions],
        )
        return WattuneedImportResultRead(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.get("/integrations/wattuneed/orders", response_model=WattuneedOrdersListRead, tags=["wattuneed"])
def wattuneed_orders(
    db: Session = Depends(get_db),
    user_id: str = Depends(_wattuneed_user_and_permission),
) -> WattuneedOrdersListRead:
    try:
        payload = get_wattuneed_orders_v1(db, user_id=user_id)
        return WattuneedOrdersListRead(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.get("/integrations/wattuneed/order-detail", response_model=WattuneedOrderDetailRead, tags=["wattuneed"])
def wattuneed_order_detail(
    supplier_order_reference: str = Query(min_length=1, alias="supplierOrderReference"),
    db: Session = Depends(get_db),
    user_id: str = Depends(_wattuneed_user_and_permission),
) -> WattuneedOrderDetailRead:
    try:
        payload = get_wattuneed_order_detail_v1(
            db,
            user_id=user_id,
            supplier_order_reference=supplier_order_reference,
        )
        return WattuneedOrderDetailRead(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.post("/integrations/wattuneed/order-detail/refresh", response_model=WattuneedOrderDetailRead, tags=["wattuneed"])
def wattuneed_order_detail_refresh(
    request: WattuneedOrderDetailRefreshRequest,
    db: Session = Depends(get_db),
    user_id: str = Depends(_wattuneed_user_and_permission),
) -> WattuneedOrderDetailRead:
    try:
        payload = refresh_wattuneed_order_detail_v1(
            db,
            user_id=user_id,
            supplier_order_reference=request.supplierOrderReference,
            actor_user=request.actorUser,
        )
        return WattuneedOrderDetailRead(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.post("/integrations/wattuneed/order-detail/manual-import", response_model=WattuneedOrderDetailRead, tags=["wattuneed"])
def wattuneed_order_detail_manual_import(
    request: WattuneedOrderManualImportRequest,
    db: Session = Depends(get_db),
    user_id: str = Depends(_wattuneed_user_and_permission),
) -> WattuneedOrderDetailRead:
    try:
        payload = import_wattuneed_manual_detail_v1(
            db,
            user_id=user_id,
            supplier_order_reference=request.supplierOrderReference,
            source_type=request.sourceType,
            items=request.items,
            order_date=request.orderDate,
            totals=request.totals,
            actor_user=request.actorUser,
        )
        return WattuneedOrderDetailRead(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.get("/integrations/wattuneed/match-details", response_model=WattuneedMatchDetailsRead, tags=["wattuneed"])
def wattuneed_match_details(
    supplier_order_reference: str = Query(min_length=1, alias="supplierOrderReference"),
    db: Session = Depends(get_db),
    user_id: str = Depends(_wattuneed_user_and_permission),
) -> WattuneedMatchDetailsRead:
    try:
        payload = get_wattuneed_match_details_v1(db, user_id=user_id, supplier_order_reference=supplier_order_reference)
        return WattuneedMatchDetailsRead(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.get("/integrations/wattuneed/reconciliation-center", response_model=WattuneedReconciliationCenterRead, tags=["wattuneed"])
def wattuneed_reconciliation_center(
    db: Session = Depends(get_db),
    user_id: str = Depends(_wattuneed_user_and_permission),
) -> WattuneedReconciliationCenterRead:
    try:
        payload = get_wattuneed_reconciliation_center_v1(db, user_id=user_id)
        return WattuneedReconciliationCenterRead(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.get("/integrations/wattuneed/reconciliation-journal", response_model=WattuneedReconciliationJournalRead, tags=["wattuneed"])
def wattuneed_reconciliation_journal(
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
    user_id: str = Depends(_wattuneed_user_and_permission),
) -> WattuneedReconciliationJournalRead:
    try:
        payload = get_wattuneed_reconciliation_journal_v1(db, user_id=user_id, limit=limit)
        return WattuneedReconciliationJournalRead(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)


@router.post("/integrations/wattuneed/disconnect", response_model=WattuneedStatusRead, tags=["wattuneed"])
def wattuneed_disconnect(
    db: Session = Depends(get_db),
    user_id: str = Depends(_wattuneed_user_and_permission),
) -> WattuneedStatusRead:
    try:
        payload = disconnect_wattuneed_v1(db, user_id)
        return WattuneedStatusRead(**payload)
    except Exception as error:
        _raise_mapped_email_error(error)
