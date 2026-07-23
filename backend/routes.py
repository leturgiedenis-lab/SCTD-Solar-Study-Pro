"""HTTP routes for the Sprint 1 foundation."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.schemas import AddressUpdate, ClientCreate, ClientRead, GpsUpdate, ProjectRead
from backend.services import (
    correct_project_gps,
    create_client,
    get_client,
    get_project,
    update_project_address,
    validate_project_gps,
)

router = APIRouter()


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


@router.get("/health", tags=["system"])
def health_check() -> dict[str, str]:
    """Return a lightweight status response for monitoring and local checks."""
    return {
        "status": "ok",
        "service": "sctd-solar-study-pro",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }