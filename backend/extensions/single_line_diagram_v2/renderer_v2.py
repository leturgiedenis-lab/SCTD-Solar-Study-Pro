from __future__ import annotations

import math
from typing import Any

from backend.extensions.single_line_diagram_v2.models_v2 import CableV2, EquipmentEdgeV2, EquipmentNodeV2, LayoutNodeV2
from backend.extensions.single_line_diagram_v2.symbol_engine_v2 import SymbolEngineV2


class SingleLineDiagramRendererV2:
    def __init__(self, symbol_engine: SymbolEngineV2) -> None:
        self.symbol_engine = symbol_engine

    def _escape(self, value: Any) -> str:
        return str(value or "").replace("&", "&amp;").replace("<", "&lt;")

    def _fmt(self, value: Any, suffix: str = "", default: str = "A confirmer") -> str:
        if value is None:
            return default
        if isinstance(value, (int, float)):
            number = float(value)
            if math.isfinite(number):
                if abs(number - round(number)) < 1e-9:
                    return f"{int(round(number))}{suffix}"
                return f"{number:.2f}{suffix}"
        text = str(value).strip()
        return f"{text}{suffix}" if text else default

    def _wrap(self, value: Any, width: int = 30) -> list[str]:
        text = str(value or "").strip()
        if not text:
            return []
        if len(text) <= width:
            return [text]
        words = text.split()
        lines: list[str] = []
        current = ""
        for word in words:
            candidate = f"{current} {word}".strip()
            if len(candidate) <= width:
                current = candidate
            else:
                if current:
                    lines.append(current)
                current = word
        if current:
            lines.append(current)
        return lines[:4]

    def _detailed_render(self, *, project_reference: str, model: dict[str, Any], metadata: dict[str, Any] | None = None) -> str:
        technical = model.get("technical") if isinstance(model.get("technical"), dict) else {}
        audit = model.get("audit") if isinstance(model.get("audit"), dict) else {}
        meta = model.get("meta") if isinstance(model.get("meta"), dict) else {}
        render_meta = metadata if isinstance(metadata, dict) else {}

        panel = audit.get("exactPanelProduct") if isinstance(audit.get("exactPanelProduct"), dict) else {}
        inverter = audit.get("exactInverterProduct") if isinstance(audit.get("exactInverterProduct"), dict) else {}
        strings = technical.get("strings") if isinstance(technical.get("strings"), list) else []
        mppts = technical.get("mppts") if isinstance(technical.get("mppts"), list) else []
        dc_protections = technical.get("dcProtections") if isinstance(technical.get("dcProtections"), list) else []
        ac_protections = technical.get("acProtections") if isinstance(technical.get("acProtections"), list) else []
        main_boards = technical.get("mainBoards") if isinstance(technical.get("mainBoards"), list) else []
        meters = technical.get("meters") if isinstance(technical.get("meters"), list) else []
        batteries = technical.get("batteries") if isinstance(technical.get("batteries"), list) else []
        backup_boards = technical.get("backupBoards") if isinstance(technical.get("backupBoards"), list) else []
        cables = technical.get("cables") if isinstance(technical.get("cables"), list) else []

        status = str(render_meta.get("status") or meta.get("status") or "A VERIFIER")
        architecture = str(render_meta.get("architecture") or meta.get("architecture") or "AUTOCONSOMMATION")
        phase = str(render_meta.get("phaseType") or meta.get("phaseType") or inverter.get("phaseType") or "A confirmer")
        battery_flag = str(render_meta.get("battery") or ("Presente" if batteries else "Absente"))
        backup_flag = str(render_meta.get("backup") or ("Presente" if backup_boards else "Absente"))
        power = str(render_meta.get("installedPower") or meta.get("installedPower") or self._fmt(panel.get("powerWp"), " Wc"))
        quote_ref = str(render_meta.get("quoteReference") or meta.get("quoteReference") or project_reference or "A confirmer")
        date_label = str(render_meta.get("date") or meta.get("date") or "A confirmer")
        version = str(render_meta.get("version") or meta.get("version") or "V1")
        index = str(render_meta.get("index") or meta.get("index") or "A")
        author = str(render_meta.get("author") or meta.get("author") or "SCTD")
        dt_version = str(render_meta.get("digitalTwinVersion") or meta.get("digitalTwinVersion") or "V1")
        renderer_version = str(render_meta.get("rendererVersion") or meta.get("rendererVersion") or "single_line_diagram_v2")
        schema_version = str(render_meta.get("schemaVersion") or meta.get("schemaVersion") or "schema_v3")

        module_count = len(technical.get("modules") if isinstance(technical.get("modules"), list) else [])
        string_count = len(strings)
        mppt_count = len(mppts)

        dossier_type = str(
            render_meta.get("dossierType")
            or meta.get("dossierType")
            or render_meta.get("schemaVariant")
            or meta.get("schemaVariant")
            or ""
        ).strip().lower()
        schema_variant = "client" if dossier_type in {"client", "commercial", "devis"} else "technique"
        page_part = str(render_meta.get("pagePart") or "all").strip().lower()

        def _choose_mode() -> str:
            if schema_variant == "client":
                return "VERTICAL_SINGLE_PAGE"
            complexity = string_count + mppt_count + len(dc_protections) + len(ac_protections)
            complexity += 2 if batteries else 0
            complexity += 2 if backup_boards else 0
            if string_count >= 4 or mppt_count >= 4 or complexity >= 12:
                return "MULTI_PAGE_TECHNICAL"
            if string_count >= 3 or batteries or backup_boards:
                return "VERTICAL_THREE_COLUMNS"
            if string_count >= 2:
                return "VERTICAL_TWO_COLUMNS"
            return "VERTICAL_SINGLE_PAGE"

        layout_mode = _choose_mode()

        width = 1240.0 if schema_variant == "client" else 1400.0
        height = 1754.0 if schema_variant == "client" else 1980.0
        margin = 36.0
        header_h = 100.0
        footer_h = 210.0
        body_top = header_h
        body_bottom = height - footer_h - 12.0

        color_dc = "#2f4f93"
        color_ac = "#2f6b3f"
        color_pe = "#6b4f2a"

        missing_points: list[str] = []

        def _short(value: Any, label: str) -> str:
            text = str(value or "").strip()
            if text and text.lower() not in {"a confirmer", "a_confirmer"}:
                return text
            if label not in missing_points:
                missing_points.append(label)
            return "-"

        def _cable_label(idx: int, fallback_type: str) -> str:
            entry = cables[idx] if idx < len(cables) and isinstance(cables[idx], dict) else {}
            section = self._fmt(entry.get("sectionMm2"), " mm2", default="-")
            length = self._fmt(entry.get("estimatedLengthM") or entry.get("lengthM"), " m", default="-")
            cable_type = str(entry.get("cableType") or fallback_type or "").strip().lower()
            marker = self._escape(str(entry.get("marker") or entry.get("repere") or f"C-{idx + 1:03d}"))
            cable_name = "PV1-F" if cable_type in {"dc", "pv", "pv1-f"} else ("R2V" if cable_type in {"ac", "r2v"} else "PE")
            return f"{marker} | 2 x {section} {cable_name} | {length}"

        def _ports(x: float, y: float, w: float, h: float) -> dict[str, tuple[float, float]]:
            return {
                "IN_TOP": (x + (w / 2.0), y),
                "OUT_BOTTOM": (x + (w / 2.0), y + h),
                "IN_LEFT": (x, y + (h / 2.0)),
                "IN_RIGHT": (x + w, y + (h / 2.0)),
                "PE_SIDE": (x + w, y + (h * 0.75)),
            }

        def _route(points: list[tuple[float, float]], color: str, sw: float = 2.2) -> str:
            if not points:
                return ""
            d = [f"M{points[0][0]:.2f},{points[0][1]:.2f}"]
            for px, py in points[1:]:
                d.append(f"L{px:.2f},{py:.2f}")
            return (
                f"<path class='wire' d='{' '.join(d)}' stroke='{color}' stroke-width='{sw}' fill='none'/>"
                f"<circle class='junction' cx='{points[-1][0]:.2f}' cy='{points[-1][1]:.2f}' r='2.2' fill='{color}'/>"
            )

        content: list[str] = [
            f"<svg xmlns='http://www.w3.org/2000/svg' width='{int(width)}' height='{int(height)}' viewBox='0 0 {width:.2f} {height:.2f}'>",
            f"<rect x='0' y='0' width='{width:.2f}' height='{height:.2f}' fill='#ffffff'/>",
            self.symbol_engine.render_library_defs(),
            f"<text x='{margin:.2f}' y='30' font-size='20' font-weight='700' fill='#000000'>SCHÉMA ÉLECTRIQUE DE PRINCIPE DE VOTRE INSTALLATION - {self._escape(project_reference or 'Projet')}</text>",
            f"<text x='{margin:.2f}' y='50' font-size='12' fill='#111827'>Parcours vertical: PV -> STRINGS -> DC -> ONDULEUR -> AC -> TABLEAU -> COMPTEUR -> AGCP -> RESEAU</text>",
            f"<text x='{margin:.2f}' y='70' font-size='12' fill='#111827'>Mode: {layout_mode} | Variante: {'CLIENT' if schema_variant == 'client' else 'TECHNIQUE'} | Statut: {self._escape(status)}</text>",
            f"<text x='{margin:.2f}' y='90' font-size='12' fill='#111827'>Architecture: {self._escape(architecture)} | Phase: {self._escape(phase)} | Batterie: {self._escape(battery_flag)} | Backup: {self._escape(backup_flag)}</text>",
        ]

        chain_center_x = width / 2.0
        top_y = body_top + 18

        panel_w = 440.0
        panel_h = 126.0
        panel_x = chain_center_x - (panel_w / 2.0)
        panel_y = top_y
        content.append(self.symbol_engine.render_panel_field(
            x=panel_x,
            y=panel_y,
            width=panel_w,
            height=panel_h,
            title="CHAMP PHOTOVOLTAÏQUE",
            subtitle="Source devis / produit",
            lines=[
                f"Modules: {self._fmt(module_count)}",
                _short(panel.get("model") or panel.get("designation"), "Modèle panneau"),
                f"Unitaire: {self._fmt(panel.get('powerWp'), ' Wc', default='-')}",
            ],
            status=status,
        ))

        string_h = 120.0 if schema_variant == "client" else 136.0
        string_w = 280.0
        left_string_x = chain_center_x - string_w - 26.0
        right_string_x = chain_center_x + 26.0
        strings_y = panel_y + panel_h + 18.0
        string_blocks: list[tuple[float, float, float, float]] = []
        for i in range(min(max(2, string_count), 2)):
            item = strings[i] if i < len(strings) else {}
            sx = left_string_x if i == 0 else right_string_x
            content.append(self.symbol_engine.render_string(
                x=sx,
                y=strings_y,
                width=string_w,
                height=string_h,
                title=f"STRING {i + 1}",
                subtitle="Entrée DC",
                lines=[
                    f"Modules: {self._fmt(item.get('modulesInSeries'), default='-')}",
                    f"Voc: {self._fmt(item.get('voc'), ' V', default='-')}",
                    f"Isc: {self._fmt(item.get('isc'), ' A', default='-')}",
                    f"Section: {self._fmt(item.get('sectionMm2'), ' mm2', default='-')}",
                    f"MPPT: {self._fmt(item.get('mpptTarget') or item.get('mpptIndex'), default='-')}",
                ] if schema_variant == "technique" else [
                    f"{self._fmt(item.get('modulesInSeries'), default='-')} modules",
                    f"MPPT {self._fmt(item.get('mpptTarget') or item.get('mpptIndex'), default='-')}",
                ],
                status=str(item.get("status") or status),
            ))
            string_blocks.append((sx, strings_y, string_w, string_h))

        dc_w = 430.0
        dc_h = 136.0
        dc_x = chain_center_x - (dc_w / 2.0)
        dc_y = strings_y + string_h + 26.0
        content.append(self.symbol_engine.render_dc_box(
            x=dc_x,
            y=dc_y,
            width=dc_w,
            height=dc_h,
            title="COFFRET ET PROTECTIONS DC",
            subtitle="STRING -> FUS -> SPD -> QDC -> MPPT",
            lines=[
                f"FUS: {self._fmt((dc_protections[0] if dc_protections else {}).get('stringFuseCaliberA'), ' A', default='-')}",
                f"SPD: {_short((dc_protections[0] if dc_protections else {}).get('spdType'), 'Protection DC')}",
                f"QDC: {_short((dc_protections[0] if dc_protections else {}).get('isolatorRequired'), 'Sectionneur DC')}",
            ],
            status=status,
        ))
        icon_w = (dc_w - 44.0) / 3.0
        content.append(self.symbol_engine.render_fuse(x=dc_x + 12, y=dc_y + 76, width=icon_w, height=50, title="FUS", subtitle="DC", lines=[""], status=status))
        content.append(self.symbol_engine.render_spd(x=dc_x + 20 + icon_w, y=dc_y + 76, width=icon_w, height=50, title="SPD", subtitle="DC", lines=[""], status=status))
        content.append(self.symbol_engine.render_sectionneur_dc(x=dc_x + 28 + (2 * icon_w), y=dc_y + 76, width=icon_w, height=50, title="QDC", subtitle="DC", lines=[""], status=status))

        # Inverter centered
        inv_w = 500.0
        inv_h = 220.0
        inv_x = chain_center_x - (inv_w / 2.0)
        inv_y = dc_y + dc_h + 38.0 if page_part != "page2" else body_top + 170.0
        content.append(self.symbol_engine.render_inverter(
            x=inv_x,
            y=inv_y,
            width=inv_w,
            height=inv_h,
            title="ONDULEUR",
            subtitle="MPPT intégrés en tête / sortie AC en bas",
            lines=[
                f"Marque: {_short(inverter.get('brand'), 'Marque onduleur')}",
                f"Modèle: {_short(inverter.get('model'), 'Modèle onduleur')}",
                f"Puissance: {self._fmt(inverter.get('powerAcW'), ' W', default='-')}",
                f"Phase: {_short(inverter.get('phaseType') or phase, 'Phase')}",
                f"MPPT: {self._fmt(inverter.get('mpptCount') or mppt_count, default='-')}",
            ],
            status=status,
        ))

        # MPPT ports integrated on inverter top
        mppt_port_left = (inv_x + (inv_w * 0.3), inv_y)
        mppt_port_right = (inv_x + (inv_w * 0.7), inv_y)
        content.append(f"<circle cx='{mppt_port_left[0]:.2f}' cy='{mppt_port_left[1]:.2f}' r='4' fill='{color_dc}'/>")
        content.append(f"<circle cx='{mppt_port_right[0]:.2f}' cy='{mppt_port_right[1]:.2f}' r='4' fill='{color_dc}'/>")
        content.append(f"<text x='{mppt_port_left[0] - 34:.2f}' y='{mppt_port_left[1] - 8:.2f}' font-size='10' fill='{color_dc}'>MPPT 1</text>")
        content.append(f"<text x='{mppt_port_right[0] - 34:.2f}' y='{mppt_port_right[1] - 8:.2f}' font-size='10' fill='{color_dc}'>MPPT 2</text>")

        if page_part != "page1":
            # AC chain vertical below inverter
            ac_x = chain_center_x - 170.0
            ac_w = 340.0
            ac_step_h = 86.0
            ac_gap = 14.0
            ac_start_y = inv_y + inv_h + 26.0

            y1 = ac_start_y
            y2 = y1 + ac_step_h + ac_gap
            y3 = y2 + ac_step_h + ac_gap
            y4 = y3 + ac_step_h + ac_gap
            y5 = y4 + ac_step_h + ac_gap

            content.append(self.symbol_engine.render_coffret_ac(x=ac_x, y=y1 - 102.0, width=ac_w, height=92.0, title="COFFRET ET PROTECTIONS AC", subtitle="Sortie AC onduleur", lines=["Chaîne AC verticale"], status=status))
            content.append(self.symbol_engine.render_sectionneur_dc(x=ac_x, y=y1, width=ac_w, height=ac_step_h, title="SECTIONNEUR AC", subtitle="Coupure", lines=[_short((ac_protections[0] if ac_protections else {}).get('breakerCaliberA'), 'Sectionneur AC')], status=status))
            content.append(self.symbol_engine.render_spd_ac(x=ac_x, y=y2, width=ac_w, height=ac_step_h, title="PARAFOUDRE AC", subtitle="Protection surtension", lines=[_short((ac_protections[0] if ac_protections else {}).get('spdType'), 'Parafoudre AC')], status=status))
            content.append(self.symbol_engine.render_differential(x=ac_x, y=y3, width=ac_w, height=ac_step_h, title="DIFFÉRENTIEL", subtitle="Protection personnes", lines=[_short((ac_protections[0] if ac_protections else {}).get('differentialType'), 'Différentiel')], status=status))
            content.append(self.symbol_engine.render_breaker_ac(x=ac_x, y=y4, width=ac_w, height=ac_step_h, title="DISJONCTEUR", subtitle="Protection ligne", lines=[self._fmt((ac_protections[0] if ac_protections else {}).get('breakerCaliberA'), ' A', default='-')], status=status))
            content.append(self.symbol_engine.render_tableau(x=ac_x, y=y5, width=ac_w, height=96.0, title="TABLEAU PRINCIPAL", subtitle="Distribution", lines=[f"Circuits: {self._fmt(len(main_boards) or 1)}"], status=status))

            meter_y = y5 + 108.0
            agcp_y = meter_y + 108.0
            grid_y = agcp_y + 98.0
            content.append(self.symbol_engine.render_meter(x=ac_x, y=meter_y, width=ac_w, height=90.0, title="COMPTEUR LINKY", subtitle="Mesure", lines=[_short((meters[0] if meters else {}).get('reference'), 'Référence compteur')], status=status))
            content.append(self.symbol_engine.render_agcp(x=ac_x, y=agcp_y, width=ac_w, height=84.0, title="AGCP", subtitle="Protection générale", lines=[""], status=status))
            content.append(self.symbol_engine.render_grid(x=ac_x, y=grid_y, width=ac_w, height=92.0, title="RESEAU PUBLIC", subtitle="Point de livraison", lines=[self._escape(str(meta.get('injectionMode') or render_meta.get('injectionMode') or 'Injection possible'))], status=status))

            # optional battery/backup side columns
            side_w = 250.0
            if batteries:
                batt = batteries[0]
                bx = inv_x - side_w - 36.0
                by = inv_y + 24.0
                content.append(self.symbol_engine.render_battery(
                    x=bx,
                    y=by,
                    width=side_w,
                    height=120.0,
                    title="BATTERIE",
                    subtitle="Latérale",
                    lines=[
                        f"Capacité: {self._fmt(batt.get('capacityKwh'), ' kWh', default='-')}",
                        f"BMS: {_short(batt.get('bms'), 'BMS')}",
                    ],
                    status=str(batt.get('status') or status),
                ))
            if backup_boards:
                bx = inv_x + inv_w + 36.0
                by = inv_y + 24.0
                content.append(self.symbol_engine.render_backup_board(
                    x=bx,
                    y=by,
                    width=side_w,
                    height=106.0,
                    title="BACKUP / EPS",
                    subtitle="Sortie secourue",
                    lines=[_short((backup_boards[0] if backup_boards else {}).get('reference'), 'Référence backup')],
                    status=str((backup_boards[0] if backup_boards else {}).get('status') or status),
                ))

        # Ports for routing
        ports_panel = _ports(panel_x, panel_y, panel_w, panel_h)
        ports_dc = _ports(dc_x, dc_y, dc_w, dc_h)
        ports_inv = _ports(inv_x, inv_y, inv_w, inv_h)

        # Routing corridors
        dc_corridor_y = strings_y + string_h + 12.0
        ac_corridor_x = chain_center_x + 210.0

        # panel -> strings
        for i, (sx, sy, sw, sh) in enumerate(string_blocks):
            content.append(_route([
                (ports_panel["OUT_BOTTOM"][0], ports_panel["OUT_BOTTOM"][1]),
                (ports_panel["OUT_BOTTOM"][0], sy - 12.0),
                (sx + (sw / 2.0), sy - 12.0),
                (sx + (sw / 2.0), sy),
            ], color_dc, 1.8))

            target_mppt = mppt_port_left if i == 0 else mppt_port_right
            content.append(_route([
                (sx + (sw / 2.0), sy + sh),
                (sx + (sw / 2.0), dc_corridor_y),
                (target_mppt[0], dc_corridor_y),
                (target_mppt[0], target_mppt[1]),
            ], color_dc, 2.0))
            content.append(f"<text x='{target_mppt[0] + 6:.2f}' y='{dc_corridor_y - 4:.2f}' font-size='10' fill='#111827'>{self._escape(_cable_label(i, 'dc'))}</text>")

        # strings to dc block
        content.append(_route([
            (chain_center_x, strings_y + string_h),
            (chain_center_x, dc_y),
        ], color_dc, 2.1))

        # dc -> inverter top port
        content.append(_route([
            (ports_dc["OUT_BOTTOM"][0], ports_dc["OUT_BOTTOM"][1]),
            (ports_dc["OUT_BOTTOM"][0], inv_y - 18.0),
            (ports_inv["IN_TOP"][0], inv_y - 18.0),
            (ports_inv["IN_TOP"][0], ports_inv["IN_TOP"][1]),
        ], color_dc, 2.2))

        if page_part != "page1":
            # inverter -> AC chain down
            ac_start_x = chain_center_x
            ac_start_y = inv_y + inv_h
            content.append(_route([
                (ac_start_x, ac_start_y),
                (ac_start_x, ac_start_y + 26.0),
            ], color_ac, 2.2))

        # vertical earth bus + links
        earth_bus_x = width - 48.0
        content.append(f"<line class='wire' x1='{earth_bus_x:.2f}' y1='{body_top + 12:.2f}' x2='{earth_bus_x:.2f}' y2='{body_bottom:.2f}' stroke='{color_pe}' stroke-width='2.8'/>")
        content.append(f"<text x='{earth_bus_x - 48:.2f}' y='{body_top + 8:.2f}' font-size='10' font-weight='700' fill='{color_pe}'>BUS PE</text>")
        for px, py in [
            ports_panel["PE_SIDE"],
            ports_dc["PE_SIDE"],
            ports_inv["PE_SIDE"],
            (chain_center_x + 170.0, inv_y + inv_h + 90.0),
            (chain_center_x + 170.0, inv_y + inv_h + 290.0),
        ]:
            content.append(_route([(px, py), (earth_bus_x, py)], color_pe, 1.8))

        if layout_mode == "MULTI_PAGE_TECHNICAL":
            if page_part == "page1":
                content.append(f"<text x='{margin:.2f}' y='{body_bottom - 6:.2f}' font-size='12' fill='#111827'>Renvoi électrique: suite protections AC, tableau, compteur et réseau sur PAGE 2</text>")
            elif page_part == "page2":
                content.append(f"<text x='{margin:.2f}' y='{body_top + 18:.2f}' font-size='12' fill='#111827'>Renvoi électrique: origine PV / DC depuis PAGE 1</text>")

        # Compact cartouche + points to confirm
        cart_y = height - footer_h
        cart_h = footer_h - 14.0
        content.append(f"<rect x='{margin:.2f}' y='{cart_y:.2f}' width='{width - (2 * margin):.2f}' height='{cart_h:.2f}' fill='white' stroke='#000000' stroke-width='1.1'/>")
        content.append(f"<text x='{margin + 12:.2f}' y='{cart_y + 22:.2f}' font-size='12' font-weight='700' fill='#000000'>CARTOUCHE SCHÉMA</text>")
        content.append(f"<text x='{margin + 12:.2f}' y='{cart_y + 40:.2f}' font-size='10' fill='#111827'>Projet: {self._escape(project_reference)} | Devis: {self._escape(quote_ref)} | Puissance: {self._escape(power)} | Statut: {self._escape(status)}</text>")
        content.append(f"<text x='{margin + 12:.2f}' y='{cart_y + 56:.2f}' font-size='10' fill='#111827'>Phase: {self._escape(phase)} | Architecture: {self._escape(architecture)} | Date: {self._escape(date_label)} | Version: {self._escape(version)} | Indice: {self._escape(index)}</text>")
        content.append(f"<text x='{margin + 12:.2f}' y='{cart_y + 72:.2f}' font-size='10' fill='#111827'>Auteur: {self._escape(author)} | Digital Twin: {self._escape(dt_version)} | Renderer: {self._escape(renderer_version)} | Schéma: {self._escape(schema_version)}</text>")
        content.append(f"<text x='{margin + 12:.2f}' y='{cart_y + 88:.2f}' font-size='10' fill='#111827'>Mode layout automatique: {layout_mode} | Variant: {schema_variant} | PagePart: {page_part}</text>")

        content.append(f"<text x='{margin + 12:.2f}' y='{cart_y + 108:.2f}' font-size='11' font-weight='700' fill='#9a5800'>⚠ POINTS À CONFIRMER</text>")
        fallback_items = missing_points[:4] if missing_points else ["Aucun point bloquant"]
        for i, item in enumerate(fallback_items, start=1):
            content.append(f"<text x='{margin + 24:.2f}' y='{cart_y + 108 + (i * 14):.2f}' font-size='10' fill='#9a5800'>{i}. {self._escape(item)}</text>")

        content.append("</svg>")
        return "".join(content)

    def render(
        self,
        *,
        project_reference: str,
        nodes: list[EquipmentNodeV2],
        edges: list[EquipmentEdgeV2],
        layout: list[LayoutNodeV2],
        cables: list[CableV2],
        model: dict[str, Any] | None = None,
        metadata: dict | None = None,
    ) -> str:
        try:
            if isinstance(model, dict) and model:
                return self._detailed_render(project_reference=project_reference, model=model, metadata=metadata)

            if not nodes:
                raise ValueError("SINGLE_LINE_GRAPH_EMPTY")
            if not edges:
                raise ValueError("SINGLE_LINE_NO_CONNECTIONS")
            if not layout:
                raise ValueError("SINGLE_LINE_LAYOUT_EMPTY")

            positions = {item.uuid: item for item in layout}
            meta = metadata if isinstance(metadata, dict) else {}

            supported_categories = {"panel", "string", "dc_protection", "inverter", "battery", "ac_protection", "meter", "grid", "earth"}
            if not any(str(node.category or "") in supported_categories for node in nodes):
                raise ValueError("SINGLE_LINE_NO_SUPPORTED_NODES")

            valid_layout = []
            for item in layout:
                values = [item.x, item.y, item.width, item.height]
                if not all(isinstance(value, (int, float)) and math.isfinite(float(value)) for value in values):
                    continue
                if float(item.width) <= 0 or float(item.height) <= 0:
                    continue
                valid_layout.append(item)
            if not valid_layout:
                raise ValueError("SINGLE_LINE_LAYOUT_EMPTY")

            min_x = min(item.x for item in valid_layout)
            min_y = min(item.y for item in valid_layout)
            max_x = max(item.x + item.width for item in valid_layout)
            max_y = max(item.y + item.height for item in valid_layout)

            margin = 260.0
            width = float(max(1600.0, (max_x - min_x) + (2.0 * margin)))
            height = float(max(980.0, (max_y - min_y) + (2.0 * margin) + 160.0))
            view_x = float(min_x - margin)
            view_y = float(min_y - margin)
            if width <= 0 or height <= 0 or not math.isfinite(width) or not math.isfinite(height):
                raise ValueError("SINGLE_LINE_LAYOUT_EMPTY")

            status = str(meta.get("status") or "A VERIFIER")
            architecture = str(meta.get("architecture") or "AUTOCONSOMMATION")
            phase = str(meta.get("phaseType") or "A confirmer")
            battery = str(meta.get("battery") or "Sans batterie")
            backup = str(meta.get("backup") or "Sans backup")
            power = str(meta.get("installedPower") or "A confirmer")
            quote_ref = str(meta.get("quoteReference") or "A confirmer")
            date_label = str(meta.get("date") or "A confirmer")
            version = str(meta.get("version") or "V1")
            index = str(meta.get("index") or "A")

            content: list[str] = [
                f"<svg xmlns='http://www.w3.org/2000/svg' width='{int(width)}' height='{int(height)}' viewBox='{view_x:.2f} {view_y:.2f} {width:.2f} {height:.2f}'>",
                f"<rect x='{view_x:.2f}' y='{view_y:.2f}' width='{width:.2f}' height='{height:.2f}' fill='#ffffff'/>",
                self.symbol_engine.render_library_defs(),
                f"<text x='{view_x + 40:.2f}' y='{view_y + 42:.2f}' font-size='20' font-weight='700' fill='#000000'>SCHEMA UNIFILAIRE PHOTOVOLTAIQUE - {project_reference or 'Projet'}</text>",
                f"<text x='{view_x + 40:.2f}' y='{view_y + 62:.2f}' font-size='11' fill='#1f2937'>Lecture: Champ PV -> Strings -> Protections DC -> Onduleur -> Protections AC -> Tableau -> Compteur/Reseau</text>",
            ]

            rendered_edges = 0
            for edge in edges:
                source = positions.get(edge.source)
                target = positions.get(edge.destination)
                if not source or not target:
                    continue
                x1 = source.x + source.width
                y1 = source.y + source.height / 2
                x2 = target.x
                y2 = target.y + target.height / 2
                mid = (x1 + x2) / 2
                content.append(
                    f"<path d='M{x1:.2f},{y1:.2f} L{mid:.2f},{y1:.2f} L{mid:.2f},{y2:.2f} L{x2:.2f},{y2:.2f}' stroke='#111111' stroke-width='2.0' fill='none' opacity='1'/>"
                )
                content.append(f"<circle cx='{x1:.2f}' cy='{y1:.2f}' r='2.5' fill='#111111'/>")
                content.append(f"<circle cx='{x2:.2f}' cy='{y2:.2f}' r='2.5' fill='#111111'/>")
                rendered_edges += 1
            if rendered_edges <= 0:
                raise ValueError("SINGLE_LINE_NO_CONNECTIONS")

            cable_by_link = {(item.origin, item.destination): item for item in cables}
            for edge in edges:
                cable = cable_by_link.get((edge.source, edge.destination))
                source = positions.get(edge.source)
                target = positions.get(edge.destination)
                if not source or not target or not cable:
                    continue
                cx = (source.x + source.width + target.x) / 2
                cy = (source.y + target.y) / 2
                label = f"{cable.marker} | {cable.sectionMm2} mm2 | {cable.estimatedLengthM} m"
                content.append(f"<text x='{cx:.2f}' y='{cy - 6:.2f}' font-size='9' fill='#111827'>{label}</text>")

            node_by_id = {item.uuid: item for item in nodes}
            rendered_nodes = 0
            for item in layout:
                node = node_by_id.get(item.uuid)
                if not node:
                    continue
                content.append(self.symbol_engine.render_symbol(node, item.x, item.y, item.width, item.height))
                rendered_nodes += 1
            if rendered_nodes <= 0:
                raise ValueError("SINGLE_LINE_NO_SUPPORTED_NODES")

            ground_y = view_y + height - 235
            content.append(f"<line x1='{view_x + 40:.2f}' y1='{ground_y:.2f}' x2='{view_x + width - 40:.2f}' y2='{ground_y:.2f}' stroke='#111111' stroke-width='1.4'/>")
            content.append(f"<text x='{view_x + 42:.2f}' y='{ground_y - 6:.2f}' font-size='10' fill='#000000'>Ligne de terre principale (PE)</text>")
            grounded_categories = {"panel", "dc_protection", "inverter", "battery", "ac_protection", "meter"}
            for item in layout:
                node = node_by_id.get(item.uuid)
                if not node or node.category not in grounded_categories:
                    continue
                cx = item.x + item.width / 2
                cy = item.y + item.height
                content.append(f"<line x1='{cx:.2f}' y1='{cy:.2f}' x2='{cx:.2f}' y2='{ground_y:.2f}' stroke='#111111' stroke-width='1.1'/>")
                content.append(f"<circle cx='{cx:.2f}' cy='{ground_y:.2f}' r='1.9' fill='#111111'/>")

            cartouche_w = 430
            cartouche_h = 190
            cartouche_x = view_x + width - cartouche_w - 40
            cartouche_y = view_y + height - cartouche_h - 30
            content.append(f"<rect x='{cartouche_x:.2f}' y='{cartouche_y:.2f}' width='{cartouche_w}' height='{cartouche_h}' fill='white' stroke='#000000' stroke-width='1.2'/>")
            content.append(f"<text x='{cartouche_x + 12:.2f}' y='{cartouche_y + 20:.2f}' font-size='12' font-weight='700' fill='#000000'>SCTD INDUSTRIES</text>")
            content.append(f"<text x='{cartouche_x + 12:.2f}' y='{cartouche_y + 36:.2f}' font-size='11' fill='#000000'>SCHEMA UNIFILAIRE PHOTOVOLTAIQUE</text>")
            content.append(f"<text x='{cartouche_x + 12:.2f}' y='{cartouche_y + 54:.2f}' font-size='10' fill='#000000'>Ref projet: {project_reference or 'A confirmer'}</text>")
            content.append(f"<text x='{cartouche_x + 12:.2f}' y='{cartouche_y + 68:.2f}' font-size='10' fill='#000000'>Ref devis: {quote_ref}</text>")
            content.append(f"<text x='{cartouche_x + 12:.2f}' y='{cartouche_y + 82:.2f}' font-size='10' fill='#000000'>Puissance: {power}</text>")
            content.append(f"<text x='{cartouche_x + 12:.2f}' y='{cartouche_y + 96:.2f}' font-size='10' fill='#000000'>Architecture: {architecture}</text>")
            content.append(f"<text x='{cartouche_x + 12:.2f}' y='{cartouche_y + 110:.2f}' font-size='10' fill='#000000'>Phase: {phase}</text>")
            content.append(f"<text x='{cartouche_x + 12:.2f}' y='{cartouche_y + 124:.2f}' font-size='10' fill='#000000'>Batterie: {battery} | Backup: {backup}</text>")
            content.append(f"<text x='{cartouche_x + 12:.2f}' y='{cartouche_y + 138:.2f}' font-size='10' fill='#000000'>Date: {date_label} | Version: {version} | Indice: {index}</text>")
            content.append(f"<text x='{cartouche_x + 12:.2f}' y='{cartouche_y + 152:.2f}' font-size='10' font-weight='700' fill='#000000'>Statut: {status}</text>")
            content.append(f"<text x='{cartouche_x + 12:.2f}' y='{cartouche_y + 170:.2f}' font-size='9' fill='#000000'>Document genere avec SCTD Solar Study Pro</text>")

            content.append("</svg>")
            return "".join(content)
        except ValueError:
            raise
        except Exception as error:
            raise RuntimeError("SINGLE_LINE_SVG_RENDER_FAILED") from error
