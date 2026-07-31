"""FastAPI application entry point."""

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

from backend.config import settings
from backend.database import init_db
from backend.routes import router

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Initialize infrastructure required by the application."""
    try:
        init_db()
    except Exception:
        logger.exception("Echec de l'initialisation de la base de donnees")
        raise
    yield


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="Professional foundation for solar study workflows.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router, prefix="/api")


@app.get("/dp-mairie{full_path:path}", response_class=HTMLResponse, include_in_schema=False)
def dp_mairie_frontend_route(full_path: str = "") -> HTMLResponse:
    index_path = Path(settings.frontend_dir) / "index.html"
    return HTMLResponse(content=index_path.read_text(encoding="utf-8"))


@app.get("/devis/enregistres{full_path:path}", response_class=HTMLResponse, include_in_schema=False)
def saved_quotes_frontend_route(full_path: str = "") -> HTMLResponse:
    index_path = Path(settings.frontend_dir) / "index.html"
    return HTMLResponse(content=index_path.read_text(encoding="utf-8"))


app.mount("/", StaticFiles(directory=settings.frontend_dir, html=True), name="frontend")