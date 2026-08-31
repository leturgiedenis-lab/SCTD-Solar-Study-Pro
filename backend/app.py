"""FastAPI application entry point."""

import asyncio
from html import escape
import logging
import re
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.config import PROJECT_ROOT, settings
from backend.database import init_db
from backend.google_drive_documents import run_google_drive_documents_startup_sync_safe
from backend.routes import router
from backend.signature_routes_v1 import internal_router as signature_internal_router, router as signature_router
from backend.service_manager_v1 import SctdServiceManagerV1

logger = logging.getLogger(__name__)


class _NoCacheStaticFiles(StaticFiles):
    """Force browser revalidation on JS/CSS/HTML so an edit is picked up without a manual hard refresh."""

    _NO_CACHE_SUFFIXES = (".js", ".mjs", ".css", ".html")

    def file_response(self, full_path, stat_result, scope, status_code: int = 200):
        response = super().file_response(full_path, stat_result, scope, status_code=status_code)
        if str(full_path).endswith(self._NO_CACHE_SUFFIXES):
            response.headers["cache-control"] = "no-cache"
        return response
_FRONTEND_INDEX_PATH = Path(settings.frontend_dir) / "index.html"
_GOOGLE_MAPS_META_PATTERN = re.compile(r'(<meta\s+name="google-maps-api-key"\s+content=")[^"]*("\s*/?>)', re.IGNORECASE)
_DOCUMENT_PUBLIC_BASE_URL_META_PATTERN = re.compile(r'(<meta\s+name="document-public-base-url"\s+content=")[^"]*("\s*/?>)', re.IGNORECASE)

# Préfixes d'API autorisés sans authentification en production publique
_PUBLIC_API_PREFIXES = (
    "/api/health",
    "/api/simulator/",
    "/api/production/pvgis-v1/",
    "/api/signature/public/",
    "/api/signature/packages",
    "/api/signature/requests",
    "/api/communications/",
    # /api/internal/ : NON listé — protégé par token Bearer, pas par le guard SCTD_ENV
)
_LOCAL_APP_HOSTS = {"127.0.0.1", "localhost", "0.0.0.0"}


def _is_internal_api(path: str) -> bool:
    """Retourne True si la route est une API interne à bloquer en production."""
    if not path.startswith("/api/"):
        return False
    return not any(path.startswith(p) for p in _PUBLIC_API_PREFIXES)


def _is_local_app_host(host: str | None) -> bool:
    value = str(host or "").split(":", 1)[0].strip().lower()
    return value in _LOCAL_APP_HOSTS or value.endswith(".localhost")


async def _google_drive_documents_sync_loop() -> None:
    interval_minutes = max(1, int(settings.google_drive_sync_interval_minutes or 30))
    while True:
        try:
            await asyncio.to_thread(run_google_drive_documents_startup_sync_safe)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Google Drive documents periodic sync failed")
        await asyncio.sleep(interval_minutes * 60)


async def _pdf_service_autostart_and_monitor_loop(manager: SctdServiceManagerV1) -> None:
    """Ensure the local PDF service (port 4174) is up, then keep watching it (bounded self-heal, no infinite retry storm)."""
    try:
        result = await manager.ensure_ready("pdf", max_restarts=2)
        if result.get("status") != "ok":
            logger.error("PDF service auto-start failed: %s", result)
        else:
            logger.info("PDF service auto-start ok: %s", result)
    except asyncio.CancelledError:
        raise
    except Exception:
        logger.exception("PDF service auto-start crashed")
    try:
        await manager.monitor_services(interval_sec=60.0, service_names=["pdf"])
    except asyncio.CancelledError:
        raise
    except Exception:
        logger.exception("PDF service monitor loop crashed")


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Initialize infrastructure required by the application."""
    try:
        init_db()
    except Exception:
        logger.exception("Echec de l'initialisation de la base de donnees")
        raise
    sync_task = asyncio.create_task(_google_drive_documents_sync_loop())
    pdf_service_task = None
    if settings.sctd_env == "development":
        pdf_service_manager = SctdServiceManagerV1(PROJECT_ROOT, mode=settings.sctd_env)
        pdf_service_task = asyncio.create_task(_pdf_service_autostart_and_monitor_loop(pdf_service_manager))
    try:
        yield
    finally:
        sync_task.cancel()
        try:
            await sync_task
        except asyncio.CancelledError:
            pass
        if pdf_service_task is not None:
            pdf_service_task.cancel()
            try:
                await pdf_service_task
            except asyncio.CancelledError:
                pass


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


@app.middleware("http")
async def production_route_guard(request: Request, call_next):
    """En production, refuse toutes les routes API internes (non simulateur)."""
    if settings.sctd_env == "production" and _is_internal_api(request.url.path) and not _is_local_app_host(request.url.hostname):
        return JSONResponse(status_code=403, content={"detail": "Accès non autorisé."})
    return await call_next(request)


def _render_frontend_index_with_runtime_config() -> str:
    content = _FRONTEND_INDEX_PATH.read_text(encoding="utf-8")
    api_key = escape(str(settings.google_maps_api_key or "").strip(), quote=True)
    document_public_base_url = escape(str(settings.document_public_base_url or "").strip(), quote=True)
    content = _GOOGLE_MAPS_META_PATTERN.sub(rf'\1{api_key}\2', content, count=1)
    return _DOCUMENT_PUBLIC_BASE_URL_META_PATTERN.sub(rf'\1{document_public_base_url}\2', content, count=1)


@app.get("/", include_in_schema=False)
def frontend_index(_: Request) -> HTMLResponse:
    return HTMLResponse(
        content=_render_frontend_index_with_runtime_config(),
        headers={"cache-control": "no-cache"}
    )


@app.get("/simulateur", include_in_schema=False)
@app.get("/simulateur/", include_in_schema=False)
def simulateur_redirect(_: Request) -> HTMLResponse:
    """URL propre pour le simulateur public : /simulateur → simulator.html."""
    simulator_path = Path(settings.frontend_dir) / "simulator.html"
    return HTMLResponse(
        content=simulator_path.read_text(encoding="utf-8"),
        headers={"cache-control": "no-cache"}
    )


@app.get("/signature/{token}", include_in_schema=False)
def signature_page(token: str) -> HTMLResponse:
    page = Path(settings.frontend_dir) / "signature.html"
    return HTMLResponse(content=page.read_text(encoding="utf-8"), headers={"cache-control": "no-cache"})


app.include_router(router, prefix="/api")
app.include_router(signature_router, prefix="/api")
app.include_router(signature_internal_router, prefix="/api")
app.mount("/", _NoCacheStaticFiles(directory=settings.frontend_dir, html=True), name="frontend")
