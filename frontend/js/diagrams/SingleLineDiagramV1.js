function createSvgElement(tagName, attrs = {}) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tagName);
  Object.entries(attrs).forEach(([key, value]) => {
    if (value == null) {
      return;
    }
    element.setAttribute(key, String(value));
  });
  return element;
}

function appendText(parent, x, y, text, attrs = {}) {
  const node = createSvgElement("text", {
    x,
    y,
    "font-family": "Arial, sans-serif",
    "font-size": attrs.fontSize || 14,
    "font-weight": attrs.fontWeight || 500,
    fill: attrs.fill || "#17231f",
    ...attrs
  });
  node.textContent = text;
  parent.appendChild(node);
  return node;
}

function appendBadge(svg, x, y, text, fill = "#eaf4ef", stroke = "#2a5c46", color = "#173d32") {
  const label = String(text || "");
  const width = Math.max(84, label.length * 7.2 + 22);
  const group = createSvgElement("g");
  group.appendChild(createSvgElement("rect", {
    x,
    y,
    width,
    height: 28,
    rx: 14,
    fill,
    stroke,
    "stroke-width": 1.5
  }));
  appendText(group, x + width / 2, y + 19, label, {
    fontSize: 12,
    fontWeight: 700,
    fill: color,
    "text-anchor": "middle"
  });
  svg.appendChild(group);
  return group;
}

function appendLegendItem(svg, x, y, label, color, lineDash = "") {
  const group = createSvgElement("g");
  group.appendChild(createSvgElement("line", {
    x1: x,
    y1: y + 9,
    x2: x + 32,
    y2: y + 9,
    stroke: color,
    "stroke-width": 4,
    "stroke-dasharray": lineDash || null,
    "stroke-linecap": "round"
  }));
  appendText(group, x + 42, y + 13, label, {
    fontSize: 12,
    fontWeight: 700,
    fill: "#264236"
  });
  svg.appendChild(group);
  return group;
}

function appendBlockSymbol(svg, x, y, label, color, fill = "#ffffff") {
  const group = createSvgElement("g");
  group.appendChild(createSvgElement("rect", {
    x,
    y,
    width: 92,
    height: 32,
    rx: 8,
    fill,
    stroke: color,
    "stroke-width": 2
  }));
  appendText(group, x + 46, y + 21, label, {
    fontSize: 11,
    fontWeight: 800,
    fill: color,
    "text-anchor": "middle"
  });
  svg.appendChild(group);
  return group;
}

function appendTechIcon(svg, x, y, kind, color = "#264236") {
  const group = createSvgElement("g", { transform: `translate(${x}, ${y})` });

  if (kind === "pv") {
    group.appendChild(createSvgElement("rect", { x: 0, y: 0, width: 42, height: 24, rx: 4, fill: "#eaf4ef", stroke: color, "stroke-width": 1.5 }));
    for (let i = 1; i < 4; i += 1) {
      group.appendChild(createSvgElement("line", { x1: i * 10.5, y1: 1, x2: i * 10.5, y2: 23, stroke: color, "stroke-width": 1 }));
    }
    group.appendChild(createSvgElement("line", { x1: 1, y1: 8, x2: 41, y2: 8, stroke: color, "stroke-width": 1 }));
    group.appendChild(createSvgElement("line", { x1: 1, y1: 16, x2: 41, y2: 16, stroke: color, "stroke-width": 1 }));
  } else if (kind === "fuse") {
    group.appendChild(createSvgElement("path", { d: "M4 12 H14 L18 6 L24 18 L30 6 L36 12", fill: "none", stroke: color, "stroke-width": 2.2, "stroke-linecap": "round", "stroke-linejoin": "round" }));
  } else if (kind === "switch") {
    group.appendChild(createSvgElement("line", { x1: 2, y1: 18, x2: 14, y2: 18, stroke: color, "stroke-width": 2.4, "stroke-linecap": "round" }));
    group.appendChild(createSvgElement("line", { x1: 14, y1: 18, x2: 28, y2: 8, stroke: color, "stroke-width": 2.4, "stroke-linecap": "round" }));
    group.appendChild(createSvgElement("line", { x1: 28, y1: 8, x2: 40, y2: 8, stroke: color, "stroke-width": 2.4, "stroke-linecap": "round" }));
    group.appendChild(createSvgElement("circle", { cx: 14, cy: 18, r: 2.7, fill: color }));
  } else if (kind === "spd") {
    group.appendChild(createSvgElement("path", { d: "M18 2 L8 14 H16 L12 26 L28 10 H20 Z", fill: color }));
  } else if (kind === "grid") {
    group.appendChild(createSvgElement("rect", { x: 3, y: 3, width: 34, height: 24, rx: 3, fill: "none", stroke: color, "stroke-width": 1.6 }));
    group.appendChild(createSvgElement("line", { x1: 3, y1: 11, x2: 37, y2: 11, stroke: color, "stroke-width": 1.2 }));
    group.appendChild(createSvgElement("line", { x1: 3, y1: 19, x2: 37, y2: 19, stroke: color, "stroke-width": 1.2 }));
    group.appendChild(createSvgElement("line", { x1: 14, y1: 3, x2: 14, y2: 27, stroke: color, "stroke-width": 1.2 }));
    group.appendChild(createSvgElement("line", { x1: 26, y1: 3, x2: 26, y2: 27, stroke: color, "stroke-width": 1.2 }));
  } else if (kind === "battery") {
    group.appendChild(createSvgElement("rect", { x: 4, y: 7, width: 32, height: 18, rx: 3, fill: "none", stroke: color, "stroke-width": 1.6 }));
    group.appendChild(createSvgElement("rect", { x: 36, y: 12, width: 4, height: 8, rx: 1, fill: color }));
    group.appendChild(createSvgElement("line", { x1: 14, y1: 11, x2: 14, y2: 21, stroke: color, "stroke-width": 1.8 }));
    group.appendChild(createSvgElement("line", { x1: 19, y1: 16, x2: 29, y2: 16, stroke: color, "stroke-width": 1.8 }));
  } else if (kind === "inverter") {
    group.appendChild(createSvgElement("circle", { cx: 20, cy: 14, r: 12, fill: "none", stroke: color, "stroke-width": 1.8 }));
    group.appendChild(createSvgElement("path", { d: "M11 15 C15 7, 18 7, 22 15 C26 23, 29 23, 33 15", fill: "none", stroke: color, "stroke-width": 1.8, "stroke-linecap": "round" }));
  }

  svg.appendChild(group);
  return group;
}

function drawBox(svg, box, title, lines = []) {
  const group = createSvgElement("g", { class: `sld-box ${box.id || ""}`.trim() });
  const rect = createSvgElement("rect", {
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    rx: 10,
    ry: 10,
    fill: "#ffffff",
    stroke: "#244c3b",
    "stroke-width": 2
  });
  group.appendChild(rect);

  appendText(group, box.x + 12, box.y + 24, title, {
    fontWeight: 700,
    fontSize: 15,
    fill: "#173d32"
  });

  lines.forEach((line, index) => {
    appendText(group, box.x + 12, box.y + 46 + index * 18, line, {
      fontSize: 12,
      fill: "#2f3f39"
    });
  });

  svg.appendChild(group);
  return group;
}

function drawConnection(svg, from, to, options = {}) {
  const line = createSvgElement("line", {
    x1: from.x,
    y1: from.y,
    x2: to.x,
    y2: to.y,
    stroke: options.stroke || "#1f2937",
    "stroke-width": options.width || 3,
    "stroke-dasharray": options.dash || null
  });
  svg.appendChild(line);

  if (options.label) {
    appendText(svg, (from.x + to.x) / 2 + 6, (from.y + to.y) / 2 - 6, options.label, {
      fontSize: 11,
      fontWeight: 700,
      fill: options.stroke || "#1f2937"
    });
  }

  return line;
}

function drawOrthogonalConnection(svg, points = [], options = {}) {
  if (!Array.isArray(points) || points.length < 2) {
    return null;
  }
  const d = points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
    .join(" ");
  const path = createSvgElement("path", {
    d,
    fill: "none",
    stroke: options.stroke || "#1f2937",
    "stroke-width": options.width || 3,
    "stroke-dasharray": options.dash || null,
    "stroke-linejoin": "round",
    "stroke-linecap": "round"
  });
  svg.appendChild(path);

  if (options.label) {
    const pivot = points[Math.max(0, Math.floor(points.length / 2) - 1)] || points[0];
    appendText(svg, pivot.x + 8, pivot.y - 8, options.label, {
      fontSize: 11,
      fontWeight: 700,
      fill: options.stroke || "#1f2937"
    });
  }

  return path;
}

function valueOrToDefine(value, suffix = "") {
  if (value == null || value === "") {
    return "À définir";
  }
  return `${value}${suffix}`;
}

export class SingleLineDiagramV1 {
  constructor(options = {}) {
    this.width = options.width || 1120;
    this.height = options.height || 1680;
    this.margin = options.margin || 40;
  }

  validateData(diagramData) {
    if (!diagramData || typeof diagramData !== "object") {
      throw new Error("Données de schéma unifilaire invalides.");
    }

    if (!diagramData.pv || Number(diagramData.pv.panelCount) <= 0) {
      throw new Error("Impossible de générer le schéma: aucun panneau actif.");
    }
  }

  createSvgRoot() {
    return createSvgElement("svg", {
      xmlns: "http://www.w3.org/2000/svg",
      width: this.width,
      height: this.height,
      viewBox: `0 0 ${this.width} ${this.height}`,
      role: "img",
      "aria-label": "Schéma électrique de principe de votre installation"
    });
  }

  async drawHeader(svg, diagramData) {
    svg.appendChild(createSvgElement("rect", {
      x: 0,
      y: 0,
      width: this.width,
      height: this.height,
      fill: "#f7faf8"
    }));

    for (let x = 0; x <= this.width; x += 40) {
      svg.appendChild(createSvgElement("line", {
        x1: x,
        y1: 0,
        x2: x,
        y2: this.height,
        stroke: x % 200 === 0 ? "#d8e3dd" : "#edf4f0",
        "stroke-width": x % 200 === 0 ? 1.1 : 0.7
      }));
    }

    for (let y = 0; y <= this.height; y += 40) {
      svg.appendChild(createSvgElement("line", {
        x1: 0,
        y1: y,
        x2: this.width,
        y2: y,
        stroke: y % 200 === 0 ? "#d8e3dd" : "#edf4f0",
        "stroke-width": y % 200 === 0 ? 1.1 : 0.7
      }));
    }

    const header = createSvgElement("rect", {
      x: this.margin,
      y: this.margin,
      width: this.width - this.margin * 2,
      height: 150,
      rx: 12,
      fill: "#173d32"
    });
    svg.appendChild(header);

    if (diagramData.logoUrl) {
      svg.appendChild(createSvgElement("image", {
        href: diagramData.logoUrl,
        x: this.margin + 10,
        y: this.margin + 10,
        width: 170,
        height: 72,
        preserveAspectRatio: "xMidYMid meet"
      }));
    }

    appendText(svg, this.margin + 190, this.margin + 34, "SCHÉMA ÉLECTRIQUE DE PRINCIPE DE VOTRE INSTALLATION", {
      fill: "#ffffff",
      fontWeight: 800,
      fontSize: 24
    });
    appendText(svg, this.margin + 190, this.margin + 62, `Client : ${diagramData.client.fullName}`, {
      fill: "#d9efe2",
      fontSize: 14
    });
    appendText(svg, this.margin + 190, this.margin + 86, `Adresse : ${diagramData.client.fullAddress}`, {
      fill: "#d9efe2",
      fontSize: 13
    });

    appendText(svg, this.width - 360, this.margin + 34, `Dossier : ${diagramData.project.dossierReference || "À définir"}`, {
      fill: "#ffffff",
      fontSize: 13,
      fontWeight: 700
    });
    appendText(svg, this.width - 360, this.margin + 58, `Date : ${diagramData.project.date}`, {
      fill: "#d9efe2",
      fontSize: 12
    });
    appendText(svg, this.width - 360, this.margin + 82, `Installation : ${diagramData.project.installationType}`, {
      fill: "#d9efe2",
      fontSize: 12
    });
    appendText(svg, this.width - 360, this.margin + 106, `Phase : ${diagramData.project.phaseType} | Mode : ${diagramData.project.gridMode}`, {
      fill: "#d9efe2",
      fontSize: 12
    });

    appendBadge(svg, this.margin + 10, 205, `${diagramData.pv.panelCount} modules`, "#e9f8f1", "#2f8f67", "#1d5d44");
    appendBadge(svg, this.margin + 140, 205, `${Number(diagramData.pv.installedPowerKwp || 0).toFixed(2)} kWc`, "#f0f4ff", "#4462b0", "#27406c");
    appendBadge(svg, this.margin + 306, 205, diagramData.inverter.phaseType || "Monophasé", "#fff4e8", "#d67d2b", "#8a4b16");
    appendBadge(svg, this.margin + 450, 205, diagramData.battery.enabled ? "Batterie intégrée" : "Sans batterie", "#f7eefc", "#8a59b2", "#5f3d85");
  }

  drawPvField(svg, pv) {
    const box = drawBox(svg, { id: "pv", x: 70, y: 280, width: 300, height: 210 }, "CHAMP PV", [
      `Modules : ${valueOrToDefine(pv.manufacturer)}`,
      `Réf. : ${valueOrToDefine(pv.model)}`,
      `Unité : ${valueOrToDefine(pv.unitPowerWp, " Wc")}`,
      `Quantité : ${pv.panelCount}`,
      `Total DC : ${Number(pv.installedPowerKwp || 0).toFixed(2)} kWc`
    ]);
    appendTechIcon(svg, 84, 300, "pv", "#2f8f67");
    return box;
  }

  drawDcProtection(svg, dcProtection) {
    const box = drawBox(svg, { id: "dc", x: 70, y: 560, width: 300, height: 220 }, "COFFRET DC", [
      `Coffret : ${valueOrToDefine(dcProtection.cabinetReference)}`,
      `Fusibles string : ${valueOrToDefine(dcProtection.fuseReference)}`,
      `Parafoudre DC : ${valueOrToDefine(dcProtection.surgeProtectorReference)}`,
      `Sectionneur DC : ${valueOrToDefine(dcProtection.isolatorReference)}`,
      `Calibre : ${valueOrToDefine(dcProtection.fuseRatingA, " A")}`,
      "Vérif. tension / courant requise"
    ]);
    appendTechIcon(svg, 84, 580, "fuse", "#b45a00");
    return box;
  }

  drawInverter(svg, inverter) {
    const box = drawBox(svg, { id: "inverter", x: 410, y: 840, width: 300, height: 210 }, "ONDULEUR", [
      `Marque : ${valueOrToDefine(inverter.manufacturer)}`,
      `Réf. : ${valueOrToDefine(inverter.model)}`,
      `Puissance AC : ${valueOrToDefine(inverter.nominalPowerW, " W")}`,
      `Phase : ${valueOrToDefine(inverter.phaseType)}`,
      `MPPT : ${valueOrToDefine(inverter.mpptCount)}`
    ]);
    appendTechIcon(svg, 424, 860, "inverter", "#4462b0");
    return box;
  }

  drawBattery(svg, battery) {
    const box = drawBox(svg, { id: "battery", x: 410, y: 1085, width: 300, height: 170 }, "BATTERIE", [
      `Marque : ${valueOrToDefine(battery.manufacturer)}`,
      `Réf. : ${valueOrToDefine(battery.model)}`,
      `Capacité : ${valueOrToDefine(battery.capacityKwh, " kWh")}`,
      `Technologie : ${valueOrToDefine(battery.chemistry)}`,
      `BMS : ${valueOrToDefine(battery.bmsModel)}`
    ]);
    appendTechIcon(svg, 424, 1104, "battery", "#7a3fb8");
    return box;
  }

  drawAcProtection(svg, acProtection, phaseType) {
    const phaseLabels = /tri/i.test(phaseType) ? "L1 / L2 / L3 / N / PE" : "L / N / PE";
    const box = drawBox(svg, { id: "ac", x: 750, y: 840, width: 300, height: 210 }, "COFFRET AC", [
      `Coffret : ${valueOrToDefine(acProtection.cabinetReference)}`,
      `Disjoncteur : ${valueOrToDefine(acProtection.breakerReference)}`,
      `Différentiel : ${valueOrToDefine(acProtection.differentialReference)}`,
      `Parafoudre AC : ${valueOrToDefine(acProtection.surgeProtectorReference)}`,
      `Phases : ${phaseLabels}`,
      "Vérif. sélectivité requise"
    ]);
    appendTechIcon(svg, 764, 860, "spd", "#9a5d11");
    return box;
  }

  drawMainPanel(svg) {
    const box = drawBox(svg, { id: "tableau", x: 750, y: 1085, width: 300, height: 210 }, "TGBT / TABLEAU PRINCIPAL", [
      "Tableau électrique principal",
      "Charges bâtiment",
      "Point de couplage AC",
      "Protections aval"
    ]);
    appendTechIcon(svg, 764, 1104, "switch", "#1f2937");
    return box;
  }

  drawGrid(svg) {
    const box = drawBox(svg, { id: "grid", x: 750, y: 1325, width: 300, height: 170 }, "COMPTEUR / AGCP / RÉSEAU", [
      "Gestionnaire de réseau",
      "Compteur / injection",
      "Conformité réglementaire"
    ]);
    appendTechIcon(svg, 764, 1344, "grid", "#1f2937");
    return box;
  }

  drawGrounding(svg, grounding) {
    const busX = this.width - 84;
    const yStart = 280;
    const yEnd = 1510;

    svg.appendChild(createSvgElement("line", {
      x1: busX,
      y1: yStart,
      x2: busX,
      y2: yEnd,
      stroke: "#3FAE49",
      "stroke-width": 4,
      "stroke-dasharray": "10 6"
    }));

    svg.appendChild(createSvgElement("line", {
      x1: 90,
      y1: yEnd,
      x2: this.width - 120,
      y2: yEnd,
      stroke: "#3FAE49",
      "stroke-width": 3,
      "stroke-dasharray": "10 6"
    }));

    appendText(svg, busX - 40, 268, "PE", {
      fill: "#2e7d32",
      fontSize: 12,
      fontWeight: 800
    });
    appendText(svg, 90, yEnd - 12, "MISE À LA TERRE / LIAISON ÉQUIPOTENTIELLE", {
      fill: "#2e7d32",
      fontSize: 13,
      fontWeight: 700
    });
    appendText(svg, 90, yEnd + 20, `Résistance de terre : ${grounding?.earthResistanceOhm != null ? `${grounding.earthResistanceOhm} Ω` : "À mesurer"}`, {
      fill: "#2e7d32",
      fontSize: 12
    });
  }

  drawConnections(svg, diagramData) {
    const isTri = /tri/i.test(diagramData.project?.phaseType);
    const acLabel = isTri ? "L1/L2/L3/N" : "L/N";
    const acStroke = "#9a5d11";
    const peX = this.width - 84;

    // PV -> DC (vertical flow)
    drawOrthogonalConnection(svg, [
      { x: 220, y: 490 },
      { x: 220, y: 560 }
    ], { stroke: "#d12b2b", width: 4, label: "DC" });

    appendBlockSymbol(svg, 258, 518, "FUS", "#b45a00", "#fff5eb");
    appendBlockSymbol(svg, 258, 556, "SPD", "#b45a00", "#fff5eb");
    appendBlockSymbol(svg, 258, 594, "ISO", "#284f3d", "#eef8f2");

    // DC -> Inverter MPPT
    drawOrthogonalConnection(svg, [
      { x: 370, y: 680 },
      { x: 390, y: 680 },
      { x: 390, y: 920 },
      { x: 410, y: 920 }
    ], { stroke: "#2f3d46", width: 4, label: "Vers MPPT" });

    // Inverter -> AC
    drawOrthogonalConnection(svg, [
      { x: 710, y: 920 },
      { x: 750, y: 920 }
    ], { stroke: acStroke, width: 4, label: acLabel });

    appendBlockSymbol(svg, 760, 796, "DDR", "#8b5d12", "#fff8ec");
    appendBlockSymbol(svg, 860, 796, "SPD AC", "#4462b0", "#f4f7ff");
    appendBlockSymbol(svg, 960, 796, "DJ", "#1f2937", "#f4f5f7");

    // AC -> TGBT -> Grid
    drawOrthogonalConnection(svg, [
      { x: 900, y: 1050 },
      { x: 900, y: 1085 }
    ], { stroke: "#1f2937", width: 4, label: "TGBT" });

    drawOrthogonalConnection(svg, [
      { x: 900, y: 1295 },
      { x: 900, y: 1325 }
    ], { stroke: "#1f2937", width: 4, label: "AGCP" });

    // Optional battery link
    if (diagramData.battery?.enabled) {
      appendBlockSymbol(svg, 520, 1040, "BMS", "#7a3fb8", "#fbf5ff");
      drawOrthogonalConnection(svg, [
        { x: 560, y: 1065 },
        { x: 560, y: 1040 },
        { x: 560, y: 1040 },
        { x: 560, y: 1050 }
      ], { stroke: "#7a3fb8", dash: "7 5", width: 3, label: "COM" });
      drawOrthogonalConnection(svg, [
        { x: 560, y: 1085 },
        { x: 560, y: 1030 },
        { x: 640, y: 1030 },
        { x: 640, y: 1050 }
      ], { stroke: "#7a3fb8", dash: "8 6", width: 3, label: "BAT" });
    }

    // PE links to vertical ground bus
    [
      { x: 370, y: 740 },
      { x: 1050, y: 980 },
      { x: 1050, y: 1230 },
      { x: 1050, y: 1450 }
    ].forEach((point) => {
      drawOrthogonalConnection(svg, [
        point,
        { x: peX, y: point.y }
      ], { stroke: "#3FAE49", dash: "8 6", width: 3 });
    });
  }

  drawEquipmentReferences(svg, diagramData) {
    const rows = [
      ["Champ PV", diagramData.pv.manufacturer || "À définir", diagramData.pv.model || "À définir", `${diagramData.pv.unitPowerWp || "À définir"} Wc`, `${diagramData.pv.panelCount}`],
      ["Onduleur", diagramData.inverter.manufacturer || "À définir", diagramData.inverter.model || "À définir", `${diagramData.inverter.nominalPowerW || "À définir"} W`, `${diagramData.inverter.quantity || 1}`],
      ["Batterie", diagramData.battery.enabled ? (diagramData.battery.manufacturer || "À définir") : "-", diagramData.battery.enabled ? (diagramData.battery.model || "À définir") : "-", diagramData.battery.enabled ? `${diagramData.battery.capacityKwh || "À définir"} kWh` : "-", diagramData.battery.enabled ? `${diagramData.battery.quantity || 1}` : "-"] ,
      ["Coffret DC", "Protection", diagramData.dcProtection.cabinetReference || "À définir", `Fusibles ${valueOrToDefine(diagramData.dcProtection.fuseRatingA, " A")}`, "1"],
      ["Coffret AC", "Protection", diagramData.acProtection.cabinetReference || "À définir", "Différentiel / parafoudre", "1"]
    ];

    const x = 60;
    const y = 745;
    const width = 1490;
    const headerHeight = 30;
    const rowHeight = 23;

    svg.appendChild(createSvgElement("rect", { x, y, width, height: headerHeight + rows.length * rowHeight + 12, fill: "#ffffff", stroke: "#cdd8d0", "stroke-width": 1.5, rx: 10 }));
    svg.appendChild(createSvgElement("rect", { x, y, width, height: headerHeight, fill: "#eef3ef", rx: 10 }));

    appendText(svg, x + 10, y + 20, "Désignation", { fontSize: 12, fontWeight: 700 });
    appendText(svg, x + 290, y + 20, "Marque", { fontSize: 12, fontWeight: 700 });
    appendText(svg, x + 530, y + 20, "Référence", { fontSize: 12, fontWeight: 700 });
    appendText(svg, x + 920, y + 20, "Caractéristique", { fontSize: 12, fontWeight: 700 });
    appendText(svg, x + 1370, y + 20, "Qté", { fontSize: 12, fontWeight: 700 });

    rows.forEach((row, index) => {
      const rowY = y + headerHeight + 16 + index * rowHeight;
      appendText(svg, x + 10, rowY, row[0], { fontSize: 11, fontWeight: 700 });
      appendText(svg, x + 290, rowY, row[1], { fontSize: 11 });
      appendText(svg, x + 530, rowY, row[2], { fontSize: 11 });
      appendText(svg, x + 920, rowY, row[3], { fontSize: 11 });
      appendText(svg, x + 1370, rowY, row[4], { fontSize: 11, fontWeight: 700 });
    });
  }

  drawWarnings(svg, diagramData) {
    const warnings = [];
    if (!Array.isArray(diagramData.pv?.strings) || diagramData.pv.strings.length === 0 || diagramData.pv.strings.some((item) => item.validationStatus !== "validated")) {
      warnings.push("Répartition des strings à valider selon Voc, température minimale et plage MPPT de l'onduleur.");
    }

    warnings.push("Schéma généré automatiquement à partir des données du projet. Les caractéristiques électriques, protections, sections et raccordements doivent être validés par le responsable technique avant exécution.");

    const box = drawBox(svg, { id: "warnings", x: 70, y: 1518, width: 980, height: 95 }, "INFORMATIONS À VALIDER", warnings);
    const rect = box.querySelector("rect");
    if (rect) {
      rect.setAttribute("fill", "#fff7f1");
      rect.setAttribute("stroke", "#d97706");
    }
  }

  drawLegend(svg) {
    const x = 70;
    const y = 235;
    const legend = createSvgElement("rect", {
      x,
      y,
      width: this.width - 140,
      height: 54,
      rx: 12,
      fill: "#ffffff",
      stroke: "#cdd8d0",
      "stroke-width": 1.5
    });
    svg.appendChild(legend);
    appendText(svg, x + 16, y + 20, "LÉGENDE TECHNIQUE", { fontSize: 12, fontWeight: 800, fill: "#173d32" });
    appendLegendItem(svg, x + 170, y + 8, "DC", "#d12b2b");
    appendLegendItem(svg, x + 250, y + 8, "AC", "#9a5d11");
    appendLegendItem(svg, x + 330, y + 8, "Com", "#7a3fb8", "7 5");
    appendLegendItem(svg, x + 430, y + 8, "Protections", "#284f3d");
    appendLegendItem(svg, x + 560, y + 8, "Réseau", "#1f2937");
    appendText(svg, x + 690, y + 20, "Lecture verticale : CHAMP PV -> DC -> ONDULEUR -> AC -> TGBT -> COMPTEUR/AGCP -> RESEAU.", {
      fontSize: 11,
      fill: "#4b6358"
    });
  }

  drawTitleBlock(svg, diagramData) {
    drawBox(svg, { id: "cartouche", x: 70, y: 1325, width: 640, height: 170 }, "CARTOUCHE TECHNIQUE", [
      `Client : ${diagramData.client.fullName}`,
      `Adresse : ${diagramData.client.fullAddress}`,
      `Dossier : ${diagramData.project.dossierReference || "À définir"}`,
      `Installation : ${diagramData.pv.panelCount} panneaux - ${Number(diagramData.pv.installedPowerKwp || 0).toFixed(2)} kWc`,
      `Onduleur : ${diagramData.inverter.manufacturer || "À définir"} - ${diagramData.inverter.model || "À définir"}`,
      `Batterie : ${diagramData.battery.enabled ? "Oui" : "Non"}`,
      `Révision : B`
    ]);
  }

  async generate(diagramData) {
    this.validateData(diagramData);

    const svg = this.createSvgRoot();
    await this.drawHeader(svg, diagramData);

    this.drawPvField(svg, diagramData.pv);
    this.drawDcProtection(svg, diagramData.dcProtection);
    this.drawInverter(svg, diagramData.inverter);

    if (diagramData.battery.enabled) {
      this.drawBattery(svg, diagramData.battery);
    }

    this.drawAcProtection(svg, diagramData.acProtection, diagramData.project.phaseType);
    this.drawMainPanel(svg, diagramData);
    this.drawGrid(svg, diagramData);
    this.drawLegend(svg);
    this.drawGrounding(svg, diagramData.grounding);
    this.drawConnections(svg, diagramData);
    this.drawWarnings(svg, diagramData);
    this.drawTitleBlock(svg, diagramData);

    return {
      svgElement: svg,
      svgMarkup: new XMLSerializer().serializeToString(svg)
    };
  }
}
