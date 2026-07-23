"""SQLAlchemy models for the Sprint 1 project foundation."""

from datetime import datetime, timezone
from enum import StrEnum
from typing import Optional
from uuid import uuid4

from sqlalchemy import DateTime, ForeignKey, String, UniqueConstraint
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
	"StudyStatus",
]