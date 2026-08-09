/**
 * DpStreetViewAnnotation.js
 * Module DP Mairie — Street View, captures proches/lointaines, éditeur d'annotations,
 * photomontage avec transformation perspective (homographie 4 coins).
 *
 * Réutilise Google Maps (quand clé présente), Roof V41, Panels V41.
 * Aucune dépendance externe ajoutée.
 */

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

function safeNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function buildStreetViewUrl(lat, lng, heading = 0, pitch = 0, fov = 75) {
  return `https://www.google.com/maps/@${lat},${lng},3a,${fov}y,${heading}h,${90 + pitch}t/data=!3m1!1e3`;
}

function buildStreetViewEmbedUrl(lat, lng, apiKey, heading = 0, pitch = 0, fov = 75) {
  if (!apiKey) return null;
  return `https://www.google.com/maps/embed/v1/streetview?key=${encodeURIComponent(apiKey)}&location=${lat},${lng}&heading=${heading}&pitch=${pitch}&fov=${fov}`;
}

function buildStreetViewStaticUrl(lat, lng, apiKey, size = "640x480", heading = 0, pitch = 0) {
  if (!apiKey) return null;
  return `https://maps.googleapis.com/maps/api/streetview?location=${lat},${lng}&size=${size}&heading=${heading}&pitch=${pitch}&key=${encodeURIComponent(apiKey)}`;
}

// ---------------------------------------------------------------------------
// Homographie 2D — transformation perspective 4 points
// Résout la matrice H (3×3) depuis 4 correspondances src→dst.
// ---------------------------------------------------------------------------

/**
 * Calcule la matrice d'homographie (3×3) depuis 4 points source vers 4 points destination.
 * Les points sont {x, y}.
 */
function computeHomography(srcPoints, dstPoints) {
  // Build the 8×8 linear system Ah = b
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const { x: sx, y: sy } = srcPoints[i];
    const { x: dx, y: dy } = dstPoints[i];
    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dx);
    b.push(dy);
  }

  // Gaussian elimination with partial pivoting
  const n = 8;
  const augmented = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    // Find pivot
    let maxRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(augmented[row][col]) > Math.abs(augmented[maxRow][col])) maxRow = row;
    }
    [augmented[col], augmented[maxRow]] = [augmented[maxRow], augmented[col]];
    const pivot = augmented[col][col];
    if (Math.abs(pivot) < 1e-10) continue;
    for (let row = col + 1; row < n; row++) {
      const factor = augmented[row][col] / pivot;
      for (let k = col; k <= n; k++) {
        augmented[row][k] -= factor * augmented[col][k];
      }
    }
  }
  // Back-substitution
  const h = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    h[i] = augmented[i][n];
    for (let j = i + 1; j < n; j++) h[i] -= augmented[i][j] * h[j];
    h[i] /= augmented[i][i] || 1;
  }
  // h = [h1..h8], last element h9=1
  return [
    [h[0], h[1], h[2]],
    [h[3], h[4], h[5]],
    [h[6], h[7], 1]
  ];
}

/** Applique H à un point {x,y} → {x,y} */
function applyHomography(H, x, y) {
  const w = H[2][0] * x + H[2][1] * y + H[2][2];
  const nx = (H[0][0] * x + H[0][1] * y + H[0][2]) / (w || 1);
  const ny = (H[1][0] * x + H[1][1] * y + H[1][2]) / (w || 1);
  return { x: nx, y: ny };
}

// ---------------------------------------------------------------------------
// Éditeur d'annotations canvas
// ---------------------------------------------------------------------------

/**
 * Crée et attache un éditeur d'annotations sur un canvas.
 * Retourne un objet avec les méthodes de contrôle.
 */
export function createDpAnnotationEditor(canvasEl, options = {}) {
  if (!canvasEl) throw new Error("DpAnnotationEditor: canvas requis");

  const annotations = Array.isArray(options.initialAnnotations) ? JSON.parse(JSON.stringify(options.initialAnnotations)) : [];
  let currentTool = "select"; // select | arrow | text | rect | line
  let drawing = false;
  let startX = 0; let startY = 0;
  let tempAnnotation = null;
  let selectedIndex = -1;
  const onUpdate = typeof options.onUpdate === "function" ? options.onUpdate : (() => {});
  const onSave = typeof options.onSave === "function" ? options.onSave : (() => {});

  const ctx = canvasEl.getContext("2d");

  function getPos(event) {
    const rect = canvasEl.getBoundingClientRect();
    const scaleX = canvasEl.width / rect.width;
    const scaleY = canvasEl.height / rect.height;
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY
    };
  }

  function drawArrow(ctx, x1, y1, x2, y2, color = "#e53935", width = 3) {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = 18;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawAnnotation(ann, isTemp = false) {
    ctx.save();
    if (ann.type === "arrow") {
      drawArrow(ctx, ann.x1, ann.y1, ann.x2, ann.y2, ann.color || "#e53935", ann.width || 3);
    } else if (ann.type === "text") {
      ctx.font = `${ann.size || 16}px Arial, sans-serif`;
      ctx.fillStyle = ann.color || "#e53935";
      ctx.strokeStyle = "rgba(0,0,0,0.5)";
      ctx.lineWidth = 3;
      ctx.strokeText(ann.text || "", ann.x, ann.y);
      ctx.fillText(ann.text || "", ann.x, ann.y);
    } else if (ann.type === "rect") {
      ctx.strokeStyle = ann.color || "#e53935";
      ctx.lineWidth = ann.width || 2;
      ctx.setLineDash(isTemp ? [6, 3] : []);
      ctx.strokeRect(ann.x, ann.y, ann.w, ann.h);
      ctx.setLineDash([]);
    } else if (ann.type === "line") {
      ctx.strokeStyle = ann.color || "#e53935";
      ctx.lineWidth = ann.width || 2;
      ctx.beginPath();
      ctx.moveTo(ann.x1, ann.y1);
      ctx.lineTo(ann.x2, ann.y2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function render() {
    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    annotations.forEach((ann, i) => {
      drawAnnotation(ann, false);
      // Highlight selected
      if (i === selectedIndex) {
        ctx.save();
        ctx.strokeStyle = "#1565c0";
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 2]);
        const bounds = getAnnotationBounds(ann);
        ctx.strokeRect(bounds.x - 4, bounds.y - 4, bounds.w + 8, bounds.h + 8);
        ctx.setLineDash([]);
        ctx.restore();
      }
    });
    if (tempAnnotation) drawAnnotation(tempAnnotation, true);
  }

  function getAnnotationBounds(ann) {
    if (ann.type === "arrow" || ann.type === "line") {
      return { x: Math.min(ann.x1, ann.x2), y: Math.min(ann.y1, ann.y2), w: Math.abs(ann.x2 - ann.x1), h: Math.abs(ann.y2 - ann.y1) };
    }
    if (ann.type === "text") {
      ctx.font = `${ann.size || 16}px Arial, sans-serif`;
      const m = ctx.measureText(ann.text || "");
      return { x: ann.x, y: ann.y - (ann.size || 16), w: m.width, h: ann.size || 16 };
    }
    return { x: ann.x, y: ann.y, w: ann.w || 50, h: ann.h || 50 };
  }

  canvasEl.addEventListener("mousedown", (e) => {
    const { x, y } = getPos(e);
    drawing = true;
    startX = x; startY = y;

    if (currentTool === "select") {
      selectedIndex = -1;
      for (let i = annotations.length - 1; i >= 0; i--) {
        const b = getAnnotationBounds(annotations[i]);
        if (x >= b.x - 8 && x <= b.x + b.w + 8 && y >= b.y - 8 && y <= b.y + b.h + 8) {
          selectedIndex = i;
          break;
        }
      }
      render();
      return;
    }

    if (currentTool === "text") {
      const text = window.prompt("Texte à ajouter :", "");
      if (text) {
        annotations.push({ type: "text", x, y, text, color: "#e53935", size: 18 });
        onUpdate(annotations);
        render();
      }
      drawing = false;
      return;
    }
  });

  canvasEl.addEventListener("mousemove", (e) => {
    if (!drawing) return;
    const { x, y } = getPos(e);
    if (currentTool === "arrow") {
      tempAnnotation = { type: "arrow", x1: startX, y1: startY, x2: x, y2: y, color: "#e53935", width: 3 };
    } else if (currentTool === "rect") {
      tempAnnotation = { type: "rect", x: Math.min(startX, x), y: Math.min(startY, y), w: Math.abs(x - startX), h: Math.abs(y - startY), color: "#e53935", width: 2 };
    } else if (currentTool === "line") {
      tempAnnotation = { type: "line", x1: startX, y1: startY, x2: x, y2: y, color: "#e53935", width: 2 };
    }
    render();
  });

  canvasEl.addEventListener("mouseup", (e) => {
    if (!drawing) return;
    drawing = false;
    if (tempAnnotation) {
      annotations.push(tempAnnotation);
      tempAnnotation = null;
      onUpdate(annotations);
    }
    render();
  });

  return {
    setTool(tool) { currentTool = tool; selectedIndex = -1; render(); },
    deleteSelected() {
      if (selectedIndex >= 0) { annotations.splice(selectedIndex, 1); selectedIndex = -1; onUpdate(annotations); render(); }
    },
    clearAll() { annotations.length = 0; selectedIndex = -1; onUpdate(annotations); render(); },
    getAnnotations() { return JSON.parse(JSON.stringify(annotations)); },
    render,
    exportDataUrl() { return canvasEl.toDataURL("image/png"); }
  };
}

// ---------------------------------------------------------------------------
// Photomontage — superposition des panneaux sur photo par homographie 4 coins
// ---------------------------------------------------------------------------

/**
 * Crée l'éditeur de photomontage dans le container donné.
 * baseImageDataUrl : photo de fond (Street View ou upload)
 * panelLayout : { panelCount, cols, rows, panelWidthPx, panelHeightPx, gapPx }
 * callbacks : { onSave(dataUrl, annotations, corners) }
 */
/**
 * buildPanelLayoutFromDossier — source de vérité du nombre de panneaux pour la DP et le photomontage.
 *
 * Priorité officielle :
 *  1. V41 live state (roofs chargés en mémoire, layout actif) — vérification layoutId.
 *  2. savedQuotes du folder backend (extraContext.savedQuotes) — filtrés par layoutId.
 *  3. Dérivation physique : powerKwc × 1000 / panelWp extrait du panelLabel.
 *  4. quoteSnapshot.panelCount — utilisé uniquement si cohérent avec la puissance.
 *  Aucun défaut inventé : si aucune source fiable, retourne { panelCount: null, error }.
 *
 * @param {object} dossier - Dossier DP courant (quoteSnapshot, layoutId…).
 * @param {object} extraContext - Contexte optionnel : { savedQuotes, layoutCapturePanelCount }.
 * @returns {{ panelCount, cols, rows, source, roofs?, error? }}
 */
export function buildPanelLayoutFromDossier(dossier, extraContext = {}) {
  const dossierLayoutId = dossier?.layoutId || dossier?.quoteSnapshot?.layoutId || null;

  // --- Priorité 1 : V41 live state (disposition réelle par toiture) ---
  try {
    const v41 = (typeof window !== "undefined" ? window.__SCTD_PANEL_V41__ : globalThis.__SCTD_PANEL_V41__)?.state?.state;
    const v41Roofs = Array.isArray(v41?.roofs) ? v41.roofs : [];
    const allPanels = v41Roofs.flatMap(r => Array.isArray(r.panels) ? r.panels : []);
    if (allPanels.length > 0) {
      // Vérifier que le layoutId correspond au dossier.
      const v41LayoutId = v41?.project?.id || v41?.projectId || null;
      if (dossierLayoutId && v41LayoutId && dossierLayoutId !== v41LayoutId) {
        console.warn(`[DP] INCOHÉRENCE layoutId : dossier=${dossierLayoutId} ≠ V41=${v41LayoutId} → V41 live ignoré.`);
      } else {
        const roofMap = {};
        v41Roofs.forEach((r, i) => {
          const cnt = Array.isArray(r.panels) ? r.panels.length : 0;
          if (cnt > 0) roofMap[r.id || `roof-${i}`] = { id: r.id, name: r.name || `Toiture ${i + 1}`, panelCount: cnt };
        });
        const orient = allPanels[0]?.orientation || "portrait";
        const pw = safeNum(allPanels[0]?.physicalWidthMeters, 1.13);
        const ph = safeNum(allPanels[0]?.physicalLengthMeters, 1.96);
        const basePx = 40;
        const maxCol = Math.max(...allPanels.map(p => safeNum(p.gridColumnIndex, 0)), 0) + 1;
        const maxRow = Math.max(...allPanels.map(p => safeNum(p.gridRowIndex, 0)), 0) + 1;
        return {
          panelCount: allPanels.length,
          cols: maxCol, rows: maxRow,
          panelWidthPx: basePx, panelHeightPx: Math.round(basePx / (pw / ph)),
          gapPx: 3, source: "v41-live", orientation: orient,
          panelWidthM: pw, panelHeightM: ph,
          roofs: roofMap
        };
      }
    }
  } catch {}

  // --- Priorité 2 : savedQuotes du backend (passés via extraContext) ---
  const savedQuotes = Array.isArray(extraContext?.savedQuotes) ? extraContext.savedQuotes : [];
  if (savedQuotes.length > 0) {
    const match = savedQuotes.find(q => {
      const qLayoutId = q?.summary?.layoutId || q?.layoutId;
      return dossierLayoutId && qLayoutId && qLayoutId === dossierLayoutId;
    });
    const qCount = safeNum(match?.summary?.panelCount || match?.panelCount, 0);
    if (qCount > 0) {
      const cols = Math.ceil(Math.sqrt(qCount));
      console.log(`[DP] panelCount depuis savedQuotes backend: ${qCount}`);
      return { panelCount: qCount, cols, rows: Math.ceil(qCount / cols), panelWidthPx: 40, panelHeightPx: 24, gapPx: 3, source: "saved-quote", orientation: "portrait", panelWidthM: 1.13, panelHeightM: 1.96 };
    }
  }

  // --- Priorité 3 : dérivation physique powerKwc / panelWp ---
  const powerKwc = safeNum(dossier?.quoteSnapshot?.powerKwc, 0);
  const panelLabel = String(dossier?.quoteSnapshot?.panelLabel || "");
  const wattMatch = panelLabel.match(/(\d{2,4})\s*[Ww]c?/);
  const panelWp = wattMatch ? Number(wattMatch[1]) : 0;
  if (powerKwc > 0 && panelWp >= 50) {
    const derived = Math.round(powerKwc * 1000 / panelWp);
    if (derived > 0) {
      const rawQS = safeNum(dossier?.quoteSnapshot?.panelCount, 0);
      if (rawQS > 0 && rawQS !== derived) {
        console.warn(
          `[DP] INCOHÉRENCE PANEL COUNT\n  layout = ${derived}\n  quoteSnapshot = ${rawQS}\n  source retenue = layout (${powerKwc} kWc / ${panelWp} Wc)`
        );
      }
      const cols = Math.ceil(Math.sqrt(derived));
      const pw = safeNum(dossier?.quoteSnapshot?.panelWidthM, 1.13);
      const ph = safeNum(dossier?.quoteSnapshot?.panelHeightM, 1.96);
      return { panelCount: derived, cols, rows: Math.ceil(derived / cols), panelWidthPx: 40, panelHeightPx: Math.round(40 / (pw / ph)), gapPx: 3, source: "derived-from-power", orientation: "portrait", panelWidthM: pw, panelHeightM: ph, _rawQuoteSnapshotCount: rawQS !== derived ? rawQS : 0 };
    }
  }

  // --- Priorité 4 : quoteSnapshot.panelCount (cohérence non vérifiable, avec avertissement) ---
  const qsCount = safeNum(dossier?.quoteSnapshot?.panelCount, 0);
  if (qsCount > 0) {
    console.warn(`[DP] panelCount depuis quoteSnapshot (non vérifié) : ${qsCount}. Vérifier le calepinage.`);
    const cols = Math.ceil(Math.sqrt(qsCount));
    const pw = safeNum(dossier?.quoteSnapshot?.panelWidthM, 1.13);
    const ph = safeNum(dossier?.quoteSnapshot?.panelHeightM, 1.96);
    return { panelCount: qsCount, cols, rows: Math.ceil(qsCount / cols), panelWidthPx: 40, panelHeightPx: Math.round(40 / (pw / ph)), gapPx: 3, source: "quote-snapshot", orientation: "portrait", panelWidthM: pw, panelHeightM: ph };
  }

  // --- Aucune source fiable : ne jamais inventer un nombre ---
  const msg = "Nombre de panneaux introuvable dans le calepinage.";
  console.error(`[DP] ${msg}`);
  return { panelCount: null, cols: 0, rows: 0, panelWidthPx: 40, panelHeightPx: 24, gapPx: 3, source: "none", error: msg };
}

export function createDpPhotoMontage(container, baseImageDataUrl, panelLayout = {}, callbacks = {}, montageState = null) {
  if (!container) return null;

  if (panelLayout.panelCount === null) {
    const errDiv = document.createElement("div");
    errDiv.style.cssText = "padding:16px;background:#fff3cd;border:1px solid #f0ad4e;border-radius:6px;color:#7a4100;font-size:13px;";
    errDiv.textContent = panelLayout.error || "Nombre de panneaux introuvable dans le calepinage. Chargez l'étude pour continuer.";
    container.appendChild(errDiv);
    return null;
  }

  const totalPanelCount = safeNum(panelLayout.panelCount, 0);
  if (totalPanelCount <= 0) return null;
  const defaultCols = safeNum(panelLayout.cols, Math.ceil(Math.sqrt(totalPanelCount)));
  const defaultRows = Math.max(1, Math.ceil(totalPanelCount / defaultCols));
  const panelW = safeNum(panelLayout.panelWidthPx, 40);
  const panelH = safeNum(panelLayout.panelHeightPx, 24);
  const gap = safeNum(panelLayout.gapPx, 3);

  // =========================================================================
  // ÉTAT MULTI-ZONES — chaque zone = une toiture dessinée indépendamment
  // =========================================================================
  let roofZones = Array.isArray(montageState?.roofZones)
    ? JSON.parse(JSON.stringify(montageState.roofZones))
    : [];
  let activeZoneId = montageState?.activeZoneId || null;
  let globalValidated = montageState?.validated === true;
  let globalOpacity = safeNum(montageState?.opacity, 85) / 100;
  let isDraggingPoint = -1; // index dans la zone active
  let isPanning = false, panStart = { x: 0, y: 0 };
  let hoverNearFirst = false;

  const CLOSE_TOL = 15;
  const view = { scale: 1, tx: 0, ty: 0 };
  const MIN_SCALE = 0.15, MAX_SCALE = 12;
  let zoneCounter = roofZones.length;

  // Helpers zone
  function getActiveZone() { return roofZones.find(z => z.id === activeZoneId) || null; }
  function allClosed() { return roofZones.length > 0 && roofZones.every(z => z.closed); }

  function addZone(name, panelCount, panelLayoutOverride, roofId = null) {
    const id = `zone-${++zoneCounter}-${Date.now()}`;
    const rId = roofId || `roof-${zoneCounter}`;
    const zone = {
      id, roofId: rId, name: name || `Toiture ${zoneCounter}`,
      polygonPoints: [], closed: false, validated: false,
      panelCount: panelCount || totalPanelCount,
      panelLayoutOverride: panelLayoutOverride || null
    };
    roofZones.push(zone);
    activeZoneId = id;
    return zone;
  }

  // Créer la première zone si aucune
  if (roofZones.length === 0) {
    addZone("Toiture 1", totalPanelCount, null, "roof-1");
  } else if (!activeZoneId || !roofZones.find(z => z.id === activeZoneId)) {
    activeZoneId = roofZones[roofZones.length - 1].id;
  }

  // =========================================================================
  // CANVAS
  // =========================================================================
  const offBg = document.createElement("canvas");
  const offBgCtx = offBg.getContext("2d");
  const displayCanvas = document.createElement("canvas");
  displayCanvas.style.cssText = "display:block;touch-action:none;";
  const dCtx = displayCanvas.getContext("2d");

  const wrapperOuter = document.createElement("div");
  wrapperOuter.style.cssText = "overflow:hidden;border-radius:8px;background:#1a1a1a;position:relative;max-width:100%;";
  wrapperOuter.appendChild(displayCanvas);

  // =========================================================================
  // COORDONNÉES
  // =========================================================================
  function physFromEvent(e) {
    const rect = displayCanvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (displayCanvas.width / rect.width),
      y: (e.clientY - rect.top) * (displayCanvas.height / rect.height)
    };
  }
  function screenToImg(sx, sy) {
    const rect = displayCanvas.getBoundingClientRect();
    const physX = (sx - rect.left) * (displayCanvas.width / rect.width);
    const physY = (sy - rect.top) * (displayCanvas.height / rect.height);
    return { x: (physX - view.tx) / view.scale, y: (physY - view.ty) / view.scale };
  }
  function imgToPhys(ix, iy) { return { x: ix * view.scale + view.tx, y: iy * view.scale + view.ty }; }
  function fitView() {
    if (!offBg.width || !offBg.height) return;
    const s = Math.min(displayCanvas.width / offBg.width, displayCanvas.height / offBg.height);
    view.scale = s;
    view.tx = (displayCanvas.width - offBg.width * s) / 2;
    view.ty = (displayCanvas.height - offBg.height * s) / 2;
  }
  function distPhy(ax, ay, bx, by) { return Math.sqrt((ax-bx)**2 + (ay-by)**2); }

  // =========================================================================
  // GÉOMÉTRIE POLYGONE
  // =========================================================================
  function polygonToQuad(pts) {
    if (!pts.length) return null;
    if (pts.length === 4) return pts;
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    const quads = [[], [], [], []];
    pts.forEach(p => {
      const dx = p.x - cx, dy = p.y - cy;
      if (dx <= 0 && dy <= 0) quads[0].push(p);
      else if (dx > 0 && dy <= 0) quads[1].push(p);
      else if (dx > 0 && dy > 0) quads[2].push(p);
      else quads[3].push(p);
    });
    return quads.map(q => !q.length ? { x: cx, y: cy } :
      q.reduce((b, p) => ((p.x-cx)**2+(p.y-cy)**2 > (b.x-cx)**2+(b.y-cy)**2) ? p : b));
  }
  function polyArea(pts) {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      a += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
    }
    return Math.abs(a) / 2;
  }
  function validatePoly(pts) {
    if (pts.length < 3) return { ok: false, error: "Minimum 3 points requis." };
    if (polyArea(pts) < 100) return { ok: false, error: "Zone trop petite." };
    return { ok: true };
  }

  // =========================================================================
  // RENDU PRINCIPAL — ordre obligatoire : fond → zones → polygone actif
  // =========================================================================
  function renderDisplay() {
    console.log("[DP6 TRACE] renderDisplay-start", {
      globalValidated,
      roofZonesCount: roofZones?.length,
      offBgPresent: offBg?.width > 0,
      activeZoneId,
      timestamp: new Date().toISOString()
    });
    
    // 1. Effacer le canvas
    console.log("[DP6 TRACE] before-clearRect", { width: displayCanvas?.width, height: displayCanvas?.height });
    dCtx.clearRect(0, 0, displayCanvas.width, displayCanvas.height);
    console.log("[DP6 TRACE] after-clearRect done");
    
    dCtx.save();
    dCtx.translate(view.tx, view.ty);
    dCtx.scale(view.scale, view.scale);

    // 2. Photo source (JAMAIS écrasée par les fonctions de dessin suivantes)
    console.log("[DP6 TRACE] draw-background", { offBgWidth: offBg?.width, offBgHeight: offBg?.height, willDraw: offBg?.width > 0 });
    if (offBg.width > 0) {
      dCtx.drawImage(offBg, 0, 0);
      console.log("[DP6 TRACE] background-drawn");
    }

    // 3. Toutes les zones fermées (panneaux + éléments d'édition en mode non-validé)
    roofZones.forEach(zone => {
      if (zone.closed && zone.polygonPoints.length >= 3) {
        drawZonePanels(dCtx, zone, !globalValidated, false);
      }
    });

    // 4. Zone active : polygone en cours de tracé (si non fermée)
    const az = getActiveZone();
    if (az && !az.closed && az.polygonPoints.length > 0) {
      console.log("[DP6 TRACE] draw-active-polygon", { pointCount: az?.polygonPoints?.length });
      drawPolygonInProgress(dCtx, az);
    }

    dCtx.restore();
    console.log("[DP6 TRACE] renderDisplay-end", { timestamp: new Date().toISOString() });

    // Curseur
    const isDrawing = az && !az.closed;
    displayCanvas.style.cursor = isDrawing ? "crosshair" : (isPanning ? "grabbing" : "grab");
    updateInfoLabel();
  }

  // Dessine panneaux dans une zone fermée.
  // finalMode=true : photo+panneaux uniquement, sans contours/numéros/étiquettes (export DP6)
  function drawZonePanels(ctx, zone, showPoints, finalMode = false) {
    const pts = zone.polygonPoints;
    if (!pts || pts.length < 3) return;
    const quad = polygonToQuad(pts);
    if (!quad) return;

    const count = safeNum(zone.panelCount, totalPanelCount);
    const zCols = Math.ceil(Math.sqrt(count));
    const zRows = Math.ceil(count / zCols);
    const lo = zone.panelLayoutOverride || {};
    const pW = safeNum(lo.panelWidthPx || panelW, 40);
    const pH = safeNum(lo.panelHeightPx || panelH, 24);
    const pg = safeNum(lo.gapPx || gap, 3);
    const totalW = zCols * pW + (zCols - 1) * pg;
    const totalH = zRows * pH + (zRows - 1) * pg;
    const src = [{ x:0, y:0 }, { x:totalW, y:0 }, { x:totalW, y:totalH }, { x:0, y:totalH }];

    let H;
    try { H = computeHomography(src, quad); } catch { return; }

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.clip();

    ctx.globalAlpha = globalOpacity;
    let idx = 0;
    for (let r = 0; r < zRows && idx < count; r++) {
      for (let c = 0; c < zCols && idx < count; c++) {
        const px = c * (pW + pg), py = r * (pH + pg);
        const tl = applyHomography(H, px, py);
        const tr = applyHomography(H, px + pW, py);
        const br = applyHomography(H, px + pW, py + pH);
        const bl = applyHomography(H, px, py + pH);
        ctx.beginPath();
        ctx.moveTo(tl.x, tl.y); ctx.lineTo(tr.x, tr.y); ctx.lineTo(br.x, br.y); ctx.lineTo(bl.x, bl.y);
        ctx.closePath();
        ctx.fillStyle = "#1a1a2e"; ctx.fill();
        ctx.strokeStyle = "#334"; ctx.lineWidth = 0.7; ctx.stroke();
        idx++;
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // MODE ÉDITION UNIQUEMENT : contour, étiquette, numéros de sommets
    if (!finalMode) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.strokeStyle = zone.id === activeZoneId ? "#4caf50" : "#81c784";
      ctx.lineWidth = (zone.id === activeZoneId ? 2 : 1.5) / view.scale;
      ctx.stroke();

      const cxZ = pts.reduce((s, p) => s + p.x, 0) / pts.length;
      const cyZ = pts.reduce((s, p) => s + p.y, 0) / pts.length;
      ctx.save();
      ctx.translate(cxZ, cyZ);
      ctx.scale(1 / view.scale, 1 / view.scale);
      ctx.font = "bold 12px Arial"; ctx.fillStyle = "#fff";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(`${zone.name} (${count})`, 0, 0);
      ctx.restore();

      if (showPoints && zone.id === activeZoneId) {
        pts.forEach((pt, i) => {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, (i === 0 ? 10 : 7) / view.scale, 0, Math.PI * 2);
          ctx.fillStyle = i === isDraggingPoint ? "#ffcc00" : (i === 0 ? "#2196f3" : "#1565c0");
          ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5 / view.scale; ctx.stroke();
          ctx.save(); ctx.translate(pt.x, pt.y); ctx.scale(1/view.scale, 1/view.scale);
          ctx.fillStyle = "#fff"; ctx.font = "bold 11px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(String(i + 1), 0, 0);
          ctx.restore();
        });
      }
      ctx.restore();
    }
  }

  function drawPolygonInProgress(ctx, zone) {
    const pts = zone.polygonPoints;
    if (!pts || pts.length < 1) return;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.strokeStyle = "#4caf50"; ctx.lineWidth = 2 / view.scale;
    ctx.setLineDash([6/view.scale, 4/view.scale]); ctx.stroke(); ctx.setLineDash([]);
    pts.forEach((pt, i) => {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, (i === 0 ? 10 : 6) / view.scale, 0, Math.PI * 2);
      ctx.fillStyle = i === 0 ? (hoverNearFirst ? "#ff9800" : "#2196f3") : "#1565c0";
      ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5 / view.scale; ctx.stroke();
      ctx.save(); ctx.translate(pt.x, pt.y); ctx.scale(1/view.scale, 1/view.scale);
      ctx.fillStyle = "#fff"; ctx.font = "bold 11px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), 0, 0);
      ctx.restore();
    });
    if (hoverNearFirst && pts.length >= 3) {
      const p0 = imgToPhys(pts[0].x, pts[0].y);
      ctx.save(); ctx.font = "bold 12px Arial"; ctx.fillStyle = "#ff9800"; ctx.textAlign = "center";
      ctx.fillText("Cliquer pour fermer", p0.x / view.scale, (p0.y - 18) / view.scale);
      ctx.restore();
    }
    ctx.restore();
  }

  // =========================================================================
  // INTERACTIONS
  // =========================================================================
  displayCanvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const phys = physFromEvent(e);
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const ns = Math.max(MIN_SCALE, Math.min(MAX_SCALE, view.scale * factor));
    view.tx = phys.x - (phys.x - view.tx) * ns / view.scale;
    view.ty = phys.y - (phys.y - view.ty) * ns / view.scale;
    view.scale = ns;
    renderDisplay();
  }, { passive: false });

  displayCanvas.addEventListener("mousemove", (e) => {
    const phys = physFromEvent(e);
    if (isDraggingPoint >= 0) {
      const az = getActiveZone();
      if (az) { const ip = screenToImg(e.clientX, e.clientY); az.polygonPoints[isDraggingPoint] = { x: ip.x, y: ip.y }; }
      renderDisplay(); return;
    }
    if (isPanning) {
      view.tx += phys.x - panStart.x; view.ty += phys.y - panStart.y;
      panStart = { x: phys.x, y: phys.y }; renderDisplay(); return;
    }
    const az = getActiveZone();
    if (az && !az.closed && az.polygonPoints.length >= 3) {
      const p0 = imgToPhys(az.polygonPoints[0].x, az.polygonPoints[0].y);
      hoverNearFirst = distPhy(phys.x, phys.y, p0.x, p0.y) < CLOSE_TOL;
      renderDisplay();
    }
  });

  displayCanvas.addEventListener("mousedown", (e) => {
    const phys = physFromEvent(e);
    const ip = screenToImg(e.clientX, e.clientY);
    const az = getActiveZone();
    // Drag d'un sommet existant
    if (!globalValidated && az && az.closed) {
      const hitR = 14 / view.scale;
      const hit = az.polygonPoints.findIndex(p => Math.hypot(ip.x - p.x, ip.y - p.y) < hitR);
      if (hit >= 0) { isDraggingPoint = hit; return; }
    }
    // Pan si zone fermée ou mode navigation
    if (!az || az.closed) {
      isPanning = true; panStart = { x: phys.x, y: phys.y };
    }
  });

  displayCanvas.addEventListener("mouseup", () => { isDraggingPoint = -1; isPanning = false; });
  displayCanvas.addEventListener("mouseleave", () => { isDraggingPoint = -1; isPanning = false; hoverNearFirst = false; });

  displayCanvas.addEventListener("click", (e) => {
    if (globalValidated) return;
    if (isDraggingPoint >= 0) return;
    const az = getActiveZone();
    if (!az || az.closed) return;
    const ip = screenToImg(e.clientX, e.clientY);
    const phys = physFromEvent(e);
    // Fermeture sur premier point
    if (az.polygonPoints.length >= 3) {
      const p0 = imgToPhys(az.polygonPoints[0].x, az.polygonPoints[0].y);
      if (distPhy(phys.x, phys.y, p0.x, p0.y) < CLOSE_TOL) { closeZone(az); return; }
    }
    az.polygonPoints.push({ x: ip.x, y: ip.y });
    renderDisplay(); renderUI();
  });

  displayCanvas.addEventListener("dblclick", (e) => {
    const az = getActiveZone();
    if (!az || az.closed || globalValidated) return;
    if (az.polygonPoints.length >= 3) { e.preventDefault(); closeZone(az); }
  });

  function handleKeyDown(ev) {
    if ((ev.ctrlKey || ev.metaKey) && ev.key === "z") {
      const az = getActiveZone();
      if (az && !az.closed && az.polygonPoints.length > 0) {
        az.polygonPoints.pop(); hoverNearFirst = false;
        renderDisplay(); renderUI();
      }
      ev.preventDefault();
    }
  }
  document.addEventListener("keydown", handleKeyDown);

  function closeZone(zone) {
    const v = validatePoly(zone.polygonPoints);
    if (!v.ok) { infoLabel.textContent = `⚠ ${v.error}`; infoLabel.style.color = "#c62828"; return; }
    zone.closed = true;
    hoverNearFirst = false;
    renderDisplay();
    renderUI();
  }

  // =========================================================================
  // UI SIMPLIFIÉE — 3 phases : dessin | bloc terminé | validé
  // =========================================================================
  const controls = document.createElement("div");
  controls.style.cssText = "padding:8px 0;max-width:700px;";

  // infoLabel : message de statut d'erreur (compatibilité avec closeZone)
  const infoLabel = document.createElement("div");
  infoLabel.style.cssText = "min-height:18px;font-size:12px;margin-bottom:4px;";
  controls.appendChild(infoLabel);

  // Zone de phase (reconstruite à chaque changement d'état)
  const phaseZone = document.createElement("div");
  phaseZone.style.cssText = "margin-bottom:8px;";
  controls.appendChild(phaseZone);

  // Résumé compact des blocs/toitures
  const summaryZone = document.createElement("div");
  summaryZone.style.cssText = "padding:6px 8px;background:#f8f8f8;border-radius:5px;font-size:11px;border:1px solid #e0e0e0;margin-bottom:6px;";
  controls.appendChild(summaryZone);

  // Boutons utilitaires mineurs
  const utilRow = document.createElement("div");
  utilRow.style.cssText = "display:flex;gap:4px;flex-wrap:wrap;border-top:1px solid #eee;padding-top:6px;";
  controls.appendChild(utilRow);
  [
    ["↩ Annuler", () => { const az = getActiveZone(); if (az && !az.closed && az.polygonPoints.length > 0) { az.polygonPoints.pop(); hoverNearFirst = false; renderDisplay(); renderUI(); } }],
    ["🗑 Effacer ce bloc", () => { const az = getActiveZone(); if (az) { az.polygonPoints = []; az.closed = false; hoverNearFirst = false; renderDisplay(); renderUI(); } }],
    ["🔍 Vue totale", () => { fitView(); renderDisplay(); }]
  ].forEach(([text, fn]) => {
    const b = document.createElement("button"); b.type = "button";
    b.style.cssText = "padding:4px 8px;font-size:11px;background:#f5f5f5;border:1px solid #ccc;border-radius:4px;cursor:pointer;color:#555;";
    b.textContent = text; b.addEventListener("click", fn); utilRow.appendChild(b);
  });
  const opLabel = document.createElement("label");
  opLabel.style.cssText = "display:flex;align-items:center;gap:4px;font-size:11px;color:#888;margin-left:4px;";
  opLabel.textContent = "Opc :";
  const opSlider = document.createElement("input");
  opSlider.type = "range"; opSlider.min = "20"; opSlider.max = "100";
  opSlider.value = String(Math.round(globalOpacity * 100)); opSlider.style.width = "55px";
  opSlider.addEventListener("input", () => { globalOpacity = Number(opSlider.value) / 100; renderDisplay(); });
  opLabel.appendChild(opSlider); utilRow.appendChild(opLabel);

  // =========================================================================
  // FONCTIONS UI : mkBtn, getPhase, helpers, renderUI, renderSummary
  function mkBtn(text, textColor, bgColor, border, onClick) {
    const btn = document.createElement("button"); btn.type = "button";
    btn.style.cssText = `display:block;width:100%;padding:10px 12px;margin-bottom:6px;border:2px solid ${border};background:${bgColor};color:${textColor};font-size:12px;font-weight:bold;border-radius:6px;cursor:pointer;text-align:left;`;
    btn.textContent = text; btn.addEventListener("click", onClick); return btn;
  }

  function getPhase() {
    if (globalValidated) return "validated";
    const az = getActiveZone();
    if (!az || az.closed) return "block_done";
    return "drawing";
  }

  function getRoofName(roofId) {
    const rm = panelLayout?.roofs || {};
    if (rm[roofId]?.name) return rm[roofId].name;
    const z = roofZones.find(x => x.roofId === roofId);
    if (z) { const m = z.name.match(/^(.+?)\s*—/); if (m) return m[1]; return z.name; }
    return roofId.replace("roof-", "Toiture ");
  }

  function getRoofTotal(roofId) {
    return safeNum((panelLayout?.roofs || {})[roofId]?.panelCount, totalPanelCount);
  }

  function getRoofUsed(roofId) {
    return roofZones.filter(z => z.roofId === roofId && z.closed)
      .reduce((s, z) => s + safeNum(z.panelCount, 0), 0);
  }

  function renderUI() {
    const phase = getPhase();
    phaseZone.innerHTML = "";
    infoLabel.textContent = "";

    if (phase === "drawing") {
      const az = getActiveZone();
      const n = az ? az.polygonPoints.length : 0;
      const header = document.createElement("div");
      header.style.cssText = "font-size:12px;font-weight:bold;color:#1565c0;margin-bottom:5px;";
      header.textContent = "✏ MODE DESSIN";
      const instr = document.createElement("div");
      instr.style.cssText = "font-size:12px;color:#1e3f34;padding:8px 10px;background:#e8f5e9;border-radius:5px;";
      if (n === 0) instr.textContent = "Cliquez autour de la zone de panneaux. Revenez sur ① pour fermer.";
      else if (n < 3) instr.textContent = `${n} point(s) — continuez (min 3). Revenez sur ① pour fermer.`;
      else { instr.textContent = `${n} points — Cliquez sur ① pour fermer le bloc.`; instr.style.background = "#fff8e1"; }
      phaseZone.appendChild(header); phaseZone.appendChild(instr);

    } else if (phase === "block_done") {
      const az = getActiveZone();
      const nDone = roofZones.filter(z => z.closed).length;
      const header = document.createElement("div");
      header.style.cssText = "font-size:12px;font-weight:bold;color:#2e7d32;padding:7px 10px;background:#e8f5e9;border-radius:5px;margin-bottom:8px;";
      header.textContent = `✓ BLOC ${nDone} TERMINÉ`;
      phaseZone.appendChild(header);

      const currentRoofId = az?.roofId || "roof-1";
      const roofName = getRoofName(currentRoofId);
      const remaining = Math.max(0, getRoofTotal(currentRoofId) - getRoofUsed(currentRoofId));
      const existingRoofIds = new Set(roofZones.map(z => z.roofId));
      const nextRoofs = Object.entries(panelLayout?.roofs || {}).filter(([id]) => !existingRoofIds.has(id));

      // Bouton 1 — autre bloc même toiture
      const btn1 = mkBtn(
        `＋ Autre bloc sur « ${roofName} »${remaining > 0 ? ` (${remaining} pan. restants)` : " — max atteint"}`,
        "#1565c0", "#e3f2fd", "#1565c0",
        () => {
          if (remaining <= 0) { infoLabel.textContent = "⚠ Tous les panneaux de cette toiture sont déjà placés."; infoLabel.style.color = "#c62828"; return; }
          addZone(`Bloc ${roofZones.filter(z => z.roofId === currentRoofId).length + 1} — ${roofName}`, remaining, null, currentRoofId);
          renderUI(); renderDisplay();
        }
      );
      if (remaining <= 0) { btn1.style.opacity = ".5"; btn1.style.cursor = "not-allowed"; }
      phaseZone.appendChild(btn1);

      // Bouton 2 — autre toiture : choix entre même photo ou nouveau point de vue
      const btn2Label = nextRoofs.length > 0
        ? `＋ Autre toiture (${nextRoofs.map(([, r]) => r.name || r.id).join(", ")})`
        : `＋ Autre toiture`;
      phaseZone.appendChild(mkBtn(btn2Label, "#7b1fa2", "#f3e5f5", "#7b1fa2", () => {
        // Afficher le dialogue de choix inline
        phaseZone.innerHTML = "";
        const dlg = document.createElement("div");
        dlg.style.cssText = "padding:10px;background:#f3e5f5;border-radius:8px;border:1px solid #ce93d8;";
        const dlgTitle = document.createElement("div");
        dlgTitle.style.cssText = "font-size:12px;font-weight:bold;color:#7b1fa2;margin-bottom:8px;";
        dlgTitle.textContent = "➕ AUTRE TOITURE — Choisir le point de vue";
        dlg.appendChild(dlgTitle);

        const btnMemePhoto = mkBtn("📷 Utiliser la photo actuelle (toiture visible sur cette vue)", "#1565c0", "#e3f2fd", "#1565c0", () => {
          // Même comportement qu'avant : ajouter une zone sur la photo actuelle
          if (nextRoofs.length > 0) {
            const [id, roof] = nextRoofs[0];
            addZone(roof.name || `Toiture ${existingRoofIds.size + 1}`, safeNum(roof.panelCount, totalPanelCount), null, id);
          } else {
            addZone(`Toiture ${existingRoofIds.size + 1}`, totalPanelCount, null, `roof-${Date.now()}`);
          }
          renderUI(); renderDisplay();
        });
        dlg.appendChild(btnMemePhoto);

        const btnNouvelleVue = mkBtn("🔄 Choisir une nouvelle vue Street View (autre angle de la maison)", "#7b1fa2", "#f3e5f5", "#7b1fa2", () => {
          // Déclencher le callback pour retour vers Street View
          if (typeof callbacks.onNewRoofView === "function") {
            // Sauvegarder l'état actuel avant de quitter
            saveResult(false);
            const nextRoofInfo = nextRoofs.length > 0
              ? { id: nextRoofs[0][0], name: nextRoofs[0][1].name, panelCount: safeNum(nextRoofs[0][1].panelCount, totalPanelCount) }
              : { id: `roof-${Date.now()}`, name: `Toiture ${existingRoofIds.size + 1}`, panelCount: totalPanelCount };
            callbacks.onNewRoofView(nextRoofInfo);
          } else {
            infoLabel.textContent = "⚠ Retour Street View non disponible dans ce contexte.";
            infoLabel.style.color = "#c62828";
            renderUI();
          }
        });
        dlg.appendChild(btnNouvelleVue);

        const btnAnnuler = document.createElement("button");
        btnAnnuler.type = "button";
        btnAnnuler.style.cssText = "font-size:11px;padding:4px 8px;background:#f5f5f5;border:1px solid #ccc;border-radius:4px;cursor:pointer;color:#555;margin-top:4px;";
        btnAnnuler.textContent = "↩ Annuler";
        btnAnnuler.addEventListener("click", () => renderUI());
        dlg.appendChild(btnAnnuler);

        phaseZone.appendChild(dlg);
      }));

      // Bouton 3 — terminer
      phaseZone.appendChild(mkBtn("✓ Terminer le photomontage", "#1b5e20", "#e8f5e9", "#1b5e20", () => {
        globalValidated = true; renderDisplay(); saveResult(false); renderUI();
      }));

    } else {
      // Phase validée
      const header = document.createElement("div");
      header.style.cssText = "font-size:12px;font-weight:bold;color:#2e7d32;padding:8px 10px;background:#e8f5e9;border-radius:5px;margin-bottom:8px;";
      header.textContent = "✅ PHOTOMONTAGE TERMINÉ";
      phaseZone.appendChild(header);
      const row = document.createElement("div"); row.style.cssText = "display:flex;gap:6px;";
      const editBtn = document.createElement("button"); editBtn.type = "button"; editBtn.className = "secondary-action";
      editBtn.textContent = "✏ Modifier";
      editBtn.addEventListener("click", () => { globalValidated = false; renderDisplay(); renderUI(); });
      const saveBtn2 = document.createElement("button"); saveBtn2.type = "button"; saveBtn2.className = "secondary-action";
      saveBtn2.textContent = "💾 Enregistrer";
      saveBtn2.addEventListener("click", () => saveResult(true));
      row.appendChild(editBtn); row.appendChild(saveBtn2); phaseZone.appendChild(row);
    }

    renderSummary();
  }

  function renderSummary() {
    summaryZone.innerHTML = "";
    if (roofZones.length === 0) return;
    const roofIds = [...new Set(roofZones.map(z => z.roofId))];
    roofIds.forEach(roofId => {
      const used = getRoofUsed(roofId);
      const total = getRoofTotal(roofId);
      const h = document.createElement("div");
      h.style.cssText = "font-weight:bold;color:#1e3f34;margin-bottom:2px;";
      h.textContent = `${getRoofName(roofId)} — ${used}/${total} panneaux`;
      summaryZone.appendChild(h);
      roofZones.filter(z => z.roofId === roofId).forEach(zone => {
        const row = document.createElement("div");
        row.style.cssText = `display:flex;align-items:center;gap:4px;padding:1px 4px;border-radius:3px;background:${zone.id === activeZoneId ? "#e8f5e9" : "transparent"};`;
        const info = document.createElement("span"); info.style.cssText = `flex:1;color:${zone.closed ? "#2e7d32" : "#f57c00"};`;
        info.textContent = `${zone.closed ? "✓" : "●"} ${zone.name} — ${zone.panelCount} pan.`;
        row.appendChild(info);
        if (!globalValidated) {
          const delB = document.createElement("button");
          delB.style.cssText = "font-size:9px;padding:1px 3px;background:#fce4ec;border:1px solid #f48fb1;border-radius:2px;cursor:pointer;";
          delB.textContent = "✕";
          delB.addEventListener("click", () => {
            const idx = roofZones.findIndex(z => z.id === zone.id);
            if (idx >= 0) roofZones.splice(idx, 1);
            if (activeZoneId === zone.id) activeZoneId = roofZones[roofZones.length - 1]?.id || null;
            if (roofZones.length === 0) addZone("Toiture 1", totalPanelCount, null, "roof-1");
            renderUI(); renderDisplay();
          });
          row.appendChild(delB);
        }
        summaryZone.appendChild(row);
      });
    });
  }

  // Aliases de compatibilité
  // Aliases de compatibilité
  function refreshZoneList() { renderSummary(); }
  function refreshAddZoneBtn() {}
  function updateInfoLabel() { renderUI(); }

  // =========================================================================
  // CHARGEMENT IMAGE
  // =========================================================================
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    const iw = img.width || 800, ih = img.height || 500;
    offBg.width = iw; offBg.height = ih;
    displayCanvas.width = Math.min(iw, 900);
    displayCanvas.height = Math.round(displayCanvas.width * ih / iw);
    offBgCtx.drawImage(img, 0, 0);
    wrapperOuter.style.width = `${displayCanvas.width}px`;
    wrapperOuter.style.height = `${displayCanvas.height}px`;
    fitView(); renderDisplay(); renderUI();
  };
  img.onerror = () => {
    offBg.width = 800; offBg.height = 500;
    offBgCtx.fillStyle = "#888"; offBgCtx.fillRect(0, 0, 800, 500);
    displayCanvas.width = 800; displayCanvas.height = 500;
    fitView(); renderDisplay(); renderUI();
  };
  if (baseImageDataUrl) img.src = baseImageDataUrl;

  // =========================================================================
  // EXPORT PROPRE (sans numéros de sommets)
  // =========================================================================
  function saveResult(showFeedback) {
    // Déléguer à la vraie implémentation ci-dessous (double déclaration héritée)
    return _saveResult(showFeedback);
  }
  function _saveResult(showFeedback) {
    const w = offBg.width || 800, h = offBg.height || 500;
    return; // Corps orphelin neutralisé — la vraie saveResult est déclarée ci-dessous
    if (roofZones.every(z => !z.closed) || roofZones.length === 0) {
      infoLabel.textContent = "⚠ Dessinez et fermez au moins une zone."; infoLabel.style.color = "#c62828"; return;
    }
    globalValidated = true;
    renderDisplay(); saveResult(false);
    infoLabel.textContent = "✅ Photomontage validé."; infoLabel.style.color = "#2e7d32";
  });
  const reopenBtn = document.createElement("button");
  reopenBtn.type = "button"; reopenBtn.className = "secondary-action"; reopenBtn.style.fontSize = "12px";
  reopenBtn.textContent = "✏ Modifier";
  reopenBtn.addEventListener("click", () => { globalValidated = false; renderDisplay(); infoLabel.style.color = "#1e3f34"; });
  const saveBtn = document.createElement("button");
  saveBtn.type = "button"; saveBtn.className = "secondary-action"; saveBtn.style.fontSize = "12px";
  saveBtn.textContent = "💾 Enregistrer";
  saveBtn.addEventListener("click", () => saveResult(true));
  actionRow.appendChild(validateBtn); actionRow.appendChild(reopenBtn); actionRow.appendChild(saveBtn);
  controls.appendChild(actionRow);

  // =========================================================================
  // MISE À JOUR DE LA LISTE DES ZONES
  // =========================================================================
  function refreshZoneList() {
    zoneListEl.innerHTML = "";
    roofZones.forEach(zone => {
      const row = document.createElement("div");
      row.style.cssText = `display:flex;align-items:center;gap:6px;padding:4px 6px;border-radius:4px;margin-bottom:3px;background:${zone.id===activeZoneId?"#e8f5e9":"#f5f5f5"};font-size:12px;`;
      const status = zone.closed ? "✓" : "●";
      const label = document.createElement("span");
      label.style.cssText = "flex:1;color:#1e3f34;";
      label.textContent = `${status} ${zone.name} — ${zone.panelCount} panneaux`;
      const editZBtn = document.createElement("button");
      editZBtn.type = "button"; editZBtn.style.cssText = "font-size:10px;padding:2px 5px;background:#e3f2fd;border:1px solid #90caf9;border-radius:3px;cursor:pointer;";
      editZBtn.textContent = "Modifier";
      editZBtn.addEventListener("click", () => { activeZoneId = zone.id; refreshZoneList(); refreshAddZoneBtn(); renderDisplay(); updateInfoLabel(); });
      const delZBtn = document.createElement("button");
      delZBtn.type = "button"; delZBtn.style.cssText = "font-size:10px;padding:2px 5px;background:#fce4ec;border:1px solid #f48fb1;border-radius:3px;cursor:pointer;";
      delZBtn.textContent = "✕";
      delZBtn.addEventListener("click", () => {
        const idx = roofZones.findIndex(z => z.id === zone.id);
        if (idx >= 0) roofZones.splice(idx, 1);
        if (activeZoneId === zone.id) activeZoneId = roofZones[roofZones.length - 1]?.id || null;
        if (roofZones.length === 0) addZone("Toiture 1", totalPanelCount, null);
        refreshZoneList(); refreshAddZoneBtn(); renderDisplay(); updateInfoLabel();
      });
      row.appendChild(label); row.appendChild(editZBtn); row.appendChild(delZBtn);
      zoneListEl.appendChild(row);
    });
  }

  function refreshAddZoneBtn() {
    const az = getActiveZone();
    const show = az && az.closed;
    addZoneBtn.style.display = show ? "" : "none";
    addZoneOnRoofBtn.style.display = show ? "" : "none";
  }

  function updateInfoLabel() {
    if (globalValidated) { infoLabel.textContent = "✅ Photomontage validé."; infoLabel.style.color = "#2e7d32"; return; }
    const az = getActiveZone();
    if (!az) { infoLabel.textContent = "Cliquez sur + Autre toiture pour ajouter une zone."; return; }
    if (az.closed) {
      infoLabel.textContent = `Zone "${az.name}" fermée (${az.polygonPoints.length} sommets). Ajustez ou validez.`;
      infoLabel.style.color = "#1e3f34";
    } else {
      const n = az.polygonPoints.length;
      infoLabel.textContent = n === 0 ? `Cliquez pour ajouter le 1er point de ${az.name}.` :
        n < 3 ? `${n} point(s) — continuez (min 3).` : `${n} points — clic sur ① pour fermer.`;
      infoLabel.style.color = "#1e3f34";
    }
  }

  // =========================================================================
  // CHARGEMENT IMAGE
  // =========================================================================
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    const iw = img.width || 800, ih = img.height || 500;
    offBg.width = iw; offBg.height = ih;
    displayCanvas.width = Math.min(iw, 900);
    displayCanvas.height = Math.round(displayCanvas.width * ih / iw);
    offBgCtx.drawImage(img, 0, 0);
    wrapperOuter.style.width = `${displayCanvas.width}px`;
    wrapperOuter.style.height = `${displayCanvas.height}px`;
    fitView(); renderDisplay(); refreshZoneList(); refreshAddZoneBtn();
  };
  img.onerror = () => {
    offBg.width = 800; offBg.height = 500;
    offBgCtx.fillStyle = "#888"; offBgCtx.fillRect(0, 0, 800, 500);
    displayCanvas.width = 800; displayCanvas.height = 500;
    fitView(); renderDisplay(); refreshZoneList(); refreshAddZoneBtn();
  };
  if (baseImageDataUrl) img.src = baseImageDataUrl;

  // =========================================================================
  // EXPORT PROPRE (sans numéros de sommets) — implémentation réelle
  // =========================================================================
  function _saveResult(showFeedback) {
    const w = offBg.width || 800, h = offBg.height || 500;
    const exp = document.createElement("canvas"); exp.width = w; exp.height = h;
    const expCtx = exp.getContext("2d");
    expCtx.drawImage(offBg, 0, 0);
    const wasV = globalValidated; globalValidated = true;
    const savedView = { ...view };
    view.scale = 1; view.tx = 0; view.ty = 0;
    // finalMode=true : photo+panneaux uniquement, sans contours ni étiquettes
    roofZones.forEach(zone => { if (zone.closed) drawZonePanels(expCtx, zone, false, true); });
    view.scale = savedView.scale; view.tx = savedView.tx; view.ty = savedView.ty;
    globalValidated = wasV;
    const dataUrl = exp.toDataURL("image/jpeg", 0.9);
    if (typeof callbacks.onSave === "function") {
      callbacks.onSave(dataUrl, [], roofZones, {
        totalPanelCount,
        roofZones: JSON.parse(JSON.stringify(roofZones)),
        validated: true,
        opacity: Math.round(globalOpacity * 100),
        layoutSource: panelLayout.source,
        layoutId: panelLayout.layoutId || null
      });
    }
    if (showFeedback) { infoLabel.textContent = `✅ Enregistré — ${totalPanelCount} panneaux`; infoLabel.style.color = "#2e7d32"; }
  }

  } // fin de la section fausse imbriquée — retour dans createDpPhotoMontage

  // Nettoyage
  const obs = new MutationObserver(() => { if (!container.isConnected) { document.removeEventListener("keydown", handleKeyDown); obs.disconnect(); } });
  obs.observe(document.body, { childList: true, subtree: true });

  updateInfoLabel(); refreshZoneList(); refreshAddZoneBtn();
  container.appendChild(wrapperOuter);
  container.appendChild(controls);

  return {
    getRoofZones: () => JSON.parse(JSON.stringify(roofZones)),
    getPanelCount: () => totalPanelCount,
    validate: () => { globalValidated = true; renderDisplay(); saveResult(false); },
    reopen: () => { globalValidated = false; renderDisplay(); },
    isValidated: () => globalValidated,
    exportClean: () => {
      const w = offBg.width || 800, h = offBg.height || 500;
      const exp = document.createElement("canvas"); exp.width = w; exp.height = h;
      const ctx = exp.getContext("2d"); ctx.drawImage(offBg, 0, 0);
      const sv = { ...view }; view.scale = 1; view.tx = 0; view.ty = 0;
      roofZones.forEach(z => { if (z.closed) drawZonePanels(ctx, z, false, true); });
      view.scale = sv.scale; view.tx = sv.tx; view.ty = sv.ty;
      return exp.toDataURL("image/jpeg", 0.9);
    }
  };
}


// ---------------------------------------------------------------------------
// ANNOTATIONS SIMPLES — Flèche + Texte sur tout document DP
// ---------------------------------------------------------------------------

/**
 * Crée un éditeur d'annotations (flèche + texte) sur une image DP.
 * Les annotations sont stockées en coordonnées IMAGE (indépendant du zoom).
 */
export function createSimpleAnnotationOverlay(container, baseImageDataUrl, initialAnnotations = [], callbacks = {}) {
  if (!container || !baseImageDataUrl) return null;

  let annotations = JSON.parse(JSON.stringify(initialAnnotations || []));
  let annCounter = annotations.reduce((mx, a) => Math.max(mx, Number(a.id?.split('-')[1] || 0)), 0);
  let tool = null; // "arrow" | "text" | null
  let arrowStart = null; // {x, y} en coords image — premier clic flèche
  let draggingAnnId = null, draggingOffsetX = 0, draggingOffsetY = 0;
  let selectedAnnId = null;

  const view = { scale: 1, tx: 0, ty: 0 };
  const MIN_SCALE = 0.15, MAX_SCALE = 12;

  const offBg = document.createElement("canvas");
  const offBgCtx = offBg.getContext("2d");
  const cvs = document.createElement("canvas");
  cvs.style.cssText = "display:block;touch-action:none;cursor:default;";
  const ctx = cvs.getContext("2d");

  const wrap = document.createElement("div");
  wrap.style.cssText = "overflow:hidden;border-radius:8px;background:#111;max-width:100%;";
  wrap.appendChild(cvs);

  function physFromEvent(e) {
    const r = cvs.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (cvs.width / r.width), y: (e.clientY - r.top) * (cvs.height / r.height) };
  }
  function imgFromEvent(e) {
    const ph = physFromEvent(e);
    return { x: (ph.x - view.tx) / view.scale, y: (ph.y - view.ty) / view.scale };
  }
  function imgToPhys(ix, iy) { return { x: ix * view.scale + view.tx, y: iy * view.scale + view.ty }; }
  function fitView() {
    if (!offBg.width || !offBg.height) return;
    const s = Math.min(cvs.width / offBg.width, cvs.height / offBg.height);
    view.scale = s; view.tx = (cvs.width - offBg.width * s) / 2; view.ty = (cvs.height - offBg.height * s) / 2;
  }

  function drawArrowHead(c, x1, y1, x2, y2, size = 10) {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    c.beginPath();
    c.moveTo(x2, y2);
    c.lineTo(x2 - size * Math.cos(angle - Math.PI / 6), y2 - size * Math.sin(angle - Math.PI / 6));
    c.lineTo(x2 - size * Math.cos(angle + Math.PI / 6), y2 - size * Math.sin(angle + Math.PI / 6));
    c.closePath(); c.fill();
  }

  function renderAnnotations() {
    ctx.clearRect(0, 0, cvs.width, cvs.height);
    ctx.save();
    ctx.translate(view.tx, view.ty);
    ctx.scale(view.scale, view.scale);
    if (offBg.width > 0) ctx.drawImage(offBg, 0, 0);

    annotations.forEach(ann => {
      const selected = ann.id === selectedAnnId;
      ctx.save();
      if (ann.type === "arrow") {
        ctx.strokeStyle = selected ? "#ff9800" : "#e53935";
        ctx.fillStyle = selected ? "#ff9800" : "#e53935";
        ctx.lineWidth = 2.5 / view.scale;
        ctx.beginPath(); ctx.moveTo(ann.x1, ann.y1); ctx.lineTo(ann.x2, ann.y2); ctx.stroke();
        drawArrowHead(ctx, ann.x1, ann.y1, ann.x2, ann.y2, 12 / view.scale);
        if (selected) {
          [{ x: ann.x1, y: ann.y1 }, { x: ann.x2, y: ann.y2 }].forEach(p => {
            ctx.beginPath(); ctx.arc(p.x, p.y, 6 / view.scale, 0, Math.PI * 2);
            ctx.fillStyle = "#ff9800"; ctx.fill();
          });
        }
      } else if (ann.type === "text") {
        const sz = Math.max(11, Math.round(14 / view.scale));
        ctx.font = `bold ${sz}px Arial`;
        ctx.fillStyle = "#fff";
        const m = ctx.measureText(ann.text || "");
        const pw = m.width + 10 / view.scale, ph = sz + 8 / view.scale;
        ctx.fillStyle = selected ? "#e65100" : "#1565c0";
        ctx.fillRect(ann.x - pw / 2, ann.y - ph / 2, pw, ph);
        ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(ann.text || "", ann.x, ann.y);
      }
      ctx.restore();
    });

    // Flèche en cours : afficher depuis arrowStart jusqu'au curseur
    ctx.restore();

    cvs.style.cursor = tool ? "crosshair" : (draggingAnnId ? "grabbing" : "default");
  }

  // Chargement image
  const img = new Image(); img.crossOrigin = "anonymous";
  img.onload = () => {
    offBg.width = img.width || 800; offBg.height = img.height || 500;
    cvs.width = Math.min(img.width, 800);
    cvs.height = Math.round(cvs.width * (img.height || 500) / (img.width || 800));
    offBgCtx.drawImage(img, 0, 0);
    wrap.style.width = `${cvs.width}px`; wrap.style.height = `${cvs.height}px`;
    fitView(); renderAnnotations();
  };
  img.src = baseImageDataUrl;

  // Zoom
  cvs.addEventListener("wheel", e => {
    e.preventDefault();
    const ph = physFromEvent(e);
    const f = e.deltaY < 0 ? 1.1 : 0.9;
    const ns = Math.max(MIN_SCALE, Math.min(MAX_SCALE, view.scale * f));
    view.tx = ph.x - (ph.x - view.tx) * ns / view.scale;
    view.ty = ph.y - (ph.y - view.ty) * ns / view.scale;
    view.scale = ns; renderAnnotations();
  }, { passive: false });

  let panStart = null;
  cvs.addEventListener("mousedown", e => {
    const ip = imgFromEvent(e);
    // Détecter click sur annotation existante
    const hit = annotations.slice().reverse().find(a => {
      if (a.type === "arrow") return Math.min(
        Math.hypot(ip.x - a.x1, ip.y - a.y1), Math.hypot(ip.x - a.x2, ip.y - a.y2)) < 15 / view.scale;
      if (a.type === "text") {
        const ctx2 = cvs.getContext("2d"); ctx2.font = `bold 14px Arial`;
        const w = ctx2.measureText(a.text || "").width / view.scale + 10 / view.scale;
        return Math.abs(ip.x - a.x) < w / 2 && Math.abs(ip.y - a.y) < 12 / view.scale;
      }
      return false;
    });
    if (hit && !tool) {
      draggingAnnId = hit.id; selectedAnnId = hit.id;
      draggingOffsetX = ip.x - (hit.type === "text" ? hit.x : hit.x1);
      draggingOffsetY = ip.y - (hit.type === "text" ? hit.y : hit.y1);
      renderAnnotations(); return;
    }
    if (!tool) { panStart = physFromEvent(e); selectedAnnId = null; renderAnnotations(); }
  });

  cvs.addEventListener("mousemove", e => {
    if (draggingAnnId) {
      const ip = imgFromEvent(e);
      const ann = annotations.find(a => a.id === draggingAnnId);
      if (ann) {
        if (ann.type === "text") { ann.x = ip.x - draggingOffsetX; ann.y = ip.y - draggingOffsetY; }
        else { const dx = ip.x - ann.x1 - draggingOffsetX, dy = ip.y - ann.y1 - draggingOffsetY; ann.x1 += dx; ann.y1 += dy; ann.x2 += dx; ann.y2 += dy; }
      }
      renderAnnotations(); return;
    }
    if (panStart && !tool) {
      const ph = physFromEvent(e);
      view.tx += ph.x - panStart.x; view.ty += ph.y - panStart.y;
      panStart = ph; renderAnnotations();
    }
  });

  cvs.addEventListener("mouseup", () => { draggingAnnId = null; panStart = null; });

  // Input inline pour saisie de texte (remplace prompt())
  function showInlineTextInput(clientX, clientY, onConfirm) {
    const existing = document.getElementById("dp-ann-text-input");
    if (existing) existing.remove();
    const inp = document.createElement("input");
    inp.id = "dp-ann-text-input";
    inp.type = "text";
    inp.placeholder = "Saisir le texte…";
    inp.style.cssText = `position:fixed;left:${clientX}px;top:${clientY}px;z-index:20000;padding:6px 10px;border:2px solid #e53935;border-radius:4px;font-size:14px;font-weight:bold;color:#e53935;background:#fff;min-width:200px;outline:none;box-shadow:0 2px 8px rgba(0,0,0,0.3);`;
    document.body.appendChild(inp);
    inp.focus();
    const finish = () => {
      const text = inp.value.trim();
      inp.remove();
      if (text) onConfirm(text);
    };
    inp.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); finish(); }
      if (e.key === "Escape") { inp.remove(); }
    });
    inp.addEventListener("blur", () => finish());
  }

  cvs.addEventListener("click", e => {
    if (!tool) return;
    const ip = imgFromEvent(e);
    if (tool === "arrow") {
      if (!arrowStart) { arrowStart = { x: ip.x, y: ip.y }; }
      else {
        const id = `ann-${++annCounter}`;
        annotations.push({ id, type: "arrow", x1: arrowStart.x, y1: arrowStart.y, x2: ip.x, y2: ip.y });
        arrowStart = null; selectedAnnId = id; renderAnnotations(); refreshToolbar();
      }
    } else if (tool === "text") {
      // Input inline à la position du clic
      showInlineTextInput(e.clientX, e.clientY, (text) => {
        const id = `ann-${++annCounter}`;
        annotations.push({ id, type: "text", x: ip.x, y: ip.y, text });
        selectedAnnId = id; renderAnnotations(); refreshToolbar();
      });
    }
  });

  // =========================================================================
  // BARRE D'OUTILS ANNOTATION
  // =========================================================================
  const toolbar = document.createElement("div");
  toolbar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;padding:6px 0;align-items:center;";

  function refreshToolbar() {
    Array.from(toolbar.querySelectorAll("button[data-tool]")).forEach(b => {
      b.style.fontWeight = b.dataset.tool === tool ? "bold" : "normal";
      b.style.background = b.dataset.tool === tool ? "#e8f5e9" : "";
    });
    toolbar.querySelector(".ann-del-btn").disabled = !selectedAnnId;
    toolbar.querySelector(".ann-cancel-btn").disabled = !tool;
  }

  [
    ["🏹 Flèche", "arrow"],
    ["🔤 Texte", "text"]
  ].forEach(([label, t]) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "secondary-action"; b.style.fontSize = "12px";
    b.textContent = label; b.dataset.tool = t;
    b.addEventListener("click", () => { tool = tool === t ? null : t; arrowStart = null; selectedAnnId = null; renderAnnotations(); refreshToolbar(); });
    toolbar.appendChild(b);
  });

  const delBtn = document.createElement("button");
  delBtn.type = "button"; delBtn.className = "secondary-action"; delBtn.style.fontSize = "12px";
  delBtn.textContent = "🗑 Supprimer"; delBtn.className += " ann-del-btn";
  delBtn.addEventListener("click", () => {
    if (selectedAnnId) {
      annotations = annotations.filter(a => a.id !== selectedAnnId);
      selectedAnnId = null; renderAnnotations(); refreshToolbar();
    }
  });
  toolbar.appendChild(delBtn);

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button"; cancelBtn.className = "secondary-action ann-cancel-btn"; cancelBtn.style.fontSize = "12px";
  cancelBtn.textContent = "✕ Annuler outil";
  cancelBtn.addEventListener("click", () => { tool = null; arrowStart = null; selectedAnnId = null; renderAnnotations(); refreshToolbar(); });
  toolbar.appendChild(cancelBtn);

  const saveAnnBtn = document.createElement("button");
  saveAnnBtn.type = "button"; saveAnnBtn.className = "primary-action"; saveAnnBtn.style.fontSize = "12px";
  saveAnnBtn.textContent = "💾 Enregistrer annotations";
  saveAnnBtn.addEventListener("click", () => {
    // Export : image + annotations fusionnées
    const exp = document.createElement("canvas"); exp.width = offBg.width || 800; exp.height = offBg.height || 500;
    const ec = exp.getContext("2d"); ec.drawImage(offBg, 0, 0);
    const sv = { ...view }; view.scale = 1; view.tx = 0; view.ty = 0;
    annotations.forEach(ann => {
      ec.save();
      if (ann.type === "arrow") {
        ec.strokeStyle = "#e53935"; ec.fillStyle = "#e53935"; ec.lineWidth = 2.5;
        ec.beginPath(); ec.moveTo(ann.x1, ann.y1); ec.lineTo(ann.x2, ann.y2); ec.stroke();
        drawArrowHead(ec, ann.x1, ann.y1, ann.x2, ann.y2, 12);
      } else if (ann.type === "text") {
        ec.font = "bold 14px Arial";
        const m = ec.measureText(ann.text || ""); const pw = m.width + 10, ph = 22;
        ec.fillStyle = "#1565c0"; ec.fillRect(ann.x - pw/2, ann.y - ph/2, pw, ph);
        ec.fillStyle = "#fff"; ec.textAlign = "center"; ec.textBaseline = "middle";
        ec.fillText(ann.text || "", ann.x, ann.y);
      }
      ec.restore();
    });
    view.scale = sv.scale; view.tx = sv.tx; view.ty = sv.ty;
    const annotatedUrl = exp.toDataURL("image/jpeg", 0.9);
    if (typeof callbacks.onSave === "function") callbacks.onSave(annotatedUrl, JSON.parse(JSON.stringify(annotations)));
    saveAnnBtn.textContent = "✅ Sauvegardé";
    setTimeout(() => { saveAnnBtn.textContent = "💾 Enregistrer annotations"; }, 2000);
  });
  toolbar.appendChild(saveAnnBtn);

  refreshToolbar();
  container.appendChild(wrap);
  container.appendChild(toolbar);

  return {
    getAnnotations: () => JSON.parse(JSON.stringify(annotations)),
    setAnnotations: (anns) => { annotations = JSON.parse(JSON.stringify(anns || [])); renderAnnotations(); }
  };
}

// ---------------------------------------------------------------------------
// BUILDERS CLIENT-SIDE — DP1, DP2, DP4, DP7, DP8, DP11
// ---------------------------------------------------------------------------

const DP_CANVAS_W = 794; // A4 landscape px (72dpi)
const DP_CANVAS_H = 595;

function makeDpCanvas(w = DP_CANVAS_W, h = DP_CANVAS_H) {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  return cv;
}

function drawDpFrame(ctx, title, dossier) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  // Bordure
  ctx.strokeStyle = "#1e3f34"; ctx.lineWidth = 3;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.lineWidth = 1; ctx.strokeRect(14, 14, w - 28, h - 28);
  // En-tête
  ctx.fillStyle = "#1e3f34"; ctx.fillRect(14, 14, w - 28, 50);
  ctx.fillStyle = "#fff"; ctx.font = "bold 16px Arial"; ctx.textAlign = "center";
  ctx.fillText(title, w / 2, 45);
  // Cartouche bas
  ctx.fillStyle = "#f5f5f5"; ctx.fillRect(14, h - 60, w - 28, 46);
  ctx.strokeStyle = "#1e3f34"; ctx.lineWidth = 1; ctx.strokeRect(14, h - 60, w - 28, 46);
  const client = dossier?.clientSnapshot || {};
  const ref = dossier?.reference || dossier?.quoteSnapshot?.reference || "-";
  ctx.fillStyle = "#333"; ctx.font = "10px Arial"; ctx.textAlign = "left";
  ctx.fillText(`Référence : ${ref}`, 20, h - 43);
  ctx.fillText(`Client : ${client.fullName || "-"}`, 20, h - 30);
  ctx.fillText(`Chantier : ${client.address || "-"}, ${client.postalCode || ""} ${client.city || ""}`, 20, h - 17);
  ctx.textAlign = "right";
  ctx.fillText(`SCTD Solar Study Pro — ${new Date().toLocaleDateString("fr-FR")}`, w - 20, h - 17);
}

function drawNorthArrow(ctx, x, y, size = 28) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = "#1e3f34"; ctx.fillStyle = "#1e3f34"; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(0, -size); ctx.lineTo(size * 0.3, size * 0.4);
  ctx.lineTo(0, 0); ctx.lineTo(-size * 0.3, size * 0.4); ctx.closePath();
  ctx.fill();
  ctx.font = `bold ${Math.round(size * 0.6)}px Arial`; ctx.textAlign = "center"; ctx.textBaseline = "bottom";
  ctx.fillText("N", 0, -size - 4);
  ctx.restore();
}

/**
 * DP1 — Plan de situation.
 * Génère une image Canvas avec localisation GPS et informations du chantier.
 */
export function buildDpDocumentDP1(dossier) {
  const cv = makeDpCanvas();
  const ctx = cv.getContext("2d");
  drawDpFrame(ctx, "DP1 — PLAN DE SITUATION", dossier);

  const geo = dossier?.dpGeoContext || {};
  const catData = dossier?.cadastralData || {};
  const lat = safeNum(geo.gpsLatitude || catData.latitude, 0);
  const lng = safeNum(geo.gpsLongitude || catData.longitude, 0);
  const client = dossier?.clientSnapshot || {};
  const qs = dossier?.quoteSnapshot || {};
  const w = cv.width, h = cv.height;

  // Zone carte (placeholder avec lignes de repère)
  const mapX = 20, mapY = 72, mapW = w * 0.58, mapH = h - 140;
  ctx.fillStyle = "#e8f4ea"; ctx.fillRect(mapX, mapY, mapW, mapH);
  ctx.strokeStyle = "#b0c4b8"; ctx.lineWidth = 1; ctx.strokeRect(mapX, mapY, mapW, mapH);

  // Grille de fond
  ctx.strokeStyle = "#d0e0d4"; ctx.lineWidth = 0.5;
  for (let x = mapX; x < mapX + mapW; x += 30) { ctx.beginPath(); ctx.moveTo(x, mapY); ctx.lineTo(x, mapY + mapH); ctx.stroke(); }
  for (let y = mapY; y < mapY + mapH; y += 30) { ctx.beginPath(); ctx.moveTo(mapX, y); ctx.lineTo(mapX + mapW, y); ctx.stroke(); }

  // Marqueur chantier
  const mx = mapX + mapW / 2, my = mapY + mapH / 2;
  ctx.fillStyle = "#e53935"; ctx.beginPath(); ctx.arc(mx, my, 10, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(mx, my, 5, 0, Math.PI * 2); ctx.fill();
  // Légende chantier
  ctx.fillStyle = "#1e3f34"; ctx.font = "bold 11px Arial"; ctx.textAlign = "center";
  ctx.fillText("● Site du projet", mx, my - 16);

  // Voies schématiques
  ctx.strokeStyle = "#b0b0b0"; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(mapX, my); ctx.lineTo(mapX + mapW, my); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(mx, mapY); ctx.lineTo(mx, mapY + mapH); ctx.stroke();

  drawNorthArrow(ctx, mapX + mapW - 30, mapY + 35, 22);

  // Échelle
  ctx.fillStyle = "#1e3f34"; ctx.fillRect(mapX + 10, mapY + mapH - 22, 80, 8);
  ctx.fillStyle = "#fff"; ctx.fillRect(mapX + 10, mapY + mapH - 22, 40, 8);
  ctx.font = "9px Arial"; ctx.fillStyle = "#333"; ctx.textAlign = "center";
  ctx.fillText("← 500 m →", mapX + 50, mapY + mapH - 26);

  // Panneau info droite
  const ix = mapX + mapW + 16, iy = mapY, iw = w - ix - 16, ih = mapH;
  ctx.fillStyle = "#f9f9f9"; ctx.fillRect(ix, iy, iw, ih);
  ctx.strokeStyle = "#ddd"; ctx.lineWidth = 1; ctx.strokeRect(ix, iy, iw, ih);

  const lines = [
    ["LOCALISATION DU PROJET", true],
    ["", false],
    ["Adresse du chantier :", true],
    [client.address || "-", false],
    [`${client.postalCode || ""} ${client.city || ""}`, false],
    ["", false],
    ["Coordonnées GPS :", true],
    [lat ? `Lat : ${lat.toFixed(6)}` : "Non disponibles", false],
    [lng ? `Lng : ${lng.toFixed(6)}` : "", false],
    ["", false],
    ["Parcelle cadastrale :", true],
    [catData.section ? `Section ${catData.section} n°${catData.number}` : (geo.parcelSection ? `Section ${geo.parcelSection} n°${geo.parcelNumber}` : "-"), false],
    [catData.surface ? `Surface : ${catData.surface} m²` : "", false],
    ["", false],
    ["Installation projetée :", true],
    [`${qs.panelCount || "?"} panneaux photovoltaïques`, false],
    [`Puissance : ${qs.powerKwc || "?".replace(".", ",")} kWc`, false],
    [qs.panelLabel && qs.panelLabel !== "-" ? qs.panelLabel.substring(0, 35) : "", false]
  ];

  let lineY = iy + 18;
  lines.forEach(([text, bold]) => {
    if (!text) { lineY += 6; return; }
    ctx.font = bold ? `bold 10px Arial` : "10px Arial";
    ctx.fillStyle = bold ? "#1e3f34" : "#333";
    ctx.textAlign = "left";
    // Word-wrap simple
    const words = String(text).split(" ");
    let line = "";
    words.forEach(word => {
      const test = line + (line ? " " : "") + word;
      if (ctx.measureText(test).width > iw - 12) {
        ctx.fillText(line, ix + 8, lineY); lineY += 13; line = word;
      } else { line = test; }
    });
    if (line) { ctx.fillText(line, ix + 8, lineY); lineY += 13; }
  });

  return { dataUrl: cv.toDataURL("image/jpeg", 0.92), status: "GENERATED", generatedAt: new Date().toISOString(), source: "client-side-canvas" };
}

/**
 * DP2 — Plan de masse cadastral.
 * Génère un plan avec la parcelle cadastrale et la localisation du projet.
 */
export function buildDpDocumentDP2(dossier) {
  const cv = makeDpCanvas();
  const ctx = cv.getContext("2d");
  drawDpFrame(ctx, "DP2 — PLAN DE MASSE CADASTRAL", dossier);

  const geo = dossier?.dpGeoContext || {};
  const catData = dossier?.cadastralData || {};
  const w = cv.width, h = cv.height;
  const mapX = 20, mapY = 72, mapW = w * 0.68, mapH = h - 140;

  // Fond de parcelle
  ctx.fillStyle = "#f0f7f0"; ctx.fillRect(mapX, mapY, mapW, mapH);
  ctx.strokeStyle = "#aac4aa"; ctx.lineWidth = 1; ctx.strokeRect(mapX, mapY, mapW, mapH);

  const parcelGeom = geo.selectedParcelGeometry || geo.cadastralParcels?.[0]?.geometry;
  const hasGeom = parcelGeom && typeof parcelGeom === "object";

  if (hasGeom) {
    // Convertir les coordonnées GeoJSON en pixels canvas
    let coords = [];
    if (parcelGeom.type === "Polygon" && Array.isArray(parcelGeom.coordinates?.[0])) {
      coords = parcelGeom.coordinates[0];
    } else if (parcelGeom.type === "MultiPolygon" && Array.isArray(parcelGeom.coordinates?.[0]?.[0])) {
      coords = parcelGeom.coordinates[0][0];
    }
    if (coords.length >= 3) {
      const lngs = coords.map(c => c[0]), lats = coords.map(c => c[1]);
      const minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
      const minLat = Math.min(...lats), maxLat = Math.max(...lats);
      const pad = 20;
      const scaleX = (mapW - pad * 2) / Math.max(maxLng - minLng, 0.0001);
      const scaleY = (mapH - pad * 2) / Math.max(maxLat - minLat, 0.0001);
      const scale = Math.min(scaleX, scaleY);
      const offX = mapX + pad + (mapW - pad * 2 - (maxLng - minLng) * scale) / 2;
      const offY = mapY + pad + (mapH - pad * 2 - (maxLat - minLat) * scale) / 2;
      const toCanvas = ([lng, lat]) => ({
        x: offX + (lng - minLng) * scale,
        y: offY + (maxLat - lat) * scale
      });
      // Parcelle
      ctx.beginPath();
      const first = toCanvas(coords[0]);
      ctx.moveTo(first.x, first.y);
      coords.slice(1).forEach(c => { const p = toCanvas(c); ctx.lineTo(p.x, p.y); });
      ctx.closePath();
      ctx.fillStyle = "rgba(76,175,80,0.15)"; ctx.fill();
      ctx.strokeStyle = "#2e7d32"; ctx.lineWidth = 2; ctx.stroke();
      // Centroïde + marqueur
      const cx = coords.reduce((s, c) => s + c[0], 0) / coords.length;
      const cy2 = coords.reduce((s, c) => s + c[1], 0) / coords.length;
      const center = toCanvas([cx, cy2]);
      ctx.fillStyle = "#e53935"; ctx.beginPath(); ctx.arc(center.x, center.y, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = "bold 9px Arial"; ctx.textAlign = "center"; ctx.fillText("P", center.x, center.y + 3);
    }
  } else {
    // Placeholder quand la géométrie n'est pas disponible
    ctx.fillStyle = "#ccc"; ctx.fillRect(mapX + 40, mapY + 40, mapW - 80, mapH - 80);
    ctx.fillStyle = "#666"; ctx.font = "12px Arial"; ctx.textAlign = "center";
    ctx.fillText("Géométrie parcelle non disponible", mapX + mapW / 2, mapY + mapH / 2);
    ctx.fillText("Section " + (geo.parcelSection || catData.section || "?") + " n°" + (geo.parcelNumber || catData.number || "?"), mapX + mapW / 2, mapY + mapH / 2 + 20);
  }

  drawNorthArrow(ctx, mapX + mapW - 28, mapY + 32, 20);

  // Info droite
  const ix = mapX + mapW + 16, iy = mapY;
  ctx.fillStyle = "#f9f9f9"; ctx.fillRect(ix, iy, w - ix - 16, mapH);
  ctx.strokeStyle = "#ddd"; ctx.lineWidth = 1; ctx.strokeRect(ix, iy, w - ix - 16, mapH);
  let lineY = iy + 18;
  const infoLines = [
    ["RÉFÉRENCES CADASTRALES", true],
    ["", false],
    ["Section :", true], [geo.parcelSection || catData.section || "-", false],
    ["Numéro :", true], [geo.parcelNumber || catData.number || "-", false],
    ["Surface :", true], [(geo.parcelArea || catData.surface) ? `${geo.parcelArea || catData.surface} m²` : "-", false],
    ["", false],
    ["PROJET", true],
    ["", false],
    ["Installation :", true],
    [`${dossier?.quoteSnapshot?.panelCount || "?"} panneaux`, false],
    [`${dossier?.quoteSnapshot?.powerKwc || "?"} kWc`, false],
    ["", false],
    ["Source cadastre :", true],
    ["cadastre.data.gouv.fr", false]
  ];
  infoLines.forEach(([text, bold]) => {
    if (!text) { lineY += 6; return; }
    ctx.font = bold ? "bold 10px Arial" : "10px Arial";
    ctx.fillStyle = bold ? "#1e3f34" : "#333"; ctx.textAlign = "left";
    ctx.fillText(text, ix + 8, lineY); lineY += 13;
  });

  return { dataUrl: cv.toDataURL("image/jpeg", 0.92), status: "GENERATED", generatedAt: new Date().toISOString(), source: "client-side-canvas" };
}

/**
 * DP4 — Plan des toitures et implantation des panneaux.
 * Génère un plan schématique depuis les données V41.
 */
export function buildDpDocumentDP4(dossier) {
  const cv = makeDpCanvas();
  const ctx = cv.getContext("2d");
  drawDpFrame(ctx, "DP4 — PLAN DES TOITURES ET IMPLANTATION DES PANNEAUX", dossier);

  const geo = dossier?.dpGeoContext || {};
  const qs = dossier?.quoteSnapshot || {};
  const roofGeoms = Array.isArray(geo.roofGeometries) ? geo.roofGeometries : [];
  const w = cv.width, h = cv.height;
  const drawArea = { x: 20, y: 72, w: w * 0.68, h: h - 140 };
  const pad = 30;

  ctx.fillStyle = "#f5f5f5"; ctx.fillRect(drawArea.x, drawArea.y, drawArea.w, drawArea.h);
  ctx.strokeStyle = "#ccc"; ctx.lineWidth = 1; ctx.strokeRect(drawArea.x, drawArea.y, drawArea.w, drawArea.h);

  const panelCount = safeNum(qs.panelCount, 12);

  if (roofGeoms.length > 0) {
    // Dessiner les toitures réelles depuis les géométries
    const allPoints = roofGeoms.flatMap(r => {
      const pts = r.pointsLatLng || r.points || [];
      return pts.map(p => ({ lat: Number(p.lat ?? p[0]), lng: Number(p.lng ?? p.lon ?? p[1]) }));
    });
    if (allPoints.length >= 2) {
      const minLat = Math.min(...allPoints.map(p => p.lat));
      const maxLat = Math.max(...allPoints.map(p => p.lat));
      const minLng = Math.min(...allPoints.map(p => p.lng));
      const maxLng = Math.max(...allPoints.map(p => p.lng));
      const scaleX = (drawArea.w - pad * 2) / Math.max(maxLng - minLng, 0.00001);
      const scaleY = (drawArea.h - pad * 2) / Math.max(maxLat - minLat, 0.00001);
      const scale = Math.min(scaleX, scaleY);
      const colors = ["#1565c0", "#2e7d32", "#6a1b9a", "#e65100", "#00695c"];
      roofGeoms.forEach((roof, ri) => {
        const pts = (roof.pointsLatLng || roof.points || []).map(p => ({
          x: drawArea.x + pad + (Number(p.lng ?? p.lon ?? p[1]) - minLng) * scale,
          y: drawArea.y + pad + (maxLat - Number(p.lat ?? p[0])) * scale
        }));
        if (pts.length < 2) return;
        ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
        pts.slice(1).forEach(p => ctx.lineTo(p.x, p.y));
        ctx.closePath();
        ctx.fillStyle = `${colors[ri % colors.length]}20`; ctx.fill();
        ctx.strokeStyle = colors[ri % colors.length]; ctx.lineWidth = 2; ctx.stroke();
        const cx2 = pts.reduce((s, p) => s + p.x, 0) / pts.length;
        const cy2 = pts.reduce((s, p) => s + p.y, 0) / pts.length;
        ctx.fillStyle = colors[ri % colors.length]; ctx.font = "bold 11px Arial"; ctx.textAlign = "center";
        ctx.fillText(`T${ri + 1}`, cx2, cy2);
      });
    }
  } else {
    // Vue schématique générique basée sur le nombre de panneaux
    const cols = Math.ceil(Math.sqrt(panelCount));
    const rows = Math.ceil(panelCount / cols);
    const pW = Math.min(40, (drawArea.w - pad * 2) / cols - 3);
    const pH = Math.round(pW * 1.74);
    const totalW = cols * pW + (cols - 1) * 3;
    const totalH = rows * pH + (rows - 1) * 3;
    const startX = drawArea.x + (drawArea.w - totalW) / 2;
    const startY = drawArea.y + (drawArea.h - totalH) / 2;

    // Contour toiture
    ctx.fillStyle = "rgba(30,63,52,0.08)"; ctx.fillRect(startX - 15, startY - 15, totalW + 30, totalH + 30);
    ctx.strokeStyle = "#1e3f34"; ctx.lineWidth = 2; ctx.strokeRect(startX - 15, startY - 15, totalW + 30, totalH + 30);

    ctx.fillStyle = "#1a1a2e";
    let idx = 0;
    for (let r = 0; r < rows && idx < panelCount; r++) {
      for (let c = 0; c < cols && idx < panelCount; c++) {
        ctx.fillRect(startX + c * (pW + 3), startY + r * (pH + 3), pW, pH);
        ctx.strokeStyle = "#4455aa"; ctx.lineWidth = 0.5; ctx.strokeRect(startX + c * (pW + 3), startY + r * (pH + 3), pW, pH);
        idx++;
      }
    }
    ctx.fillStyle = "#1e3f34"; ctx.font = "bold 11px Arial"; ctx.textAlign = "center";
    ctx.fillText(`${panelCount} panneaux — ${cols}×${rows}`, drawArea.x + drawArea.w / 2, startY - 22);
  }

  drawNorthArrow(ctx, drawArea.x + drawArea.w - 28, drawArea.y + 32, 20);

  // Légende droite
  const ix = drawArea.x + drawArea.w + 16, iy = drawArea.y;
  ctx.fillStyle = "#f9f9f9"; ctx.fillRect(ix, iy, w - ix - 16, drawArea.h);
  ctx.strokeStyle = "#ddd"; ctx.lineWidth = 1; ctx.strokeRect(ix, iy, w - ix - 16, drawArea.h);
  let lY = iy + 18;
  const legend = [
    ["DONNÉES INSTALLATION", true],
    ["", false],
    [`Panneaux : ${panelCount}`, false],
    [`Puissance : ${qs.powerKwc || "?"} kWc`, false],
    [qs.panelLabel && qs.panelLabel !== "-" ? qs.panelLabel.substring(0, 30) : "", false],
    ["", false],
    ["Dimensions panneau :", true],
    [qs.panelWidthM ? `${qs.panelWidthM} × ${qs.panelHeightM} m` : "Voir DP11", false],
    ["", false],
    ["Toitures :", true],
    [roofGeoms.length ? `${roofGeoms.length} toiture(s)` : "1 toiture (schématique)", false],
    ["", false],
    ["Orientation :", true], ["Voir étude", false],
    ["Inclinaison :", true], ["Voir étude", false]
  ];
  legend.forEach(([text, bold]) => {
    if (!text) { lY += 6; return; }
    ctx.font = bold ? "bold 10px Arial" : "10px Arial";
    ctx.fillStyle = bold ? "#1e3f34" : "#333"; ctx.textAlign = "left";
    ctx.fillText(text, ix + 8, lY); lY += 13;
  });

  return { dataUrl: cv.toDataURL("image/jpeg", 0.92), status: "GENERATED", generatedAt: new Date().toISOString(), source: "client-side-canvas" };
}

/**
 * DP7 — Photo proche (Street View ou chargée).
 * Encapsule la photo existante comme artefact DP.
 */
export function buildDpDocumentDP7(photo) {
  if (!photo?.dataUrl) return null;
  const dataUrl = String(photo.dataUrl).startsWith("data:") ? photo.dataUrl : `data:image/jpeg;base64,${photo.dataUrl}`;
  return { dataUrl, status: "GENERATED", generatedAt: new Date().toISOString(), source: photo.source || "streetview", captureData: { lat: photo.latitude, lng: photo.longitude, heading: photo.heading, pitch: photo.pitch } };
}

/**
 * DP8 — Photo lointaine.
 */
export function buildDpDocumentDP8(photo) {
  if (!photo?.dataUrl) return null;
  const dataUrl = String(photo.dataUrl).startsWith("data:") ? photo.dataUrl : `data:image/jpeg;base64,${photo.dataUrl}`;
  return { dataUrl, status: "GENERATED", generatedAt: new Date().toISOString(), source: photo.source || "streetview" };
}

/**
 * DP6 — Photomontage (image validée par l'utilisateur).
 */
export function buildDpDocumentDP6(montageDataUrl, metadata = {}) {
  if (!montageDataUrl) return null;
  return { dataUrl: montageDataUrl, status: "GENERATED", generatedAt: new Date().toISOString(), source: "photomontage", panelCount: metadata.panelCount, polygonPoints: metadata.polygonPoints, label: metadata.label };
}

/**
 * Génère DP6 à partir de plusieurs photomontages.
 * Retourne un tableau de documents (une entrée par vue si plusieurs).
 */
export function buildDpDocumentsDP6Multiple(dp6Montages = []) {
  const validated = dp6Montages.filter(m => m?.dataUrl);
  if (validated.length === 0) return [];
  return validated.map((m, i) => ({
    dataUrl: m.dataUrl,
    status: "GENERATED",
    generatedAt: new Date().toISOString(),
    source: "photomontage",
    panelCount: m.panelCount,
    label: m.label || (m.roofId ? `Vue ${i + 1} — ${m.roofId}` : `Vue ${i + 1}`),
    montageIndex: m.montageIndex || i,
    roofId: m.roofId || null
  }));
}

/**
 * DP11 — Fiche technique panneau.
 * Cherche le PDF de fiche technique depuis les documents du dossier,
 * ou crée un placeholder structuré avec les données produit.
 */
export function buildDpDocumentDP11(dossier) {
  const docs = Array.isArray(dossier?.technicalDocuments) ? dossier.technicalDocuments : [];
  const sheet = docs.find(d => /fiche|datasheet|module|panneau|panel/i.test(String(d?.name || d?.type || d?.title || "")));
  if (sheet) {
    return { dataUrl: sheet.dataUrl || sheet.url || null, status: "GENERATED", generatedAt: new Date().toISOString(), source: "technical-documents", documentName: sheet.name || sheet.title || "fiche-technique.pdf", productId: sheet.productId };
  }
  // Placeholder Canvas si pas de PDF
  const qs = dossier?.quoteSnapshot || {};
  const dim = dossier?.resolvedTechnicalData?.panelDimensions || {};
  const cv = makeDpCanvas();
  const ctx = cv.getContext("2d");
  drawDpFrame(ctx, "DP11 — FICHE TECHNIQUE PANNEAU PHOTOVOLTAÏQUE", dossier);
  const w = cv.width, h = cv.height;
  ctx.fillStyle = "#fff"; ctx.fillRect(20, 72, w - 40, h - 140);
  let lY = 100;
  const lines = [
    ["PANNEAU SOLAIRE — CARACTÉRISTIQUES", true, 14],
    ["", false, 10],
    [`Marque / Modèle : ${qs.panelLabel && qs.panelLabel !== "-" ? qs.panelLabel : "Non spécifié"}`, false, 12],
    [`Puissance nominale : ${qs.panelCount && qs.powerKwc ? Math.round(qs.powerKwc * 1000 / qs.panelCount) : "?"} Wc`, false, 12],
    [`Dimensions : ${dim.panelWidthM || qs.panelWidthM || "?"} × ${dim.panelHeightM || qs.panelHeightM || "?"} m`, false, 12],
    [`Épaisseur : ${dim.panelThicknessM || "0,030"} m`, false, 12],
    ["", false, 10],
    ["INSTALLATION", true, 13],
    ["", false, 10],
    [`Nombre de panneaux : ${qs.panelCount || "?"}`, false, 12],
    [`Puissance totale : ${qs.powerKwc || "?"} kWc`, false, 12],
    ["", false, 10],
    ["⚠ Pour la fiche technique complète, joindre le document PDF du fabricant.", false, 11]
  ];
  lines.forEach(([text, bold, size]) => {
    if (!text) { lY += 10; return; }
    ctx.font = `${bold ? "bold " : ""}${size}px Arial`;
    ctx.fillStyle = bold ? "#1e3f34" : "#333"; ctx.textAlign = "left";
    ctx.fillText(text, 40, lY); lY += size + 8;
  });
  return { dataUrl: cv.toDataURL("image/jpeg", 0.92), status: "GENERATED", generatedAt: new Date().toISOString(), source: "client-side-canvas", note: "Joindre la fiche technique PDF du fabricant." };
}

/**
 * Lance la génération client-side de toutes les pièces DP disponibles.
 * Stocke les artefacts dans dossier.generated.dpPiecesStatus[PIECE].
 */
export function buildAllDpDocumentsClientSide(dossier, svCaptures = {}) {
  const gen = dossier.generated = dossier.generated || {};
  gen.dpPiecesStatus = gen.dpPiecesStatus || {};
  const results = {};

  const set = (piece, result) => {
    if (!result) return;
    gen.dpPiecesStatus[piece] = {
      ...(gen.dpPiecesStatus[piece] || {}),
      status: "GENERATED",
      dataUrl: result.dataUrl || null,
      generatedAt: result.generatedAt,
      source: result.source,
      ...(result.documentName ? { documentName: result.documentName } : {}),
      ...(result.note ? { note: result.note } : {}),
      ...(result.polygonPoints ? { polygonPoints: result.polygonPoints } : {})
    };
    results[piece] = result;
  };

  try { set("DP1", buildDpDocumentDP1(dossier)); } catch (e) { console.warn("[DP] DP1 build error:", e); }
  try { set("DP2", buildDpDocumentDP2(dossier)); } catch (e) { console.warn("[DP] DP2 build error:", e); }
  try { set("DP4", buildDpDocumentDP4(dossier)); } catch (e) { console.warn("[DP] DP4 build error:", e); }

  // DP7 / DP8 depuis captures SV
  const nearPhoto = svCaptures.near || null;
  const farPhoto = svCaptures.far || null;
  const dp6Photo = svCaptures.dp6 || null;

  try { if (nearPhoto) set("DP7", buildDpDocumentDP7(nearPhoto)); } catch {}
  try { if (farPhoto) set("DP8", buildDpDocumentDP8(farPhoto)); } catch {}

  // DP6 : utiliser dp6Montages (multi-vues) en priorité, sinon fallback sur svCaptures.dp6
  try {
    const dp6Montages = Array.isArray(dossier?.dp6Montages) ? dossier.dp6Montages.filter(m => m?.dataUrl) : [];
    if (dp6Montages.length > 1) {
      // Plusieurs vues : stocker toutes les images dans dp6Photos
      const docs = buildDpDocumentsDP6Multiple(dp6Montages);
      if (docs.length > 0) {
        set("DP6", docs[0]); // Principal
        gen.dpPiecesStatus.DP6.allViews = docs; // Toutes les vues
      }
    } else if (dp6Montages.length === 1) {
      set("DP6", buildDpDocumentDP6(dp6Montages[0].dataUrl, dp6Montages[0]));
    } else if (dp6Photo?.dataUrl) {
      set("DP6", buildDpDocumentDP6(dp6Photo.dataUrl, dp6Photo));
    }
  } catch {}
  try { set("DP11", buildDpDocumentDP11(dossier)); } catch {}

  // Mettre à jour le statut global
  const generatedPieces = Object.keys(gen.dpPiecesStatus).filter(k => gen.dpPiecesStatus[k]?.status === "GENERATED");
  gen.clientSideBuildAt = new Date().toISOString();
  gen.clientSidePieces = generatedPieces;

  console.log(`[DP] Pièces générées côté client : ${generatedPieces.join(", ")}`);
  return results;
}

// ---------------------------------------------------------------------------
// Résolution de la localisation Street View depuis le dossier DP
// ---------------------------------------------------------------------------

/**
 * Résout la localisation Street View depuis le dossier.
 * Priorité GPS : 1. roofGps V41  2. gpsLatitude (cadastre/layout)  3. coordonnées géocodées  4. géocodage Google en dernier recours.
 */
export function resolveDpStreetViewLocation(dossier) {
  const geo = dossier?.dpGeoContext || {};
  const client = dossier?.clientSnapshot || {};

  // Adresse chantier
  const addrParts = [
    geo.siteAddress || client.address || "",
    geo.sitePostalCode || client.postalCode || "",
    geo.siteCity || client.city || ""
  ].map(s => String(s || "").trim()).filter(Boolean);
  const address = addrParts.join(", ");

  // 1. GPS Roof V41 (dessin toiture)
  const roofLat = safeNum(geo.roofGps?.latitude);
  const roofLng = safeNum(geo.roofGps?.longitude);
  const hasRoofV41 = roofLat !== 0 && roofLng !== 0;

  // 2. GPS issu du contexte dossier (cadastre, layout, GPS chantier validé)
  const ctxLat = safeNum(geo.gpsLatitude);
  const ctxLng = safeNum(geo.gpsLongitude);
  const hasCtxGps = ctxLat !== 0 && ctxLng !== 0;

  // 3. Coordonnées géocodées ou adresse connue
  const geocodedLat = safeNum(
    geo.geocodedLatitude ?? geo.addressLatitude ?? geo.siteCoordinates?.latitude
  );
  const geocodedLng = safeNum(
    geo.geocodedLongitude ?? geo.addressLongitude ?? geo.siteCoordinates?.longitude
  );
  const hasGeocodedGps = geocodedLat !== 0 && geocodedLng !== 0;

  // Résolution par priorité
  let lat = null, lng = null, gpsSource = "unknown";
  if (hasRoofV41) {
    lat = roofLat; lng = roofLng; gpsSource = "roof_v41";
  } else if (hasCtxGps) {
    lat = ctxLat; lng = ctxLng; gpsSource = geo.gpsSource || "gps_contexte";
  } else if (hasGeocodedGps) {
    lat = geocodedLat; lng = geocodedLng; gpsSource = "geocode_sauvegarde";
  }

  return {
    address: address || null,
    lat,
    lng,
    source: gpsSource,
    hasAddress: Boolean(address),
    hasGps: lat !== null,
    isRoofV41: hasRoofV41
  };
}

/** Charge Google Maps API si pas encore chargée. */
async function loadGoogleMapsForDp() {
  if (window.google?.maps?.StreetViewPanorama) return window.google.maps;

  // Réutiliser le loader global de app.js s'il existe.
  if (typeof window.loadGoogleMapsApi === "function") return window.loadGoogleMapsApi();

  const apiKey = window.__APP_CONFIG__?.googleMapsApiKey || "";
  if (!apiKey) throw new Error("Clé Google Maps manquante dans window.__APP_CONFIG__.googleMapsApiKey");

  return new Promise((resolve, reject) => {
    if (document.getElementById("google-maps-dp-script")) {
      const check = setInterval(() => {
        if (window.google?.maps) { clearInterval(check); resolve(window.google.maps); }
      }, 100);
      setTimeout(() => { clearInterval(check); reject(new Error("Timeout chargement Google Maps")); }, 10000);
      return;
    }
    const script = document.createElement("script");
    script.id = "google-maps-dp-script";
    script.async = true;
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly`;
    script.addEventListener("load", () => resolve(window.google.maps));
    script.addEventListener("error", () => reject(new Error("Chargement Google Maps échoué")));
    document.head.appendChild(script);
  });
}

/** Géocode une adresse via Google Maps Geocoder. */
async function geocodeAddressDp(address) {
  const gmaps = await loadGoogleMapsForDp();
  return new Promise((resolve, reject) => {
    const geocoder = new gmaps.Geocoder();
    geocoder.geocode({ address }, (results, status) => {
      if (status === "OK" && results?.[0]) {
        const loc = results[0].geometry.location;
        resolve({ lat: loc.lat(), lng: loc.lng(), formattedAddress: results[0].formatted_address });
      } else if (status === "REQUEST_DENIED") {
        // Diagnostic minimal sans exposer la clé
        const origin = window.location?.origin || "inconnu";
        reject(new Error(`REQUEST_DENIED — Geocoding API non autorisée (origine: ${origin}). Vérifiez l'activation de Geocoding API et les restrictions HTTP referrer de la clé Google Maps.`));
      } else {
        reject(new Error(`Géocodage échoué : ${status}`));
      }
    });
  });
}

/** Trouve le panorama Street View le plus proche via StreetViewService. */
async function findNearestStreetViewPanorama(lat, lng, radius = 100) {
  const gmaps = await loadGoogleMapsForDp();
  return new Promise((resolve, reject) => {
    const sv = new gmaps.StreetViewService();
    sv.getPanorama({
      location: { lat, lng },
      radius,
      source: gmaps.StreetViewSource.OUTDOOR
    }, (data, status) => {
      if (status === "OK" && data) {
        resolve({ data, panoId: data.location.pano, position: data.location.latLng });
      } else {
        // Try wider radius
        if (radius < 500) {
          findNearestStreetViewPanorama(lat, lng, Math.min(radius * 3, 500)).then(resolve).catch(reject);
        } else {
          reject(new Error("Aucun panorama Street View disponible à proximité."));
        }
      }
    });
  });
}

/** Capture une image depuis le panorama actif via Static Street View API. */
async function captureStaticStreetView(position, pov, apiKey) {
  const { lat, lng } = typeof position.lat === "function"
    ? { lat: position.lat(), lng: position.lng() }
    : position;
  const heading = Math.round(pov.heading || 0);
  const pitch = Math.round(pov.pitch || 0);

  if (!apiKey) throw new Error("Clé API requise pour la capture.");

  const url = `https://maps.googleapis.com/maps/api/streetview?location=${lat},${lng}&size=800x480&heading=${heading}&pitch=${pitch}&fov=90&key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Capture échouée : HTTP ${resp.status}`);
  const blob = await resp.blob();
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(blob);
  });
}

// ---------------------------------------------------------------------------
// Section Street View intégrée dans le workflow DP
// ---------------------------------------------------------------------------

/**
 * Crée et insère la section Street View INTÉGRÉE dans le container.
 * Pas de redirection externe — panorama directement dans SCTD.
 */
export function createDpStreetViewSection(container, dpContext, panelLayout, callbacks = {}, dossier = null) {
  if (!container) return null;

  const apiKey = window.__APP_CONFIG__?.googleMapsApiKey || "";
  const location = resolveDpStreetViewLocation({ dpGeoContext: dpContext });

  // Restaurer les captures depuis la clé SV dédiée (priorité) et dossier.photos (fallback).
  const svKey = dossier?.projectId ? `dp-mairie-v1:${dossier.projectId}:sv-captures` : null;
  let svStored = {};
  if (svKey && typeof window !== "undefined" && window.localStorage) {
    try { svStored = JSON.parse(window.localStorage.getItem(svKey) || "{}"); } catch {}
  }
  const persistedPhotos = Array.isArray(dossier?.photos) ? dossier.photos : [];
  const persistedNear = svStored.near?.dataUrl ? svStored.near
    : persistedPhotos.find(p => p.category === "photoProche1" && p.dataUrl && p.source === "streetview-integrated") || null;
  const persistedFar = svStored.far?.dataUrl ? svStored.far
    : persistedPhotos.find(p => p.category === "photoLointaine" && p.dataUrl && p.source === "streetview-integrated") || null;
  // near2 = photo pour la 2ème toiture (multi-toiture, même DP).
  const persistedNear2 = svStored.near2?.dataUrl ? svStored.near2 : null;

  // --- Section principale ---
  const section = document.createElement("section");
  section.className = "dp-streetview-section";
  section.style.cssText = "border:1px solid #c8e6c9;border-radius:10px;padding:12px;margin:10px 0;background:rgba(243,250,244,0.97);";

  const h = document.createElement("h4");
  h.textContent = "📸 Street View — Vue intégrée";
  h.style.cssText = "margin:0 0 8px;font-size:14px;color:#1e3f34;";
  section.appendChild(h);

  // Affichage adresse + source
  const addrBox = document.createElement("div");
  addrBox.style.cssText = "margin-bottom:8px;";
  const addrLabel = document.createElement("small");
  addrLabel.style.cssText = "display:block;color:#607569;font-size:11px;";
  addrLabel.textContent = location.hasAddress
    ? `Adresse : ${location.address} (source : ${location.source})`
    : location.hasGps
      ? `GPS : ${location.lat?.toFixed(6)}, ${location.lng?.toFixed(6)} (source : ${location.source})`
      : "Adresse non disponible.";
  addrBox.appendChild(addrLabel);
  section.appendChild(addrBox);

  // Conteneur panorama
  const panoramaWrap = document.createElement("div");
  panoramaWrap.style.cssText = "position:relative;border-radius:8px;overflow:hidden;margin-bottom:8px;background:#1a1a1a;";
  const panoramaEl = document.createElement("div");
  panoramaEl.style.cssText = "width:100%;height:360px;";
  panoramaWrap.appendChild(panoramaEl);

  // Barre de statut
  const statusBar = document.createElement("div");
  statusBar.style.cssText = "padding:6px 8px;font-size:11px;background:rgba(0,0,0,0.65);color:#fff;position:absolute;bottom:0;left:0;right:0;";
  statusBar.textContent = "Chargement du panorama…";
  panoramaWrap.appendChild(statusBar);
  section.appendChild(panoramaWrap);

  // Boutons de capture
  const captureRow = document.createElement("div");
  captureRow.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;";

  const nearBtn = document.createElement("button");
  nearBtn.type = "button";
  nearBtn.className = "primary-action";
  nearBtn.style.fontSize = "12px";
  nearBtn.textContent = "📷 Capturer vue proche (DP7/DP6)";
  nearBtn.disabled = true;

  const farBtn = document.createElement("button");
  farBtn.type = "button";
  farBtn.className = "secondary-action";
  farBtn.style.fontSize = "12px";
  farBtn.textContent = "📷 Capturer vue lointaine (DP8)";
  farBtn.disabled = true;

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "secondary-action";
  resetBtn.style.fontSize = "12px";
  resetBtn.textContent = "🔄 Recentrer";
  resetBtn.disabled = true;

  // Lien externe (secondaire)
  const extLink = document.createElement("a");
  extLink.style.cssText = "font-size:11px;color:#607569;align-self:center;";
  extLink.target = "_blank";
  extLink.rel = "noopener noreferrer";
  extLink.textContent = "↗ Ouvrir dans Google Maps";

  captureRow.appendChild(nearBtn);
  captureRow.appendChild(farBtn);
  captureRow.appendChild(resetBtn);
  captureRow.appendChild(extLink);
  section.appendChild(captureRow);

  // Zone upload manuel (toujours disponible en fallback)
  const uploadSection = document.createElement("details");
  uploadSection.style.cssText = "margin-top:6px;font-size:12px;";
  const uploadSummary = document.createElement("summary");
  uploadSummary.textContent = "📁 Chargement manuel (si Street View indisponible)";
  uploadSummary.style.cssText = "cursor:pointer;color:#607569;";
  uploadSection.appendChild(uploadSummary);
  buildUploadZone(uploadSection, "vue_proche", "📷 Photo proche (DP7/DP6)", "near", callbacks.onNearCapture);
  buildUploadZone(uploadSection, "vue_lointaine", "📷 Photo lointaine (DP8)", "far", callbacks.onFarCapture);
  section.appendChild(uploadSection);

  // Section photomontage DP6
  const montageSection = document.createElement("section");
  montageSection.style.cssText = "margin-top:10px;";
  const montageTitle = document.createElement("h5");
  montageTitle.textContent = "🏗 Photomontage DP6 (panneaux sur vue proche)";
  montageTitle.style.cssText = "margin:0 0 6px;font-size:13px;color:#1e3f34;";
  montageSection.appendChild(montageTitle);
  const montageContainer = document.createElement("div");
  montageSection.appendChild(montageContainer);
  section.appendChild(montageSection);

  container.appendChild(section);

  // --- État runtime ---
  let activePanorama = null;
  let activePosition = null;

  function setStatus(msg, isError = false) {
    statusBar.textContent = msg;
    statusBar.style.background = isError ? "rgba(198,0,0,0.75)" : "rgba(0,0,0,0.65)";
  }

  /** Affiche une vignette inline sans appeler render() externe. */
  function showInlineThumbnail(captureType, dataUrl) {
    const thumbId = `dp-sv-thumb-${captureType}`;
    let existing = section.querySelector(`#${thumbId}`);
    if (!existing) {
      existing = document.createElement("div");
      existing.id = thumbId;
      existing.style.cssText = "margin:6px 0;";
      captureRow.insertAdjacentElement("afterend", existing);
    }
    existing.innerHTML = "";
    const label = document.createElement("small");
    label.style.cssText = "display:block;color:#607569;font-size:11px;margin-bottom:3px;";
    const labelTexts = { near: "✅ Vue proche Toiture 1 — DP7 + source DP6", near2: "✅ Vue proche Toiture 2 — source DP6", far: "✅ Vue lointaine — DP8" };
    label.textContent = labelTexts[captureType] || `✅ ${captureType}`;
    const img = document.createElement("img");
    img.src = dataUrl;
    img.style.cssText = "width:100%;max-height:120px;object-fit:cover;border-radius:6px;border:2px solid #4caf50;";
    const retakeBtn = document.createElement("button");
    retakeBtn.type = "button";
    retakeBtn.className = "secondary-action";
    retakeBtn.style.cssText = "font-size:11px;margin-top:4px;";
    retakeBtn.textContent = "🔄 Reprendre";
    retakeBtn.addEventListener("click", () => {
      existing.remove();
      captureCurrentStreetView(captureType);
    });
    existing.appendChild(label);
    existing.appendChild(img);
    existing.appendChild(retakeBtn);
  }

  // Captures stockées séparément — jamais partagées entre types.
  const captures = {
    near: persistedNear || null,
    far: persistedFar || null,
    near2: persistedNear2 || null  // 2ème photo pour la 2ème toiture
  };

  function enableCapture() {
    nearBtn.disabled = false;
    farBtn.disabled = false;
    resetBtn.disabled = false;
  }

  /**
   * Convertit le niveau de zoom Street View en FOV (°).
   * zoom=0 → 180°, zoom=1 → 90°, zoom=2 → 45°, zoom=3 → 22.5°
   */
  function zoomToFov(zoom) {
    return Math.max(10, Math.min(120, 180 / Math.pow(2, safeNum(zoom, 1))));
  }

  /**
   * Capture la vue Street View courante SANS modifier le panorama.
   * Lit le snapshot atomique de pov/position au clic, puis génère l'image.
   */
  async function captureCurrentStreetView(captureType) {
    if (!activePanorama) { setStatus("Panorama non chargé.", true); return; }

    // 1. Snapshot atomique — aucune modification du panorama après ce point.
    const pos = activePanorama.getPosition();
    const pov = activePanorama.getPov();
    const zoom = activePanorama.getZoom();
    const panoId = activePanorama.getPano();

    const captLat = pos ? pos.lat() : (activePosition?.lat ?? 0);
    const captLng = pos ? pos.lng() : (activePosition?.lng ?? 0);
    const captHeading = pov.heading;
    const captPitch = pov.pitch;
    const captFov = zoomToFov(zoom);

    const dpTarget = captureType === "near" ? "DP7" : "DP8";
    setStatus(`Capture ${captureType === "near" ? "proche" : "lointaine"} (heading ${Math.round(captHeading)}°, pitch ${Math.round(captPitch)}°)…`);

    let dataUrl = null;
    try {
      if (apiKey) {
        // Static API avec l'état exact au moment du clic.
        const url = `https://maps.googleapis.com/maps/api/streetview?location=${captLat},${captLng}&size=800x480&heading=${Math.round(captHeading)}&pitch=${Math.round(captPitch)}&fov=${Math.round(captFov)}&key=${encodeURIComponent(apiKey)}`;
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const blob = await resp.blob();
        dataUrl = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(blob);
        });
      } else {
        // Sans clé : essai html2canvas (WebGL souvent blanc — acceptable en dév).
        if (window.html2canvas) {
          const cv = await window.html2canvas(panoramaEl, { useCORS: true, scale: 1, logging: false });
          dataUrl = cv.toDataURL("image/jpeg", 0.85);
        } else {
          setStatus("Clé API Google Maps requise pour la capture. Chargez une photo manuellement.", true);
          return;
        }
      }
    } catch (err) {
      setStatus(`Capture échouée : ${err.message}`, true);
      return;
    }

    // 2. Construire l'objet capture — distinct pour near et far.
    const photoObj = {
      dataUrl,
      captureType,
      dpTarget,
      panoId,
      latitude: captLat,
      longitude: captLng,
      heading: captHeading,
      pitch: captPitch,
      fov: captFov,
      zoom,
      capturedAt: new Date().toISOString(),
      distanceType: captureType === "near" ? "proche" : "lointaine",
      category: captureType === "near" ? "photoProche1" : "photoLointaine",
      source: "streetview-integrated"
    };

    // 3. Stocker dans l'état local — ne pas écraser l'autre type.
    captures[captureType] = photoObj;

    // 4. Afficher la vignette inline SANS appeler de render externe.
    showInlineThumbnail(captureType, dataUrl);

    // 5. Callback externe — le panorama NE SERA PAS réinitialisé car le callback
    //    ne doit PAS appeler render() (corrigé côté DpMairieWorkspace).
    if (captureType === "near") {
      showMontageOption(dataUrl);
      if (typeof callbacks.onNearCapture === "function") callbacks.onNearCapture(photoObj);
      setStatus(`✅ Vue proche (Toiture 1) capturée → ${dpTarget} + base DP6 | heading ${Math.round(captHeading)}° pitch ${Math.round(captPitch)}°`);
    } else if (captureType === "near2") {
      // Rafraîchir l'option photomontage pour indiquer que near2 est disponible.
      showMontageOption(captures.near?.dataUrl || null);
      setStatus(`✅ Vue proche (Toiture 2) capturée → source DP6 | heading ${Math.round(captHeading)}° pitch ${Math.round(captPitch)}°`);
    } else {
      if (typeof callbacks.onFarCapture === "function") callbacks.onFarCapture(photoObj);
      setStatus(`✅ Vue lointaine capturée → ${dpTarget} | heading ${Math.round(captHeading)}° pitch ${Math.round(captPitch)}°`);
    }
  }

  nearBtn.addEventListener("click", () => captureCurrentStreetView("near"));
  farBtn.addEventListener("click", () => captureCurrentStreetView("far"));
  resetBtn.addEventListener("click", () => {
    if (activePanorama && activePosition) {
      activePanorama.setPosition(activePosition);
      activePanorama.setPov({ heading: 0, pitch: 0 });
    }
  });

  function showMontageOption(dataUrl) {
    montageContainer.innerHTML = "";

    const roofMap = panelLayout?.roofs || {};
    const roofEntries = Object.values(roofMap);
    const totalPanelCount = safeNum(panelLayout?.panelCount, 0);
    const defaultOrient = panelLayout?.orientation || "portrait";

    // Aucune source fiable → bloquer.
    if (!totalPanelCount) {
      const errDiv = document.createElement("div");
      errDiv.style.cssText = "padding:12px;background:#fff3cd;border:1px solid #f0ad4e;border-radius:6px;color:#7a4100;font-size:12px;";
      errDiv.textContent = panelLayout?.error || "Nombre de panneaux introuvable. Chargez l'étude pour continuer.";
      montageContainer.appendChild(errDiv);
      return;
    }

    // === Bloc "Configuration de l'étude" — lecture seule ===
    const configBox = document.createElement("div");
    configBox.style.cssText = "background:#f0f7f0;border:1px solid #c8e6c9;border-radius:6px;padding:10px 12px;margin-bottom:10px;font-size:12px;";

    const configTitle = document.createElement("strong");
    configTitle.style.cssText = "display:block;color:#1e3f34;font-size:12px;margin-bottom:6px;letter-spacing:.3px;";
    configTitle.textContent = "CONFIGURATION DE L'ÉTUDE";
    configBox.appendChild(configTitle);

    const totalLine = document.createElement("div");
    totalLine.style.cssText = "margin-bottom:4px;color:#1e3f34;font-weight:500;";
    totalLine.textContent = `Total : ${totalPanelCount} panneaux`;
    configBox.appendChild(totalLine);

    roofEntries.forEach(r => {
      const rl = document.createElement("div");
      rl.style.cssText = "padding-left:12px;color:#607569;";
      rl.textContent = `${r.name} : ${r.panelCount} panneaux`;
      configBox.appendChild(rl);
    });

    const sourceMap = {
      "v41-live": "Calepinage V41 validé",
      "saved-quote": "Devis sauvegardé (backend)",
      "derived-from-power": "Dérivation physique kWc/Wc",
      "quote-snapshot": "Instantané devis (non vérifié)"
    };
    const srcLabel = document.createElement("small");
    srcLabel.style.cssText = "display:block;margin-top:6px;color:#607569;";
    srcLabel.textContent = `Source : ${sourceMap[panelLayout?.source] || panelLayout?.source || "inconnue"}`;
    configBox.appendChild(srcLabel);

    const rawQS = safeNum(panelLayout?._rawQuoteSnapshotCount, 0);
    if (rawQS > 0 && rawQS !== totalPanelCount) {
      const warnLine = document.createElement("small");
      warnLine.style.cssText = "display:block;margin-top:4px;color:#7a4100;font-size:11px;font-style:italic;";
      warnLine.textContent = `Ancienne valeur devis : ${rawQS} — calepinage validé : ${totalPanelCount}. Le calepinage validé est utilisé.`;
      configBox.appendChild(warnLine);
    }
    montageContainer.appendChild(configBox);

    // === Orientation des panneaux (portrait / paysage) par toiture ===
    // Suivi indépendant par toiture ou global si pas de roofs distincts.
    const roofOrientations = {};

    function buildOrientationSelector(roofId, labelText) {
      const wrap = document.createElement("div");
      wrap.style.cssText = "display:flex;align-items:center;gap:8px;margin-bottom:6px;";
      const lbl = document.createElement("label");
      lbl.style.cssText = "font-size:12px;color:#1e3f34;min-width:100px;";
      lbl.textContent = labelText;
      const sel = document.createElement("select");
      sel.style.cssText = "font-size:12px;padding:2px 6px;border-radius:4px;border:1px solid #a5c9a8;background:#fff;";
      [["portrait", "▯ Portrait (vertical)"], ["landscape", "▭ Paysage (horizontal)"]].forEach(([v, t]) => {
        const o = document.createElement("option");
        o.value = v; o.textContent = t;
        if (v === defaultOrient) o.selected = true;
        sel.appendChild(o);
      });
      roofOrientations[roofId] = sel.value;
      sel.addEventListener("change", () => { roofOrientations[roofId] = sel.value; });
      wrap.appendChild(lbl);
      wrap.appendChild(sel);
      return wrap;
    }

    const orientTitle = document.createElement("div");
    orientTitle.style.cssText = "font-size:12px;color:#1e3f34;font-weight:500;margin-bottom:4px;";
    orientTitle.textContent = "Orientation des panneaux :";
    montageContainer.appendChild(orientTitle);

    if (roofEntries.length > 1) {
      roofEntries.forEach(r => montageContainer.appendChild(buildOrientationSelector(r.id, `${r.name} :`)));
    } else {
      montageContainer.appendChild(buildOrientationSelector("_global", "Panneaux :"));
    }

    // === Sélecteur de toiture ===
    let selectedRoofId = null;

    if (roofEntries.length > 1) {
      const selLabel = document.createElement("label");
      selLabel.style.cssText = "font-size:12px;color:#1e3f34;display:block;margin-bottom:4px;margin-top:10px;";
      selLabel.textContent = "Toiture à projeter :";
      const sel = document.createElement("select");
      sel.style.cssText = "font-size:12px;padding:3px 8px;border-radius:4px;border:1px solid #a5c9a8;background:#fff;";
      const optAll = document.createElement("option");
      optAll.value = "";
      optAll.textContent = `Toutes les toitures — ${totalPanelCount} panneaux`;
      sel.appendChild(optAll);
      roofEntries.forEach(r => {
        const opt = document.createElement("option");
        opt.value = r.id || "";
        opt.textContent = `${r.name} — ${r.panelCount} panneaux`;
        sel.appendChild(opt);
      });
      sel.addEventListener("change", () => { selectedRoofId = sel.value || null; refreshNear2Zone(); });
      montageContainer.appendChild(selLabel);
      montageContainer.appendChild(sel);
    }

    // === Zone photos par toiture (affiché uniquement si "Toutes" multi-roof) ===
    const near2Zone = document.createElement("div");
    near2Zone.style.cssText = "margin-top:10px;";
    montageContainer.appendChild(near2Zone);

    function buildPhotoZone(captureKey, roofName) {
      const wrap = document.createElement("div");
      wrap.style.cssText = "margin-bottom:10px;border:1px solid #c8e6c9;border-radius:6px;padding:8px;background:#fafffe;";
      const hdr = document.createElement("div");
      hdr.style.cssText = "font-size:12px;color:#1e3f34;font-weight:500;margin-bottom:6px;";
      hdr.textContent = roofName;
      wrap.appendChild(hdr);

      if (captures[captureKey]?.dataUrl) {
        const thumb = document.createElement("img");
        thumb.src = captures[captureKey].dataUrl;
        thumb.style.cssText = "width:100%;max-height:90px;object-fit:cover;border-radius:4px;border:2px solid #4caf50;margin-bottom:6px;";
        wrap.appendChild(thumb);
        const ok = document.createElement("small");
        ok.style.cssText = "display:block;color:#2e7d32;margin-bottom:6px;";
        ok.textContent = "✅ Photo disponible";
        wrap.appendChild(ok);
      }

      const btnRow = document.createElement("div");
      btnRow.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;";

      const capBtn = document.createElement("button");
      capBtn.type = "button";
      capBtn.className = "secondary-action";
      capBtn.style.fontSize = "11px";
      capBtn.textContent = "📷 Capturer vue Street View";
      capBtn.addEventListener("click", () => captureCurrentStreetView(captureKey));
      btnRow.appendChild(capBtn);

      const uploadLbl = document.createElement("label");
      uploadLbl.style.cssText = "font-size:11px;padding:4px 8px;background:#f0f7f0;border:1px solid #a5c9a8;border-radius:4px;cursor:pointer;";
      uploadLbl.textContent = "📁 Charger depuis fichier";
      const fileInput = document.createElement("input");
      fileInput.type = "file";
      fileInput.accept = "image/*";
      fileInput.style.display = "none";
      fileInput.addEventListener("change", () => {
        const f = fileInput.files?.[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = e => {
          const dUrl = e.target.result;
          const photoObj = {
            dataUrl: dUrl, captureType: captureKey,
            capturedAt: new Date().toISOString(),
            category: captureKey === "near" ? "photoProche1" : "photoProche2",
            source: "streetview-integrated", distanceType: "proche"
          };
          captures[captureKey] = photoObj;
          if (svKey && typeof window !== "undefined" && window.localStorage) {
            const ex = JSON.parse(window.localStorage.getItem(svKey) || "{}");
            window.localStorage.setItem(svKey, JSON.stringify({ ...ex, [captureKey]: photoObj }));
          }
          showInlineThumbnail(captureKey, dUrl);
          refreshNear2Zone();
        };
        reader.readAsDataURL(f);
      });
      uploadLbl.appendChild(fileInput);
      btnRow.appendChild(uploadLbl);
      wrap.appendChild(btnRow);
      return wrap;
    }

    function refreshNear2Zone() {
      near2Zone.innerHTML = "";
      if (roofEntries.length < 2 || selectedRoofId) return;
      const zt = document.createElement("div");
      zt.style.cssText = "font-size:12px;color:#1e3f34;font-weight:500;margin-bottom:6px;border-top:1px solid #c8e6c9;padding-top:8px;";
      zt.textContent = "📸 Photos de référence par toiture :";
      near2Zone.appendChild(zt);
      near2Zone.appendChild(buildPhotoZone("near", roofEntries[0]?.name || "Toiture 1"));
      near2Zone.appendChild(buildPhotoZone("near2", roofEntries[1]?.name || "Toiture 2"));
    }
    refreshNear2Zone();

    // === Calculs partagés : orientation et layout ===
    function applyOrientation(baseLayout, roofId) {
      const orient = roofOrientations[roofId] || roofOrientations["_global"] || defaultOrient;
      const pw = baseLayout.panelWidthM || 1.13;
      const ph = baseLayout.panelHeightM || 1.96;
      const basePx = 40;
      const longM = Math.max(pw, ph), shortM = Math.min(pw, ph);
      const wPx = orient === "landscape" ? Math.round(basePx * longM / shortM) : Math.round(basePx * shortM / longM);
      return { ...baseLayout, orientation: orient, panelWidthPx: wPx, panelHeightPx: basePx };
    }

    function layoutForRoof(roof) {
      const cnt = roof.panelCount;
      const cols = Math.ceil(Math.sqrt(cnt));
      return { ...panelLayout, panelCount: cnt, cols, rows: Math.ceil(cnt / cols), roofId: roof.id };
    }

    // === Liste de photomontages (dynamique) ===
    // Chaque entrée = { id, label, captureKey, roofId, panelCount }
    // Le bouton "+ Ajouter une vue" permet d'en ajouter autant que nécessaire.
    const montageList = [];
    const montageListEl = document.createElement("div");
    montageListEl.style.cssText = "margin-top:10px;";
    montageContainer.appendChild(montageListEl);

    let entryCounter = 0;

    function buildMontageEntry(opts = {}) {
      const entryId = ++entryCounter;
      const entry = {
        id: entryId,
        label: opts.label || `Vue ${entryId}`,
        captureKey: opts.captureKey || "near",
        roofId: opts.roofId || "_global",
        panelCount: opts.panelCount || totalPanelCount
      };
      montageList.push(entry);

      const card = document.createElement("div");
      card.dataset.entryId = entryId;
      card.style.cssText = "border:1px solid #c8e6c9;border-radius:8px;padding:10px;margin-bottom:10px;background:#fafffe;";

      // En-tête carte avec titre et bouton supprimer
      const cardHdr = document.createElement("div");
      cardHdr.style.cssText = "display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;";
      const cardTitle = document.createElement("strong");
      cardTitle.style.cssText = "font-size:12px;color:#1e3f34;";
      cardTitle.textContent = `🏗 Photomontage ${entryId} — ${entry.label}`;
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.style.cssText = "font-size:10px;padding:2px 6px;border:1px solid #aaa;background:#fff;border-radius:4px;cursor:pointer;color:#888;";
      removeBtn.textContent = "✕ Retirer";
      removeBtn.addEventListener("click", () => {
        const idx = montageList.findIndex(e => e.id === entryId);
        if (idx >= 0) montageList.splice(idx, 1);
        card.remove();
      });
      cardHdr.appendChild(cardTitle);
      cardHdr.appendChild(removeBtn);
      card.appendChild(cardHdr);

      // Sélecteur de photo source
      const srcRow = document.createElement("div");
      srcRow.style.cssText = "display:flex;align-items:center;gap:8px;margin-bottom:6px;";
      const srcLbl = document.createElement("label");
      srcLbl.style.cssText = "font-size:11px;color:#607569;min-width:80px;";
      srcLbl.textContent = "Photo source :";
      const srcSel = document.createElement("select");
      srcSel.style.cssText = "font-size:11px;padding:2px 6px;border-radius:4px;border:1px solid #a5c9a8;background:#fff;flex:1;";
      const srcOpts = [
        ["near", captures.near?.dataUrl ? "✅ Vue proche (déjà capturée)" : "Vue proche (non capturée)"],
        ["near2", captures.near2?.dataUrl ? "✅ Vue 2ème toiture (déjà capturée)" : "📷 Vue 2ème toiture — à capturer"],
        ["upload", "📁 Charger une photo"]
      ];
      srcOpts.forEach(([v, t]) => {
        const o = document.createElement("option");
        o.value = v; o.textContent = t;
        if (v === entry.captureKey) o.selected = true;
        srcSel.appendChild(o);
      });

      // Upload inline
      const uploadFile = document.createElement("input");
      uploadFile.type = "file";
      uploadFile.accept = "image/*";
      uploadFile.style.cssText = "display:none;font-size:11px;";
      uploadFile.addEventListener("change", () => {
        const f = uploadFile.files?.[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = e => {
          const dUrl = e.target.result;
          const tmpKey = `near_tmp_${entryId}`;
          captures[tmpKey] = { dataUrl: dUrl, captureType: tmpKey, capturedAt: new Date().toISOString(), source: "upload" };
          srcSel.querySelector(`option[value="upload"]`).textContent = "✅ Photo chargée";
          entry.captureKey = tmpKey;
          const thumb = card.querySelector('.entry-thumb');
          if (thumb) { thumb.src = dUrl; thumb.style.display = 'block'; }
        };
        reader.readAsDataURL(f);
      });
      srcSel.addEventListener("change", () => {
        entry.captureKey = srcSel.value;
        if (srcSel.value === "upload") uploadFile.click();
      });
      srcRow.appendChild(srcLbl);
      srcRow.appendChild(srcSel);
      srcRow.appendChild(uploadFile);
      card.appendChild(srcRow);

      // Vignette de prévisualisation
      const thumb = document.createElement("img");
      thumb.className = "entry-thumb";
      const thumbSrc = captures[entry.captureKey]?.dataUrl || null;
      thumb.src = thumbSrc || "";
      thumb.style.cssText = `width:100%;max-height:80px;object-fit:cover;border-radius:4px;border:1px solid #c8e6c9;margin-bottom:6px;${thumbSrc ? '' : 'display:none;'}`;
      card.appendChild(thumb);

      // Orientation
      const orientRow = document.createElement("div");
      orientRow.style.cssText = "display:flex;align-items:center;gap:8px;margin-bottom:6px;";
      const orientLbl = document.createElement("label");
      orientLbl.style.cssText = "font-size:11px;color:#607569;min-width:80px;";
      orientLbl.textContent = "Orientation :";
      const orientSel = document.createElement("select");
      orientSel.style.cssText = "font-size:11px;padding:2px 6px;border-radius:4px;border:1px solid #a5c9a8;background:#fff;flex:1;";
      [["portrait", "▯ Portrait (vertical)"], ["landscape", "▭ Paysage (horizontal)"]].forEach(([v, t]) => {
        const o = document.createElement("option");
        o.value = v; o.textContent = t;
        if (v === defaultOrient) o.selected = true;
        orientSel.appendChild(o);
      });
      orientRow.appendChild(orientLbl);
      orientRow.appendChild(orientSel);
      card.appendChild(orientRow);

      // Bouton lancer ce photomontage
      const launchBtn = document.createElement("button");
      launchBtn.type = "button";
      launchBtn.className = "primary-action";
      launchBtn.style.cssText = "font-size:11px;width:100%;";
      launchBtn.textContent = "🎨 Créer ce photomontage";

      // Zone canvas du montage (collapse/expand)
      const canvasZone = document.createElement("div");
      canvasZone.style.cssText = "margin-top:8px;";
      card.appendChild(canvasZone);

      launchBtn.addEventListener("click", () => {
        const captureKey = entry.captureKey;
        const photoUrl = captures[captureKey]?.dataUrl || captures.near?.dataUrl || dataUrl;
        if (!photoUrl) {
          launchBtn.textContent = "⚠ Capturez ou chargez une photo d'abord";
          setTimeout(() => { launchBtn.textContent = "🎨 Créer ce photomontage"; }, 3000);
          return;
        }
        canvasZone.innerHTML = "";

        // Construire le layout adapté à ce photomontage
        const roofForEntry = roofEntries.find(r => r.id === entry.roofId) || null;
        const baseLayout = roofForEntry ? layoutForRoof(roofForEntry) : { ...panelLayout };
        const finalLayout = applyOrientation({ ...baseLayout, panelCount: entry.panelCount || totalPanelCount }, entry.roofId || "_global");
        // Appliquer l'orientation locale de ce photomontage
        const localOrient = orientSel.value;
        const pw = finalLayout.panelWidthM || 1.13;
        const ph = finalLayout.panelHeightM || 1.96;
        const basePx = 40;
        const longM = Math.max(pw, ph), shortM = Math.min(pw, ph);
        const wPx = localOrient === "landscape" ? Math.round(basePx * longM / shortM) : Math.round(basePx * shortM / longM);
        finalLayout.orientation = localOrient;
        finalLayout.panelWidthPx = wPx;
        finalLayout.panelHeightPx = basePx;

        createDpPhotoMontage(canvasZone, photoUrl, finalLayout, {
          onSave: (imgDataUrl, anns, crns) => {
            const dp6Data = {
              dataUrl: imgDataUrl, annotations: anns, corners: crns,
              sourcePhoto: captures[captureKey] || captures.near,
              savedAt: new Date().toISOString(),
              distanceType: "insertion", category: "photoInsertion",
              source: "photomontage", basedOnCapture: captureKey,
              panelCount: finalLayout.panelCount, roofId: entry.roofId || null,
              orientation: finalLayout.orientation, montageIndex: entryId,
              label: entry.label
            };
            if (typeof callbacks.onDP6Save === "function") callbacks.onDP6Save(dp6Data);
          },
          // Callback : retour Street View pour une nouvelle toiture
          onNewRoofView: (roofInfo) => {
            // Masquer le canvas du montage actuel
            canvasZone.style.display = "none";
            // Afficher le mode capture pour la nouvelle toiture
            activateNewRoofCaptureMode(roofInfo, (newPhotoUrl, newCaptureKey) => {
              // Créer un nouveau montage pour cette toiture
              buildMontageEntry({
                label: roofInfo.name || `Toiture ${montageList.length + 1}`,
                roofId: roofInfo.id,
                panelCount: roofInfo.panelCount || totalPanelCount,
                captureKey: newCaptureKey
              });
              // Scroll vers la nouvelle carte
              montageListEl.lastElementChild?.scrollIntoView({ behavior: "smooth" });
            });
          }
        });
        launchBtn.textContent = "🔄 Refaire ce photomontage";
      });

      card.insertBefore(launchBtn, canvasZone);
      montageListEl.appendChild(card);
      return card;
    }

    // === Mode "Nouvelle capture pour une autre toiture" ===
    // Bandeau affiché au-dessus du panorama quand onNewRoofView est déclenché
    const newRoofBanner = document.createElement("div");
    newRoofBanner.style.cssText = "display:none;padding:10px 12px;background:#f3e5f5;border:2px solid #ce93d8;border-radius:8px;margin-bottom:8px;";
    panoramaEl.parentElement?.insertBefore(newRoofBanner, panoramaEl) ||
      section.insertBefore(newRoofBanner, panoramaEl.parentElement || panoramaEl);

    function activateNewRoofCaptureMode(roofInfo, onCaptureDone) {
      newRoofBanner.innerHTML = "";
      newRoofBanner.style.display = "";

      const title = document.createElement("div");
      title.style.cssText = "font-size:12px;font-weight:bold;color:#7b1fa2;margin-bottom:6px;";
      title.textContent = `🏗 Photomontage "${roofInfo.name || "Nouvelle toiture"}" — Positionnez la vue`;
      newRoofBanner.appendChild(title);

      const instr = document.createElement("div");
      instr.style.cssText = "font-size:11px;color:#555;margin-bottom:8px;";
      instr.textContent = "Déplacez Street View pour trouver le bon angle de vue, puis capturez.";
      newRoofBanner.appendChild(instr);

      const captureBtn = document.createElement("button");
      captureBtn.type = "button";
      captureBtn.className = "primary-action";
      captureBtn.style.cssText = "font-size:12px;background:#7b1fa2;";
      captureBtn.textContent = `📷 Capturer cette vue pour "${roofInfo.name || "la nouvelle toiture"}"`;

      const newCaptureKey = `roof_${roofInfo.id || Date.now()}_${Date.now()}`;
      captureBtn.addEventListener("click", async () => {
        captureBtn.disabled = true;
        captureBtn.textContent = "⏳ Capture en cours…";
        // Réutiliser la même logique de capture que pour "near"
        await captureCurrentStreetView(newCaptureKey);
        const newPhotoObj = captures[newCaptureKey];
        if (!newPhotoObj?.dataUrl) {
          captureBtn.textContent = "⚠ Erreur capture — réessayez";
          captureBtn.disabled = false;
          return;
        }
        newRoofBanner.style.display = "none";
        onCaptureDone(newPhotoObj.dataUrl, newCaptureKey);
      });
      newRoofBanner.appendChild(captureBtn);

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.style.cssText = "font-size:11px;padding:4px 8px;background:#f5f5f5;border:1px solid #ccc;border-radius:4px;cursor:pointer;color:#555;margin-left:8px;";
      cancelBtn.textContent = "↩ Annuler";
      cancelBtn.addEventListener("click", () => { newRoofBanner.style.display = "none"; });
      newRoofBanner.appendChild(cancelBtn);

      // Scroll vers le panorama pour que l'utilisateur puisse le voir
      panoramaEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    // Initialiser avec une première entrée pour "vue proche"
    const defaultRoofOpts = roofEntries.length > 0
      ? { label: roofEntries[0].name || "Toiture 1", roofId: roofEntries[0].id, panelCount: roofEntries[0].panelCount, captureKey: "near" }
      : { label: "Vue proche", roofId: "_global", panelCount: totalPanelCount, captureKey: "near" };
    buildMontageEntry(defaultRoofOpts);

    // Bouton "+ Ajouter une vue" pour créer des photomontages supplémentaires
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "secondary-action";
    addBtn.style.cssText = "font-size:12px;width:100%;margin-top:4px;";
    addBtn.textContent = "＋ Ajouter un photomontage (2ème toiture, angle différent…)";
    addBtn.addEventListener("click", () => {
      const idx = montageList.length;
      const nextRoof = roofEntries[idx] || null;
      const captureKey = idx === 0 ? "near" : idx === 1 ? "near2" : `near_tmp_${idx + 1}`;
      buildMontageEntry({
        label: nextRoof ? (nextRoof.name || `Toiture ${idx + 1}`) : `Vue ${idx + 1}`,
        roofId: nextRoof?.id || "_global",
        panelCount: nextRoof?.panelCount || totalPanelCount,
        captureKey
      });
    });
    montageContainer.appendChild(addBtn);
  }

  // --- Chargement panorama ---
  async function initPanorama() {
    try {
      setStatus("Chargement de Google Maps…");
      await loadGoogleMapsForDp();
    } catch (err) {
      setStatus(`Google Maps indisponible : ${err.message}`, true);
      panoramaEl.style.cssText = "width:100%;height:60px;display:flex;align-items:center;justify-content:center;color:#aaa;font-size:12px;";
      panoramaEl.textContent = "Street View indisponible — chargez une photo manuellement.";
      return;
    }

    // Résoudre le GPS (géocodage si besoin)
    let resolvedLat = location.lat;
    let resolvedLng = location.lng;
    let resolvedAddress = location.address;

    // Géocodage Google uniquement en dernier recours (si pas de GPS disponible)
    if (!resolvedLat && location.hasAddress) {
      try {
        setStatus(`Géocodage de l'adresse (dernier recours)…`);
        const geocoded = await geocodeAddressDp(location.address);
        resolvedLat = geocoded.lat;
        resolvedLng = geocoded.lng;
        resolvedAddress = geocoded.formattedAddress || location.address;
        addrLabel.textContent = `Adresse géocodée : ${resolvedAddress} — ${resolvedLat.toFixed(6)}, ${resolvedLng.toFixed(6)}`;
      } catch (err) {
        const isRequestDenied = String(err.message).includes("REQUEST_DENIED");
        if (isRequestDenied) {
          // REQUEST_DENIED : message utile sans bloquer inutilement
          setStatus(
            "Géocodage Google refusé (REQUEST_DENIED). Vérifiez l'activation de Geocoding API et les restrictions HTTP referrer de la clé Google Maps. Chargez une photo manuellement.",
            true
          );
        } else {
          setStatus(`Géocodage indisponible : ${err.message}. Chargez une photo manuellement.`, true);
        }
        return;
      }
    }

    if (!resolvedLat || !resolvedLng) {
      if (location.isRoofV41) {
        setStatus("Erreur interne — GPS Roof V41 détecté mais non transmis. Rechargez le dossier.", true);
      } else {
        setStatus("Aucune coordonnée disponible. Réalisez le dessin Roof V41 ou renseignez l'adresse du dossier.", true);
      }
      return;
    }

    // Mettre à jour le lien externe
    extLink.href = buildStreetViewUrl(resolvedLat, resolvedLng);

    // Trouver le panorama
    try {
      setStatus("Recherche du panorama Street View…");
      const { data, position } = await findNearestStreetViewPanorama(resolvedLat, resolvedLng, 100);
      activePosition = { lat: position.lat(), lng: position.lng() };

      // Créer le panorama intégré
      const gmaps = window.google.maps;
      activePanorama = new gmaps.StreetViewPanorama(panoramaEl, {
        position: activePosition,
        pov: { heading: 0, pitch: 0 },
        zoom: 1,
        motionTracking: false,
        motionTrackingControl: false,
        addressControl: true,
        fullscreenControl: true,
        linksControl: true
      });

      const dist = haversineDistanceM(resolvedLat, resolvedLng, activePosition.lat, activePosition.lng);
      setStatus(`Panorama trouvé à ${Math.round(dist)} m de l'adresse. Tournez la vue et capturez.`);
      enableCapture();
    } catch (err) {
      setStatus(`Street View indisponible : ${err.message}`, true);
    }
  }

  // Lancer l'initialisation de manière non bloquante
  window.setTimeout(() => initPanorama().catch(() => {}), 0);

  // Restaurer immédiatement les vignettes et l'option montage si captures persistées.
  window.setTimeout(() => {
    if (captures.near?.dataUrl) {
      showInlineThumbnail("near", captures.near.dataUrl);
      showMontageOption(captures.near.dataUrl);
    }
    if (captures.far?.dataUrl) {
      showInlineThumbnail("far", captures.far.dataUrl);
    }
  }, 50);

  return { section };
}

/** Distance en mètres entre deux coordonnées (formule de Haversine). */
function haversineDistanceM(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function buildUploadZone(parent, id, label, captureType, onCapture) {
  const zone = document.createElement("div");
  zone.style.cssText = "display:flex;align-items:center;gap:8px;margin:6px 0;";

  const lbl = document.createElement("span");
  lbl.style.cssText = "font-size:12px;min-width:160px;";
  lbl.textContent = label;
  zone.appendChild(lbl);

  const uploadInput = document.createElement("input");
  uploadInput.type = "file";
  uploadInput.id = `dp-upload-${id}`;
  uploadInput.accept = "image/*";
  uploadInput.style.cssText = "font-size:11px;";
  uploadInput.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const photoObj = {
        dataUrl: ev.target.result,
        captureType,
        distanceType: captureType === "near" ? "proche" : "lointaine",
        category: captureType === "near" ? "photoProche1" : "photoLointaine",
        source: "manual-upload",
        capturedAt: new Date().toISOString(),
        fileName: file.name
      };
      if (typeof onCapture === "function") onCapture(photoObj);
    };
    reader.readAsDataURL(file);
  });

  zone.appendChild(uploadInput);
  parent.appendChild(zone);
}

// ---------------------------------------------------------------------------
// Exports utilitaires pour les tests
// ---------------------------------------------------------------------------

export {
  computeRoofV41CentroidForTest,
  buildStreetViewUrl,
  buildStreetViewEmbedUrl,
  buildStreetViewStaticUrl,
  computeHomography,
  applyHomography,
  haversineDistanceM
};

function computeRoofV41CentroidForTest(roofGeometries) {
  for (const roof of roofGeometries) {
    const raw = roof?.pointsLatLng || roof?.points || roof?.latLngs || [];
    const points = Array.isArray(raw)
      ? raw.filter(p => Number.isFinite(Number(p?.lat ?? p?.[0])) && Number.isFinite(Number(p?.lng ?? p?.lon ?? p?.[1])))
          .map(p => ({ lat: Number(p?.lat ?? p?.[0]), lng: Number(p?.lng ?? p?.lon ?? p?.[1]) }))
      : [];
    if (points.length < 3) continue;
    const sumLat = points.reduce((s, p) => s + p.lat, 0) / points.length;
    const sumLng = points.reduce((s, p) => s + p.lng, 0) / points.length;
    if (Number.isFinite(sumLat) && Number.isFinite(sumLng)) {
      return { latitude: sumLat, longitude: sumLng, source: "roof-v41-centroid", pointCount: points.length };
    }
  }
  return null;
}
