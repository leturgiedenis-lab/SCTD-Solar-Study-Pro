import { buildElectricalSchemaConfigV1 } from "./ElectricalSchemaConfigV1.js?v=20260817-phase-fix";
import { buildElectricalSchemaSceneV1 } from "./ElectricalSchemaSceneV1.js?v=20260817-phase-fix";
import { renderElectricalSchemaSvgV1 } from "./ElectricalSchemaSvgRendererV1.js?v=20260817-phase-fix";

function clearElement(node) {
  while (node?.firstChild) {
    node.removeChild(node.firstChild);
  }
}

function safeText(value, fallback = "-") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function normalizeSvgForAudit(value = "") {
  return String(value || "")
    .replace(/^\s*<\?xml[^>]*>\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function auditSvgMarkupV1(markup = "") {
  const value = String(markup || "");
  const inverterGroup = value.match(/<g class="es-device es-device-inverter"[\s\S]*?<\/g>/i)?.[0] || "";
  const stringGroups = value.match(/<g class="es-roof-group"[\s\S]*?<\/g>/gi) || [];
  return {
    length: value.length,
    containsExternalMpptLabels: /S\d+\s*(?:→|->)\s*MPPT\s*\d+/i.test(value),
    containsUnknown5G: /5G\??\s*mm/i.test(value),
    containsBatteryPe: /(?:battery|batterie)[^<]{0,120}(?:earth|pe|terre)|(?:earth|pe|terre)[^<]{0,120}(?:battery|batterie)/i.test(value),
    containsPanelReference: /Jinko|Solar|Tiger|Wc|Wp/i.test(value),
    containsInternal2x4: stringGroups.some((group) => /2\s*[x×]\s*4\s*mm2/i.test(group)),
    containsMpptOnInverter: /MPPT\s*1/i.test(inverterGroup) && /MPPT\s*2/i.test(inverterGroup)
  };
}

function auditSvgPairV1(stateSvg = "", domSvg = "") {
  const normalizedState = normalizeSvgForAudit(stateSvg);
  const normalizedDom = normalizeSvgForAudit(domSvg);
  return {
    stateLength: String(stateSvg || "").length,
    domLength: String(domSvg || "").length,
    stateHash: simpleSvgHashV1(normalizedState),
    domHash: simpleSvgHashV1(normalizedDom),
    stateEqualsDom: normalizedState === normalizedDom
  };
}

function simpleSvgHashV1(value = "") {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function sourceBadge(source) {
  return `<span class="es-source">[${safeText(source, "SOURCE")}]</span>`;
}

function downloadTextFile(content, filename, mimeType) {
  const blob = new Blob([String(content || "")], { type: mimeType || "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function createElectricalSchemaWorkspaceV1(options = {}) {
  const root = options.pageRoot;
  if (!root) {
    throw new Error("ElectricalSchemaWorkspaceV1: pageRoot manquant");
  }

  const getRuntimeData = typeof options.getRuntimeData === "function"
    ? options.getRuntimeData
    : async () => ({ layoutRoofs: [], quote: {}, catalogItems: [] });

  const fetchTestPdfArtifact = typeof options.fetchTestPdfArtifact === "function"
    ? options.fetchTestPdfArtifact
    : async () => null;

  const setStatus = typeof options.setStatus === "function"
    ? options.setStatus
    : () => {};

  const onSvgGenerated = typeof options.onSvgGenerated === "function"
    ? options.onSvgGenerated
    : () => {};

  const state = {
    loading: false,
    message: "",
    zoom: 1,
    pageWidth: 210,
    pageHeight: 297,
    panX: 0,
    panY: 0,
    dragging: false,
    dragStartX: 0,
    dragStartY: 0,
    showRouting: false,
    showSources: false,
    compareMode: false,
    compareZoom: 1,
    masterPdfUrl: "",
    masterPdfLoaded: false,
    masterPdfStatus: "non vérifié",
    layoutSourceDiagnostics: null,
    config: null,
    scene: null,
    svg: ""
  };
  let globalDragBindingsInstalled = false;

  const MASTER_CANDIDATE_URLS_V10 = [
    "/assets/SCTD_schema_unifilaire_V10_sans_lignes_sur_textes.pdf",
    "/SCTD_schema_unifilaire_V10_sans_lignes_sur_textes.pdf",
    "/docs/SCTD_schema_unifilaire_V10_sans_lignes_sur_textes.pdf"
  ];

  async function resolveMasterPdfUrlV10() {
    const candidates = [
      state.masterPdfUrl,
      ...MASTER_CANDIDATE_URLS_V10
    ].map((value) => String(value || "").trim()).filter(Boolean);

    for (const candidate of candidates) {
      try {
        const response = await fetch(candidate, { method: "GET", cache: "no-store" });
        if (!response.ok) {
          continue;
        }
        state.masterPdfUrl = candidate;
        state.masterPdfLoaded = true;
        state.masterPdfStatus = "chargé";
        return candidate;
      } catch (_error) {
        continue;
      }
    }

    state.masterPdfLoaded = false;
    state.masterPdfStatus = "introuvable";
    return "";
  }

  function updateViewportTransform() {
    if (state.compareMode) {
      root.querySelectorAll(".es-compare-stage").forEach((stage) => {
        stage.style.transform = `scale(${state.compareZoom})`;
        stage.style.transformOrigin = "0 0";
      });
      return;
    }

    const viewport = root.querySelector("#es-viewport-v1");
    if (!viewport) {
      return;
    }
    viewport.style.width = `${state.pageWidth * state.zoom}px`;
    viewport.style.height = `${state.pageHeight * state.zoom}px`;
    viewport.style.transform = `translate(${state.panX}px, ${state.panY}px)`;
  }

  function fitSchemaToContainer() {
    if (state.compareMode) {
      state.compareZoom = 0.82;
      return;
    }
    const canvas = root.querySelector("#es-canvas-v1");
    const width = Number(canvas?.clientWidth || 0);
    const height = Number(canvas?.clientHeight || 0);
    const pageWidth = Number(state.scene?.meta?.width || 210);
    const pageHeight = Number(state.scene?.meta?.height || 297);
    if (!width || !height || !pageWidth || !pageHeight) {
      state.pageWidth = pageWidth;
      state.pageHeight = pageHeight;
      state.zoom = 1;
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const availableHeight = rect.height;
    const availableWidth = Math.max(0, rect.width - 40);
    const ratioA4 = pageWidth / pageHeight;
    let targetHeight = Math.max(0, availableHeight * 0.92);
    let targetWidth = targetHeight * ratioA4;
    if (targetWidth > availableWidth * 0.92) {
      targetWidth = availableWidth * 0.92;
      targetHeight = targetWidth / ratioA4;
    }
    state.pageWidth = targetWidth;
    state.pageHeight = targetHeight;
    state.zoom = 1;
    state.panX = 0;
    state.panY = 0;
    updateViewportTransform();

    const previewRect = canvas.getBoundingClientRect();
    const wrapperRect = root.querySelector("#es-viewport-v1")?.getBoundingClientRect();
    const fitAvailableHeight = previewRect.height;
    const fitDiagnostics = {
      containerWidth: Math.round(previewRect.width),
      containerHeight: Math.round(previewRect.height),
      viewportWidth: Math.round(window.innerWidth),
      viewportHeight: Math.round(window.innerHeight),
      a4Width: Math.round(wrapperRect?.width || 0),
      a4Height: Math.round(wrapperRect?.height || 0),
      occupancyHeightPercent: fitAvailableHeight > 0
        ? Number(((Number(wrapperRect?.height || 0) / fitAvailableHeight) * 100).toFixed(1))
        : 0,
      occupancyWidthPercent: previewRect.width > 0
        ? Number(((Number(wrapperRect?.width || 0) / previewRect.width) * 100).toFixed(1))
        : 0
    };
    console.info("[SCHEMA_V1][CHROME_FIT]", fitDiagnostics);
  }

  function renderHeader(shell) {
    const header = document.createElement("header");
    header.className = "es-header";
    header.innerHTML = `
      <h2>⚡ SCHÉMA UNIFILAIRE</h2>
      <p>Prévisualisation automatique depuis calepinage V41 + devis + catalogue, sans impact PDF final étude.</p>
      <div class="es-actions">
        <button id="es-refresh-v1" type="button" class="primary-action">↻ Actualiser depuis l'étude</button>
        <button id="es-export-svg-v1" type="button" class="secondary-action">Exporter SVG</button>
        <button id="es-export-pdf-v1" type="button" class="secondary-action">📄 Exporter le schéma PDF (test)</button>
        <button id="es-validate-v1" type="button" class="secondary-action" disabled>✓ Valider le schéma (bientôt)</button>
      </div>
      <div class="es-step-nav">
        <button id="es-prev-step-v1" type="button" class="secondary-action" data-page-target="quote-page">← Devis</button>
        <button id="es-next-step-v1" type="button" class="primary-action" data-page-target="financial-data-page">Données financières →</button>
      </div>
      <div class="es-toggles">
        <label><input id="es-toggle-routing-v1" type="checkbox" ${state.showRouting ? "checked" : ""}> Afficher zones de routage</label>
        <label><input id="es-toggle-sources-v1" type="checkbox" ${state.showSources ? "checked" : ""}> Voir sources données</label>
        <label><input id="es-toggle-compare-v1" type="checkbox" ${state.compareMode ? "checked" : ""}> COMPARAISON MASTER / AUTOMATIQUE</label>
      </div>
      <div class="es-master-controls">
        <label for="es-master-url-v1">Master PDF V10</label>
        <input id="es-master-url-v1" type="text" value="${safeText(state.masterPdfUrl, "/assets/SCTD_schema_unifilaire_V10_sans_lignes_sur_textes.pdf")}">
        <button id="es-master-check-v1" type="button" class="secondary-action">Vérifier master</button>
        <span id="es-master-status-v1" class="es-master-status">MASTER: ${safeText(state.masterPdfStatus, "non vérifié").toUpperCase()}</span>
      </div>
    `;
    shell.appendChild(header);
  }

  function renderDetectedData(shell) {
    const cfg = state.config || {};
    const roofs = Array.isArray(cfg?.roofGroups) ? cfg.roofGroups : [];
    const strings = Array.isArray(cfg?.strings) ? cfg.strings : [];

    const panelLine = `${safeText(cfg?.totals?.panelCountLayout, 0)} x ${safeText(cfg?.panel?.brand, "-")} ${safeText(cfg?.panel?.powerWp, "-")} Wc`;
    const repartition = roofs.map((roof) => `${safeText(roof.label)}: ${safeText(roof.panelCount, 0)}`).join(" | ") || "-";
    const mpptLine = strings.length > 0
      ? strings.map((line) => `MPPT ${safeText(line.mpptIndex, "?")}: ${safeText(line.panelCount, 0)}`).join(" | ")
      : "NON DÉFINIS";

    const card = document.createElement("section");
    card.className = "es-detected";
    card.innerHTML = `
      <div class="es-grid">
        <div><strong>PROJET</strong><span>${safeText(cfg?.projectReference || cfg?.projectId || "-")}</span></div>
        <div><strong>PANNEAUX</strong><span>${panelLine} ${sourceBadge(cfg?.sourceMap?.panel || "DEVIS")}</span></div>
        <div><strong>PUISSANCE</strong><span>${(Number(cfg?.totals?.panelCountLayout || 0) * Number(cfg?.panel?.powerWp || 0) / 1000).toFixed(2).replace(".", ",")} kWc</span></div>
        <div><strong>TOITURES</strong><span>${safeText(cfg?.totals?.roofCount, 0)} ${sourceBadge("CALEPINAGE")}</span></div>
        <div><strong>RÉPARTITION</strong><span>${repartition} ${sourceBadge("CALEPINAGE")}</span></div>
        <div><strong>STRINGS</strong><span>${strings.length > 0 ? strings.length : "NON DÉFINIS"} ${sourceBadge(cfg?.sourceMap?.strings || "")}</span></div>
        <div><strong>MPPT</strong><span>${mpptLine} ${sourceBadge(cfg?.sourceMap?.strings || "")}</span></div>
        <div><strong>ONDULEUR</strong><span>${safeText(cfg?.inverter?.model)} ${sourceBadge(cfg?.sourceMap?.inverter || "DEVIS")}</span></div>
        <div><strong>RÉSEAU</strong><span>${cfg?.inverter?.phase === "triphase" ? "TRIPHASÉ" : "MONOPHASÉ"} ${sourceBadge(cfg?.phaseSource || "DEVIS")}</span></div>
        <div><strong>COFFRET DC</strong><span>${safeText(cfg?.dcCabinet?.label)} ${sourceBadge(cfg?.sourceMap?.dcCabinet || "DEVIS")}</span></div>
        <div><strong>COFFRET AC</strong><span>${safeText(cfg?.acCabinet?.label)} ${sourceBadge(cfg?.sourceMap?.acCabinet || "DEVIS")}</span></div>
        <div><strong>COFFRET BATTERIE</strong><span>${cfg?.batteryCabinet?.enabled ? "OUI" : "NON"} ${sourceBadge(cfg?.sourceMap?.batteryCabinet || "DEVIS")}</span></div>
      </div>
    `;
    shell.appendChild(card);

    const roofZone = document.createElement("section");
    roofZone.className = "es-roofs";
    roofZone.innerHTML = `
      <h3>CALEPINAGE DÉTECTÉ</h3>
      ${(Array.isArray(cfg?.roofGroups) ? cfg.roofGroups : []).map((roof) => {
        const blocks = "■".repeat(Math.min(24, Number(roof?.panelCount || 0)));
        return `<article><strong>${safeText(roof?.label)}</strong><div>${blocks}</div><p>${safeText(roof?.panelCount, 0)} panneaux</p></article>`;
      }).join("") || "<p>Aucune toiture valide détectée.</p>"}
    `;
    shell.appendChild(roofZone);
  }

  function renderDiagnostic(shell) {
    const checks = state.config?.validation?.checks || {};
    const warnings = Array.isArray(state.config?.validation?.warnings) ? state.config.validation.warnings : [];

    const diag = document.createElement("aside");
    diag.className = "es-diagnostic";
    diag.innerHTML = `
      <h3>DIAGNOSTIC</h3>
      <ul>
        <li>${checks.panelDetected ? "✓" : "⚠"} panneau devis trouvé</li>
        <li>${checks.inverterDetected ? "✓" : "⚠"} onduleur trouvé</li>
        <li>${checks.dcCabinetDetected ? "✓" : "⚠"} coffret DC trouvé</li>
        <li>${checks.acCabinetDetected ? "✓" : "⚠"} coffret AC trouvé</li>
        <li>${checks.phaseDetected ? "✓" : "⚠"} mono/tri détecté</li>
        <li>${checks.mpptDetected ? "✓" : "⚠"} nombre MPPT</li>
        <li>${checks.panelCountConsistent ? "✓" : "⚠"} cohérence panneaux calepinage/devis</li>
      </ul>
      ${warnings.length ? `<div class="es-warnings">${warnings.map((warning) => `<p>⚠ ${safeText(warning)}</p>`).join("")}</div>` : "<p>Aucun warning majeur.</p>"}
      <div class="es-compare">
        <p><strong>PANNEAUX CALEPINAGE:</strong> ${safeText(state.config?.totals?.panelCountLayout, 0)}</p>
        <p><strong>PANNEAUX DEVIS:</strong> ${safeText(state.config?.totals?.panelCountQuote, 0)}</p>
        <p><strong>SCHÉMA:</strong> ${safeText(state.config?.totals?.panelCountSchema, 0)}</p>
      </div>
    `;
    shell.appendChild(diag);

    if (state.layoutSourceDiagnostics && typeof state.layoutSourceDiagnostics === "object") {
      const source = document.createElement("pre");
      source.className = "es-sources";
      source.textContent = `[SCHEMA_V1][LAYOUT SOURCE]\n${JSON.stringify(state.layoutSourceDiagnostics, null, 2)}`;
      shell.appendChild(source);
    }

    if (state.config?.quoteElectricalProductsDebug && typeof state.config.quoteElectricalProductsDebug === "object") {
      const quoteDebug = document.createElement("pre");
      quoteDebug.className = "es-sources";
      quoteDebug.textContent = `[SCHEMA_V1][QUOTE ELECTRICAL PRODUCTS]\n${JSON.stringify(state.config.quoteElectricalProductsDebug, null, 2)}`;
      shell.appendChild(quoteDebug);
    }
  }

  function renderSchemaCanvas(shell) {
    const canvas = document.createElement("section");
    canvas.className = "es-canvas-shell";
    const auditLiveSvg = () => {
      const liveSvg = canvas.querySelector("#es-viewport-v1 svg, .es-compare-stage-svg svg");
      const domSvg = liveSvg?.outerHTML || "";
      const pair = auditSvgPairV1(state.svg, domSvg);
      console.info("[SCHEMA_DOM_SVG_AUDIT]", {
        ...auditSvgMarkupV1(domSvg),
        ...pair
      });
      window.__SCTD_STATE_SVG__ = state.svg;
      window.__SCTD_DOM_SVG__ = liveSvg ? domSvg : null;
      if (liveSvg && !canvas.__sctdSchemaAuditObserver) {
        const observer = new MutationObserver(() => {
          const currentSvg = canvas.querySelector("#es-viewport-v1 svg, .es-compare-stage-svg svg");
          const currentDomSvg = currentSvg?.outerHTML || "";
          console.warn("[SCHEMA_DOM_REPLACED]", {
            timestamp: new Date().toISOString(),
            ...auditSvgPairV1(state.svg, currentDomSvg),
            ...auditSvgMarkupV1(currentDomSvg)
          });
          console.trace("[SCHEMA_DOM_REPLACED]");
          window.__SCTD_DOM_SVG__ = currentSvg ? currentDomSvg : null;
        });
        observer.observe(canvas, { childList: true, subtree: true });
        canvas.__sctdSchemaAuditObserver = observer;
      }
    };

    if (state.compareMode) {
      const masterRef = safeText(state.masterPdfUrl || "/assets/SCTD_schema_unifilaire_V10_sans_lignes_sur_textes.pdf", "");
      canvas.innerHTML = `
        <div class="es-canvas-toolbar">
          <strong>COMPARAISON MASTER / AUTOMATIQUE</strong>
          <div class="es-zoom-actions">
            <button id="es-zoom-out-v1" type="button" class="secondary-action">-</button>
            <button id="es-zoom-reset-v1" type="button" class="secondary-action">100 %</button>
            <button id="es-zoom-fit-v1" type="button" class="secondary-action">Ajuster</button>
            <button id="es-zoom-in-v1" type="button" class="secondary-action">+</button>
          </div>
        </div>
        <div class="es-compare-canvas" tabindex="0">
          <article class="es-compare-pane">
            <header>MASTER V10</header>
            <div class="es-compare-viewport">
              <div class="es-compare-stage">
                <object class="es-master-pdf" data="${safeText(masterRef)}#page=1&view=FitH" type="application/pdf">
                  <p>MASTER PDF introuvable à l'URL: ${safeText(masterRef)}</p>
                </object>
              </div>
            </div>
          </article>
          <article class="es-compare-pane">
            <header>RENDU AUTOMATIQUE</header>
            <div class="es-compare-viewport">
              <div class="es-compare-stage es-compare-stage-svg">${state.svg || "<p>Schéma indisponible.</p>"}</div>
            </div>
          </article>
        </div>
      `;
      auditLiveSvg();
      shell.appendChild(canvas);
      return;
    }

    canvas.innerHTML = `
      <div class="es-canvas-toolbar">
        <strong>APERÇU SCHÉMA</strong>
        <div class="es-zoom-actions">
          <button id="es-zoom-out-v1" type="button" class="secondary-action">-</button>
          <button id="es-zoom-reset-v1" type="button" class="secondary-action">100 %</button>
          <button id="es-zoom-fit-v1" type="button" class="secondary-action">Ajuster</button>
          <button id="es-zoom-in-v1" type="button" class="secondary-action">+</button>
        </div>
      </div>
      <div id="es-canvas-v1" class="es-canvas" tabindex="0">
        <div id="es-viewport-v1" class="es-viewport">${state.svg || "<p>Schéma indisponible.</p>"}</div>
      </div>
    `;
    auditLiveSvg();
    const previewCanvas = canvas.querySelector("#es-canvas-v1");
    if (previewCanvas) {
      previewCanvas.style.height = "clamp(650px, calc(100vh - 180px), 900px)";
      previewCanvas.style.minHeight = "650px";
      previewCanvas.style.alignItems = "center";
    }
    shell.appendChild(canvas);
  }

  function bindInteractions() {
    root.querySelector("#es-refresh-v1")?.addEventListener("click", () => {
      void refresh();
    });

    root.querySelector("#es-export-svg-v1")?.addEventListener("click", () => {
      if (!state.svg) {
        return;
      }
      const label = safeText(state.config?.projectReference || state.config?.projectId || "schema").replace(/[^a-z0-9_-]+/gi, "-");
      downloadTextFile(state.svg, `schema-unifilaire-${label}.svg`, "image/svg+xml;charset=utf-8");
    });

    root.querySelector("#es-export-pdf-v1")?.addEventListener("click", async () => {
      const artifact = await fetchTestPdfArtifact(state.config || {}).catch(() => null);
      if (artifact?.contentBase64) {
        const binary = window.atob(String(artifact.contentBase64));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: String(artifact.mimeType || "application/pdf") });
        const label = safeText(state.config?.projectReference || state.config?.projectId || "schema").replace(/[^a-z0-9_-]+/gi, "-");
        const fileName = `schema-unifilaire-${label}.pdf`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        return;
      }

      setStatus("Export PDF test indisponible sur ce dossier. Export SVG disponible.", "warning");
      window.alert("Export PDF test indisponible. Utilisez Exporter SVG en attendant.");
    });

    root.querySelector("#es-toggle-routing-v1")?.addEventListener("change", (event) => {
      state.showRouting = event.target.checked === true;
      render();
    });

    root.querySelector("#es-toggle-sources-v1")?.addEventListener("change", (event) => {
      state.showSources = event.target.checked === true;
      render();
    });

    root.querySelector("#es-toggle-compare-v1")?.addEventListener("change", (event) => {
      state.compareMode = event.target.checked === true;
      render();
    });

    root.querySelector("#es-master-url-v1")?.addEventListener("change", (event) => {
      const value = String(event.target?.value || "").trim();
      state.masterPdfUrl = value;
      state.masterPdfStatus = value ? "à vérifier" : "non défini";
      render();
    });

    root.querySelector("#es-master-check-v1")?.addEventListener("click", async () => {
      state.masterPdfStatus = "vérification...";
      render();
      await resolveMasterPdfUrlV10();
      render();
    });

    root.querySelector("#es-zoom-in-v1")?.addEventListener("click", () => {
      if (state.compareMode) {
        state.compareZoom = Math.min(2.4, state.compareZoom + 0.1);
        updateViewportTransform();
        return;
      }
      state.zoom = Math.min(2.4, state.zoom + 0.1);
      updateViewportTransform();
    });

    root.querySelector("#es-zoom-out-v1")?.addEventListener("click", () => {
      if (state.compareMode) {
        state.compareZoom = Math.max(0.4, state.compareZoom - 0.1);
        updateViewportTransform();
        return;
      }
      state.zoom = Math.max(0.4, state.zoom - 0.1);
      updateViewportTransform();
    });

    root.querySelector("#es-zoom-reset-v1")?.addEventListener("click", () => {
      if (state.compareMode) {
        state.compareZoom = 1;
        updateViewportTransform();
        return;
      }
      state.pageWidth = 210;
      state.pageHeight = 297;
      state.zoom = 1;
      state.panX = 0;
      state.panY = 0;
      updateViewportTransform();
    });

    root.querySelector("#es-zoom-fit-v1")?.addEventListener("click", () => {
      if (state.compareMode) {
        state.compareZoom = 0.82;
        updateViewportTransform();
        return;
      }
      fitSchemaToContainer();
      updateViewportTransform();
    });

    const canvas = root.querySelector("#es-canvas-v1");
    canvas?.addEventListener("wheel", (event) => {
      event.preventDefault();
      if (state.compareMode) {
        const deltaCompare = event.deltaY > 0 ? -0.06 : 0.06;
        state.compareZoom = Math.max(0.35, Math.min(2.6, state.compareZoom + deltaCompare));
        updateViewportTransform();
        return;
      }
      const delta = event.deltaY > 0 ? -0.06 : 0.06;
      state.zoom = Math.max(0.35, Math.min(2.6, state.zoom + delta));
      updateViewportTransform();
    }, { passive: false });

    const compareCanvas = root.querySelector(".es-compare-canvas");
    compareCanvas?.addEventListener("wheel", (event) => {
      event.preventDefault();
      const delta = event.deltaY > 0 ? -0.06 : 0.06;
      state.compareZoom = Math.max(0.35, Math.min(2.6, state.compareZoom + delta));
      updateViewportTransform();
    }, { passive: false });

    canvas?.addEventListener("mousedown", (event) => {
      if (event.button !== 0) {
        return;
      }
      state.dragging = true;
      state.dragStartX = event.clientX - state.panX;
      state.dragStartY = event.clientY - state.panY;
    });

    if (!globalDragBindingsInstalled) {
      window.addEventListener("mousemove", (event) => {
        if (!state.dragging) {
          return;
        }
        state.panX = event.clientX - state.dragStartX;
        state.panY = event.clientY - state.dragStartY;
        updateViewportTransform();
      });

      window.addEventListener("mouseup", () => {
        state.dragging = false;
      });
      globalDragBindingsInstalled = true;
    }
  }

  function render() {
    clearElement(root);
    const shell = document.createElement("section");
    shell.className = "es-workspace";

    renderHeader(shell);
    if (state.loading) {
      const loading = document.createElement("p");
      loading.className = "crm-warning-line";
      loading.textContent = "Reconstruction du schéma en cours...";
      shell.appendChild(loading);
      root.appendChild(shell);
      bindInteractions();
      return;
    }

    renderDetectedData(shell);
    renderSchemaCanvas(shell);
    renderDiagnostic(shell);

    if (state.showSources) {
      const sourceBox = document.createElement("pre");
      sourceBox.className = "es-sources";
      sourceBox.textContent = JSON.stringify({
        layoutRoofsPath: "window.__SCTD_ROOF_V41__.manager.stateStore.state.roofs (via getProductionRoofsSnapshot)",
        quoteItemsPath: "applicationState.quote.items (via ensureQuoteState)",
        catalogItemsPath: "quoteDatasheetCatalogCacheV1.items (loaded from /api/products/v1)",
        projectPhasePath: "applicationState.project.electricalPhase"
      }, null, 2);
      shell.appendChild(sourceBox);
    }

    root.appendChild(shell);
    bindInteractions();
    fitSchemaToContainer();
    updateViewportTransform();
  }

  async function refresh() {
    state.loading = true;
    render();
    try {
      await resolveMasterPdfUrlV10();
      const runtime = await getRuntimeData();
      state.layoutSourceDiagnostics = runtime?.layoutSourceDiagnostics && typeof runtime.layoutSourceDiagnostics === "object"
        ? runtime.layoutSourceDiagnostics
        : null;
      state.config = {
        ...buildElectricalSchemaConfigV1(runtime),
        layoutMode: "a4-portrait"
      };
      state.scene = buildElectricalSchemaSceneV1(state.config);
      const realProjectAudit = {
        projectId: runtime?.projectId || state.config?.projectId || state.scene?.meta?.projectId || null,
        panelCount: state.config?.totals?.panelCountLayout || state.config?.totals?.panelCountQuote || 0,
        roofCount: Array.isArray(runtime?.layoutRoofs) ? runtime.layoutRoofs.length : 0,
        electricalStringsCount: Array.isArray(runtime?.electricalStrings) ? runtime.electricalStrings.length : 0,
        strings: Array.isArray(runtime?.electricalStrings)
          ? runtime.electricalStrings.map((entry) => ({
            index: entry?.index || null,
            panelCount: Array.isArray(entry?.panelIds) ? entry.panelIds.length : Number(entry?.panelCount || 0),
            panelIds: Array.isArray(entry?.panelIds) ? entry.panelIds.slice() : []
          }))
          : [],
        panelProduct: state.config?.panel || null,
        inverterProduct: state.config?.inverter || null,
        batteryProduct: state.config?.batteryCabinet || null,
        dcBoxProduct: state.config?.dcCabinet || null,
        acBoxProduct: state.config?.acCabinet || null,
        calepinageProjectId: runtime?.layoutSourceDiagnostics?.currentProjectId || null,
        schemaProjectId: state.scene?.meta?.projectId || null,
        layoutRoofsCount: Array.isArray(runtime?.layoutRoofs) ? runtime.layoutRoofs.length : 0,
        schemaStringsCount: Array.isArray(state.scene?.renderStrings) ? state.scene.renderStrings.length : 0
      };
      window.__SCTD_REAL_PROJECT_AUDIT__ = realProjectAudit;
      console.info("[SCHEMA_REAL_PROJECT]", realProjectAudit);
      state.svg = renderElectricalSchemaSvgV1(state.scene, {
        showRouting: state.showRouting
      });
      window.__SCTD_STATE_SVG__ = state.svg;
      console.info("[SCHEMA_STATE_SVG_AUDIT]", {
        ...auditSvgMarkupV1(state.svg),
        electricalStringsCount: Array.isArray(state.scene?.renderStrings) ? state.scene.renderStrings.length : 0,
        stringPanelCounts: Array.isArray(state.scene?.renderStrings)
          ? state.scene.renderStrings.map((entry) => ({
            stringId: entry?.label || entry?.stringId || null,
            panelCount: Number(entry?.panelCount || 0)
          }))
          : [],
        projectId: state.scene?.meta?.projectId || null
      });
      state.message = "";
      try {
        onSvgGenerated(state.svg, state.config || {});
      } catch (persistError) {
        console.warn("[SCHEMA_V1][PERSIST]", persistError);
      }
      setStatus("Schéma unifilaire actualisé depuis calepinage et devis.", "success");
    } catch (error) {
      state.message = error instanceof Error ? error.message : "Erreur schéma unifilaire.";
      state.svg = `<p>${safeText(state.message)}</p>`;
      setStatus(state.message, "warning");
    } finally {
      state.loading = false;
      render();
    }
  }

  return {
    mount() {
      void refresh();
    },
    refresh
  };
}
