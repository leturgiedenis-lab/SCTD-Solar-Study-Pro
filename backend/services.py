"""Use cases for the Sprint 1 foundation."""

import logging
from datetime import datetime
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from backend.models import AdresseSite, Client, Etude, GpsStatus, PointGPS, Projet, utc_now
from backend.orchestrator.project_orchestrator_v1 import sync_project_foundation_state_v1
from backend.schemas import AddressUpdate, ClientCreate, GpsUpdate

logger = logging.getLogger(__name__)


def _reference(prefix: str) -> str:
    return f"{prefix}-{datetime.now().year}-{uuid4().hex[:8].upper()}"


def create_client_foundation(db: Session, data: ClientCreate) -> tuple[Client, Etude, Projet]:
    """Create client, study and project without committing the surrounding transaction."""
    client = Client(
        reference=_reference("CLI"),
        type_client=data.type_client.value,
        nom=data.nom,
        prenom=data.prenom,
        raison_sociale=data.raison_sociale,
        email_principal=data.email_principal,
        telephone_principal=data.telephone_principal,
    )
    db.add(client)
    db.flush()

    etude = Etude(reference=_reference("ETU"), client=client)
    db.add(etude)
    db.flush()

    projet = Projet(reference=_reference("SCTD"), titre=client.nom, client=client, etude=etude)
    db.add(projet)
    db.flush()

    db.add(AdresseSite(projet=projet))
    db.add(PointGPS(projet=projet))
    db.flush()
    return client, etude, projet


def create_client(db: Session, data: ClientCreate) -> Client:
    """Create the complete foundation aggregate in one transaction."""
    try:
        client, _etude, projet = create_client_foundation(db, data)
        db.commit()
        sync_project_foundation_state_v1(db, project_id=projet.id, actor="system", event_type="project.created")
        db.refresh(client)
        return get_client(db, client.id)
    except Exception:
        db.rollback()
        logger.exception("Echec de creation en cascade du client")
        raise


def get_client(db: Session, client_id: str) -> Client:
    statement = (
        select(Client)
        .options(joinedload(Client.etudes).joinedload(Etude.projet).joinedload(Projet.adresse_site))
        .options(joinedload(Client.etudes).joinedload(Etude.projet).joinedload(Projet.point_gps))
        .where(Client.id == client_id)
    )
    client = db.execute(statement).unique().scalar_one_or_none()
    if client is None:
        raise LookupError("Client introuvable.")
    return client


def get_project(db: Session, project_id: str) -> Projet:
    statement = (
        select(Projet)
        .options(joinedload(Projet.client), joinedload(Projet.adresse_site), joinedload(Projet.point_gps))
        .where(Projet.id == project_id)
    )
    project = db.execute(statement).scalar_one_or_none()
    if project is None:
        raise LookupError("Projet introuvable.")
    return project


def correct_project_gps(db: Session, project_id: str, data: GpsUpdate) -> Projet:
    project = get_project(db, project_id)
    point = project.point_gps
    point.latitude = data.latitude
    point.longitude = data.longitude
    point.statut = GpsStatus.NON_VALIDE
    point.date_validation = None
    point.date_modification = utc_now()
    project.date_modification = utc_now()
    db.commit()
    sync_project_foundation_state_v1(db, project_id=project_id, actor="system", event_type="project.gps.corrected")
    return get_project(db, project_id)


def validate_project_gps(db: Session, project_id: str) -> Projet:
    project = get_project(db, project_id)
    point = project.point_gps
    if point.latitude is None or point.longitude is None:
        raise ValueError("Positionnez un point avant de valider le GPS.")
    point.statut = GpsStatus.VALIDE
    point.date_validation = utc_now()
    point.date_modification = utc_now()
    project.date_modification = utc_now()
    db.commit()
    sync_project_foundation_state_v1(db, project_id=project_id, actor="system", event_type="project.gps.validated")
    return get_project(db, project_id)


def apply_project_address_update(project: Projet, data: AddressUpdate) -> None:
    address = project.adresse_site
    for field, value in data.model_dump().items():
        setattr(address, field, value.strip() if isinstance(value, str) else value)
    address.date_modification = utc_now()
    project.date_modification = utc_now()


def update_project_address(db: Session, project_id: str, data: AddressUpdate) -> Projet:
    project = get_project(db, project_id)
    apply_project_address_update(project, data)
    db.commit()
    sync_project_foundation_state_v1(db, project_id=project_id, actor="system", event_type="project.address.updated")
    return get_project(db, project_id)