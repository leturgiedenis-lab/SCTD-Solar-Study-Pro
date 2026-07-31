"""HTTP routes for the Sprint 1 foundation."""

import json
import logging
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from fastapi.responses import HTMLResponse
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.config import settings
from backend.database import get_db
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
    list_installer_dossier_history_v2,
    queue_installer_dossier_offline_sync_v2,
    update_installer_dossier_checklist_v2,
    update_crm_client_profile_v1,
    update_crm_client_status_v1,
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
from backend.crm.data_governance_service_v1 import (
    build_data_inventory_v1,
    build_purge_dry_run_v1,
    build_quote_persistence_diagnostic_v1,
    create_backup_snapshot_v1,
    delete_dp_business_v1,
    delete_quote_business_v1,
    execute_controlled_purge_v1,
    restore_client_v1,
    restore_project_v1,
    restore_quote_business_v1,
    soft_delete_client_v1,
    soft_delete_project_v1,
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
from backend.schemas import (
    AddressUpdate,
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
    QuotePersistenceDiagnosticRequest,
    QuotePersistenceDiagnosticResponse,
    DataPurgeInventoryResponse,
    DataPurgeBackupRequest,
    DataPurgeBackupResponse,
    DataPurgeDryRunRequest,
    DataPurgeDryRunResponse,
    DataPurgeExecuteRequest,
    DataPurgeExecuteResponse,
    BusinessDeleteQuoteRequest,
    BusinessRestoreQuoteRequest,
    BusinessDeleteDpRequest,
    BusinessDeleteProjectRequest,
    BusinessRestoreProjectRequest,
    BusinessDeleteClientRequest,
    BusinessRestoreClientRequest,
    BusinessDeleteResponse,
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

_PROJECT_ROOT = Path(__file__).resolve().parent.parent
_HUMAN_INPUTS_PATH = _PROJECT_ROOT / "debug" / "digital_twin_real_validation_v1" / "human_validation_inputs_v1.json"
_CLOSURE_REPORT_PATH = _PROJECT_ROOT / "debug" / "digital_twin_real_validation_v1" / "validation_closure_report_v1.json"
_HUMAN_REPORT_JSON_PATH = _PROJECT_ROOT / "debug" / "digital_twin_real_validation_v1" / "human_validation_report_v1.json"
_HUMAN_REPORT_MD_PATH = _PROJECT_ROOT / "debug" / "digital_twin_real_validation_v1" / "human_validation_report_v1.md"

_ALLOWED_HUMAN_STATUSES = {
    "Valide conforme",
    "Validé conforme",
    "Correction technique approuvee",
    "Correction technique approuvée",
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

_ACCEPTED_STATUSES = {
    "Valide conforme",
    "Validé conforme",
    "Correction technique approuvee",
    "Correction technique approuvée",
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
        return "Validé conforme"
    if lowered == "correction technique approuvee":
        return "Correction technique approuvée"
    return str(status_value or "").strip()


def _is_critical_case(field: str, component: str) -> bool:
    merged = f"{field} {component}".lower().replace("é", "e").replace("è", "e").replace("à", "a")
    return any(hint in merged for hint in _CRITICAL_FIELD_HINTS)


def _compute_progress(rows: list[dict[str, Any]]) -> dict[str, int]:
    accepted = 0
    waiting = 0
    maintained = 0
    for row in rows:
        status_value = _status_display(str(row.get("finalStatus") or ""))
        if status_value in {"Validé conforme", "Correction technique approuvée"}:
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

    if _status_display(status_value) in {"Validé conforme", "Correction technique approuvée"}:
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


@router.get("/tools/human-validation/v1/payload", tags=["human-validation-v1"])
def human_validation_payload_v1() -> dict[str, Any]:
    payload, rows = _load_human_rows()
    dossier_order = sorted({str(row.get("dossierReference") or "-") for row in rows})
    return {
        "title": "Validation humaine des bloquants techniques",
        "rows": rows,
        "dossierOrder": dossier_order,
        "allowedStatuses": [
            "Validé conforme",
            "Correction technique approuvée",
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
        if status_value in {"Validé conforme", "Correction technique approuvée"}:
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
    logger.exception("Erreur OAuth Gmail non mappée", exc_info=error)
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
    logger.exception("Erreur OAuth Excel non mappée", exc_info=error)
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
        raise HTTPException(status_code=409, detail="Un client similaire existe déjà.") from None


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
        installation_date_from=installation_date_from,
        installation_date_to=installation_date_to,
        quick_filter=quick_filter,
        sort_by=sort_by,
        sort_dir=sort_dir,
    )
    return CrmClientsTableResponseV1(**payload)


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


@router.post("/crm/maintenance/quote-persistence/diagnostic", response_model=QuotePersistenceDiagnosticResponse, tags=["crm-maintenance"])
def crm_quote_persistence_diagnostic_route(
    request: QuotePersistenceDiagnosticRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> QuotePersistenceDiagnosticResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    try:
        payload = build_quote_persistence_diagnostic_v1(db, project_id=request.projectId)
        return QuotePersistenceDiagnosticResponse(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.get("/crm/maintenance/data-purge/inventory", response_model=DataPurgeInventoryResponse, tags=["crm-maintenance"])
def crm_data_purge_inventory_route(
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> DataPurgeInventoryResponse:
    _require_permission("crm.clients.read", x_sctd_permissions)
    payload = build_data_inventory_v1(db)
    return DataPurgeInventoryResponse(**payload)


@router.post("/crm/maintenance/data-purge/backup", response_model=DataPurgeBackupResponse, tags=["crm-maintenance"])
def crm_data_purge_backup_route(
    request: DataPurgeBackupRequest,
    x_sctd_permissions: str | None = Header(default=None),
) -> DataPurgeBackupResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    payload = create_backup_snapshot_v1(actor=request.actor)
    return DataPurgeBackupResponse(**payload)


@router.post("/crm/maintenance/data-purge/dry-run", response_model=DataPurgeDryRunResponse, tags=["crm-maintenance"])
def crm_data_purge_dry_run_route(
    request: DataPurgeDryRunRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> DataPurgeDryRunResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    payload = build_purge_dry_run_v1(db, actor=request.actor, request_payload=request.model_dump())
    return DataPurgeDryRunResponse(**payload)


@router.post("/crm/maintenance/data-purge/execute", response_model=DataPurgeExecuteResponse, tags=["crm-maintenance"])
def crm_data_purge_execute_route(
    request: DataPurgeExecuteRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> DataPurgeExecuteResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = execute_controlled_purge_v1(db, actor=request.actor, request_payload=request.model_dump())
        return DataPurgeExecuteResponse(**payload)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None


@router.post("/crm/maintenance/business-delete/quote", response_model=BusinessDeleteResponse, tags=["crm-maintenance"])
def crm_business_delete_quote_route(
    request: BusinessDeleteQuoteRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> BusinessDeleteResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = delete_quote_business_v1(
            db,
            project_id=request.projectId,
            quote_id=request.quoteId,
            quote_version=request.quoteVersion,
            actor=request.actor,
            dry_run=bool(request.dryRun),
        )
        return BusinessDeleteResponse(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.post("/crm/maintenance/business-delete/quote/restore", response_model=BusinessDeleteResponse, tags=["crm-maintenance"])
def crm_business_restore_quote_route(
    request: BusinessRestoreQuoteRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> BusinessDeleteResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = restore_quote_business_v1(
            db,
            project_id=request.projectId,
            quote_id=request.quoteId,
            quote_version=request.quoteVersion,
            actor=request.actor,
        )
        return BusinessDeleteResponse(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None


@router.post("/crm/maintenance/business-delete/dp", response_model=BusinessDeleteResponse, tags=["crm-maintenance"])
def crm_business_delete_dp_route(
    request: BusinessDeleteDpRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> BusinessDeleteResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = delete_dp_business_v1(
            db,
            project_id=request.projectId,
            actor=request.actor,
            dry_run=bool(request.dryRun),
        )
        return BusinessDeleteResponse(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.post("/crm/maintenance/business-delete/project", response_model=BusinessDeleteResponse, tags=["crm-maintenance"])
def crm_business_delete_project_route(
    request: BusinessDeleteProjectRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> BusinessDeleteResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    payload = soft_delete_project_v1(
        db,
        project_id=request.projectId,
        actor=request.actor,
        dry_run=bool(request.dryRun),
    )
    return BusinessDeleteResponse(**payload)


@router.post("/crm/maintenance/business-delete/project/restore", response_model=BusinessDeleteResponse, tags=["crm-maintenance"])
def crm_business_restore_project_route(
    request: BusinessRestoreProjectRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> BusinessDeleteResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    payload = restore_project_v1(db, project_id=request.projectId, actor=request.actor)
    return BusinessDeleteResponse(**payload)


@router.post("/crm/maintenance/business-delete/client", response_model=BusinessDeleteResponse, tags=["crm-maintenance"])
def crm_business_delete_client_route(
    request: BusinessDeleteClientRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> BusinessDeleteResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = soft_delete_client_v1(
            db,
            client_id=request.clientId,
            actor=request.actor,
            dry_run=bool(request.dryRun),
        )
        return BusinessDeleteResponse(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


@router.post("/crm/maintenance/business-delete/client/restore", response_model=BusinessDeleteResponse, tags=["crm-maintenance"])
def crm_business_restore_client_route(
    request: BusinessRestoreClientRequest,
    x_sctd_permissions: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> BusinessDeleteResponse:
    _require_permission("crm.clients.update", x_sctd_permissions)
    try:
        payload = restore_client_v1(db, client_id=request.clientId, actor=request.actor)
        return BusinessDeleteResponse(**payload)
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from None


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


@router.get("/dp-mairie{full_path:path}", response_class=HTMLResponse, include_in_schema=False)
def dp_mairie_frontend_route(full_path: str = "") -> HTMLResponse:
    index_path = Path(settings.frontend_dir) / "index.html"
    return HTMLResponse(content=index_path.read_text(encoding="utf-8"))


@router.get("/devis/enregistres{full_path:path}", response_class=HTMLResponse, include_in_schema=False)
def saved_quotes_frontend_route(full_path: str = "") -> HTMLResponse:
    index_path = Path(settings.frontend_dir) / "index.html"
    return HTMLResponse(content=index_path.read_text(encoding="utf-8"))


@router.get("/health", tags=["system"])
def health_check() -> dict[str, str]:
    """Return a lightweight status response for monitoring and local checks."""
    return {
        "status": "ok",
        "service": "sctd-solar-study-pro",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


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