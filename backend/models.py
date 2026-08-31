"""SQLAlchemy models for the Sprint 1 project foundation."""

from datetime import datetime, timezone
from enum import StrEnum
from typing import Optional
from uuid import uuid4

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.database import Base


def utc_now() -> datetime:
	return datetime.now(timezone.utc)


class ClientType(StrEnum):
	PARTICULIER = "PARTICULIER"
	ENTREPRISE = "ENTREPRISE"
	COLLECTIVITE = "COLLECTIVITE"
	ASSOCIATION = "ASSOCIATION"
	AUTRE = "AUTRE"


class ClientStatus(StrEnum):
	PROSPECT = "PROSPECT"
	ACTIF = "ACTIF"
	INACTIF = "INACTIF"
	ARCHIVE = "ARCHIVE"


class ProjectStatus(StrEnum):
	BROUILLON = "BROUILLON"


class StudyStatus(StrEnum):
	BROUILLON = "BROUILLON"


class AddressStatus(StrEnum):
	INCOMPLETE = "INCOMPLETE"
	COMPLETE = "COMPLETE"


class GpsStatus(StrEnum):
	NON_RENSEIGNE = "NON_RENSEIGNE"
	NON_VALIDE = "NON_VALIDE"
	VALIDE = "VALIDE"


class Client(Base):
	__tablename__ = "clients"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	reference: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
	type_client: Mapped[str] = mapped_column(String(32), nullable=False)
	nom: Mapped[str] = mapped_column(String(160), nullable=False)
	prenom: Mapped[Optional[str]] = mapped_column(String(160))
	raison_sociale: Mapped[Optional[str]] = mapped_column(String(200))
	email_principal: Mapped[Optional[str]] = mapped_column(String(320))
	telephone_principal: Mapped[Optional[str]] = mapped_column(String(40))
	statut: Mapped[str] = mapped_column(String(32), default=ClientStatus.PROSPECT, nullable=False)
	date_creation: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	date_modification: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

	etudes: Mapped[list["Etude"]] = relationship(back_populates="client")
	projets: Mapped[list["Projet"]] = relationship(back_populates="client")


class Etude(Base):
	__tablename__ = "etudes"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	reference: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	statut: Mapped[str] = mapped_column(String(32), default=StudyStatus.BROUILLON, nullable=False)
	date_creation: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	date_modification: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

	client: Mapped[Client] = relationship(back_populates="etudes")
	projet: Mapped["Projet"] = relationship(back_populates="etude", uselist=False)


class Projet(Base):
	__tablename__ = "projets"
	__table_args__ = (UniqueConstraint("etude_id", name="uq_projet_etude"),)

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	reference: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
	titre: Mapped[str] = mapped_column(String(200), nullable=False)
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	etude_id: Mapped[str] = mapped_column(ForeignKey("etudes.id"), unique=True, nullable=False)
	statut: Mapped[str] = mapped_column(String(32), default=ProjectStatus.BROUILLON, nullable=False)
	date_creation: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	date_modification: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

	client: Mapped[Client] = relationship(back_populates="projets")
	etude: Mapped[Etude] = relationship(back_populates="projet")
	adresse_site: Mapped["AdresseSite"] = relationship(back_populates="projet", uselist=False, cascade="all, delete-orphan")
	point_gps: Mapped["PointGPS"] = relationship(back_populates="projet", uselist=False, cascade="all, delete-orphan")

	@property
	def client_nom(self) -> str:
		return self.client.nom

	@property
	def client_reference(self) -> str:
		return self.client.reference


class AdresseSite(Base):
	__tablename__ = "adresses_site"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	projet_id: Mapped[str] = mapped_column(ForeignKey("projets.id"), unique=True, nullable=False)
	ligne_principale: Mapped[Optional[str]] = mapped_column(String(200))
	complement: Mapped[Optional[str]] = mapped_column(String(200))
	code_postal: Mapped[Optional[str]] = mapped_column(String(20))
	commune: Mapped[Optional[str]] = mapped_column(String(160))
	pays: Mapped[str] = mapped_column(String(80), default="France", nullable=False)
	statut_completude: Mapped[str] = mapped_column(String(32), default=AddressStatus.INCOMPLETE, nullable=False)
	date_creation: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	date_modification: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

	projet: Mapped[Projet] = relationship(back_populates="adresse_site")


class PointGPS(Base):
	__tablename__ = "points_gps"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	projet_id: Mapped[str] = mapped_column(ForeignKey("projets.id"), unique=True, nullable=False)
	latitude: Mapped[Optional[float]] = mapped_column()
	longitude: Mapped[Optional[float]] = mapped_column()
	systeme_coordonnees: Mapped[Optional[str]] = mapped_column(String(40))
	statut: Mapped[str] = mapped_column(String(32), default=GpsStatus.NON_RENSEIGNE, nullable=False)
	date_validation: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	date_creation: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	date_modification: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

	projet: Mapped[Projet] = relationship(back_populates="point_gps")


class ProjectStateV1(Base):
	__tablename__ = "project_states_v1"
	__table_args__ = (UniqueConstraint("project_id", name="uq_project_state_project"),)

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	project_id: Mapped[str] = mapped_column(ForeignKey("projets.id"), nullable=False)
	project_reference: Mapped[str] = mapped_column(String(32), nullable=False)
	version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
	snapshot_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
	last_event_type: Mapped[str] = mapped_column(String(80), default="project.created", nullable=False)
	last_actor: Mapped[str] = mapped_column(String(120), default="system", nullable=False)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class ProjectEventV1(Base):
	__tablename__ = "project_events_v1"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	project_id: Mapped[str] = mapped_column(ForeignKey("projets.id"), nullable=False)
	event_type: Mapped[str] = mapped_column(String(80), nullable=False)
	source_module: Mapped[str] = mapped_column(String(60), nullable=False)
	actor: Mapped[str] = mapped_column(String(120), default="system", nullable=False)
	payload_json: Mapped[Optional[str]] = mapped_column(Text)
	state_version: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class ProjectRuleExecutionV1(Base):
	__tablename__ = "project_rule_executions_v1"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	project_id: Mapped[str] = mapped_column(ForeignKey("projets.id"), nullable=False)
	rule_key: Mapped[str] = mapped_column(String(80), nullable=False)
	trigger_event: Mapped[str] = mapped_column(String(80), nullable=False)
	actor: Mapped[str] = mapped_column(String(120), default="system", nullable=False)
	status: Mapped[str] = mapped_column(String(20), default="EXECUTED", nullable=False)
	details_json: Mapped[Optional[str]] = mapped_column(Text)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class ProjectTaskV1(Base):
	__tablename__ = "project_tasks_v1"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	project_id: Mapped[str] = mapped_column(ForeignKey("projets.id"), nullable=False)
	module: Mapped[str] = mapped_column(String(60), nullable=False)
	title: Mapped[str] = mapped_column(String(240), nullable=False)
	assignee_role: Mapped[str] = mapped_column(String(60), nullable=False)
	assignee_user: Mapped[Optional[str]] = mapped_column(String(120))
	status: Mapped[str] = mapped_column(String(20), default="OPEN", nullable=False)
	actor: Mapped[str] = mapped_column(String(120), default="system", nullable=False)
	metadata_json: Mapped[Optional[str]] = mapped_column(Text)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class ProjectNotificationV1(Base):
	__tablename__ = "project_notifications_v1"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	project_id: Mapped[str] = mapped_column(ForeignKey("projets.id"), nullable=False)
	audience_role: Mapped[str] = mapped_column(String(60), nullable=False)
	audience_user: Mapped[Optional[str]] = mapped_column(String(120))
	status: Mapped[str] = mapped_column(String(20), default="UNREAD", nullable=False)
	event_type: Mapped[str] = mapped_column(String(80), default="notification.generated", nullable=False)
	message: Mapped[str] = mapped_column(String(500), nullable=False)
	actor: Mapped[str] = mapped_column(String(120), default="system", nullable=False)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class GmailConnectionStatus(StrEnum):
	DISCONNECTED = "DISCONNECTED"
	CONNECTED = "CONNECTED"
	EXPIRED = "EXPIRED"


class GmailOAuthConnection(Base):
	__tablename__ = "gmail_oauth_connections"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	account_email: Mapped[Optional[str]] = mapped_column(String(320))
	status: Mapped[str] = mapped_column(String(24), default=GmailConnectionStatus.DISCONNECTED, nullable=False)
	encrypted_tokens: Mapped[Optional[str]] = mapped_column(Text)
	scopes: Mapped[Optional[str]] = mapped_column(Text)
	oauth_state: Mapped[Optional[str]] = mapped_column(String(128))
	oauth_state_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	authorization_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	last_sync_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	messages_analyzed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	signed_quotes_detected: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	documents_to_verify: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	date_creation: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	date_modification: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class GmailImportedDocument(Base):
	__tablename__ = "gmail_imported_documents"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	gmail_message_id: Mapped[str] = mapped_column(String(128), nullable=False)
	attachment_id: Mapped[str] = mapped_column(String(128), nullable=False)
	filename: Mapped[str] = mapped_column(String(260), nullable=False)
	mime_type: Mapped[Optional[str]] = mapped_column(String(120))
	sha256: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
	saved_path: Mapped[str] = mapped_column(String(500), nullable=False)
	client_id: Mapped[Optional[str]] = mapped_column(ForeignKey("clients.id"))
	project_id: Mapped[Optional[str]] = mapped_column(ForeignKey("projets.id"))
	imported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class CrmImportedSourceType(StrEnum):
	GMAIL = "GMAIL"
	SUPPLIER_ORDER_DOCUMENT = "SUPPLIER_ORDER_DOCUMENT"


class CrmDetectedDocumentType(StrEnum):
	QUOTE = "QUOTE"
	SIGNED_QUOTE = "SIGNED_QUOTE"
	INVOICE = "INVOICE"
	PAYMENT = "PAYMENT"
	CLIENT_ONLY = "CLIENT_ONLY"
	REVIEW = "REVIEW"


class CrmDocumentClassification(Base):
	__tablename__ = "crm_document_classifications"
	__table_args__ = (
		UniqueConstraint("source_type", "source_id", name="uq_crm_doc_classification_source"),
	)

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	source_type: Mapped[str] = mapped_column(String(40), nullable=False)
	source_id: Mapped[str] = mapped_column(String(36), nullable=False)
	current_module: Mapped[str] = mapped_column(String(32), default="billing", nullable=False)
	detected_type: Mapped[str] = mapped_column(String(32), default=CrmDetectedDocumentType.REVIEW, nullable=False)
	has_invoice_number: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
	has_quote_number: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
	has_signed_proof: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
	client_id: Mapped[Optional[str]] = mapped_column(ForeignKey("clients.id"))
	proposed_action: Mapped[str] = mapped_column(String(40), default="MOVE_TO_REVIEW", nullable=False)
	confidence: Mapped[float] = mapped_column(default=0.0, nullable=False)
	fingerprint: Mapped[str] = mapped_column(String(80), default="", nullable=False)
	audit_payload_json: Mapped[Optional[str]] = mapped_column(Text)
	applied_migration_key: Mapped[Optional[str]] = mapped_column(String(80))
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class CrmReviewQueueItem(Base):
	__tablename__ = "crm_review_queue_items"
	__table_args__ = (
		UniqueConstraint("source_type", "source_id", "reason", name="uq_crm_review_source_reason"),
	)

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	source_type: Mapped[str] = mapped_column(String(40), nullable=False)
	source_id: Mapped[str] = mapped_column(String(36), nullable=False)
	reason: Mapped[str] = mapped_column(String(80), nullable=False)
	payload_json: Mapped[Optional[str]] = mapped_column(Text)
	resolved: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class CrmClientImportTrace(Base):
	__tablename__ = "crm_client_import_traces"
	__table_args__ = (
		UniqueConstraint("source_type", "source_id", name="uq_crm_client_import_source"),
	)

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	source_type: Mapped[str] = mapped_column(String(40), nullable=False)
	source_id: Mapped[str] = mapped_column(String(36), nullable=False)
	client_id: Mapped[Optional[str]] = mapped_column(ForeignKey("clients.id"))
	decision: Mapped[str] = mapped_column(String(40), default="REVIEW", nullable=False)
	confidence: Mapped[float] = mapped_column(default=0.0, nullable=False)
	score: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	raw_payload_json: Mapped[Optional[str]] = mapped_column(Text)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class CrmMaintenanceRun(Base):
	__tablename__ = "crm_maintenance_runs"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	operation_key: Mapped[str] = mapped_column(String(80), nullable=False)
	dry_run: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
	analyzed_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	kept_invoices: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	moved_quotes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	moved_signed_quotes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	to_review_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	detected_client_rows: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	created_clients: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	updated_clients: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	duplicates_avoided: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	errors_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	status: Mapped[str] = mapped_column(String(20), default="DRY_RUN", nullable=False)
	backup_path: Mapped[Optional[str]] = mapped_column(String(600))
	summary_json: Mapped[Optional[str]] = mapped_column(Text)
	executed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class ExcelConnectionStatus(StrEnum):
	DISCONNECTED = "DISCONNECTED"
	CONNECTED = "CONNECTED"
	EXPIRED = "EXPIRED"


class ExcelOAuthConnection(Base):
	__tablename__ = "excel_oauth_connections"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	account_email: Mapped[Optional[str]] = mapped_column(String(320))
	status: Mapped[str] = mapped_column(String(24), default=ExcelConnectionStatus.DISCONNECTED, nullable=False)
	encrypted_tokens: Mapped[Optional[str]] = mapped_column(Text)
	scopes: Mapped[Optional[str]] = mapped_column(Text)
	oauth_state: Mapped[Optional[str]] = mapped_column(String(128))
	oauth_state_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	authorization_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	last_sync_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	last_workbook_item_id: Mapped[Optional[str]] = mapped_column(String(200))
	last_table_name: Mapped[Optional[str]] = mapped_column(String(200))
	last_rows_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	date_creation: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	date_modification: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class ExcelSourceKey(StrEnum):
	SOURCE_1 = "SOURCE_1"
	SOURCE_2 = "SOURCE_2"


class ExcelSyncRunStatus(StrEnum):
	SUCCESS = "SUCCESS"
	PARTIAL = "PARTIAL"
	FAILED = "FAILED"


class ExcelSourceConnection(Base):
	__tablename__ = "excel_source_connections"
	__table_args__ = (UniqueConstraint("source_key", name="uq_excel_source_key"),)

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	source_key: Mapped[str] = mapped_column(String(20), nullable=False)
	label: Mapped[str] = mapped_column(String(120), nullable=False)
	drive_id: Mapped[Optional[str]] = mapped_column(String(200))
	item_id: Mapped[Optional[str]] = mapped_column(String(260))
	workbook_name: Mapped[Optional[str]] = mapped_column(String(260))
	worksheet_name: Mapped[Optional[str]] = mapped_column(String(260))
	table_name: Mapped[Optional[str]] = mapped_column(String(260))
	enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
	column_mapping_json: Mapped[Optional[str]] = mapped_column(Text)
	last_sync_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	last_sync_status: Mapped[Optional[str]] = mapped_column(String(40))
	rows_read: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	last_error: Mapped[Optional[str]] = mapped_column(Text)
	date_creation: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	date_modification: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class ExcelSourceSyncRun(Base):
	__tablename__ = "excel_source_sync_runs"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	run_scope: Mapped[str] = mapped_column(String(20), nullable=False)
	source_key: Mapped[Optional[str]] = mapped_column(String(20))
	status: Mapped[str] = mapped_column(String(20), default=ExcelSyncRunStatus.SUCCESS, nullable=False)
	rows_read: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	created_clients: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	updated_clients: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	identical_rows: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	duplicate_rows: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	conflicts_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	errors_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	summary_json: Mapped[Optional[str]] = mapped_column(Text)
	started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))


class ExcelClientSourceLink(Base):
	__tablename__ = "excel_client_source_links"
	__table_args__ = (
		UniqueConstraint("source_key", "external_row_id", name="uq_excel_source_external_row"),
	)

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	source_key: Mapped[str] = mapped_column(String(20), nullable=False)
	external_row_id: Mapped[str] = mapped_column(String(120), nullable=False)
	row_index: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	last_sync_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	raw_payload_json: Mapped[Optional[str]] = mapped_column(Text)
	date_creation: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	date_modification: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class SupplierMatchStatus(StrEnum):
	AUTO = "AUTO"
	REVIEW = "REVIEW"
	UNMATCHED = "UNMATCHED"
	IGNORED = "IGNORED"


class SupplierRunStatus(StrEnum):
	PREVIEW = "PREVIEW"
	IMPORTED = "IMPORTED"
	FAILED = "FAILED"


class WattuneedSession(Base):
	__tablename__ = "wattuneed_sessions"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	user_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
	account_label: Mapped[Optional[str]] = mapped_column(String(200))
	encrypted_storage_state: Mapped[Optional[str]] = mapped_column(Text)
	session_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	last_successful_sync_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	connected: Mapped[bool] = mapped_column(default=False, nullable=False)
	date_creation: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	date_modification: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class SupplierOrder(Base):
	__tablename__ = "supplier_orders"
	__table_args__ = (
		UniqueConstraint("supplier", "supplier_order_reference", name="uq_supplier_order_ref"),
	)

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	supplier: Mapped[str] = mapped_column(String(40), nullable=False)
	supplier_order_id: Mapped[Optional[str]] = mapped_column(String(120))
	supplier_order_reference: Mapped[str] = mapped_column(String(120), nullable=False)
	client_id: Mapped[Optional[str]] = mapped_column(ForeignKey("clients.id"))
	project_id: Mapped[Optional[str]] = mapped_column(ForeignKey("projets.id"))
	order_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	status: Mapped[Optional[str]] = mapped_column(String(80))
	subtotal_excl_tax: Mapped[Optional[float]] = mapped_column()
	tax_amount: Mapped[Optional[float]] = mapped_column()
	total_incl_tax: Mapped[Optional[float]] = mapped_column()
	currency: Mapped[str] = mapped_column(String(10), default="EUR", nullable=False)
	delivery_address_json: Mapped[Optional[str]] = mapped_column(Text)
	billing_address_json: Mapped[Optional[str]] = mapped_column(Text)
	shipment_json: Mapped[Optional[str]] = mapped_column(Text)
	imported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	last_synced_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	raw_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
	match_score: Mapped[Optional[int]] = mapped_column(Integer)
	match_status: Mapped[str] = mapped_column(String(24), default=SupplierMatchStatus.UNMATCHED, nullable=False)


class SupplierOrderItem(Base):
	__tablename__ = "supplier_order_items"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	supplier_order_id: Mapped[str] = mapped_column(ForeignKey("supplier_orders.id"), nullable=False)
	supplier_line_id: Mapped[Optional[str]] = mapped_column(String(120))
	product_name: Mapped[Optional[str]] = mapped_column(String(260))
	manufacturer: Mapped[Optional[str]] = mapped_column(String(160))
	sku: Mapped[Optional[str]] = mapped_column(String(160))
	supplier_reference: Mapped[Optional[str]] = mapped_column(String(160))
	manufacturer_reference: Mapped[Optional[str]] = mapped_column(String(160))
	model: Mapped[Optional[str]] = mapped_column(String(180))
	quantity: Mapped[float] = mapped_column(default=0, nullable=False)
	quantity_shipped: Mapped[Optional[float]] = mapped_column()
	quantity_delivered: Mapped[Optional[float]] = mapped_column()
	quantity_remaining: Mapped[Optional[float]] = mapped_column()
	unit_price_excl_tax: Mapped[Optional[float]] = mapped_column()
	discount_amount: Mapped[Optional[float]] = mapped_column()
	total_excl_tax: Mapped[Optional[float]] = mapped_column()
	vat_rate: Mapped[Optional[float]] = mapped_column()
	total_incl_tax: Mapped[Optional[float]] = mapped_column()
	category: Mapped[Optional[str]] = mapped_column(String(120))
	product_status: Mapped[Optional[str]] = mapped_column(String(120))
	parcel_number: Mapped[Optional[str]] = mapped_column(String(160))
	tracking_number: Mapped[Optional[str]] = mapped_column(String(200))
	shipped_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	serial_number: Mapped[Optional[str]] = mapped_column(String(200))
	product_url: Mapped[Optional[str]] = mapped_column(String(500))
	image_url: Mapped[Optional[str]] = mapped_column(String(500))
	raw_line_payload_json: Mapped[Optional[str]] = mapped_column(Text)
	date_creation: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	date_modification: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class SupplierOrderDocument(Base):
	__tablename__ = "supplier_order_documents"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	supplier_order_id: Mapped[str] = mapped_column(ForeignKey("supplier_orders.id"), nullable=False)
	type: Mapped[Optional[str]] = mapped_column(String(80))
	reference: Mapped[Optional[str]] = mapped_column(String(160))
	filename: Mapped[Optional[str]] = mapped_column(String(260))
	local_path_or_storage_id: Mapped[Optional[str]] = mapped_column(String(600))
	imported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class SupplierOrderDetailHistory(Base):
	__tablename__ = "supplier_order_detail_history"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	supplier_order_id: Mapped[str] = mapped_column(ForeignKey("supplier_orders.id"), nullable=False)
	supplier_order_reference: Mapped[str] = mapped_column(String(160), nullable=False)
	action_origin: Mapped[str] = mapped_column(String(80), default="system", nullable=False)
	actor_user: Mapped[str] = mapped_column(String(120), default="system", nullable=False)
	retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	refreshed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	old_items_json: Mapped[Optional[str]] = mapped_column(Text)
	new_items_json: Mapped[Optional[str]] = mapped_column(Text)
	quantity_changes_json: Mapped[Optional[str]] = mapped_column(Text)
	status_changes_json: Mapped[Optional[str]] = mapped_column(Text)
	added_items_json: Mapped[Optional[str]] = mapped_column(Text)
	removed_items_json: Mapped[Optional[str]] = mapped_column(Text)


class WattuneedSyncRun(Base):
	__tablename__ = "wattuneed_sync_runs"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	user_id: Mapped[str] = mapped_column(String(64), nullable=False)
	started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	requested_limit: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
	fetched_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	created_order_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	updated_order_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	created_client_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	matched_client_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	unresolved_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	warning_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	error_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	status: Mapped[str] = mapped_column(String(24), default=SupplierRunStatus.PREVIEW, nullable=False)
	preview_payload_json: Mapped[Optional[str]] = mapped_column(Text)


class WattuneedMatchLearningRule(Base):
	__tablename__ = "wattuneed_match_learning_rules"
	__table_args__ = (
		UniqueConstraint("field_key", "order_value_norm", "client_value_norm", name="uq_wtn_match_learning_triplet"),
	)

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	field_key: Mapped[str] = mapped_column(String(60), nullable=False)
	order_value_norm: Mapped[str] = mapped_column(String(240), nullable=False)
	client_value_norm: Mapped[str] = mapped_column(String(240), nullable=False)
	success_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	failure_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	last_used_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class WattuneedMatchDecisionLog(Base):
	__tablename__ = "wattuneed_match_decision_logs"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	run_id: Mapped[Optional[str]] = mapped_column(ForeignKey("wattuneed_sync_runs.id"))
	supplier_order_reference: Mapped[str] = mapped_column(String(140), nullable=False)
	actor_user: Mapped[str] = mapped_column(String(120), default="local-user", nullable=False)
	action: Mapped[str] = mapped_column(String(40), nullable=False)
	old_client_id: Mapped[Optional[str]] = mapped_column(ForeignKey("clients.id"))
	new_client_id: Mapped[Optional[str]] = mapped_column(ForeignKey("clients.id"))
	client_id: Mapped[Optional[str]] = mapped_column(ForeignKey("clients.id"))
	score: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	match_state: Mapped[str] = mapped_column(String(40), nullable=False)
	reason_text: Mapped[Optional[str]] = mapped_column(String(500))
	reasons_json: Mapped[Optional[str]] = mapped_column(Text)
	differences_json: Mapped[Optional[str]] = mapped_column(Text)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class WattuneedMaterialGap(Base):
	__tablename__ = "wattuneed_material_gaps"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	supplier_order_reference: Mapped[str] = mapped_column(String(140), nullable=False)
	client_id: Mapped[Optional[str]] = mapped_column(ForeignKey("clients.id"))
	planned_json: Mapped[Optional[str]] = mapped_column(Text)
	ordered_json: Mapped[Optional[str]] = mapped_column(Text)
	received_json: Mapped[Optional[str]] = mapped_column(Text)
	installed_json: Mapped[Optional[str]] = mapped_column(Text)
	gaps_json: Mapped[Optional[str]] = mapped_column(Text)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class CrmClientWorkflowStatus(StrEnum):
	PROSPECT = "Prospect"
	STUDY_IN_PROGRESS = "Étude en cours"
	QUOTE_SENT = "Devis envoyé"
	QUOTE_SIGNED = "Devis signé"
	DEPOSIT_RECEIVED = "Acompte reçu"
	SUPPLIER_ORDER_TO_DO = "Commande fournisseur à faire"
	SUPPLIER_ORDER_PLACED = "Commande fournisseur passée"
	MATERIAL_RECEIVED = "Matériel reçu"
	INSTALLATION_TO_PLAN = "Pose à planifier"
	INSTALLATION_PLANNED = "Pose planifiée"
	INSTALLATION_DONE = "Pose terminée"
	BALANCE_TO_COLLECT = "Solde à encaisser"
	FILE_DONE = "Dossier terminé"
	AFTER_SALES_OPEN = "SAV ouvert"
	FILE_CANCELLED = "Dossier annulé"


class CrmPaymentStatus(StrEnum):
	TO_REQUEST = "À demander"
	PENDING = "En attente"
	PARTIAL = "Partiel"
	RECEIVED = "Reçu"
	REFUSED = "Refusé"
	REFUNDED = "Remboursé"


class CrmServiceStatus(StrEnum):
	OPEN = "Ouvert"
	IN_PROGRESS = "En cours"
	CLOSED = "Fermé"


class CrmInstallationStatus(StrEnum):
	TO_PLAN = "À planifier"
	PROPOSED = "Proposée"
	CONFIRMED = "Confirmée"
	IN_PROGRESS = "En cours"
	DONE = "Terminée"
	POSTPONED = "Reportée"
	CANCELLED = "Annulée"


class CrmEditionLeadStatus(StrEnum):
	NEW = "Nouveau"
	CALLBACK = "À rappeler"
	DISCUSSION = "En discussion"
	WAITING_DOCUMENTS = "En attente documents"
	READY = "Prêt pour étude"
	CONVERTED = "Converti"


class CrmClientProfile(Base):
	__tablename__ = "crm_client_profiles"
	__table_args__ = (UniqueConstraint("client_id", name="uq_crm_client_profile_client"),)

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	workflow_status: Mapped[str] = mapped_column(String(80), default=CrmClientWorkflowStatus.PROSPECT, nullable=False)
	installer_name: Mapped[Optional[str]] = mapped_column(String(160))
	installation_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	installation_power_kwc: Mapped[Optional[float]] = mapped_column()
	battery_label: Mapped[Optional[str]] = mapped_column(String(120))
	quote_total_ht: Mapped[Optional[float]] = mapped_column()
	quote_total_vat: Mapped[Optional[float]] = mapped_column()
	quote_total_ttc: Mapped[Optional[float]] = mapped_column()
	wattuneed_reference: Mapped[Optional[str]] = mapped_column(String(160))
	wattuneed_amount_ttc: Mapped[Optional[float]] = mapped_column()
	supplier_order_status: Mapped[Optional[str]] = mapped_column(String(80))
	remaining_to_pay: Mapped[Optional[float]] = mapped_column()
	payment_status: Mapped[str] = mapped_column(String(40), default=CrmPaymentStatus.PENDING, nullable=False)
	service_status: Mapped[str] = mapped_column(String(40), default=CrmServiceStatus.OPEN, nullable=False)
	billing_address_line: Mapped[Optional[str]] = mapped_column(String(220))
	billing_postal_code: Mapped[Optional[str]] = mapped_column(String(20))
	billing_city: Mapped[Optional[str]] = mapped_column(String(160))
	housing_type: Mapped[Optional[str]] = mapped_column(String(120))
	annual_consumption_kwh: Mapped[Optional[int]] = mapped_column(Integer)
	meter_type: Mapped[Optional[str]] = mapped_column(String(40))
	notes: Mapped[Optional[str]] = mapped_column(Text)
	lead_origin: Mapped[Optional[str]] = mapped_column(String(160))
	sales_owner: Mapped[Optional[str]] = mapped_column(String(160))
	raw_client_import_text: Mapped[Optional[str]] = mapped_column(Text)
	validated_fields_json: Mapped[Optional[str]] = mapped_column(Text)
	last_updated_by: Mapped[Optional[str]] = mapped_column(String(120))
	date_creation: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	date_modification: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class CrmEditionLeadV1(Base):
	__tablename__ = "crm_edition_leads_v1"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)
	first_name: Mapped[Optional[str]] = mapped_column(String(160))
	last_name: Mapped[Optional[str]] = mapped_column(String(160))
	phone: Mapped[Optional[str]] = mapped_column(String(40))
	email: Mapped[Optional[str]] = mapped_column(String(320))
	address: Mapped[Optional[str]] = mapped_column(String(220))
	postal_code: Mapped[Optional[str]] = mapped_column(String(20))
	city: Mapped[Optional[str]] = mapped_column(String(160))
	annual_consumption_kwh: Mapped[Optional[int]] = mapped_column(Integer)
	electrical_phase: Mapped[Optional[str]] = mapped_column(String(40))
	battery_required: Mapped[Optional[str]] = mapped_column(String(40))
	battery_capacity_kwh: Mapped[Optional[float]] = mapped_column()
	desired_power_kwc: Mapped[Optional[float]] = mapped_column()
	roof_type: Mapped[Optional[str]] = mapped_column(String(80))
	roof_orientation: Mapped[Optional[str]] = mapped_column(String(80))
	roof_slope: Mapped[Optional[str]] = mapped_column(String(80))
	notes: Mapped[Optional[str]] = mapped_column(Text)
	callback_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	status: Mapped[str] = mapped_column(String(80), default=CrmEditionLeadStatus.NEW, nullable=False)
	source_type: Mapped[Optional[str]] = mapped_column(String(80))
	source_prospect_id: Mapped[Optional[str]] = mapped_column(String(120), index=True)
	converted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	study_id: Mapped[Optional[str]] = mapped_column(String(36))
	project_id: Mapped[Optional[str]] = mapped_column(String(36))
	client_id: Mapped[Optional[str]] = mapped_column(String(36))


class CrmClientPlanning(Base):
	__tablename__ = "crm_client_planning"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	planned_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	planned_time: Mapped[Optional[str]] = mapped_column(String(20))
	estimated_duration_hours: Mapped[Optional[float]] = mapped_column()
	installer_name: Mapped[Optional[str]] = mapped_column(String(160))
	team_name: Mapped[Optional[str]] = mapped_column(String(160))
	vehicle_name: Mapped[Optional[str]] = mapped_column(String(120))
	intervention_status: Mapped[str] = mapped_column(String(40), default=CrmInstallationStatus.TO_PLAN, nullable=False)
	comment: Mapped[Optional[str]] = mapped_column(Text)
	client_confirmation: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
	date_creation: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	date_modification: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class CrmClientPayment(Base):
	__tablename__ = "crm_client_payments"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	payment_type: Mapped[Optional[str]] = mapped_column(String(80))
	expected_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	received_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	amount: Mapped[float] = mapped_column(default=0, nullable=False)
	payment_method: Mapped[Optional[str]] = mapped_column(String(80))
	reference: Mapped[Optional[str]] = mapped_column(String(160))
	status: Mapped[str] = mapped_column(String(40), default=CrmPaymentStatus.PENDING, nullable=False)
	proof_document_path: Mapped[Optional[str]] = mapped_column(String(600))
	note: Mapped[Optional[str]] = mapped_column(Text)
	date_creation: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	date_modification: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class CrmSavPriority(StrEnum):
	LOW = "Basse"
	MEDIUM = "Moyenne"
	HIGH = "Haute"
	URGENT = "Urgente"


class CrmSavStatus(StrEnum):
	NEW = "Nouveau"
	ANALYSIS = "En analyse"
	WAITING_CLIENT = "En attente client"
	WAITING_SUPPLIER = "En attente fournisseur"
	PLANNED = "Intervention planifiée"
	RESOLVED = "Résolu"
	CLOSED = "Fermé"


class CrmClientSavTicket(Base):
	__tablename__ = "crm_client_sav_tickets"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	ticket_number: Mapped[str] = mapped_column(String(80), nullable=False)
	opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	priority: Mapped[str] = mapped_column(String(40), default=CrmSavPriority.MEDIUM, nullable=False)
	description: Mapped[Optional[str]] = mapped_column(Text)
	photos_json: Mapped[Optional[str]] = mapped_column(Text)
	concerned_material: Mapped[Optional[str]] = mapped_column(Text)
	diagnostic: Mapped[Optional[str]] = mapped_column(Text)
	planned_intervention_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	technician: Mapped[Optional[str]] = mapped_column(String(160))
	status: Mapped[str] = mapped_column(String(40), default=CrmSavStatus.NEW, nullable=False)
	resolution: Mapped[Optional[str]] = mapped_column(Text)
	date_modification: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class CrmClientDocument(Base):
	__tablename__ = "crm_client_documents"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	document_type: Mapped[str] = mapped_column(String(80), nullable=False)
	label: Mapped[Optional[str]] = mapped_column(String(200))
	path_or_storage_id: Mapped[Optional[str]] = mapped_column(String(700))
	source: Mapped[Optional[str]] = mapped_column(String(80))
	linked_reference: Mapped[Optional[str]] = mapped_column(String(160))
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class CrmClientHistoryEvent(Base):
	__tablename__ = "crm_client_history_events"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	user_name: Mapped[str] = mapped_column(String(160), default="system", nullable=False)
	action: Mapped[str] = mapped_column(String(120), nullable=False)
	old_value: Mapped[Optional[str]] = mapped_column(Text)
	new_value: Mapped[Optional[str]] = mapped_column(Text)
	source: Mapped[Optional[str]] = mapped_column(String(120))


class CrmInstallerDossierV2(Base):
	__tablename__ = "crm_installer_dossiers_v2"
	__table_args__ = (UniqueConstraint("client_id", name="uq_installer_dossier_client_v2"),)

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	project_reference: Mapped[Optional[str]] = mapped_column(String(120))
	generation_trigger: Mapped[str] = mapped_column(String(80), default="manual", nullable=False)
	status: Mapped[str] = mapped_column(String(40), default="ACTIVE", nullable=False)
	version_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
	offline_ready: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
	payload_json: Mapped[Optional[str]] = mapped_column(Text)
	last_export_pdf_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	last_export_zip_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class CrmInstallerDossierHistoryV2(Base):
	__tablename__ = "crm_installer_dossier_history_v2"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	dossier_id: Mapped[str] = mapped_column(ForeignKey("crm_installer_dossiers_v2.id"), nullable=False)
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	event_type: Mapped[str] = mapped_column(String(80), nullable=False)
	event_origin: Mapped[str] = mapped_column(String(80), default="system", nullable=False)
	actor_user: Mapped[str] = mapped_column(String(120), default="system", nullable=False)
	old_payload_json: Mapped[Optional[str]] = mapped_column(Text)
	new_payload_json: Mapped[Optional[str]] = mapped_column(Text)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class CrmInstallerOfflineSyncV2(Base):
	__tablename__ = "crm_installer_offline_sync_v2"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	dossier_id: Mapped[str] = mapped_column(ForeignKey("crm_installer_dossiers_v2.id"), nullable=False)
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	sync_action: Mapped[str] = mapped_column(String(80), nullable=False)
	payload_json: Mapped[Optional[str]] = mapped_column(Text)
	status: Mapped[str] = mapped_column(String(40), default="QUEUED", nullable=False)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	processed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))


class CrmWorkflowEventV4(Base):
	__tablename__ = "crm_workflow_events_v4"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	stage_label: Mapped[str] = mapped_column(String(80), nullable=False)
	occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	metadata_json: Mapped[Optional[str]] = mapped_column(Text)
	auto_generated: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
	source: Mapped[Optional[str]] = mapped_column(String(120))
	user_name: Mapped[str] = mapped_column(String(160), default="system", nullable=False)


class CrmClientInvoiceV4(Base):
	__tablename__ = "crm_client_invoices_v4"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	invoice_type: Mapped[str] = mapped_column(String(40), nullable=False)
	reference: Mapped[str] = mapped_column(String(120), nullable=False)
	issue_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	due_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	amount_ht: Mapped[float] = mapped_column(default=0, nullable=False)
	vat_json: Mapped[Optional[str]] = mapped_column(Text)
	amount_ttc: Mapped[float] = mapped_column(default=0, nullable=False)
	status: Mapped[str] = mapped_column(String(40), default="DRAFT", nullable=False)
	notes: Mapped[Optional[str]] = mapped_column(Text)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class CrmPaymentLinkV4(Base):
	__tablename__ = "crm_payment_links_v4"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	payment_id: Mapped[Optional[str]] = mapped_column(ForeignKey("crm_client_payments.id"))
	channel: Mapped[str] = mapped_column(String(40), nullable=False)
	link_url: Mapped[Optional[str]] = mapped_column(String(600))
	qr_code_payload: Mapped[Optional[str]] = mapped_column(Text)
	amount: Mapped[float] = mapped_column(default=0, nullable=False)
	status: Mapped[str] = mapped_column(String(40), default="ACTIVE", nullable=False)
	expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class CrmReminderV4(Base):
	__tablename__ = "crm_reminders_v4"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	reminder_type: Mapped[str] = mapped_column(String(40), nullable=False)
	status: Mapped[str] = mapped_column(String(40), default="PENDING", nullable=False)
	due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
	payload_json: Mapped[Optional[str]] = mapped_column(Text)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


class CrmSecurityLogV4(Base):
	__tablename__ = "crm_security_logs_v4"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	action: Mapped[str] = mapped_column(String(80), nullable=False)
	actor: Mapped[str] = mapped_column(String(160), nullable=False)
	permissions: Mapped[Optional[str]] = mapped_column(Text)
	target_type: Mapped[Optional[str]] = mapped_column(String(80))
	target_id: Mapped[Optional[str]] = mapped_column(String(80))
	details_json: Mapped[Optional[str]] = mapped_column(Text)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class CrmBackupSnapshotV4(Base):
	__tablename__ = "crm_backup_snapshots_v4"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	created_by: Mapped[str] = mapped_column(String(160), nullable=False)
	file_path: Mapped[str] = mapped_column(String(700), nullable=False)
	file_size_bytes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class StudyTransmissionV1(Base):
	__tablename__ = "study_transmissions_v1"
	__table_args__ = (
		UniqueConstraint("idempotency_key", name="uq_study_transmission_idempotency"),
	)

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	send_id: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
	project_id: Mapped[Optional[str]] = mapped_column(ForeignKey("projets.id"))
	client_id: Mapped[Optional[str]] = mapped_column(ForeignKey("clients.id"))
	quote_reference: Mapped[str] = mapped_column(String(160), nullable=False)
	quote_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
	pdf_filename: Mapped[str] = mapped_column(String(300), nullable=False)
	pdf_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
	original_email_recipient: Mapped[Optional[str]] = mapped_column(String(320))
	actual_email_recipient: Mapped[Optional[str]] = mapped_column(String(320))
	email_subject: Mapped[Optional[str]] = mapped_column(String(300))
	email_status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False)
	brevo_email_message_id: Mapped[Optional[str]] = mapped_column(String(160))
	original_sms_recipient: Mapped[Optional[str]] = mapped_column(String(40))
	actual_sms_recipient: Mapped[Optional[str]] = mapped_column(String(40))
	sms_status: Mapped[str] = mapped_column(String(32), default="not_requested", nullable=False)
	brevo_sms_message_id: Mapped[Optional[str]] = mapped_column(String(160))
	communication_mode: Mapped[str] = mapped_column(String(20), default="test", nullable=False)
	sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	sent_by: Mapped[str] = mapped_column(String(120), default="system", nullable=False)
	error_code: Mapped[Optional[str]] = mapped_column(String(80))
	error_message: Mapped[Optional[str]] = mapped_column(Text)
	idempotency_key: Mapped[str] = mapped_column(String(220), nullable=False)
	metadata_json: Mapped[Optional[str]] = mapped_column(Text)


class SignatureRequestV1(Base):
	__tablename__ = "signature_requests_v1"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	project_id: Mapped[str] = mapped_column(ForeignKey("projets.id"), nullable=False, index=True)
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False, index=True)
	contract_document_package_id: Mapped[Optional[str]] = mapped_column(ForeignKey("contract_document_packages_v1.id"), index=True)
	contract_document_package_version: Mapped[Optional[int]] = mapped_column(Integer)
	pdf_generation_id: Mapped[Optional[str]] = mapped_column(String(80))
	token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
	status: Mapped[str] = mapped_column(String(32), default="CREATED", nullable=False)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
	opened_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	revoked_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	otp_hash: Mapped[Optional[str]] = mapped_column(String(64))
	otp_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	otp_attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
	otp_used_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	otp_channel: Mapped[Optional[str]] = mapped_column(String(16))
	otp_status: Mapped[str] = mapped_column(String(16), default="NOT_REQUESTED", nullable=False)
	otp_provider_message_id: Mapped[Optional[str]] = mapped_column(String(160))
	otp_error_code: Mapped[Optional[str]] = mapped_column(String(80))
	consent_version: Mapped[Optional[str]] = mapped_column(String(80))


class ContractDocumentPackageV1(Base):
	__tablename__ = "contract_document_packages_v1"
	__table_args__ = (UniqueConstraint("project_id", "package_version", name="uq_contract_package_project_version"),)

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	project_id: Mapped[str] = mapped_column(ForeignKey("projets.id"), nullable=False, index=True)
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False, index=True)
	package_version: Mapped[int] = mapped_column(Integer, nullable=False)
	pdf_generation_id: Mapped[str] = mapped_column(String(80), nullable=False)
	source_context_hash: Mapped[Optional[str]] = mapped_column(String(64))
	renderer_version: Mapped[Optional[str]] = mapped_column(String(80))
	status: Mapped[str] = mapped_column(String(16), default="BUILDING", nullable=False)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class ContractDocumentV1(Base):
	__tablename__ = "contract_documents_v1"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	package_id: Mapped[str] = mapped_column(ForeignKey("contract_document_packages_v1.id"), nullable=False, index=True)
	document_type: Mapped[str] = mapped_column(String(32), nullable=False)
	project_id: Mapped[str] = mapped_column(ForeignKey("projets.id"), nullable=False)
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	pdf_generation_id: Mapped[str] = mapped_column(String(80), nullable=False)
	sha256: Mapped[str] = mapped_column(String(64), nullable=False)
	byte_length: Mapped[int] = mapped_column(Integer, nullable=False)
	storage_ref: Mapped[str] = mapped_column(String(700), unique=True, nullable=False)
	generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	metadata_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)


class SignedPackageDeliveryV1(Base):
	__tablename__ = "signed_package_deliveries_v1"
	__table_args__ = (UniqueConstraint("signature_request_id", "recipient_type", name="uq_signed_delivery_request_recipient"),)

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	signature_request_id: Mapped[str] = mapped_column(ForeignKey("signature_requests_v1.id"), nullable=False, index=True)
	package_id: Mapped[str] = mapped_column(ForeignKey("contract_document_packages_v1.id"), nullable=False)
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	project_id: Mapped[str] = mapped_column(ForeignKey("projets.id"), nullable=False)
	recipient_type: Mapped[str] = mapped_column(String(16), nullable=False)
	recipient_email: Mapped[str] = mapped_column(String(320), nullable=False)
	sent_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	status: Mapped[str] = mapped_column(String(16), default="PENDING", nullable=False)
	provider_message_id: Mapped[Optional[str]] = mapped_column(String(160))
	error_code: Mapped[Optional[str]] = mapped_column(String(80))
	error_message: Mapped[Optional[str]] = mapped_column(Text)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class SignedContractPackageV1(Base):
	__tablename__ = "signed_contract_packages_v1"
	__table_args__ = (UniqueConstraint("signature_request_id", name="uq_signed_contract_package_request"),)

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	signature_request_id: Mapped[str] = mapped_column(ForeignKey("signature_requests_v1.id"), nullable=False, index=True)
	contract_document_package_id: Mapped[str] = mapped_column(ForeignKey("contract_document_packages_v1.id"), nullable=False, index=True)
	project_id: Mapped[str] = mapped_column(ForeignKey("projets.id"), nullable=False)
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	package_version: Mapped[int] = mapped_column(Integer, nullable=False)
	storage_ref: Mapped[str] = mapped_column(String(700), unique=True, nullable=False)
	sha256: Mapped[str] = mapped_column(String(64), nullable=False)
	byte_length: Mapped[int] = mapped_column(Integer, nullable=False)
	package_hash: Mapped[str] = mapped_column(String(64), nullable=False)
	proof_json: Mapped[str] = mapped_column(Text, nullable=False)
	proof_json_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
	documents_manifest_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class SignatureDocumentV1(Base):
	__tablename__ = "signature_documents_v1"
	__table_args__ = (UniqueConstraint("signature_request_id", "quote_type", name="uq_signature_document_quote_type"),)

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	signature_request_id: Mapped[str] = mapped_column(ForeignKey("signature_requests_v1.id"), nullable=False, index=True)
	quote_id: Mapped[str] = mapped_column(String(120), nullable=False)
	quote_type: Mapped[str] = mapped_column(String(16), nullable=False)
	quote_version: Mapped[int] = mapped_column(Integer, nullable=False)
	pdf_hash: Mapped[str] = mapped_column(String(64), nullable=False)
	pdf_bytes: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
	generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	amount_ttc: Mapped[float] = mapped_column(nullable=False)
	required: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
	is_signable: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
	accepted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	status: Mapped[str] = mapped_column(String(16), default="PENDING", nullable=False)
	signed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	signature_proof_id: Mapped[Optional[str]] = mapped_column(String(36))
	signed_pdf_hash: Mapped[Optional[str]] = mapped_column(String(64))
	signed_pdf_bytes: Mapped[Optional[bytes]] = mapped_column(LargeBinary)


class SignatureProofV1(Base):
	__tablename__ = "signature_proofs_v1"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	signature_request_id: Mapped[str] = mapped_column(ForeignKey("signature_requests_v1.id"), nullable=False, index=True)
	project_id: Mapped[str] = mapped_column(ForeignKey("projets.id"), nullable=False)
	client_id: Mapped[str] = mapped_column(ForeignKey("clients.id"), nullable=False)
	quote_id: Mapped[str] = mapped_column(String(120), nullable=False)
	quote_type: Mapped[str] = mapped_column(String(16), nullable=False)
	quote_version: Mapped[int] = mapped_column(Integer, nullable=False)
	document_hash: Mapped[str] = mapped_column(String(64), nullable=False)
	amount_ttc: Mapped[float] = mapped_column(nullable=False)
	signatory_name: Mapped[str] = mapped_column(String(320), nullable=False)
	signatory_email: Mapped[Optional[str]] = mapped_column(String(320))
	signatory_phone_masked: Mapped[Optional[str]] = mapped_column(String(40))
	signature_method: Mapped[str] = mapped_column(String(32), default="OTP", nullable=False)
	otp_channel: Mapped[str] = mapped_column(String(16), nullable=False)
	consent_version: Mapped[str] = mapped_column(String(80), nullable=False)
	consent_text_hash: Mapped[str] = mapped_column(String(64), nullable=False)
	accepted_document_hashes_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
	signed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
	ip_address: Mapped[Optional[str]] = mapped_column(String(64))
	user_agent: Mapped[Optional[str]] = mapped_column(String(600))
	proof_hash: Mapped[str] = mapped_column(String(64), nullable=False)


class SimulatorFunnelEventV1(Base):
	__tablename__ = "simulator_funnel_events_v1"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	event_name: Mapped[str] = mapped_column(String(64), nullable=False)
	session_id: Mapped[str] = mapped_column(String(128), nullable=False)
	utm_source: Mapped[Optional[str]] = mapped_column(String(160))
	utm_medium: Mapped[Optional[str]] = mapped_column(String(160))
	utm_campaign: Mapped[Optional[str]] = mapped_column(String(200))
	utm_content: Mapped[Optional[str]] = mapped_column(String(200))
	utm_term: Mapped[Optional[str]] = mapped_column(String(200))
	client_ip_hash: Mapped[Optional[str]] = mapped_column(String(128))
	created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class SimulatorDeletedProspectV1(Base):
	__tablename__ = "simulator_deleted_prospects_v1"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	remote_prospect_id: Mapped[str] = mapped_column(String(160), unique=True, nullable=False)
	local_client_id: Mapped[Optional[str]] = mapped_column(ForeignKey("clients.id"))
	deleted_source: Mapped[str] = mapped_column(String(80), default="crm-manual-delete", nullable=False)
	deleted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)


class SimulatorSyncStateV1(Base):
	__tablename__ = "simulator_sync_state_v1"

	id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid4()))
	sync_key: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
	last_successful_sync_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
	updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)


__all__ = [
	"AdresseSite",
	"AddressStatus",
	"Base",
	"Client",
	"ClientStatus",
	"ClientType",
	"Etude",
	"GpsStatus",
	"PointGPS",
	"Projet",
	"ProjectStatus",
	"GmailConnectionStatus",
	"GmailOAuthConnection",
	"GmailImportedDocument",
	"SupplierOrder",
	"SupplierOrderDocument",
	"SupplierOrderItem",
	"SupplierMatchStatus",
	"SupplierRunStatus",
	"WattuneedMatchLearningRule",
	"WattuneedMatchDecisionLog",
	"WattuneedMaterialGap",
	"WattuneedSession",
	"WattuneedSyncRun",
	"CrmClientWorkflowStatus",
	"CrmPaymentStatus",
	"CrmServiceStatus",
	"CrmInstallationStatus",
	"CrmClientProfile",
	"CrmClientPlanning",
	"CrmClientPayment",
	"CrmSavPriority",
	"CrmSavStatus",
	"CrmClientSavTicket",
	"CrmClientDocument",
	"CrmClientHistoryEvent",
	"CrmInstallerDossierV2",
	"CrmInstallerDossierHistoryV2",
	"CrmInstallerOfflineSyncV2",
	"CrmWorkflowEventV4",
	"CrmClientInvoiceV4",
	"CrmPaymentLinkV4",
	"CrmReminderV4",
	"CrmSecurityLogV4",
	"CrmBackupSnapshotV4",
	"StudyTransmissionV1",
	"SignatureRequestV1",
	"ContractDocumentPackageV1",
	"ContractDocumentV1",
	"SignedPackageDeliveryV1",
	"SignedContractPackageV1",
	"SignatureDocumentV1",
	"SignatureProofV1",
	"SimulatorFunnelEventV1",
	"SimulatorDeletedProspectV1",
	"SimulatorSyncStateV1",
	"StudyStatus",
]