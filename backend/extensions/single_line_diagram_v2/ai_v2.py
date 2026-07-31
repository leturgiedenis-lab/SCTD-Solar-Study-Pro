from __future__ import annotations

from backend.extensions.single_line_diagram_v2.models_v2 import EquipmentNodeV2


class SingleLineDiagramAiEngineV2:
    def explain(self, question: str, node: EquipmentNodeV2 | None, validation: dict) -> dict:
        if node is None:
            return {
                "answer": "Aucun equipement correspondant dans le graphe.",
                "reasoning": ["Verifiez l identifiant d equipement transmis."],
            }

        reasoning = [
            f"Categorie detectee: {node.category}",
            f"Reference technique: {node.reference or node.model or node.sku or 'non renseignee'}",
            "L equipement est conserve car il provient d une source metier (devis/Wattuneed/dossier poseur).",
        ]

        if node.quoteLink:
            reasoning.append("Source devis reliee.")
        if node.wattuneedLink:
            reasoning.append("Source Wattuneed reliee.")
        if node.installerLink:
            reasoning.append("Source dossier poseur reliee.")

        warnings = validation.get("warnings") or []
        if warnings:
            reasoning.append("Des alertes existent et impactent potentiellement la justification technique.")

        normalized_question = str(question or "").lower()
        if "protection" in normalized_question and node.category in {"dc_protection", "ac_protection"}:
            answer = "Cette protection est retenue car elle est explicitement presente dans les donnees source du dossier et rattachee a la topologie electrique."
        elif "string" in normalized_question and node.category == "string":
            answer = "Le nombre de strings provient des equipements reconnus et est valide contre les contraintes MPPT detectees."
        elif "onduleur" in normalized_question and node.category == "inverter":
            answer = "Cet onduleur est choisi car il est le pivot AC/DC detecte dans les lignes de materiel source."
        elif "batterie" in normalized_question and node.category == "battery":
            answer = "La batterie est maintenue car elle apparait dans les donnees source et sa compatibilite est controlee par ValidationEngine."
        elif "calibre" in normalized_question:
            answer = "Les calibres sont derives des metadonnees techniques disponibles et des regles de verification automatiques."
        else:
            answer = "La justification est basee sur les liens source et les validations automatiques du digital twin electrique."

        return {"answer": answer, "reasoning": reasoning}
