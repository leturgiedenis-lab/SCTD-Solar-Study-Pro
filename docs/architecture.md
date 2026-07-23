# Architecture

SCTD Solar Study Pro is currently an intentionally small foundation:

- `backend/` contains the FastAPI application, configuration, persistence setup and HTTP routes.
- `frontend/` contains the static HTML, CSS and JavaScript served by FastAPI.
- `database/` is reserved for the local SQLite file and future migrations.
- `modules/` is reserved for future domain modules; it contains no business logic yet.
- `assets/` is reserved for shared resources.
- `installer/` is reserved for packaging and installation scripts.
- `tests/` contains automated API checks.

The application initializes SQLite during startup and exposes `GET /api/health` as its first operational check.