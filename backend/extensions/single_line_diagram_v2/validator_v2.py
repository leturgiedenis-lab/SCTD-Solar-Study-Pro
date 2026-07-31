from __future__ import annotations

from backend.extensions.single_line_diagram_v2.models_v2 import EquipmentEdgeV2, EquipmentNodeV2


class SingleLineDiagramValidatorV2:
    def validate(self, nodes: list[EquipmentNodeV2], edges: list[EquipmentEdgeV2]) -> dict:
        errors: list[str] = []
        warnings: list[str] = []

        by_category: dict[str, list[EquipmentNodeV2]] = {}
        for node in nodes:
            by_category.setdefault(node.category, []).append(node)

        string_count = len(by_category.get("string", []))
        inverter_nodes = by_category.get("inverter", [])
        if not inverter_nodes:
            errors.append("Aucun onduleur reconnu: schéma bloqué.")

        if string_count == 0 and by_category.get("panel"):
            warnings.append("Aucun string explicite détecté: répartition MPPT à confirmer.")

        if inverter_nodes and string_count > 0:
            max_mppt = 0
            for inverter in inverter_nodes:
                try:
                    max_mppt = max(max_mppt, int(inverter.technical.get("mpptCount") or 0))
                except Exception:
                    continue
            if max_mppt > 0 and string_count > max_mppt:
                errors.append(f"Nombre de strings ({string_count}) supérieur au MPPT disponible ({max_mppt}).")

        if by_category.get("battery") and not inverter_nodes:
            errors.append("Batterie détectée sans onduleur compatible.")

        if inverter_nodes and by_category.get("battery"):
            supports = [bool(node.technical.get("supportsBattery") is True) for node in inverter_nodes]
            if supports and not any(supports):
                warnings.append("Batterie présente mais compatibilité onduleur non prouvée.")

        if not by_category.get("dc_protection") and (by_category.get("panel") or by_category.get("string")):
            warnings.append("Protection DC manquante dans les sources reconnues.")
        if not by_category.get("ac_protection") and inverter_nodes:
            warnings.append("Protection AC manquante dans les sources reconnues.")

        phase_types = {str(node.technical.get("phaseType") or "").lower() for node in inverter_nodes}
        if len({p for p in phase_types if p}) > 1:
            warnings.append("Incohérence mono/triphasé détectée entre équipements.")

        return {
            "valid": len(errors) == 0,
            "errors": errors,
            "warnings": warnings,
            "stats": {
                "nodes": len(nodes),
                "edges": len(edges),
                "panels": len(by_category.get("panel", [])),
                "strings": string_count,
                "inverters": len(inverter_nodes),
                "batteries": len(by_category.get("battery", [])),
            },
        }
