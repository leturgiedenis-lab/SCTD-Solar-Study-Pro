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

## ERP V1 Orchestration Layer

The ERP V1 runtime introduces a central Project Orchestrator in the backend:

- Single source of truth: `project_states_v1` stores one `ProjectState` per project.
- Event propagation: `project_events_v1` acts as an internal EventBus.
- Rules engine audit: `project_rule_executions_v1` records workflow rule evaluations.
- Tasks and notifications: `project_tasks_v1` and `project_notifications_v1` power role-based execution.
- Unified internal API: `/api/internal/projects/*` is the canonical entry point for project state mutations and dashboards.

The foundation project mutations (`create_client`, GPS and address updates) synchronize into this orchestrator automatically.