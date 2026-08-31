"""Point d'entrée public du simulateur SCTD pour Render.

Importe UNIQUEMENT ce qui est nécessaire au simulateur public.
Aucune dépendance DP Mairie, reportlab, CRM interne, devis, PDF.
"""

import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from backend.config import settings
from backend.database import init_db
from backend.signature_routes_v1 import internal_router as signature_internal_router, router as signature_router
from backend.simulator_routes import router as simulator_router

logger = logging.getLogger(__name__)

_SIMULATOR_HTML_PATH = Path(settings.frontend_dir) / "simulator.html"
_SIGNATURE_HTML_PATH = Path(settings.frontend_dir) / "signature.html"
_SIMULATOR_ASSETS_PATH = Path(settings.frontend_dir) / "assets"
_SIMULATOR_SHARED_JS_PATH = Path(settings.frontend_dir) / "js" / "shared"

# Endpoints publics explicites — tout le reste retourne 403 si SCTD_ENV=production
_PUBLIC_API_EXACT = {
    "/api/health",
    "/api/simulator/prospect",
    "/api/simulator/health",
    "/api/simulator/funnel-event",
}
_PUBLIC_API_PREFIXES = (
    "/api/production/pvgis-v1/",
    "/api/signature/public/",
    "/api/internal/signature/",
    "/api/internal/simulator/",
    # /api/internal/simulator/ est protégé par token Bearer dans la route elle-même
)


def _is_internal_api(path: str) -> bool:
    if not path.startswith("/api/"):
        return False
    if path in _PUBLIC_API_EXACT:
        return False
    return not any(path.startswith(p) for p in _PUBLIC_API_PREFIXES)


@asynccontextmanager
async def lifespan(_: FastAPI):
    try:
        init_db()
    except Exception:
        logger.exception("Échec initialisation base de données")
        raise
    yield


app = FastAPI(
    title="SCTD Simulateur Public",
    version="1.0.0",
    description="Simulateur solaire public SCTD — routes publiques uniquement.",
    lifespan=lifespan,
    docs_url=None,      # Désactiver Swagger en production
    redoc_url=None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


@app.middleware("http")
async def production_route_guard(request: Request, call_next):
    """Bloque toutes les routes API internes en production."""
    if settings.sctd_env == "production" and _is_internal_api(request.url.path):
        return JSONResponse(status_code=403, content={"detail": "Accès non autorisé."})
    return await call_next(request)


@app.get("/api/health", include_in_schema=False)
def health_check() -> dict[str, str]:
    from datetime import datetime, timezone
    return {
        "status": "ok",
        "service": "sctd-public-simulator",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/", include_in_schema=False)
def public_root_redirect() -> RedirectResponse:
    return RedirectResponse(url="/simulateur", status_code=307)


@app.get("/simulateur", include_in_schema=False)
@app.get("/simulateur/", include_in_schema=False)
def simulateur_page(_: Request) -> HTMLResponse:
    return _simulator_html_response()


@app.get("/simulator.html", include_in_schema=False)
def simulator_html_alias(_: Request) -> HTMLResponse:
    return _simulator_html_response()


@app.get("/signature/{token}", include_in_schema=False)
def signature_page(token: str) -> HTMLResponse:
    return HTMLResponse(content=_SIGNATURE_HTML_PATH.read_text(encoding="utf-8"), headers={"Cache-Control": "no-cache, no-store, must-revalidate"})


def _simulator_html_response() -> HTMLResponse:
    html = _SIMULATOR_HTML_PATH.read_text(encoding="utf-8")
    commit = str(os.getenv("RENDER_GIT_COMMIT") or os.getenv("GIT_COMMIT") or "unknown").strip()
    built_at = str(os.getenv("RENDER_GIT_COMMIT_DATE") or "runtime").strip()
    html = html.replace("__SCTD_SIMULATOR_BUILD_COMMIT__", commit)
    html = html.replace("__SCTD_SIMULATOR_BUILD_AT__", built_at)
    html = html.replace("__SCTD_SIMULATOR_ENV__", str(settings.sctd_env or "production").strip())
    return HTMLResponse(content=html, headers={"Cache-Control": "no-cache, no-store, must-revalidate"})


# Monter le router simulateur sous /api
app.include_router(simulator_router, prefix="/api")
app.include_router(signature_router, prefix="/api")
app.include_router(signature_internal_router, prefix="/api")

# Servir uniquement les assets nécessaires au simulateur public.
app.mount("/assets", StaticFiles(directory=str(_SIMULATOR_ASSETS_PATH)), name="simulator-assets")
app.mount("/js/shared", StaticFiles(directory=str(_SIMULATOR_SHARED_JS_PATH)), name="simulator-shared-js")
