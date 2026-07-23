from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from backend.database import Base
from backend.models import AdresseSite, Client, Etude, GpsStatus, PointGPS, Projet
from backend.schemas import AddressUpdate, ClientCreate
from backend.services import create_client, update_project_address


def make_session() -> Session:
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    return Session(engine)


def test_client_creation_builds_complete_cascade() -> None:
    with make_session() as db:
        client = create_client(
            db,
            ClientCreate(type_client="PARTICULIER", nom="Dupont", prenom="Alice"),
        )

        assert client.id
        assert len(client.etudes) == 1
        assert client.etudes[0].client_id == client.id
        assert client.etudes[0].projet.client_id == client.id
        assert client.etudes[0].projet.adresse_site is not None
        assert client.etudes[0].projet.point_gps.statut == GpsStatus.NON_RENSEIGNE
        assert client.etudes[0].projet.point_gps.latitude is None
        assert client.etudes[0].projet.point_gps.longitude is None


def test_project_address_updates_without_creating_project() -> None:
    with make_session() as db:
        client = create_client(
            db,
            ClientCreate(type_client="PARTICULIER", nom="Martin", prenom="Eve"),
        )
        project = client.etudes[0].projet
        update_project_address(
            db,
            project.id,
            AddressUpdate(ligne_principale="10 rue des Lilas", code_postal="44000", commune="Nantes"),
        )

        assert db.scalar(select(Projet).where(Projet.id == project.id)).id == project.id
        address = db.scalar(select(AdresseSite).where(AdresseSite.projet_id == project.id))
        assert address.ligne_principale == "10 rue des Lilas"
        assert address.commune == "Nantes"
        assert len(db.scalars(select(PointGPS).where(PointGPS.projet_id == project.id)).all()) == 1


def test_invalid_client_is_rejected_before_persistence() -> None:
    with make_session() as db:
        try:
            ClientCreate(type_client="PARTICULIER", nom="   ", prenom="Alice")
        except ValueError as error:
            assert "nom" in str(error).lower()
        else:
            raise AssertionError("La validation du nom est obligatoire")

        assert db.scalar(select(Client)) is None
