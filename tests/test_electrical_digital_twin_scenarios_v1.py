from __future__ import annotations

from backend.extensions.single_line_diagram_v2.context_v2 import SingleLineDiagramContextV2
from backend.extensions.single_line_diagram_v2.electrical_core_v1 import (
    BillOfMaterial,
    CableEngine,
    ConsuelExport,
    ElectricalGraph,
    ElectricalProject,
    ElectricalTopology,
    ElectricalValidator,
    ProtectionEngine,
)
from backend.extensions.single_line_diagram_v2.equipment_mapper_v2 import SingleLineDiagramEquipmentMapperV2
from backend.extensions.single_line_diagram_v2.layout_engine_v2 import LayoutEngineV2
from backend.extensions.single_line_diagram_v2.rules_v2 import SingleLineDiagramRulesV2


def _context_for(quote_lines: list[dict], installer_lines: list[dict] | None = None) -> SingleLineDiagramContextV2:
    return SingleLineDiagramContextV2(
        project_id="proj-scenarios",
        project_reference="SCENARIO-01",
        state_version=1,
        quote_lines=quote_lines,
        wattuneed_lines=[],
        installer_lines=installer_lines or [],
        photo_lines=[],
        docs=[],
        metadata={},
    )


def _compute(quote_lines: list[dict], installer_lines: list[dict] | None = None) -> dict:
    rules = SingleLineDiagramRulesV2()
    mapper = SingleLineDiagramEquipmentMapperV2(rules)
    layout_engine = LayoutEngineV2(rules)

    context = _context_for(quote_lines, installer_lines)
    nodes = mapper.map_nodes(context)

    project = ElectricalProject(
        project_id=context.project_id,
        project_reference=context.project_reference,
        state_version=context.state_version,
        source_signature=context.source_signature(),
    )
    graph = ElectricalGraph(project=project, nodes=nodes)

    topology = ElectricalTopology(rules).build(graph)
    layout = layout_engine.compute(nodes)
    cables = CableEngine(rules).build(graph, layout)
    protections = ProtectionEngine().build(graph, cables)
    validation = ElectricalValidator().validate(graph, protections)
    bom = BillOfMaterial().build(graph, cables, protections)
    consuel = ConsuelExport().export(graph=graph, topology=topology, validation=validation, bill_of_material=bom)

    return {
        "graph": graph,
        "topology": topology,
        "cables": cables,
        "protections": protections,
        "validation": validation,
        "bom": bom,
        "consuel": consuel,
    }


def _base_system() -> list[dict]:
    return [
        {"id": "p1", "productReference": "PV-500", "sku": "PV500-A", "manufacturer": "SCTD", "productName": "Panneau photovoltaïque 500W", "powerWp": 500},
        {"id": "s1", "productReference": "STR-1", "sku": "STR-1", "manufacturer": "SCTD", "productName": "String PV 1"},
        {"id": "d1", "productReference": "COF-DC", "sku": "COF-DC", "manufacturer": "SCTD", "productName": "Coffret DC"},
        {"id": "i1", "productReference": "INV-6K", "sku": "INV-6K", "manufacturer": "SCTD", "productName": "Onduleur 6kW", "nominalPowerW": 6000, "mpptCount": 2, "phaseType": "Monophase"},
        {"id": "a1", "productReference": "COF-AC", "sku": "COF-AC", "manufacturer": "SCTD", "productName": "Coffret AC"},
        {"id": "m1", "productReference": "MET-1", "sku": "MET-1", "manufacturer": "SCTD", "productName": "Compteur intelligent"},
        {"id": "g1", "productReference": "GRID-1", "sku": "GRID-1", "manufacturer": "SCTD", "productName": "Réseau Enedis"},
    ]


def test_monophase() -> None:
    data = _compute(_base_system())
    assert data["validation"]["valid"] is True
    assert data["topology"]["edgeCount"] > 0


def test_triphase() -> None:
    rows = _base_system()
    for row in rows:
        if row.get("sku") == "INV-6K":
            row["phaseType"] = "Triphase"
    data = _compute(rows)
    assert data["validation"]["valid"] is True


def test_hybride_with_battery() -> None:
    rows = _base_system() + [
        {"id": "b1", "productReference": "BAT-10", "sku": "BAT-10", "manufacturer": "SCTD", "productName": "Batterie lithium 10kWh", "powerW": 5000},
    ]
    for row in rows:
        if row.get("sku") == "INV-6K":
            row["productName"] = "Onduleur hybride 6kW"
            row["supportsBattery"] = True
    data = _compute(rows)
    assert data["validation"]["valid"] is True
    assert data["validation"]["stats"]["batteries"] == 1


def test_batterie_without_explicit_support_warns() -> None:
    rows = _base_system() + [
        {"id": "b2", "productReference": "BAT-5", "sku": "BAT-5", "manufacturer": "SCTD", "productName": "Batterie lithium 5kWh", "powerW": 2500},
    ]
    data = _compute(rows)
    joined = " ".join(data["validation"]["warnings"])
    assert "compatibilité" in joined


def test_backup_with_multiple_coffrets() -> None:
    rows = _base_system() + [
        {"id": "d2", "productReference": "COF-DC-2", "sku": "COF-DC-2", "manufacturer": "SCTD", "productName": "Coffret DC backup"},
        {"id": "a2", "productReference": "COF-AC-2", "sku": "COF-AC-2", "manufacturer": "SCTD", "productName": "Coffret AC backup"},
    ]
    data = _compute(rows)
    assert data["validation"]["valid"] is True
    assert len(data["protections"]) >= 2


def test_multiple_strings_and_mppt() -> None:
    rows = _base_system() + [
        {"id": "s2", "productReference": "STR-2", "sku": "STR-2", "manufacturer": "SCTD", "productName": "String PV 2"},
        {"id": "s3", "productReference": "STR-3", "sku": "STR-3", "manufacturer": "SCTD", "productName": "String PV 3"},
    ]
    for row in rows:
        if row.get("sku") == "INV-6K":
            row["mpptCount"] = 3
    data = _compute(rows)
    assert data["validation"]["valid"] is True
    assert data["validation"]["stats"]["strings"] == 3


def test_multiple_inverters() -> None:
    rows = _base_system() + [
        {"id": "i2", "productReference": "INV-5K", "sku": "INV-5K", "manufacturer": "SCTD", "productName": "Onduleur 5kW", "nominalPowerW": 5000, "mpptCount": 2, "phaseType": "Monophase"},
    ]
    data = _compute(rows)
    assert data["validation"]["stats"]["inverters"] == 2


def test_uuids_and_consuel_and_bom_exist() -> None:
    data = _compute(_base_system())
    uuids = [node.uuid for node in data["graph"].nodes]
    assert len(uuids) == len(set(uuids))
    assert all(isinstance(item, str) and item for item in uuids)
    assert data["cables"]
    assert data["protections"]
    assert data["bom"]["equipments"]
    assert data["consuel"]["mimeType"] == "application/json"
