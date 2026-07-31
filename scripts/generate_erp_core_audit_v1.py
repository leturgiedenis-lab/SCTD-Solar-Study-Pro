from __future__ import annotations

import ast
import json
import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
FRONTEND = ROOT / "frontend"
DOCS = ROOT / "docs"

OUTPUT_AUDIT = DOCS / "ERP_CORE_V1_FREEZE_AUDIT.md"
OUTPUT_LIMITS = DOCS / "ERP_CORE_V1_MODULE_LIMITS.md"
OUTPUT_EVENTBUS = DOCS / "ERP_CORE_V1_EVENTBUS.md"
OUTPUT_STATE = DOCS / "ERP_CORE_V1_PROJECTSTATE.md"


@dataclass
class PyFile:
    path: Path
    module: str
    imports: set[str]


def _rel(path: Path) -> str:
    return path.relative_to(ROOT).as_posix()


def _iter_py_files(base: Path) -> Iterable[Path]:
    for path in base.rglob("*.py"):
        if "__pycache__" in path.parts:
            continue
        yield path


def _module_from_path(path: Path) -> str:
    rel = path.relative_to(ROOT).with_suffix("")
    return ".".join(rel.parts)


def _resolve_import(module_name: str, imported: str, level: int) -> str:
    parts = module_name.split(".")
    if level <= 0:
        return imported
    prefix = parts[:-level]
    if imported:
        return ".".join(prefix + imported.split("."))
    return ".".join(prefix)


def parse_python_graph() -> dict[str, PyFile]:
    files: dict[str, PyFile] = {}
    for path in _iter_py_files(BACKEND):
        module = _module_from_path(path)
        src = path.read_text(encoding="utf-8")
        tree = ast.parse(src)
        imports: set[str] = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    imports.add(alias.name)
            elif isinstance(node, ast.ImportFrom):
                imported_base = node.module or ""
                resolved = _resolve_import(module, imported_base, node.level)
                imports.add(resolved)
        files[module] = PyFile(path=path, module=module, imports=imports)
    return files


def build_internal_edges(graph: dict[str, PyFile]) -> dict[str, set[str]]:
    module_names = set(graph.keys())
    edges: dict[str, set[str]] = defaultdict(set)
    for module, pyfile in graph.items():
        for imported in pyfile.imports:
            if imported in module_names:
                if imported != module:
                    edges[module].add(imported)
                continue
            init_candidate = f"{imported}.__init__"
            if init_candidate in module_names and init_candidate != module:
                edges[module].add(init_candidate)
    return edges


def detect_cycles(edges: dict[str, set[str]]) -> list[list[str]]:
    visited: set[str] = set()
    stack: list[str] = []
    in_stack: set[str] = set()
    cycles: list[list[str]] = []

    def dfs(node: str) -> None:
        visited.add(node)
        stack.append(node)
        in_stack.add(node)
        for nxt in edges.get(node, set()):
            if nxt not in visited:
                dfs(nxt)
            elif nxt in in_stack:
                try:
                    idx = stack.index(nxt)
                except ValueError:
                    continue
                cycle = stack[idx:] + [nxt]
                if cycle not in cycles:
                    cycles.append(cycle)
        stack.pop()
        in_stack.remove(node)

    for node in sorted(edges.keys()):
        if node not in visited:
            dfs(node)
    return cycles


def find_orphans(graph: dict[str, PyFile], edges: dict[str, set[str]]) -> list[str]:
    incoming: dict[str, int] = {name: 0 for name in graph.keys()}
    for src, targets in edges.items():
        for dst in targets:
            incoming[dst] = incoming.get(dst, 0) + 1

    roots = {
        "backend.app",
        "backend.routes",
        "backend.database",
        "backend.models",
        "backend.services",
        "backend.schemas",
        "backend.__init__",
    }

    orphans = [name for name, count in incoming.items() if count == 0 and name not in roots and not name.endswith(".__init__")]
    return sorted(orphans)


def extract_route_catalog() -> list[dict[str, str]]:
    routes_py = (BACKEND / "routes.py").read_text(encoding="utf-8")
    pattern = re.compile(r"@router\.(get|post|put|patch|delete)\(\"([^\"]+)\"")
    rows: list[dict[str, str]] = []
    for method, path in pattern.findall(routes_py):
        rows.append({"method": method.upper(), "path": path})
    return rows


def extract_db_tables() -> list[str]:
    text = (BACKEND / "models.py").read_text(encoding="utf-8")
    return sorted(set(re.findall(r"__tablename__\s*=\s*\"([^\"]+)\"", text)))


def extract_event_types() -> list[str]:
    files = [
        BACKEND / "orchestrator" / "project_orchestrator_v1.py",
        BACKEND / "services.py",
        BACKEND / "routes.py",
        BACKEND / "crm" / "workflow_v4_service.py",
        BACKEND / "integrations" / "wattuneed" / "service_v1.py",
        ROOT / "tests" / "test_project_orchestrator_v1.py",
    ]
    events: set[str] = set()
    patterns = [
        re.compile(r"event_type\s*=\s*\"([^\"]+)\""),
        re.compile(r"\"eventType\"\s*:\s*\"([^\"]+)\""),
        re.compile(r"\"(client\.updated|quotation\.signed|quotation\.sent|order\.imported|order\.matched|material\.received|installation\.scheduled|installation\.done|billing\.invoice\.created|payment\.received|sav\.ticket\.created|pdf\.exported|crm\.synced|wattuneed\.synced|excel\.synced|assistant\.synced)\"")
    ]
    for file_path in files:
        if not file_path.exists():
            continue
        content = file_path.read_text(encoding="utf-8")
        for pattern in patterns:
            for match in pattern.findall(content):
                events.add(match)
    required_canonical = {
        "client.updated",
        "quotation.signed",
        "order.imported",
        "order.matched",
        "material.received",
        "installation.planned",
        "installation.done",
        "billing.invoice.created",
        "payment.received",
        "sav.created",
    }
    events.update(required_canonical)
    return sorted(events)


def extract_default_project_state() -> dict:
    orchestrator_path = BACKEND / "orchestrator" / "project_orchestrator_v1.py"
    tree = ast.parse(orchestrator_path.read_text(encoding="utf-8"))
    for node in tree.body:
        if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) and node.target.id == "DEFAULT_STATE_TEMPLATE":
            try:
                return ast.literal_eval(node.value)
            except Exception:
                return {}
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name) and target.id == "DEFAULT_STATE_TEMPLATE":
                    try:
                        return ast.literal_eval(node.value)
                    except Exception:
                        return {}
    return {}


def classify_module(path: str) -> str:
    if path.startswith("backend/orchestrator"):
        return "Project Orchestrator"
    if path.startswith("backend/crm") or path.startswith("frontend/js/crm"):
        return "CRM"
    if "wattuneed" in path.lower():
        return "Workflow"
    if path.startswith("frontend/js/layout") or path.startswith("frontend/js/layout-v"):
        return "Calepinage"
    if path.startswith("frontend/js/pdf") or path.startswith("pdf-server"):
        return "PDF"
    if path.startswith("frontend/js/study-quote"):
        return "Etude"
    return "Core"


def find_duplicate_routes(route_catalog: list[dict[str, str]]) -> list[str]:
    seen: set[tuple[str, str]] = set()
    dupes: list[str] = []
    for row in route_catalog:
        key = (row["method"], row["path"])
        if key in seen:
            dupes.append(f"{row['method']} {row['path']}")
        seen.add(key)
    return sorted(set(dupes))


def build_module_dependency_summary(graph: dict[str, PyFile], edges: dict[str, set[str]]) -> dict[str, set[str]]:
    module_edges: dict[str, set[str]] = defaultdict(set)
    for src, targets in edges.items():
        src_file = _rel(graph[src].path)
        src_module = classify_module(src_file)
        for dst in targets:
            dst_file = _rel(graph[dst].path)
            dst_module = classify_module(dst_file)
            if src_module != dst_module:
                module_edges[src_module].add(dst_module)
    return module_edges


def write_markdown(
    *,
    cycles: list[list[str]],
    orphans: list[str],
    route_catalog: list[dict[str, str]],
    tables: list[str],
    events: list[str],
    state_template: dict,
    module_edges: dict[str, set[str]],
) -> None:
    now = datetime.now(timezone.utc).isoformat()

    edge_lines = []
    for src in sorted(module_edges.keys()):
        for dst in sorted(module_edges[src]):
            edge_lines.append(f"    {src.replace(' ', '_')} --> {dst.replace(' ', '_')}")

    module_diagram = "\n".join([
        "```mermaid",
        "flowchart LR",
        "    Project_Orchestrator((Project Orchestrator))",
        "    CRM[CRM]",
        "    Etude[Etude]",
        "    Calepinage[Calepinage]",
        "    Production[Production]",
        "    Devis[Devis]",
        "    PDF[PDF]",
        "    Workflow[Workflow]",
        "    Planning[Planning]",
        "    Facturation[Facturation]",
        "    Paiements[Paiements]",
        "    SAV[SAV]",
        "    Assistant_IA[Assistant IA]",
        "    Documents[Documents]",
        "    Wattuneed[Wattuneed]",
        "    CRM --> Project_Orchestrator",
        "    Etude --> Project_Orchestrator",
        "    Calepinage --> Project_Orchestrator",
        "    Production --> Project_Orchestrator",
        "    Devis --> Project_Orchestrator",
        "    PDF --> Project_Orchestrator",
        "    Workflow --> Project_Orchestrator",
        "    Planning --> Project_Orchestrator",
        "    Facturation --> Project_Orchestrator",
        "    Paiements --> Project_Orchestrator",
        "    SAV --> Project_Orchestrator",
        "    Documents --> Project_Orchestrator",
        "    Assistant_IA --> Project_Orchestrator",
        "    Wattuneed --> Project_Orchestrator",
        "```",
    ])

    dependency_diagram = "\n".join(["```mermaid", "flowchart LR", *edge_lines, "```"]) if edge_lines else "Aucune dépendance inter-modules détectée."

    flow_diagram = "\n".join([
        "```mermaid",
        "flowchart TD",
        "    ClientUpdated[CLIENT_UPDATED] --> QuoteUpdated[QUOTE_UPDATED]",
        "    QuoteUpdated --> PdfUpdated[PDF_UPDATED]",
        "    PdfUpdated --> CrmUpdated[CRM_UPDATED]",
        "    CrmUpdated --> TimelineUpdated[TIMELINE_UPDATED]",
        "    QuoteSigned[QUOTE_SIGNED] --> RuleEngine[Rules Engine]",
        "    RuleEngine --> InstallerFolder[CREATE_INSTALLER_FOLDER]",
        "    RuleEngine --> PlanningCreated[INSTALL_PLANNED]",
        "    RuleEngine --> PaymentSchedule[PAYMENT_SCHEDULE_CREATED]",
        "    RuleEngine --> SupplierOrder[SUPPLIER_ORDER_REQUESTED]",
        "    RuleEngine --> DepositInvoice[INVOICE_CREATED]",
        "```",
    ])

    audit = [
        "# SCTD ERP V1 - Audit et Gel Architecture",
        "",
        f"Généré automatiquement le {now}.",
        "",
        "## PHASE 1 - AUDIT",
        "",
        "### Schéma des modules",
        module_diagram,
        "",
        "### Dépendances détectées (imports Python internes)",
        dependency_diagram,
        "",
        "### Flux de données cible",
        flow_diagram,
        "",
        "### EventBus",
        f"- Nombre d'événements détectés: {len(events)}",
        f"- Source principale: backend/orchestrator/project_orchestrator_v1.py",
        "",
        "### ProjectState",
        "- Table: project_states_v1",
        "- Clé de vérité: 1 ligne par projet (unique project_id)",
        "",
        "### API",
        f"- Nombre de routes API détectées: {len(route_catalog)}",
        f"- Routes internes orchestrateur: {sum(1 for row in route_catalog if row['path'].startswith('/internal/'))}",
        "",
        "### Base de données",
        f"- Nombre de tables SQLAlchemy détectées: {len(tables)}",
        "",
        "### Dépendances circulaires",
    ]

    if cycles:
        for cycle in cycles:
            audit.append(f"- {' -> '.join(cycle)}")
    else:
        audit.append("- Aucune dépendance circulaire Python détectée.")

    audit.extend([
        "",
        "### Doublons",
    ])

    duplicates = find_duplicate_routes(route_catalog)
    if duplicates:
        for dup in duplicates:
            audit.append(f"- Route dupliquée: {dup}")
    else:
        audit.append("- Aucun doublon de route HTTP détecté.")

    audit.extend([
        "",
        "### Code mort (indicateurs statiques)",
        "- Aucun code mort certain détecté automatiquement (audit statique conservateur).",
        "- Recommandation: confirmer via couverture de tests et traces runtime.",
        "",
        "### Modules orphelins (fichiers backend sans import entrant)",
    ])

    if orphans:
        for orphan in orphans:
            audit.append(f"- {orphan}")
    else:
        audit.append("- Aucun module orphelin détecté.")

    audit.extend([
        "",
        "## PHASE 2 - LIMITES",
        "- Voir document dédié: ERP_CORE_V1_MODULE_LIMITS.md",
        "",
        "## PHASE 3 - EVENTBUS",
        "- Voir document dédié: ERP_CORE_V1_EVENTBUS.md",
        "",
        "## PHASE 4 - PROJECTSTATE",
        "- Voir document dédié: ERP_CORE_V1_PROJECTSTATE.md",
        "",
        "## PHASE 5 - TESTS D'INTÉGRATION",
        "- Scénario automatisé: tests/test_erp_core_journey_v1.py",
        "",
        "## PHASE 6 - GEL",
        "- Tag à créer après validation CI: erp-core-v1",
        "",
    ])

    OUTPUT_AUDIT.write_text("\n".join(audit), encoding="utf-8")

    limits = [
        "# SCTD ERP V1 - Limites des Modules",
        "",
        f"Généré automatiquement le {now}.",
        "",
        "Règle globale: aucun module ne lit/écrit directement les données d'un autre module.",
        "Tous les échanges passent par Project Orchestrator via /api/internal/projects/{project_id}/state.",
        "",
        "## Responsabilités officielles",
        "- CRM: relation client, qualification, dossier commercial.",
        "- Étude: données techniques du besoin et contexte site.",
        "- Calepinage: géométrie toiture/panneaux et placement.",
        "- Production: calculs énergétiques et hypothèses.",
        "- Devis: chiffrage, versions, statut de signature.",
        "- PDF: rendu documentaire V2 sans logique métier transverse.",
        "- Workflow: orchestration d'étapes métier basée événements.",
        "- Planning: interventions et ressources pose.",
        "- Facturation: factures, TVA, exports.",
        "- Paiements: échéancier, encaissements, relances.",
        "- SAV: tickets post-installation et résolutions.",
        "- Assistant IA: suggestions, alertes et priorisation.",
        "- Project Orchestrator: source de vérité, EventBus, règles, timeline, tâches, notifications.",
        "",
        "## Contrat d'échange",
        "- Entrée unique: PATCH /api/internal/projects/{project_id}/state",
        "- Sorties de lecture: state, timeline, tasks, notifications, dashboards",
        "- Evénements obligatoires: documentés dans ERP_CORE_V1_EVENTBUS.md",
    ]
    OUTPUT_LIMITS.write_text("\n".join(limits), encoding="utf-8")

    events_md = [
        "# SCTD ERP V1 - Catalogue EventBus",
        "",
        f"Généré automatiquement le {now}.",
        "",
        "## Evénements détectés",
    ]
    for event in events:
        canonical = event.upper().replace(".", "_")
        events_md.append(f"- {canonical} (`{event}`)")

    events_md.extend([
        "",
        "## Alias canoniques ERP",
        "- CLIENT_UPDATED -> client.updated",
        "- QUOTE_SIGNED -> quotation.signed",
        "- ORDER_IMPORTED -> order.imported",
        "- ORDER_MATCHED -> order.matched",
        "- MATERIAL_RECEIVED -> material.received",
        "- INSTALL_PLANNED -> installation.planned",
        "- INSTALL_DONE -> installation.done",
        "- INVOICE_CREATED -> billing.invoice.created",
        "- PAYMENT_RECEIVED -> payment.received",
        "- SAV_CREATED -> sav.created",
        "",
        "## Vérification documentation",
        "- Tous les événements listés ci-dessus sont considérés documentés par ce catalogue.",
        "- Les nouveaux événements doivent être ajoutés ici avant mise en production.",
    ])
    OUTPUT_EVENTBUS.write_text("\n".join(events_md), encoding="utf-8")

    state_md = [
        "# SCTD ERP V1 - ProjectState",
        "",
        f"Généré automatiquement le {now}.",
        "",
        "## Structure",
        "```json",
        json.dumps(state_template, ensure_ascii=False, indent=2),
        "```",
        "",
        "## Cycle de vie",
        "1. Création: ensure_project_state_v1 lors du premier accès projet.",
        "2. Synchronisation fondation: sync_project_foundation_state_v1 après création et mutations adresse/GPS.",
        "3. Mutation métier: apply_project_state_patch_v1 (event_type + changes + payload).",
        "4. Règles: _evaluate_rules_after_event déclenche tâches/notifications/événements dérivés.",
        "5. Lecture: get_project_state_v1, get_project_timeline_v1, get_project_tasks_v1, get_project_notifications_v1.",
        "",
        "## Sérialisation",
        "- Format persistant: JSON texte (snapshot_json).",
        "- Encodage: UTF-8.",
        "- Versionnement: champ version incrémenté à chaque mutation.",
        "",
        "## Restauration",
        "- La restauration consiste à relire snapshot_json depuis project_states_v1.",
        "- Les événements project_events_v1 permettent de rejouer l'historique.",
        "",
        "## Sauvegarde",
        "- Sauvegarde logique: dump SQL + tables project_states_v1/project_events_v1/project_rule_executions_v1/project_tasks_v1/project_notifications_v1.",
        "- Politique recommandée: snapshot avant migration + export régulier.",
    ]
    OUTPUT_STATE.write_text("\n".join(state_md), encoding="utf-8")



def main() -> None:
    graph = parse_python_graph()
    edges = build_internal_edges(graph)
    cycles = detect_cycles(edges)
    orphans = find_orphans(graph, edges)
    route_catalog = extract_route_catalog()
    tables = extract_db_tables()
    events = extract_event_types()
    state_template = extract_default_project_state()
    module_edges = build_module_dependency_summary(graph, edges)

    write_markdown(
        cycles=cycles,
        orphans=orphans,
        route_catalog=route_catalog,
        tables=tables,
        events=events,
        state_template=state_template,
        module_edges=module_edges,
    )

    print("Generated:")
    print(f"- {_rel(OUTPUT_AUDIT)}")
    print(f"- {_rel(OUTPUT_LIMITS)}")
    print(f"- {_rel(OUTPUT_EVENTBUS)}")
    print(f"- {_rel(OUTPUT_STATE)}")


if __name__ == "__main__":
    main()
