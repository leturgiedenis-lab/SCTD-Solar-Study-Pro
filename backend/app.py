"""FastAPI application entry point."""

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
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
app.mount("/", StaticFiles(directory=settings.frontend_dir, html=True), name="frontend")