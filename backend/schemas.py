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