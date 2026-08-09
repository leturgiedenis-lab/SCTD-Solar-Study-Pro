from __future__ import annotations

from typing import Any

from backend.extensions.single_line_diagram_v2.models_v2 import EquipmentNodeV2


class SymbolEngineV2:
    """Professional reusable SVG symbol library for electrical single-line diagrams."""

    COLOR_BY_CATEGORY = {
        "panel": "#0b3a83",
        "string": "#0b3a83",
        "dc_protection": "#0b3a83",
        "inverter": "#111827",
        "battery": "#245f39",
        "ac_protection": "#111827",
        "meter": "#1f4b99",
        "grid": "#4f46e5",
        "earth": "#6b4f2a",
    }

    SYMBOL_BY_CATEGORY = {
        "panel": "pv_module",
        "string": "pv_string",
        "dc_protection": "dc_box",
        "inverter": "inverter_hybrid",
        "battery": "battery",
        "ac_protection": "ac_box",
        "meter": "linky_meter",
        "grid": "public_grid",
        "earth": "main_earth_terminal",
    }

    def _escape(self, value: Any) -> str:
        return str(value or "").replace("&", "&amp;").replace("<", "&lt;")

    def symbol_catalog(self) -> list[str]:
        return [
            "pv_module",
            "pv_string",
            "fuse_dc",
            "switch_dc",
            "spd_dc",
            "dc_box",
            "mppt_input",
            "inverter_hybrid",
            "ac_output",
            "ac_output_3p",
            "breaker_ac",
            "breaker_ac_3p",
            "differential_switch",
            "differential_switch_4p",
            "spd_ac",
            "ac_box",
            "main_board",
            "linky_meter",
            "agcp",
            "agcp_3p",
            "public_grid",
            "main_earth_terminal",
            "equipotential_link",
            "battery",
            "bms",
            "backup_board",
            "transfer_switch",
        ]

    def _symbol_body(self, symbol_key: str) -> str:
        symbols = {
            "pv_module": """
                <polygon points='12,20 86,20 80,78 6,78' fill='none' stroke='#0b3a83' stroke-width='2.4'/>
                <line x1='20' y1='28' x2='76' y2='28' stroke='#0b3a83' stroke-width='1.3'/>
                <line x1='18' y1='42' x2='74' y2='42' stroke='#0b3a83' stroke-width='1.3'/>
                <line x1='16' y1='56' x2='72' y2='56' stroke='#0b3a83' stroke-width='1.3'/>
                <line x1='14' y1='70' x2='70' y2='70' stroke='#0b3a83' stroke-width='1.3'/>
                <line x1='30' y1='23' x2='24' y2='76' stroke='#0b3a83' stroke-width='1.1'/>
                <line x1='46' y1='22' x2='40' y2='77' stroke='#0b3a83' stroke-width='1.1'/>
                <line x1='62' y1='21' x2='56' y2='77' stroke='#0b3a83' stroke-width='1.1'/>
            """,
            "pv_string": """
                <rect x='10' y='22' width='26' height='20' fill='none' stroke='#0b3a83' stroke-width='2'/>
                <rect x='42' y='22' width='26' height='20' fill='none' stroke='#0b3a83' stroke-width='2'/>
                <line x1='36' y1='32' x2='42' y2='32' stroke='#0b3a83' stroke-width='2'/>
                <line x1='68' y1='32' x2='92' y2='32' stroke='#0b3a83' stroke-width='2.4'/>
                <line x1='8' y1='32' x2='10' y2='32' stroke='#0b3a83' stroke-width='2.4'/>
                <text x='72' y='50' font-size='11' fill='#0b3a83'>+</text>
                <text x='4' y='50' font-size='11' fill='#0b3a83'>-</text>
            """,
            "fuse_dc": """
                <line x1='10' y1='50' x2='34' y2='50' stroke='#111827' stroke-width='2.3'/>
                <line x1='66' y1='50' x2='90' y2='50' stroke='#111827' stroke-width='2.3'/>
                <rect x='34' y='40' width='32' height='20' rx='2' fill='none' stroke='#111827' stroke-width='2'/>
                <line x1='40' y1='55' x2='60' y2='45' stroke='#111827' stroke-width='1.8'/>
            """,
            "switch_dc": """
                <line x1='10' y1='50' x2='38' y2='50' stroke='#111827' stroke-width='2.3'/>
                <line x1='62' y1='50' x2='90' y2='50' stroke='#111827' stroke-width='2.3'/>
                <circle cx='38' cy='50' r='2.8' fill='#111827'/>
                <circle cx='62' cy='50' r='2.8' fill='#111827'/>
                <line x1='39' y1='47' x2='60' y2='34' stroke='#111827' stroke-width='2.2'/>
            """,
            "spd_dc": """
                <line x1='20' y1='22' x2='50' y2='22' stroke='#111827' stroke-width='1.8'/>
                <line x1='50' y1='22' x2='36' y2='48' stroke='#111827' stroke-width='1.8'/>
                <line x1='36' y1='48' x2='58' y2='48' stroke='#111827' stroke-width='1.8'/>
                <line x1='58' y1='48' x2='34' y2='80' stroke='#111827' stroke-width='1.8'/>
                <line x1='34' y1='80' x2='34' y2='90' stroke='#111827' stroke-width='1.6'/>
                <line x1='25' y1='90' x2='43' y2='90' stroke='#111827' stroke-width='1.6'/>
                <line x1='27' y1='95' x2='41' y2='95' stroke='#111827' stroke-width='1.4'/>
                <line x1='29' y1='99' x2='39' y2='99' stroke='#111827' stroke-width='1.2'/>
            """,
            "dc_box": """
                <rect x='12' y='14' width='76' height='72' rx='3' fill='none' stroke='#111827' stroke-width='2.2'/>
                <line x1='12' y1='36' x2='88' y2='36' stroke='#111827' stroke-width='1.5'/>
                <line x1='36' y1='36' x2='36' y2='86' stroke='#111827' stroke-width='1.3'/>
                <line x1='60' y1='36' x2='60' y2='86' stroke='#111827' stroke-width='1.3'/>
                <circle cx='24' cy='26' r='3' fill='#111827'/>
                <circle cx='76' cy='26' r='3' fill='#111827'/>
            """,
            "mppt_input": """
                <line x1='10' y1='52' x2='36' y2='52' stroke='#0b3a83' stroke-width='2.3'/>
                <polygon points='36,44 52,52 36,60' fill='#0b3a83'/>
                <rect x='52' y='34' width='34' height='36' rx='3' fill='none' stroke='#0b3a83' stroke-width='2.1'/>
                <text x='58' y='56' font-size='11' fill='#0b3a83'>MPPT</text>
            """,
            "inverter_hybrid": """
                <rect x='18' y='14' width='64' height='72' rx='4' fill='none' stroke='#111827' stroke-width='2.4'/>
                <path d='M26,52 C32,40 38,64 44,52 C50,40 56,64 62,52 C68,40 74,64 78,52' fill='none' stroke='#111827' stroke-width='1.8'/>
                <line x1='30' y1='24' x2='30' y2='14' stroke='#0b3a83' stroke-width='2'/>
                <line x1='50' y1='24' x2='50' y2='14' stroke='#0b3a83' stroke-width='2'/>
                <line x1='70' y1='24' x2='70' y2='14' stroke='#0b3a83' stroke-width='2'/>
                <line x1='50' y1='86' x2='50' y2='98' stroke='#245f39' stroke-width='2.6'/>
                <text x='23' y='78' font-size='10' fill='#111827'>HYBRID</text>
            """,
            "ac_output": """
                <line x1='10' y1='50' x2='84' y2='50' stroke='#245f39' stroke-width='2.4'/>
                <polygon points='84,42 96,50 84,58' fill='#245f39'/>
                <path d='M22,56 C28,46 34,60 40,50 C46,40 52,60 58,50' fill='none' stroke='#245f39' stroke-width='1.8'/>
            """,
            "ac_output_3p": """
                <line x1='10' y1='42' x2='84' y2='42' stroke='#245f39' stroke-width='1.8'/>
                <line x1='10' y1='50' x2='84' y2='50' stroke='#245f39' stroke-width='1.8'/>
                <line x1='10' y1='58' x2='84' y2='58' stroke='#245f39' stroke-width='1.8'/>
                <polygon points='84,34 96,42 84,50' fill='#245f39'/>
                <polygon points='84,42 96,50 84,58' fill='#245f39'/>
                <polygon points='84,50 96,58 84,66' fill='#245f39'/>
            """,
            "breaker_ac": """
                <line x1='10' y1='50' x2='40' y2='50' stroke='#111827' stroke-width='2.3'/>
                <line x1='60' y1='50' x2='90' y2='50' stroke='#111827' stroke-width='2.3'/>
                <rect x='40' y='36' width='20' height='28' fill='none' stroke='#111827' stroke-width='2'/>
                <line x1='44' y1='40' x2='56' y2='60' stroke='#111827' stroke-width='1.8'/>
            """,
            "breaker_ac_3p": """
                <line x1='8' y1='38' x2='32' y2='38' stroke='#111827' stroke-width='1.8'/>
                <line x1='8' y1='50' x2='32' y2='50' stroke='#111827' stroke-width='1.8'/>
                <line x1='8' y1='62' x2='32' y2='62' stroke='#111827' stroke-width='1.8'/>
                <line x1='68' y1='38' x2='92' y2='38' stroke='#111827' stroke-width='1.8'/>
                <line x1='68' y1='50' x2='92' y2='50' stroke='#111827' stroke-width='1.8'/>
                <line x1='68' y1='62' x2='92' y2='62' stroke='#111827' stroke-width='1.8'/>
                <rect x='32' y='30' width='36' height='40' fill='none' stroke='#111827' stroke-width='2'/>
                <line x1='38' y1='34' x2='62' y2='66' stroke='#111827' stroke-width='1.6'/>
                <text x='40' y='28' font-size='10' fill='#111827'>3P</text>
            """,
            "differential_switch": """
                <line x1='8' y1='50' x2='26' y2='50' stroke='#111827' stroke-width='2.2'/>
                <line x1='74' y1='50' x2='92' y2='50' stroke='#111827' stroke-width='2.2'/>
                <circle cx='50' cy='50' r='24' fill='none' stroke='#111827' stroke-width='2'/>
                <text x='42' y='54' font-size='10' fill='#111827'>ΔI</text>
                <circle cx='67' cy='32' r='4' fill='none' stroke='#111827' stroke-width='1.4'/>
            """,
            "differential_switch_4p": """
                <line x1='8' y1='38' x2='24' y2='38' stroke='#111827' stroke-width='1.8'/>
                <line x1='8' y1='46' x2='24' y2='46' stroke='#111827' stroke-width='1.8'/>
                <line x1='8' y1='54' x2='24' y2='54' stroke='#111827' stroke-width='1.8'/>
                <line x1='8' y1='62' x2='24' y2='62' stroke='#111827' stroke-width='1.8'/>
                <line x1='76' y1='38' x2='92' y2='38' stroke='#111827' stroke-width='1.8'/>
                <line x1='76' y1='46' x2='92' y2='46' stroke='#111827' stroke-width='1.8'/>
                <line x1='76' y1='54' x2='92' y2='54' stroke='#111827' stroke-width='1.8'/>
                <line x1='76' y1='62' x2='92' y2='62' stroke='#111827' stroke-width='1.8'/>
                <rect x='24' y='30' width='52' height='40' fill='none' stroke='#111827' stroke-width='2'/>
                <text x='34' y='55' font-size='10' fill='#111827'>ΔI 4P</text>
            """,
            "spd_ac": """
                <path d='M16,24 L50,24 L34,50 L56,50 L30,80' fill='none' stroke='#245f39' stroke-width='2'/>
                <path d='M62,34 C68,26 76,42 82,34 C86,30 90,32 92,36' fill='none' stroke='#245f39' stroke-width='1.6'/>
            """,
            "ac_box": """
                <rect x='12' y='14' width='76' height='72' rx='3' fill='none' stroke='#111827' stroke-width='2.2'/>
                <line x1='12' y1='36' x2='88' y2='36' stroke='#111827' stroke-width='1.5'/>
                <line x1='28' y1='14' x2='28' y2='86' stroke='#111827' stroke-width='1.2'/>
                <line x1='44' y1='14' x2='44' y2='86' stroke='#111827' stroke-width='1.2'/>
                <line x1='60' y1='14' x2='60' y2='86' stroke='#111827' stroke-width='1.2'/>
            """,
            "main_board": """
                <rect x='10' y='10' width='80' height='80' rx='3' fill='none' stroke='#111827' stroke-width='2.2'/>
                <line x1='24' y1='18' x2='24' y2='82' stroke='#111827' stroke-width='2'/>
                <line x1='24' y1='30' x2='84' y2='30' stroke='#111827' stroke-width='1.4'/>
                <line x1='24' y1='44' x2='84' y2='44' stroke='#111827' stroke-width='1.4'/>
                <line x1='24' y1='58' x2='84' y2='58' stroke='#111827' stroke-width='1.4'/>
                <line x1='24' y1='72' x2='84' y2='72' stroke='#111827' stroke-width='1.4'/>
                <rect x='72' y='26' width='10' height='8' fill='none' stroke='#111827' stroke-width='1'/>
                <rect x='72' y='40' width='10' height='8' fill='none' stroke='#111827' stroke-width='1'/>
                <rect x='72' y='54' width='10' height='8' fill='none' stroke='#111827' stroke-width='1'/>
            """,
            "linky_meter": """
                <circle cx='50' cy='50' r='28' fill='none' stroke='#1f4b99' stroke-width='2.2'/>
                <line x1='50' y1='50' x2='66' y2='40' stroke='#1f4b99' stroke-width='2'/>
                <line x1='22' y1='50' x2='16' y2='50' stroke='#1f4b99' stroke-width='2'/>
                <line x1='78' y1='50' x2='84' y2='50' stroke='#1f4b99' stroke-width='2'/>
                <text x='45' y='70' font-size='12' fill='#1f4b99'>L</text>
            """,
            "agcp": """
                <line x1='10' y1='50' x2='34' y2='50' stroke='#111827' stroke-width='2.3'/>
                <rect x='34' y='30' width='32' height='40' fill='none' stroke='#111827' stroke-width='2.2'/>
                <line x1='66' y1='50' x2='90' y2='50' stroke='#111827' stroke-width='2.3'/>
                <line x1='40' y1='36' x2='60' y2='64' stroke='#111827' stroke-width='1.8'/>
                <circle cx='50' cy='50' r='4' fill='none' stroke='#111827' stroke-width='1.5'/>
            """,
            "agcp_3p": """
                <line x1='8' y1='38' x2='30' y2='38' stroke='#111827' stroke-width='1.8'/>
                <line x1='8' y1='50' x2='30' y2='50' stroke='#111827' stroke-width='1.8'/>
                <line x1='8' y1='62' x2='30' y2='62' stroke='#111827' stroke-width='1.8'/>
                <rect x='30' y='28' width='40' height='44' fill='none' stroke='#111827' stroke-width='2.1'/>
                <line x1='70' y1='38' x2='92' y2='38' stroke='#111827' stroke-width='1.8'/>
                <line x1='70' y1='50' x2='92' y2='50' stroke='#111827' stroke-width='1.8'/>
                <line x1='70' y1='62' x2='92' y2='62' stroke='#111827' stroke-width='1.8'/>
                <text x='39' y='78' font-size='10' fill='#111827'>500mA</text>
            """,
            "public_grid": """
                <line x1='12' y1='78' x2='50' y2='18' stroke='#4f46e5' stroke-width='2.1'/>
                <line x1='88' y1='78' x2='50' y2='18' stroke='#4f46e5' stroke-width='2.1'/>
                <line x1='28' y1='52' x2='72' y2='52' stroke='#4f46e5' stroke-width='1.7'/>
                <line x1='22' y1='64' x2='78' y2='64' stroke='#4f46e5' stroke-width='1.7'/>
                <line x1='16' y1='78' x2='84' y2='78' stroke='#4f46e5' stroke-width='1.7'/>
                <path d='M6,34 C16,26 22,42 30,34 C38,26 44,42 52,34 C60,26 66,42 74,34 C82,26 90,42 96,34' fill='none' stroke='#4f46e5' stroke-width='1.5'/>
            """,
            "main_earth_terminal": """
                <line x1='50' y1='16' x2='50' y2='56' stroke='#6b4f2a' stroke-width='2.2'/>
                <line x1='32' y1='56' x2='68' y2='56' stroke='#6b4f2a' stroke-width='2.2'/>
                <line x1='36' y1='64' x2='64' y2='64' stroke='#6b4f2a' stroke-width='2'/>
                <line x1='40' y1='72' x2='60' y2='72' stroke='#6b4f2a' stroke-width='1.8'/>
                <circle cx='50' cy='16' r='3' fill='#6b4f2a'/>
            """,
            "equipotential_link": """
                <line x1='10' y1='50' x2='90' y2='50' stroke='#6b4f2a' stroke-width='2' stroke-dasharray='5 4'/>
                <circle cx='26' cy='50' r='5' fill='none' stroke='#6b4f2a' stroke-width='1.5'/>
                <circle cx='74' cy='50' r='5' fill='none' stroke='#6b4f2a' stroke-width='1.5'/>
                <line x1='26' y1='45' x2='26' y2='55' stroke='#6b4f2a' stroke-width='1.2'/>
                <line x1='74' y1='45' x2='74' y2='55' stroke='#6b4f2a' stroke-width='1.2'/>
            """,
            "battery": """
                <rect x='16' y='26' width='64' height='46' rx='4' fill='none' stroke='#245f39' stroke-width='2.2'/>
                <rect x='80' y='40' width='6' height='18' fill='#245f39'/>
                <line x1='26' y1='49' x2='70' y2='49' stroke='#245f39' stroke-width='1.8'/>
                <line x1='34' y1='38' x2='34' y2='44' stroke='#245f39' stroke-width='1.5'/>
                <line x1='30' y1='41' x2='38' y2='41' stroke='#245f39' stroke-width='1.5'/>
                <line x1='58' y1='41' x2='66' y2='41' stroke='#245f39' stroke-width='1.5'/>
            """,
            "bms": """
                <rect x='18' y='24' width='64' height='52' rx='4' fill='none' stroke='#245f39' stroke-width='2.1'/>
                <rect x='36' y='36' width='28' height='20' fill='none' stroke='#245f39' stroke-width='1.6'/>
                <line x1='24' y1='34' x2='18' y2='34' stroke='#245f39' stroke-width='1.3'/>
                <line x1='24' y1='44' x2='18' y2='44' stroke='#245f39' stroke-width='1.3'/>
                <line x1='24' y1='54' x2='18' y2='54' stroke='#245f39' stroke-width='1.3'/>
                <line x1='82' y1='34' x2='88' y2='34' stroke='#245f39' stroke-width='1.3'/>
                <line x1='82' y1='44' x2='88' y2='44' stroke='#245f39' stroke-width='1.3'/>
                <line x1='82' y1='54' x2='88' y2='54' stroke='#245f39' stroke-width='1.3'/>
            """,
            "backup_board": """
                <rect x='12' y='14' width='76' height='72' rx='3' fill='none' stroke='#111827' stroke-width='2.2'/>
                <line x1='24' y1='30' x2='76' y2='30' stroke='#111827' stroke-width='1.5'/>
                <line x1='24' y1='44' x2='76' y2='44' stroke='#111827' stroke-width='1.5'/>
                <line x1='24' y1='58' x2='76' y2='58' stroke='#111827' stroke-width='1.5'/>
                <text x='36' y='80' font-size='10' fill='#111827'>EPS</text>
            """,
            "transfer_switch": """
                <line x1='10' y1='50' x2='32' y2='50' stroke='#111827' stroke-width='2.2'/>
                <line x1='68' y1='50' x2='90' y2='50' stroke='#111827' stroke-width='2.2'/>
                <circle cx='50' cy='50' r='20' fill='none' stroke='#111827' stroke-width='2'/>
                <line x1='50' y1='50' x2='36' y2='38' stroke='#111827' stroke-width='1.8'/>
                <text x='34' y='32' font-size='10' fill='#111827'>I</text>
                <text x='48' y='32' font-size='10' fill='#111827'>0</text>
                <text x='60' y='32' font-size='10' fill='#111827'>II</text>
            """,
        }
        return symbols.get(symbol_key, symbols["inverter_hybrid"])

    def render_library_defs(self) -> str:
        chunks = ["<defs>"]
        for key in self.symbol_catalog():
            chunks.append(f"<symbol id='slv1-{key}' viewBox='0 0 100 100'>{self._symbol_body(key)}</symbol>")
        chunks.append("</defs>")
        return "".join(chunks)

    def _annotation_lines(self, lines: list[str], x: float, y: float, size: int = 10, gap: float = 12.0, fill: str = "#111827") -> str:
        out = []
        current = y
        for line in [str(item or "").strip() for item in lines if str(item or "").strip()]:
            out.append(f"<text x='{x:.2f}' y='{current:.2f}' font-size='{size}' fill='{fill}'>{self._escape(line)}</text>")
            current += gap
        return "".join(out)

    def render_named_symbol(
        self,
        *,
        symbol_key: str,
        x: float,
        y: float,
        width: float,
        height: float,
        title: str,
        subtitle: str = "",
        lines: list[str] | None = None,
        status: str = "A VERIFIER",
    ) -> str:
        lines = list(lines or [])
        status_upper = str(status or "").upper()
        is_unverified = status_upper not in {"VALIDATED", "APPLICABLE_AND_POPULATED"}
        marker = ""
        if is_unverified:
            marker = (
                f"<circle cx='{x + width - 7:.2f}' cy='{y + 7:.2f}' r='4.2' fill='#ffffff' stroke='#c95f00' stroke-width='1.4'/>"
                f"<line x1='{x + width - 9.5:.2f}' y1='{y + 7:.2f}' x2='{x + width - 4.5:.2f}' y2='{y + 7:.2f}' stroke='#c95f00' stroke-width='1.2'/>"
            )
        return (
            f"<g class='symbol-instance' data-symbol='{self._escape(symbol_key)}'>"
            f"<use href='#slv1-{self._escape(symbol_key)}' x='{x:.2f}' y='{y:.2f}' width='{width:.2f}' height='{height:.2f}' style='stroke-linecap:square;stroke-linejoin:miter'/>"
            f"{marker}"
            f"<text x='{x:.2f}' y='{y + height + 12:.2f}' font-size='10' font-weight='700' fill='#0f172a'>{self._escape(title)}</text>"
            f"<text x='{x:.2f}' y='{y + height + 24:.2f}' font-size='10' fill='#334155'>{self._escape(subtitle)}</text>"
            f"{self._annotation_lines(lines, x, y + height + 36)}"
            "</g>"
        )

    def _is_three_phase(self, title: str, subtitle: str, lines: list[str] | None = None) -> bool:
        tokens = " ".join([str(title or ""), str(subtitle or ""), " ".join(lines or [])]).lower()
        return any(marker in tokens for marker in ["tri", "triphase", "3p", "3 ph", "3ph", "400v"])

    def render_pv_module(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="pv_module", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_panel_field(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="pv_module", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_string(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="pv_string", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_fuse(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="fuse_dc", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_sectionneur_dc(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        key = "switch_dc" if "DC" in str(title or "").upper() else "transfer_switch"
        return self.render_named_symbol(symbol_key=key, x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_spd(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="spd_dc", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_dc_box(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="dc_box", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_mppt(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="mppt_input", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_inverter(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="inverter_hybrid", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_breaker_ac(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        key = "breaker_ac_3p" if self._is_three_phase(title, subtitle, lines) else "breaker_ac"
        return self.render_named_symbol(symbol_key=key, x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_differential(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        key = "differential_switch_4p" if self._is_three_phase(title, subtitle, lines) else "differential_switch"
        return self.render_named_symbol(symbol_key=key, x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_spd_ac(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="spd_ac", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_coffret_ac(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="ac_box", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_tableau(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="main_board", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_meter(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="linky_meter", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_agcp(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        key = "agcp_3p" if self._is_three_phase(title, subtitle, lines) else "agcp"
        return self.render_named_symbol(symbol_key=key, x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_grid(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="public_grid", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_earth(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="main_earth_terminal", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_equipotential_link(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="equipotential_link", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_battery(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="battery", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_bms(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="bms", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_backup_board(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="backup_board", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_transfer_switch(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        return self.render_named_symbol(symbol_key="transfer_switch", x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def render_ac_output(self, *, x: float, y: float, width: float, height: float, title: str, subtitle: str, lines: list[str], status: str = "A VERIFIER") -> str:
        key = "ac_output_3p" if self._is_three_phase(title, subtitle, lines) else "ac_output"
        return self.render_named_symbol(symbol_key=key, x=x, y=y, width=width, height=height, title=title, subtitle=subtitle, lines=lines, status=status)

    def _is_incomplete(self, node: EquipmentNodeV2) -> bool:
        technical = node.technical if isinstance(node.technical, dict) else {}
        category = str(node.category or "")
        if category in {"panel", "string", "inverter"} and not (node.model or node.reference):
            return True
        if category == "string" and technical.get("mppt") in {None, "", 0}:
            return True
        if category == "inverter" and technical.get("phaseType") in {None, ""}:
            return True
        return False

    def _detail_lines(self, node: EquipmentNodeV2) -> list[str]:
        technical = node.technical if isinstance(node.technical, dict) else {}
        category = str(node.category or "")
        lines: list[str] = []
        if category == "panel":
            lines.append(f"Modele: {node.model or node.reference or '-'}")
            lines.append(f"Puissance: {node.power or '-'} Wc")
        elif category == "string":
            lines.append(f"Repere: {node.reference or node.sku or '-'}")
            lines.append(f"MPPT: {technical.get('mppt') or '-'}")
            lines.append(f"Voc: {technical.get('voc') or '-'} V")
        elif category == "inverter":
            lines.append(f"Modele: {node.model or node.reference or '-'}")
            lines.append(f"Phase: {technical.get('phaseType') or '-'}")
            lines.append(f"MPPT: {technical.get('mpptCount') or '-'}")
            lines.append(f"Pnom: {node.power or '-'} W")
        elif category == "battery":
            lines.append(f"Modele: {node.model or node.reference or '-'}")
            lines.append(f"Capacite: {technical.get('capacityKwh') or '-'} kWh")
            lines.append(f"BMS: {technical.get('bms') or '-'}")
        elif category in {"dc_protection", "ac_protection"}:
            lines.append(f"Reference: {node.reference or node.model or '-'}")
            lines.append(f"Calibre: {technical.get('ratingA') or '-'} A")
        elif category == "meter":
            lines.append(f"Compteur: {node.model or node.reference or '-'}")
        elif category == "grid":
            lines.append("Reseau public")
        return lines[:4]

    def render_symbol(self, node: EquipmentNodeV2, x: float, y: float, width: float, height: float) -> str:
        symbol_key = self.SYMBOL_BY_CATEGORY.get(str(node.category or ""), "inverter_hybrid")
        details = self._detail_lines(node)
        status = "A_VERIFIER" if self._is_incomplete(node) else "VALIDATED"
        title = str(node.model or node.reference or node.category or "Equipement")
        subtitle = str(node.sku or node.reference or "")
        return self.render_named_symbol(
            symbol_key=symbol_key,
            x=x,
            y=y,
            width=width,
            height=height,
            title=title,
            subtitle=subtitle,
            lines=details,
            status=status,
        )
