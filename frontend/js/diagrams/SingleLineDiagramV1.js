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

function valueOrToDefine(value, suffix = "") {
  if (value == null || value === "") {
    return "À définir";
  }
  return `${value}${suffix}`;
}

export class SingleLineDiagramV1 {
  constructor(options = {}) {
    this.width = options.width || 1600;
    this.height = options.height || 900;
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
      "aria-label": "Schéma unifilaire photovoltaïque"
    });
  }

  async drawHeader(svg, diagramData) {
    const header = createSvgElement("rect", {
      x: this.margin,
      y: this.margin,
      width: this.width - this.margin * 2,
      height: 118,
      rx: 14,
      fill: "#173d32"
    });
    svg.appendChild(header);

    if (diagramData.logoUrl) {
      const logo = createSvgElement("image", {
        href: diagramData.logoUrl,
        x: this.margin + 12,
        y: this.margin + 12,
        width: 180,
        height: 70,
        preserveAspectRatio: "xMidYMid meet"
      });
      svg.appendChild(logo);
    }

    appendText(svg, this.margin + 210, this.margin + 36, "Schéma unifilaire photovoltaïque", {
      fill: "#ffffff",
      fontWeight: 700,
      fontSize: 28
    });

    appendText(svg, this.margin + 210, this.margin + 66, `Client: ${diagramData.client.fullName}`, {
      fill: "#d9efe2",
      fontSize: 14
    });
    appendText(svg, this.margin + 210, this.margin + 88, `Adresse: ${diagramData.client.fullAddress}`, {
      fill: "#d9efe2",
      fontSize: 14
    });

    appendText(svg, this.width - 430, this.margin + 36, `Dossier: ${diagramData.project.dossierReference || "À définir"}`, {
      fill: "#ffffff",
      fontSize: 14,
      fontWeight: 700
    });
    appendText(svg, this.width - 430, this.margin + 58, `Date: ${diagramData.project.date}`, {
      fill: "#d9efe2",
      fontSize: 13
    });
    appendText(svg, this.width - 430, this.margin + 80, `Installation: ${diagramData.project.installationType}`, {
      fill: "#d9efe2",
      fontSize: 13
    });
    appendText(svg, this.width - 430, this.margin + 100, `Phase: ${diagramData.project.phaseType} | Mode: ${diagramData.project.gridMode}`, {
      fill: "#d9efe2",
      fontSize: 13
    });
  }

  drawPvField(svg, pv) {
    return drawBox(svg, { id: "pv", x: 60, y: 210, width: 290, height: 220 }, "PANNEAUX PHOTOVOLTAÏQUES", [
      `Marque: ${valueOrToDefine(pv.manufacturer)}`,
      `Référence: ${valueOrToDefine(pv.model)}`,
      `Puissance unitaire: ${valueOrToDefine(pv.unitPowerWp, " Wc")}`,
      `Quantité: ${pv.panelCount}`,
      `Puissance totale: ${Number(pv.installedPowerKwp || 0).toFixed(2)} kWc`
    ]);
  }

  drawDcProtection(svg, dcProtection) {
    return drawBox(svg, { id: "dc", x: 380, y: 210, width: 270, height: 220 }, "COFFRET DC", [
      `Coffret: ${valueOrToDefine(dcProtection.cabinetReference)}`,
      `Fusibles: ${valueOrToDefine(dcProtection.fuseReference)}`,
      `Calibre fusible: ${valueOrToDefine(dcProtection.fuseRatingA, " A")}`,
      `Parafoudre: ${valueOrToDefine(dcProtection.surgeProtectorReference)}`,
      `Sectionneur: ${valueOrToDefine(dcProtection.isolatorReference)}`,
      "Calibres: Validation technique requise"
    ]);
  }

  drawInverter(svg, inverter) {
    return drawBox(svg, { id: "inverter", x: 700, y: 210, width: 290, height: 220 }, "ONDULEUR HYBRIDE", [
      `${valueOrToDefine(inverter.manufacturer)}`,
      `Référence: ${valueOrToDefine(inverter.model)}`,
      `Puissance: ${valueOrToDefine(inverter.nominalPowerW, " W")}`,
      `Type: ${valueOrToDefine(inverter.phaseType)}`,
      `MPPT: ${valueOrToDefine(inverter.mpptCount)}`
    ]);
  }

  drawBattery(svg, battery) {
    return drawBox(svg, { id: "battery", x: 700, y: 455, width: 290, height: 170 }, "SYSTÈME DE STOCKAGE", [
      `Marque: ${valueOrToDefine(battery.manufacturer)}`,
      `Référence: ${valueOrToDefine(battery.model)}`,
      `Capacité: ${valueOrToDefine(battery.capacityKwh, " kWh")}`,
      `Technologie: ${valueOrToDefine(battery.chemistry)}`,
      `BMS: ${valueOrToDefine(battery.bmsModel)}`
    ]);
  }

  drawAcProtection(svg, acProtection, phaseType) {
    const phaseLabels = /tri/i.test(phaseType) ? "L1 / L2 / L3 / N / PE" : "L / N / PE";
    return drawBox(svg, { id: "ac", x: 1040, y: 210, width: 260, height: 220 }, "COFFRET AC", [
      `Coffret: ${valueOrToDefine(acProtection.cabinetReference)}`,
      `Disjoncteur: ${valueOrToDefine(acProtection.breakerReference)}`,
      `Différentiel: ${valueOrToDefine(acProtection.differentialReference)}`,
      `Parafoudre: ${valueOrToDefine(acProtection.surgeProtectorReference)}`,
      `Phases: ${phaseLabels}`,
      "Calibres: Validation technique requise"
    ]);
  }

  drawMainPanel(svg) {
    return drawBox(svg, { id: "tableau", x: 1340, y: 210, width: 210, height: 220 }, "TABLEAU", [
      "Tableau électrique principal",
      "Charges de la maison",
      "Point de raccordement"
    ]);
  }

  drawGrid(svg) {
    return drawBox(svg, { id: "grid", x: 1340, y: 465, width: 210, height: 160 }, "RÉSEAU PUBLIC", [
      "Réseau public",
      "Conformité gestionnaire",
      "Validation requise"
    ]);
  }

  drawGrounding(svg, grounding) {
    const y = 700;
    const line = createSvgElement("line", {
      x1: 70,
      y1: y,
      x2: 1540,
      y2: y,
      stroke: "#3FAE49",
      "stroke-width": 4,
      "stroke-dasharray": "10 6"
    });
    svg.appendChild(line);

    appendText(svg, 70, 690, "MISE À LA TERRE", {
      fill: "#2e7d32",
      fontSize: 13,
      fontWeight: 700
    });

    appendText(svg, 70, 718, `Résistance: ${grounding?.earthResistanceOhm != null ? `${grounding.earthResistanceOhm} Ω` : "À mesurer"}`, {
      fill: "#2e7d32",
      fontSize: 12
    });

    appendText(svg, 350, 718, "Objectif selon étude et prescriptions applicables", {
      fill: "#2e7d32",
      fontSize: 12
    });
  }

  drawConnections(svg, diagramData) {
    drawConnection(svg, { x: 350, y: 320 }, { x: 380, y: 320 }, { stroke: "#D62828", label: "DC +" });
    drawConnection(svg, { x: 350, y: 350 }, { x: 380, y: 350 }, { stroke: "#111111", label: "DC -" });
    drawConnection(svg, { x: 650, y: 335 }, { x: 700, y: 335 }, { stroke: "#111111", width: 3 });

    if (diagramData.battery?.enabled) {
      drawConnection(svg, { x: 845, y: 430 }, { x: 845, y: 455 }, { stroke: "#8E44AD", dash: "7 5", label: "BMS/COM" });
    }

    const acStroke = /tri/i.test(diagramData.project?.phaseType) ? "#8B4513" : "#8B4513";
    drawConnection(svg, { x: 990, y: 335 }, { x: 1040, y: 335 }, { stroke: acStroke, label: /tri/i.test(diagramData.project?.phaseType) ? "L1 L2 L3 N" : "L N" });
    drawConnection(svg, { x: 1300, y: 335 }, { x: 1340, y: 335 }, { stroke: "#1f2937" });
    drawConnection(svg, { x: 1445, y: 430 }, { x: 1445, y: 465 }, { stroke: "#1f2937", label: "Point de raccordement" });
  }

  drawEquipmentReferences(svg, diagramData) {
    const rows = [
      ["Panneaux", diagramData.pv.manufacturer || "À définir", diagramData.pv.model || "À définir", `${diagramData.pv.unitPowerWp || "À définir"} Wc`, `${diagramData.pv.panelCount}`],
      ["Onduleur", diagramData.inverter.manufacturer || "À définir", diagramData.inverter.model || "À définir", `${diagramData.inverter.nominalPowerW || "À définir"} W`, `${diagramData.inverter.quantity || 1}`],
      ["Batterie", diagramData.battery.enabled ? (diagramData.battery.manufacturer || "À définir") : "-", diagramData.battery.enabled ? (diagramData.battery.model || "À définir") : "-", diagramData.battery.enabled ? `${diagramData.battery.capacityKwh || "À définir"} kWh` : "-", diagramData.battery.enabled ? `${diagramData.battery.quantity || 1}` : "-"] ,
      ["Coffret DC", "À définir", diagramData.dcProtection.cabinetReference || "À définir", "Validation technique requise", "1"],
      ["Coffret AC", "À définir", diagramData.acProtection.cabinetReference || "À définir", "Validation technique requise", "1"]
    ];

    const x = 60;
    const y = 745;
    const width = 1490;
    const headerHeight = 28;
    const rowHeight = 23;

    svg.appendChild(createSvgElement("rect", { x, y, width, height: headerHeight + rows.length * rowHeight + 12, fill: "#ffffff", stroke: "#cdd8d0", "stroke-width": 1.5, rx: 10 }));
    svg.appendChild(createSvgElement("rect", { x, y, width, height: headerHeight, fill: "#eef3ef", rx: 10 }));

    appendText(svg, x + 10, y + 19, "Désignation", { fontSize: 12, fontWeight: 700 });
    appendText(svg, x + 290, y + 19, "Marque", { fontSize: 12, fontWeight: 700 });
    appendText(svg, x + 530, y + 19, "Référence", { fontSize: 12, fontWeight: 700 });
    appendText(svg, x + 920, y + 19, "Caractéristique", { fontSize: 12, fontWeight: 700 });
    appendText(svg, x + 1370, y + 19, "Qté", { fontSize: 12, fontWeight: 700 });

    rows.forEach((row, index) => {
      const rowY = y + headerHeight + 16 + index * rowHeight;
      appendText(svg, x + 10, rowY, row[0], { fontSize: 11 });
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

    const box = drawBox(svg, { id: "warnings", x: 60, y: 640, width: 1490, height: 90 }, "INFORMATIONS À VALIDER", warnings);
    const rect = box.querySelector("rect");
    if (rect) {
      rect.setAttribute("fill", "#fff7f1");
      rect.setAttribute("stroke", "#d97706");
    }
  }

  drawTitleBlock(svg, diagramData) {
    drawBox(svg, { id: "cartouche", x: 1130, y: 455, width: 420, height: 170 }, "CARTOUCHE", [
      `Client: ${diagramData.client.fullName}`,
      `Adresse: ${diagramData.client.fullAddress}`,
      `Dossier: ${diagramData.project.dossierReference || "À définir"}`,
      `Installation: ${diagramData.pv.panelCount} panneaux - ${Number(diagramData.pv.installedPowerKwp || 0).toFixed(2)} kWc`,
      `Onduleur: ${diagramData.inverter.manufacturer || "À définir"} - ${diagramData.inverter.model || "À définir"}`,
      `Batterie: ${diagramData.battery.enabled ? "Oui" : "Non"}`,
      `Révision: A`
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
    this.drawGrounding(svg, diagramData.grounding);
    this.drawConnections(svg, diagramData);
    this.drawEquipmentReferences(svg, diagramData);
    this.drawWarnings(svg, diagramData);
    this.drawTitleBlock(svg, diagramData);

    return {
      svgElement: svg,
      svgMarkup: new XMLSerializer().serializeToString(svg)
    };
  }
}
