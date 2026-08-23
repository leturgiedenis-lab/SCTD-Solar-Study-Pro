"""API contracts and input validation for Sprint 1."""

import re
from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

from backend.models import ClientStatus, ClientType, GpsStatus, ProjectStatus, StudyStatus


class ClientCreate(BaseModel):
    type_client: ClientType
    nom: str = Field(min_length=1, max_length=160)
    prenom: Optional[str] = Field(default=None, max_length=160)
    raison_sociale: Optional[str] = Field(default=None, max_length=200)
    email_principal: Optional[str] = None
    telephone_principal: Optional[str] = Field(default=None, max_length=40)

    @model_validator(mode="after")
    def validate_identity(self):
        self.nom = self.nom.strip()
        if not self.nom:
            raise ValueError("Le nom du client est obligatoire.")
        if self.type_client == ClientType.PARTICULIER and not self.prenom:
            raise ValueError("Le prénom est obligatoire pour un particulier.")
        if self.type_client == ClientType.ENTREPRISE and not self.raison_sociale:
            raise ValueError("La raison sociale est obligatoire pour une entreprise.")
        if self.email_principal and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", self.email_principal):
            raise ValueError("L'adresse email est invalide.")
        return self


class GpsRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    latitude: Optional[float]
    longitude: Optional[float]
    statut: GpsStatus
    date_validation: Optional[datetime]


class GpsUpdate(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class GpsValidation(BaseModel):
    confirmer: bool


class AddressRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    ligne_principale: Optional[str]
    complement: Optional[str]
    code_postal: Optional[str]
    commune: Optional[str]
    pays: str
    statut_completude: str


class ProjectRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    reference: str
    titre: str
    statut: ProjectStatus
    client_nom: str
    client_reference: str
    adresse_site: AddressRead
    point_gps: GpsRead


class StudyRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    reference: str
    statut: StudyStatus
    projet: ProjectRead


class ClientRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    reference: str
    type_client: ClientType
    nom: str
    prenom: Optional[str]
    raison_sociale: Optional[str]
    email_principal: Optional[str]
    telephone_principal: Optional[str]
    statut: ClientStatus
    date_creation: datetime
    date_modification: datetime
    etudes: list[StudyRead]


class AddressUpdate(BaseModel):
    ligne_principale: Optional[str] = Field(default=None, max_length=200)
    complement: Optional[str] = Field(default=None, max_length=200)
    code_postal: Optional[str] = Field(default=None, max_length=20)
    commune: Optional[str] = Field(default=None, max_length=160)
    pays: str = Field(default="France", min_length=1, max_length=80)


class GmailConnectResponse(BaseModel):
    auth_url: str
    status: str


class GmailEmailStatusRead(BaseModel):
    account_email: Optional[str]
    status: str
    last_sync_at: Optional[str]
    messages_analyzed: int
    signed_quotes_detected: int
    documents_to_verify: int
    authorization_expires_at: Optional[str]


class GmailSyncResponse(GmailEmailStatusRead):
    imported_new_documents: int = 0
    duplicates_detected: int = 0
    failed_messages: int = 0
    failed_attachments: int = 0


class GmailInsightDocumentRead(BaseModel):
    filename: str
    mime_type: Optional[str]
    imported_at: Optional[str]
    client_name: Optional[str]
    client_email: Optional[str]
    project_reference: Optional[str]
    matched: bool


class GmailInsightTopClientRead(BaseModel):
    client_name: str
    documents: int


class GmailInsightsRead(BaseModel):
    status: str
    account_email: Optional[str]
    last_sync_at: Optional[str]
    total_imported_documents: int
    documents_to_verify: int
    documents_linked_to_client: int
    recent_documents: list[GmailInsightDocumentRead]
    top_clients: list[GmailInsightTopClientRead]


class GmailAssistantCreateClientsRequest(BaseModel):
    search_query: str = Field(min_length=1, max_length=240)
    max_documents: int = Field(default=5, ge=1, le=20)


class GmailAssistantCreatedClientRead(BaseModel):
    client_id: str
    client_reference: str
    full_name: str
    email: Optional[str]
    phone: Optional[str]
    address: Optional[str]
    postal_code: Optional[str]
    city: Optional[str]
    project_id: Optional[str]
    project_reference: Optional[str]
    source_document: str
    already_existing: bool = False


class GmailAssistantCreateClientsResponse(BaseModel):
    search_query: str
    documents_scanned: int
    clients_created: int
    clients_reused: int
    clients: list[GmailAssistantCreatedClientRead]


class WattuneedStatusRead(BaseModel):
    connected: bool
    accountLabel: str
    lastSuccessfulSyncAt: Optional[str]
    sessionExpiresAt: Optional[str]
    requiresLogin: bool


class WattuneedSyncRequest(BaseModel):
    limit: int = Field(default=50, ge=1, le=50)
    dryRun: bool = True


class WattuneedImportDecision(BaseModel):
    supplierOrderReference: str = Field(min_length=1, max_length=120)
    action: str = Field(default="confirm")
    clientId: Optional[str] = None


class WattuneedImportRequest(BaseModel):
    runId: Optional[str] = None
    decisions: list[WattuneedImportDecision] = Field(default_factory=list)


class WattuneedPreviewRow(BaseModel):
    supplierOrderReference: str
    supplierName: str = "Wattuneed"
    orderDate: Optional[str] = None
    recipientLabel: str
    addressLabel: str
    totalInclTax: Optional[float]
    proposedClientLabel: str
    proposedClientId: Optional[str]
    score: int
    scoreBand: str = "<70%"
    customerCreationRecommendation: str
    matchStatus: str
    matchState: str = "UNMATCHED"
    preparationState: str = "En attente"
    shippingState: str = "Non expedie"
    deliveryState: str = "En attente"
    paymentState: str = "Inconnu"
    itemsCount: int = 0
    materialSummary: str
    differences: list[dict] = Field(default_factory=list)
    candidates: list[dict] = Field(default_factory=list)
    suggestions: list[dict] = Field(default_factory=list)
    aiWhyUnmatched: str = ""


class WattuneedSyncSummaryRead(BaseModel):
    runId: str
    dryRun: bool
    requestedLimit: int
    commandesAnalysees: int
    nouvellesCommandes: int
    commandesDejaPresentes: int
    clientsAssociesAutomatiquement: int
    associationsAVerifier: int
    nouvellesFichesProposees: int
    commandesSansClientIdentifiable: int
    tauxReconnaissanceAuto: float = 0
    objectif95Atteint: bool = False
    erreurs: int
    associationsCertaines: list[WattuneedPreviewRow]
    associationsAVerifierList: list[WattuneedPreviewRow]
    nouveauxClientsProposes: list[WattuneedPreviewRow]
    commandesNonRapprochees: list[WattuneedPreviewRow]


class WattuneedImportResultRead(BaseModel):
    runId: str
    importedOrders: int
    updatedOrders: int
    createdClients: int
    matchedClients: int
    unresolvedOrders: int
    warnings: int
    errors: int
    status: str


class WattuneedOrderListRowRead(BaseModel):
    supplierOrderReference: str
    orderDate: Optional[str]
    clientLabel: str
    materialSummary: str
    materialDetails: list[str] = Field(default_factory=list)
    totalInclTax: Optional[float]
    status: str
    matchStatus: str


class WattuneedOrdersListRead(BaseModel):
    rows: list[WattuneedOrderListRowRead]


class WattuneedOrderDetailRead(BaseModel):
    order: dict
    summary: dict
    items: list[dict] = Field(default_factory=list)
    groupedByCategory: list[dict] = Field(default_factory=list)
    documents: list[dict] = Field(default_factory=list)
    comparisonWithQuote: dict = Field(default_factory=dict)
    history: dict = Field(default_factory=dict)
    availableActions: list[str] = Field(default_factory=list)


class WattuneedOrderDetailRefreshRequest(BaseModel):
    supplierOrderReference: str = Field(min_length=1, max_length=140)
    actorUser: str = Field(default="system", min_length=1, max_length=120)


class WattuneedOrderManualImportRequest(BaseModel):
    supplierOrderReference: str = Field(min_length=1, max_length=140)
    sourceType: str = Field(default="manual", min_length=1, max_length=40)
    orderDate: Optional[str] = None
    totals: dict = Field(default_factory=dict)
    items: list[dict] = Field(default_factory=list)
    actorUser: str = Field(default="system", min_length=1, max_length=120)


class WattuneedReconciliationDashboardRead(BaseModel):
    recognized: int = 0
    toReview: int = 0
    unrecognized: int = 0
    recognitionRate: float = 0
    target95: bool = False


class WattuneedReconciliationCenterRead(BaseModel):
    rows: list[WattuneedPreviewRow] = Field(default_factory=list)
    dashboard: WattuneedReconciliationDashboardRead


class WattuneedReconciliationJournalRead(BaseModel):
    rows: list[dict] = Field(default_factory=list)
    count: int = 0


class WattuneedMatchDetailsRead(BaseModel):
    supplierOrderReference: str
    score: int
    scoreBand: str
    matchState: str
    whyNotAssociated: str
    bestCandidate: Optional[dict] = None
    similarClients: list[dict] = Field(default_factory=list)
    differences: list[dict] = Field(default_factory=list)
    materialGap: list[dict] = Field(default_factory=list)
    rules: dict = Field(default_factory=dict)


class CrmClientMoneyTotalsV1(BaseModel):
    ht: float = 0
    vat: float = 0
    ttc: float = 0


class CrmClientVatLineV1(BaseModel):
    rate: float
    baseHt: float
    vatAmount: float
    totalTtc: float


class CrmClientTableRowV1(BaseModel):
    clientId: str
    dossierReference: str = ""
    clientReference: str
    fullName: str
    firstName: str
    lastName: str
    company: str
    fullAddress: str
    address: str
    postalCode: str
    city: str
    email: str
    phone: str
    quotationTotals: CrmClientMoneyTotalsV1
    supplierTotals: CrmClientMoneyTotalsV1
    marginHt: float = 0
    vatBreakdown: list[CrmClientVatLineV1] = Field(default_factory=list)
    wattuneedReferences: list[str] = Field(default_factory=list)
    equipmentSummary: str = ""
    documentCount: int = 0
    status: str = "Prospect"
    installationPowerKwc: float = 0
    batteryLabel: str = "Sans batterie"
    quoteAmountHt: float = 0
    quoteVatAmount: float = 0
    quoteAmountTtc: float = 0
    wattuneedOrderReference: str = ""
    wattuneedOrderAmountTtc: float = 0
    supplierOrderState: str = ""
    installationDate: Optional[str] = None
    installerName: str = ""
    remainingToPay: float = 0
    paymentState: str = "En attente"
    savState: str = "Ouvert"
    updatedAt: Optional[str] = None
    responsible: str = ""
    pipelineColumn: str = "Prospect"
    pipelineReason: str = ""
    pipelineNextAction: str = ""
    pipelineAlerts: list[str] = Field(default_factory=list)
    pipelineMaterialMissing: int = 0
    supplierOrders: list[dict] = Field(default_factory=list)
    quotations: list[dict] = Field(default_factory=list)
    documents: list[dict] = Field(default_factory=list)


class CrmClientsTableResponseV1(BaseModel):
    rows: list[CrmClientTableRowV1] = Field(default_factory=list)
    total: int = 0
    page: int = 1
    pageSize: int = 50
    lastSyncAt: Optional[str] = None


class CrmClientFolderResponseV1(BaseModel):
    clientId: str
    projectId: Optional[str] = None
    projectReference: Optional[str] = None
    clientReference: str
    lastPdfGeneratedAt: Optional[str] = None
    availableStatuses: list[str] = Field(default_factory=list)
    header: dict
    clientInfo: dict = Field(default_factory=dict)
    overview: dict
    study: dict = Field(default_factory=dict)
    supplierOrders: list[dict] = Field(default_factory=list)
    equipment: list[dict] = Field(default_factory=list)
    materialFlow: dict = Field(default_factory=dict)
    documents: list[dict] = Field(default_factory=list)
    planning: list[dict] = Field(default_factory=list)
    payments: list[dict] = Field(default_factory=list)
    sav: list[dict] = Field(default_factory=list)
    profile: dict = Field(default_factory=dict)
    anomalies: list[str] = Field(default_factory=list)
    history: list[dict] = Field(default_factory=list)
    tabs: list[str] = Field(default_factory=list)
    projectState: dict = Field(default_factory=dict)
    projectStateVersion: int = 0
    timeline: list[dict] = Field(default_factory=list)
    tasks: list[dict] = Field(default_factory=list)
    notifications: list[dict] = Field(default_factory=list)
    erpSheetV2: dict = Field(default_factory=dict)


class CrmClientStatusUpdateRequest(BaseModel):
    status: str
    userName: str = "Utilisateur"


class CrmClientProfileUpdateRequest(BaseModel):
    workflowStatus: Optional[str] = None
    installerName: Optional[str] = None
    installationDate: Optional[str] = None
    installationPowerKwc: Optional[float] = None
    batteryLabel: Optional[str] = None
    quoteTotalHt: Optional[float] = None
    quoteTotalVat: Optional[float] = None
    quoteTotalTtc: Optional[float] = None
    wattuneedReference: Optional[str] = None
    wattuneedAmountTtc: Optional[float] = None
    supplierOrderStatus: Optional[str] = None
    remainingToPay: Optional[float] = None
    paymentStatus: Optional[str] = None
    serviceStatus: Optional[str] = None
    billingAddressLine: Optional[str] = None
    billingPostalCode: Optional[str] = None
    billingCity: Optional[str] = None
    housingType: Optional[str] = None
    annualConsumptionKwh: Optional[int] = None
    meterType: Optional[str] = None
    notes: Optional[str] = None
    leadOrigin: Optional[str] = None
    salesOwner: Optional[str] = None
    rawClientImportText: Optional[str] = None
    validatedFields: dict = Field(default_factory=dict)
    userName: str = "Utilisateur"


class CrmClientPlanningCreateRequest(BaseModel):
    date: Optional[str] = None
    time: Optional[str] = None
    durationHours: Optional[float] = None
    installer: Optional[str] = None
    team: Optional[str] = None
    vehicle: Optional[str] = None
    status: Optional[str] = None
    comment: Optional[str] = None
    clientConfirmation: bool = False
    userName: str = "Utilisateur"


class CrmClientPaymentCreateRequest(BaseModel):
    type: Optional[str] = None
    expectedDate: Optional[str] = None
    receivedDate: Optional[str] = None
    amount: float = 0
    method: Optional[str] = None
    reference: Optional[str] = None
    status: Optional[str] = None
    proof: Optional[str] = None
    note: Optional[str] = None
    userName: str = "Utilisateur"


class CrmClientSavCreateRequest(BaseModel):
    ticketNumber: Optional[str] = None
    date: Optional[str] = None
    priority: Optional[str] = None
    description: Optional[str] = None
    photos: list[str] = Field(default_factory=list)
    material: Optional[str] = None
    diagnostic: Optional[str] = None
    plannedIntervention: Optional[str] = None
    technician: Optional[str] = None
    status: Optional[str] = None
    resolution: Optional[str] = None
    userName: str = "Utilisateur"


class CrmClientDocumentCreateRequest(BaseModel):
    documentType: str
    label: Optional[str] = None
    path: Optional[str] = None
    source: Optional[str] = None
    linkedReference: Optional[str] = None
    userName: str = "Utilisateur"


class CrmInstallerDossierGenerateRequest(BaseModel):
    force: bool = False
    actorUser: str = "system"


class CrmInstallerDossierChecklistRequest(BaseModel):
    checklist: list[dict] = Field(default_factory=list)
    actorUser: str = "system"


class CrmInstallerDossierExportRequest(BaseModel):
    format: str = Field(default="pdf", min_length=3, max_length=10)
    device: str = Field(default="tablet", min_length=3, max_length=20)
    actorUser: str = "system"


class CrmInstallerDossierOfflineQueueRequest(BaseModel):
    action: str = Field(default="patch", min_length=1, max_length=80)
    payload: dict = Field(default_factory=dict)
    actorUser: str = "system"


class CrmEditionLeadBase(BaseModel):
    firstName: Optional[str] = Field(default=None, max_length=160)
    lastName: Optional[str] = Field(default=None, max_length=160)
    phone: Optional[str] = Field(default=None, max_length=40)
    email: Optional[str] = Field(default=None, max_length=320)
    address: Optional[str] = Field(default=None, max_length=220)
    postalCode: Optional[str] = Field(default=None, max_length=20)
    city: Optional[str] = Field(default=None, max_length=160)
    annualConsumptionKwh: Optional[int] = None
    electricalPhase: Optional[str] = Field(default=None, max_length=40)
    batteryRequired: Optional[str] = Field(default=None, max_length=40)
    batteryCapacityKwh: Optional[float] = None
    desiredPowerKwc: Optional[float] = None
    roofType: Optional[str] = Field(default=None, max_length=80)
    roofOrientation: Optional[str] = Field(default=None, max_length=80)
    roofSlope: Optional[str] = Field(default=None, max_length=80)
    notes: Optional[str] = None
    callbackDate: Optional[str] = None
    callbackTime: Optional[str] = None
    status: Optional[str] = Field(default="Nouveau", max_length=80)
    sourceType: Optional[str] = Field(default=None, max_length=80)
    sourceProspectId: Optional[str] = Field(default=None, max_length=120)


class CrmEditionLeadCreateRequest(CrmEditionLeadBase):
    pass


class CrmEditionLeadUpdateRequest(CrmEditionLeadBase):
    pass


class CrmEditionLeadCreateStudyRequest(BaseModel):
    actorUser: str = "crm-ui"
    forceError: bool = False


class CrmEditionLeadRead(BaseModel):
    id: str
    createdAt: Optional[str] = None
    updatedAt: Optional[str] = None
    firstName: str = ""
    lastName: str = ""
    phone: str = ""
    email: str = ""
    address: str = ""
    postalCode: str = ""
    city: str = ""
    annualConsumptionKwh: Optional[int] = None
    electricalPhase: str = ""
    batteryRequired: str = ""
    batteryCapacityKwh: Optional[float] = None
    desiredPowerKwc: Optional[float] = None
    roofType: str = ""
    roofOrientation: str = ""
    roofSlope: str = ""
    notes: str = ""
    callbackAt: Optional[str] = None
    callbackDate: Optional[str] = None
    callbackTime: Optional[str] = None
    status: str = "Nouveau"
    sourceType: str = ""
    sourceProspectId: str = ""
    convertedAt: Optional[str] = None
    studyId: Optional[str] = None
    projectId: Optional[str] = None
    clientId: Optional[str] = None


class CrmEditionLeadListResponse(BaseModel):
    rows: list[CrmEditionLeadRead] = Field(default_factory=list)
    total: int = 0


class ExcelConnectResponse(BaseModel):
    auth_url: str
    status: str


class ExcelStatusRead(BaseModel):
    account_email: Optional[str]
    status: str
    last_sync_at: Optional[str]
    authorization_expires_at: Optional[str]
    last_workbook_item_id: Optional[str]
    last_table_name: Optional[str]
    last_rows_count: int = 0


class ExcelFileRead(BaseModel):
    id: str
    driveId: Optional[str] = None
    itemId: str
    name: str
    webUrl: Optional[str] = None
    lastModifiedDateTime: Optional[str] = None


class ExcelFilesListResponse(BaseModel):
    files: list[ExcelFileRead] = Field(default_factory=list)
    count: int = 0


class ExcelWorksheetRead(BaseModel):
    id: str
    name: str
    position: int = 0
    visibility: Optional[str] = None


class ExcelTableMetadataRead(BaseModel):
    id: str
    name: str
    worksheetName: Optional[str] = None
    headers: list[str] = Field(default_factory=list)


class ExcelWorkbookMetadataResponse(BaseModel):
    driveId: Optional[str] = None
    itemId: str
    worksheets: list[ExcelWorksheetRead] = Field(default_factory=list)
    tables: list[ExcelTableMetadataRead] = Field(default_factory=list)


class ExcelSourceConnectionRead(BaseModel):
    id: str
    sourceKey: str
    label: str
    driveId: Optional[str] = None
    itemId: Optional[str] = None
    workbookName: Optional[str] = None
    worksheetName: Optional[str] = None
    tableName: Optional[str] = None
    enabled: bool = True
    columnMapping: dict[str, str] = Field(default_factory=dict)
    lastSyncAt: Optional[str] = None
    lastSyncStatus: str = ""
    rowsRead: int = 0
    lastError: Optional[str] = None


class ExcelSourcesResponse(BaseModel):
    sources: list[ExcelSourceConnectionRead] = Field(default_factory=list)


class ExcelSourceUpsertRequest(BaseModel):
    label: Optional[str] = Field(default=None, max_length=120)
    driveId: Optional[str] = Field(default=None, max_length=260)
    itemId: Optional[str] = Field(default=None, max_length=260)
    workbookName: Optional[str] = Field(default=None, max_length=260)
    worksheetName: Optional[str] = Field(default=None, max_length=260)
    tableName: Optional[str] = Field(default=None, max_length=260)
    enabled: bool = True
    columnMapping: dict[str, str] = Field(default_factory=dict)


class ExcelSourcePreviewRequest(BaseModel):
    top: int = Field(default=200, ge=1, le=1000)
    hasHeader: bool = True
    columnMap: dict[str, str] = Field(default_factory=dict)


class ExcelPreviewRowRead(BaseModel):
    source: str
    sourceLabel: str
    rowIndex: int
    externalRowId: str
    name: str
    phone: str
    email: str
    address: str
    postalCode: str = ""
    city: str = ""
    proposedClientId: Optional[str] = None
    proposedClientReference: Optional[str] = None
    action: str
    confidence: float = 0
    matchMethod: str = ""
    conflicts: list[dict] = Field(default_factory=list)
    proposedUpdates: list[str] = Field(default_factory=list)
    linkedSources: list[str] = Field(default_factory=list)
    raw: dict = Field(default_factory=dict)


class ExcelSourcePreviewResponse(BaseModel):
    sourceKey: str
    label: str
    workbookItemId: Optional[str] = None
    tableName: Optional[str] = None
    rowsRead: int = 0
    actionCounts: dict[str, int] = Field(default_factory=dict)
    rows: list[ExcelPreviewRowRead] = Field(default_factory=list)
    lastSyncAt: Optional[str] = None


class ExcelSyncDecisionRead(BaseModel):
    rowIndex: Optional[int] = None
    externalRowId: Optional[str] = Field(default=None, max_length=120)
    action: str = Field(min_length=3, max_length=40)
    targetClientId: Optional[str] = Field(default=None, max_length=36)


class ExcelSourceSyncRequest(BaseModel):
    top: int = Field(default=200, ge=1, le=1000)
    hasHeader: bool = True
    columnMap: dict[str, str] = Field(default_factory=dict)
    decisions: list[ExcelSyncDecisionRead] = Field(default_factory=list)
    allowConflictOverwrite: bool = False


class ExcelSourceSyncResponse(BaseModel):
    sourceKey: str
    label: str
    rowsRead: int = 0
    createdClients: int = 0
    updatedClients: int = 0
    identicalRows: int = 0
    duplicatesBetweenSources: int = 0
    conflictsToReview: int = 0
    errors: list[str] = Field(default_factory=list)
    status: str
    lastSyncAt: Optional[str] = None
    results: list[dict] = Field(default_factory=list)


class ExcelSyncBothRequest(BaseModel):
    top: int = Field(default=200, ge=1, le=1000)
    hasHeader: bool = True
    allowConflictOverwrite: bool = False


class ExcelSyncBothResponse(BaseModel):
    status: str
    rowsRead: int = 0
    createdClients: int = 0
    updatedClients: int = 0
    duplicatesBetweenSources: int = 0
    conflictsToReview: int = 0
    errors: list[str] = Field(default_factory=list)
    sources: list[dict] = Field(default_factory=list)
    lastSyncAt: Optional[str] = None


class ExcelSyncHistoryResponse(BaseModel):
    runs: list[dict] = Field(default_factory=list)


class ExcelSyncRequest(BaseModel):
    workbookItemId: str = Field(min_length=1, max_length=260)
    tableName: Optional[str] = Field(default=None, max_length=200)
    top: int = Field(default=200, ge=1, le=1000)
    hasHeader: bool = True
    columnMap: dict[str, str] = Field(default_factory=dict)


class ExcelSyncTableRowRead(BaseModel):
    index: int
    id: str
    values: list = Field(default_factory=list)


class ExcelSyncTableResponse(BaseModel):
    status: str
    workbookItemId: str
    tableName: str
    rowsCount: int
    rows: list[ExcelSyncTableRowRead] = Field(default_factory=list)
    lastSyncAt: Optional[str] = None


class ExcelClientSyncMatchRead(BaseModel):
    rowIndex: int
    clientId: str
    clientReference: str
    updatedFields: list[str] = Field(default_factory=list)


class ExcelClientSyncResponse(BaseModel):
    status: str
    workbookItemId: str
    tableName: str
    processedRows: int
    matchedRows: int
    updatedClients: int
    updatedFieldsCount: int
    skippedRows: int
    unmatchedRows: int
    matches: list[ExcelClientSyncMatchRead] = Field(default_factory=list)
    lastSyncAt: Optional[str] = None
    anomalies: list[str] = Field(default_factory=list)
    history: list[dict] = Field(default_factory=list)


class CrmMaintenanceRepairRequest(BaseModel):
    dryRun: bool = True


class CrmBillingRowRead(BaseModel):
    id: str
    sourceType: str
    sourceId: str
    fileName: str
    importedAt: Optional[str] = None
    currentModule: str
    detectedType: str
    hasInvoiceNumber: bool = False
    hasQuoteNumber: bool = False
    hasSignedPdf: bool = False
    clientMatch: Optional[str] = None
    quoteNumber: str = ""
    invoiceNumber: str = ""
    proposedAction: str
    confidence: float = 0.0
    reason: str = ""


class CrmBillingTabsRead(BaseModel):
    quotes: list[CrmBillingRowRead] = Field(default_factory=list)
    signedQuotes: list[CrmBillingRowRead] = Field(default_factory=list)
    invoices: list[CrmBillingRowRead] = Field(default_factory=list)
    payments: list[CrmBillingRowRead] = Field(default_factory=list)
    toReview: list[CrmBillingRowRead] = Field(default_factory=list)


class CrmBillingCountsRead(BaseModel):
    quotes: int = 0
    signedQuotes: int = 0
    invoices: int = 0
    payments: int = 0
    toReview: int = 0


class CrmBillingOverviewResponse(BaseModel):
    tabs: CrmBillingTabsRead
    counts: CrmBillingCountsRead
    rows: list[CrmBillingRowRead] = Field(default_factory=list)


class CrmMaintenanceRepairResponse(BaseModel):
    operationKey: str
    dryRun: bool
    status: str
    analyzed: int = 0
    keptInvoices: int = 0
    movedQuotes: int = 0
    movedSignedQuotes: int = 0
    toReview: int = 0
    detectedClientRows: int = 0
    createdClients: int = 0
    updatedClients: int = 0
    duplicatesAvoided: int = 0
    errors: list[str] = Field(default_factory=list)
    backupPath: Optional[str] = None
    audit: list[dict] = Field(default_factory=list)


class CrmMaintenanceRunsHistoryResponse(BaseModel):
    runs: list[dict] = Field(default_factory=list)


class QuotePersistenceDiagnosticRequest(BaseModel):
    projectId: Optional[str] = None


class QuotePersistenceDiagnosticResponse(BaseModel):
    projectId: str
    clientId: Optional[str] = None
    quoteId: Optional[str] = None
    statusNormalized: Optional[str] = None
    presentInPersistentSource: bool = False
    presentInSavedQuotesQuery: bool = False
    presentInDpQuery: bool = False
    artifactsCreated: bool = False
    quoteRows: int = 0
    registeredQuotes: int = 0
    artifactsDir: str


class DataPurgeInventoryResponse(BaseModel):
    generatedAt: str
    databasePath: str
    tables: dict = Field(default_factory=dict)
    supplierProtection: dict = Field(default_factory=dict)


class DataPurgeBackupRequest(BaseModel):
    actor: str = "maintenance-ui"


class DataPurgeBackupResponse(BaseModel):
    createdAt: str
    createdBy: str
    databasePath: str
    backupPath: str
    sizeBytes: int
    sha256: str


class DataPurgeDryRunRequest(BaseModel):
    actor: str = "maintenance-ui"
    operations: list[str] = Field(default_factory=list)
    projectIds: list[str] = Field(default_factory=list)
    clientIds: list[str] = Field(default_factory=list)


class DataPurgeDryRunResponse(BaseModel):
    generatedAt: str
    actor: str
    dryRun: bool = True
    operations: list[str] = Field(default_factory=list)
    targets: dict = Field(default_factory=dict)
    candidates: dict = Field(default_factory=dict)
    blockers: list[dict] = Field(default_factory=list)
    canExecute: bool = False
    policy: dict = Field(default_factory=dict)


class DataPurgeExecuteRequest(BaseModel):
    actor: str = "maintenance-ui"
    operations: list[str] = Field(default_factory=list)
    projectIds: list[str] = Field(default_factory=list)
    clientIds: list[str] = Field(default_factory=list)
    confirmationPhrase: str


class DataPurgeExecuteResponse(BaseModel):
    executed: bool
    reason: Optional[str] = None
    executedAt: Optional[str] = None
    actor: Optional[str] = None
    operations: list[str] = Field(default_factory=list)
    targets: dict = Field(default_factory=dict)
    backup: Optional[dict] = None
    actions: list[dict] = Field(default_factory=list)
    supplierPolicy: Optional[str] = None
    dryRun: Optional[dict] = None


class StoragePolicyRead(BaseModel):
    mode: str = "production"
    cleanupOnStartup: bool = True
    cleanupOnShutdown: bool = True
    cleanupOnPdfSuccess: bool = True
    weeklyMaintenanceEnabled: bool = True
    thresholds: dict = Field(default_factory=dict)


class StoragePolicyUpdateRequest(BaseModel):
    mode: Optional[str] = None
    cleanupOnStartup: Optional[bool] = None
    cleanupOnShutdown: Optional[bool] = None
    cleanupOnPdfSuccess: Optional[bool] = None
    weeklyMaintenanceEnabled: Optional[bool] = None
    thresholds: Optional[dict] = None


class StorageMetricBucketRead(BaseModel):
    path: str
    sizeBytes: int = 0
    exists: bool = False


class StorageMetricsResponse(BaseModel):
    generatedAt: str
    diskTotalBytes: int = 0
    diskUsedBytes: int = 0
    diskFreeBytes: int = 0
    warningMessage: Optional[str] = None
    suggestSecureCleanup: bool = False
    sizes: dict[str, StorageMetricBucketRead] = Field(default_factory=dict)
    lastCleanupAt: Optional[str] = None
    lastWeeklyMaintenanceAt: Optional[str] = None
    lastStartupCheck: Optional[dict] = None
    lastCleanupSummary: Optional[dict] = None


class StorageActionRequest(BaseModel):
    reason: str = "manual"


class StorageActionResponse(BaseModel):
    status: str
    action: str
    mode: str
    startedAt: str
    finishedAt: str
    reason: str
    removedFiles: int = 0
    removedDirs: int = 0
    reclaimedBytes: int = 0
    actions: list[dict] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)


class StoragePdfSuccessEventRequest(BaseModel):
    documentType: Optional[str] = None
    generatedBytes: int = 0
    requestId: Optional[str] = None
    jobId: Optional[str] = None


class BusinessDeleteQuoteRequest(BaseModel):
    projectId: str
    quoteId: str
    quoteVersion: int = 1
    actor: str = "maintenance-ui"
    dryRun: bool = True


class BusinessRestoreQuoteRequest(BaseModel):
    projectId: str
    quoteId: str
    quoteVersion: int = 1
    actor: str = "maintenance-ui"


class BusinessDeleteDpRequest(BaseModel):
    projectId: str
    actor: str = "maintenance-ui"
    dryRun: bool = True


class BusinessDeleteProjectRequest(BaseModel):
    projectId: str
    actor: str = "maintenance-ui"
    dryRun: bool = True


class BusinessRestoreProjectRequest(BaseModel):
    projectId: str
    actor: str = "maintenance-ui"


class BusinessDeleteClientRequest(BaseModel):
    clientId: str
    actor: str = "maintenance-ui"
    dryRun: bool = True


class BusinessRestoreClientRequest(BaseModel):
    clientId: str
    actor: str = "maintenance-ui"


class BusinessDeleteResponse(BaseModel):
    dryRun: Optional[bool] = None
    blocked: Optional[bool] = None
    blockers: list[dict] = Field(default_factory=list)
    deleted: Optional[bool] = None
    restored: Optional[bool] = None
    projectId: Optional[str] = None
    clientId: Optional[str] = None
    quoteId: Optional[str] = None
    quoteVersion: Optional[int] = None
    removedCount: Optional[int] = None
    dpStateFound: Optional[bool] = None
    alreadyDeleted: Optional[bool] = None
    actor: Optional[str] = None


class ValidationCenterSummaryRead(BaseModel):
    dossiersTestes: int = 0
    ecartsConformes: int = 0
    avertissements: int = 0
    bloquants: int = 0
    donneesManquantes: int = 0
    ecartsRestantsAValider: int = 0
    pourcentageConformite: float = 0
    totalRows: int = 0


class ValidationCenterFiltersRead(BaseModel):
    dossiers: list[str] = Field(default_factory=list)
    components: list[str] = Field(default_factory=list)
    gapTypes: list[str] = Field(default_factory=list)
    statuses: list[str] = Field(default_factory=list)


class ValidationCenterRowRead(BaseModel):
    rowId: str
    dossier: str
    client: str
    profil: str
    categorie: str
    champ: str
    electricalGraph: object | None = None
    devis: object | None = None
    wattuneed: object | None = None
    crm: object | None = None
    pdf: object | None = None
    dossierPoseur: object | None = None
    consuel: object | None = None
    niveau: str
    gapType: str
    causeProbable: str
    actionSuggestions: list[str] = Field(default_factory=list)
    validationStatus: str
    decision: dict = Field(default_factory=dict)
    criticalTechnical: bool = False
    comment: str = ""


class ValidationCenterRowsResponse(BaseModel):
    summary: ValidationCenterSummaryRead
    filters: ValidationCenterFiltersRead
    rows: list[ValidationCenterRowRead] = Field(default_factory=list)


class ValidationCenterDecisionRequest(BaseModel):
    user: str = "local-user"
    oldValue: object | None = None
    newValue: object | None = None
    sourceRetained: str = "ElectricalGraph"
    justification: str
    documentReference: str = ""
    action: str
    validationStatus: str = "A_ANALYSER"
    confirmPropagation: bool = False


class ValidationCenterDecisionResponse(BaseModel):
    rowId: str
    decision: dict = Field(default_factory=dict)


class ValidationCenterBatchDecisionRequest(BaseModel):
    rowIds: list[str] = Field(default_factory=list)
    user: str = "local-user"
    oldValue: object | None = None
    newValue: object | None = None
    sourceRetained: str = "ElectricalGraph"
    justification: str
    documentReference: str = ""
    action: str
    validationStatus: str = "A_ANALYSER"
    confirmPropagation: bool = False


class ValidationCenterBatchDecisionResponse(BaseModel):
    batchId: str
    updated: list[dict] = Field(default_factory=list)
    count: int = 0


class ValidationCenterHistoryResponse(BaseModel):
    rows: list[dict] = Field(default_factory=list)


class ValidationCenterReportResponse(BaseModel):
    format: str
    payload: dict | None = None
    content: str | None = None
    mimeType: str | None = None
    contentBase64: str | None = None


class CrmV4TriggerWorkflowRequest(BaseModel):
    userName: str = "Utilisateur"


class CrmV4TriggerWorkflowResponse(BaseModel):
    clientId: str
    workflowStatus: str
    createdSupplierOrderId: Optional[str] = None
    createdPlanningId: Optional[str] = None
    createdPaymentIds: list[str] = Field(default_factory=list)
    createdReminders: int = 0


class CrmV4TimelineEventRead(BaseModel):
    type: str
    at: Optional[str] = None
    label: str
    source: str
    user: str
    metadata: dict = Field(default_factory=dict)


class CrmV4TimelineResponse(BaseModel):
    clientId: str
    events: list[CrmV4TimelineEventRead] = Field(default_factory=list)
    count: int = 0


class CrmV4ReminderRead(BaseModel):
    id: str
    clientId: str
    type: str
    status: str
    dueAt: Optional[str] = None
    overdue: bool = False
    payload: dict = Field(default_factory=dict)


class CrmV4RemindersResponse(BaseModel):
    rows: list[CrmV4ReminderRead] = Field(default_factory=list)
    count: int = 0
    overdue: int = 0


class CrmV4CreatePaymentLinkRequest(BaseModel):
    amount: float = 0
    channel: str = "stripe"
    paymentId: Optional[str] = None


class CrmV4CreatePaymentLinkResponse(BaseModel):
    paymentLinkId: str
    linkUrl: str
    qrCodePayload: str
    amount: float
    expiresAt: Optional[str] = None
    status: str


class CrmV4CreateInvoiceRequest(BaseModel):
    invoiceType: str = "ACOMPTE"
    amountTtc: float = 0
    amountHt: float = 0


class CrmV4CreateInvoiceResponse(BaseModel):
    invoiceId: str
    reference: str
    status: str
    dueDate: Optional[str] = None
    pdfEngine: str


class CrmV4DirectionDashboardResponse(BaseModel):
    kpis: dict = Field(default_factory=dict)
    counts: dict = Field(default_factory=dict)


class CrmV4ReportResponse(BaseModel):
    reportType: str
    generatedAt: Optional[str] = None
    metrics: dict = Field(default_factory=dict)
    export: dict = Field(default_factory=dict)


class CrmV4PermissionSnapshotRequest(BaseModel):
    actor: str = "Utilisateur"
    permissions: list[str] = Field(default_factory=list)


class CrmV4PermissionSnapshotResponse(BaseModel):
    actor: str
    permissions: list[str] = Field(default_factory=list)
    capturedAt: Optional[str] = None


class CrmV4SecurityJournalResponse(BaseModel):
    rows: list[dict] = Field(default_factory=list)
    count: int = 0


class CrmV4BackupRegisterRequest(BaseModel):
    createdBy: str = "Utilisateur"
    filePath: str
    fileSizeBytes: int = 0


class CrmV4BackupRegisterResponse(BaseModel):
    backupId: str
    createdAt: Optional[str] = None
    filePath: str
    fileSizeBytes: int = 0


class CrmV4BackupStatusResponse(BaseModel):
    status: str
    latest: Optional[dict] = None


class ProjectStatePatchRequestV1(BaseModel):
    sourceModule: str = Field(min_length=2, max_length=60)
    eventType: str = Field(min_length=2, max_length=80)
    actor: str = Field(default="system", min_length=1, max_length=120)
    changes: dict = Field(default_factory=dict)
    payload: dict = Field(default_factory=dict)


class ProjectStateResponseV1(BaseModel):
    projectId: str
    projectReference: str
    version: int
    lastEventType: str
    lastActor: str
    updatedAt: Optional[str] = None
    state: dict = Field(default_factory=dict)


class ProjectTimelineResponseV1(BaseModel):
    projectId: str
    count: int = 0
    rows: list[dict] = Field(default_factory=list)


class ProjectTasksResponseV1(BaseModel):
    projectId: str
    count: int = 0
    rows: list[dict] = Field(default_factory=list)


class ProjectNotificationsResponseV1(BaseModel):
    projectId: str
    count: int = 0
    rows: list[dict] = Field(default_factory=list)


class ProjectOrchestratorActionResponseV1(BaseModel):
    projectId: str
    version: int
    eventType: str
    actions: list[str] = Field(default_factory=list)
    state: dict = Field(default_factory=dict)


class DpMissingDataPatchRequestV1(BaseModel):
    missingItemCode: str = Field(min_length=2, max_length=80)
    editorType: str = Field(min_length=2, max_length=80)
    dpProjectId: str = Field(min_length=2, max_length=80)
    projectId: str = Field(min_length=2, max_length=80)
    clientId: str | None = None
    quoteId: str | None = None
    layoutId: str | None = None
    source: str = Field(default="dp-mairie-ui", min_length=2, max_length=80)
    actor: str = Field(default="dp-mairie-ui", min_length=1, max_length=120)
    modifiedAt: str | None = None
    values: dict = Field(default_factory=dict)


class DpMissingDataPatchResponseV1(BaseModel):
    ok: bool = True
    projectId: str
    version: int
    eventType: str
    missingItemCode: str
    editorType: str
    savedAt: str
    checklist: dict = Field(default_factory=dict)
    regeneratedPieces: list[str] = Field(default_factory=list)
    state: dict = Field(default_factory=dict)


class ProjectDashboardDirectionResponseV1(BaseModel):
    kpis: dict = Field(default_factory=dict)
    generatedAt: Optional[str] = None


class ProjectDashboardInstallerResponseV1(BaseModel):
    projectId: str
    planning: dict = Field(default_factory=dict)
    material: dict = Field(default_factory=dict)
    address: dict = Field(default_factory=dict)
    documents: dict = Field(default_factory=dict)
    photos: list = Field(default_factory=list)
    signatureClient: bool = False
    paymentRemaining: float = 0
    tasks: list[dict] = Field(default_factory=list)


class ProjectDashboardAccountingResponseV1(BaseModel):
    projectId: str
    invoices: list = Field(default_factory=list)
    payments: list = Field(default_factory=list)
    reminders: list = Field(default_factory=list)
    tva: dict = Field(default_factory=dict)
    exports: list = Field(default_factory=list)
    tasks: list[dict] = Field(default_factory=list)


class ProjectTechnicalDocumentationResponseV1(BaseModel):
    generatedAt: Optional[str] = None
    modules: list[str] = Field(default_factory=list)
    api: list[str] = Field(default_factory=list)
    database: dict = Field(default_factory=dict)
    markdown: str = ""