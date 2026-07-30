/**
 * @typedef {"portrait"|"paysage"} PanelOrientation
 */

/**
 * @typedef {Object} PanelModel
 * @property {string} id
 * @property {string} roofId
 * @property {{lat:number,lng:number}|null} latlng
 * @property {number} rotation
 * @property {PanelOrientation} orientation
 * @property {boolean} locked
 * @property {boolean} selected
 */

/**
 * V40 panel domain manager.
 *
 * Scope:
 * - Holds panel state independently from roof engine internals.
 * - Exposes CRUD and interaction methods for panel domain.
 * - Provides deterministic serialization/deserialization.
 *
 * Notes:
 * - This class is architecture-only for Sprint 3 Phase 1.
 * - It must not wire UI events directly.
 */
export class PanelManager {
  /**
   * @param {{idFactory?: () => string}=} options
   */
  constructor(options = {}) {
    this._panels = new Map();
    this._idFactory = typeof options.idFactory === "function"
      ? options.idFactory
      : () => `panel-v40-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  /**
   * Creates a panel and stores it in manager state.
   *
   * @param {{
   *   id?: string,
   *   roofId: string,
   *   latlng?: {lat:number,lng:number}|null,
   *   rotation?: number,
   *   orientation?: PanelOrientation,
   *   locked?: boolean,
   *   selected?: boolean
   * }} payload
   * @returns {PanelModel}
   */
  createPanel(payload) {
    const panel = this._normalizePanel({
      id: payload?.id || this._idFactory(),
      roofId: payload?.roofId,
      latlng: payload?.latlng ?? null,
      rotation: payload?.rotation ?? 0,
      orientation: payload?.orientation ?? "portrait",
      locked: payload?.locked === true,
      selected: payload?.selected === true
    });

    this._panels.set(panel.id, panel);
    return this._clonePanel(panel);
  }

  /**
   * Deletes a panel by id.
   *
   * @param {string} panelId
   * @returns {boolean} true when deleted.
   */
  deletePanel(panelId) {
    return this._panels.delete(String(panelId));
  }

  /**
   * Moves a panel by replacing its lat/lng center.
   *
   * @param {string} panelId
   * @param {{lat:number,lng:number}|null} latlng
   * @returns {PanelModel|null}
   */
  movePanel(panelId, latlng) {
    const panel = this._panels.get(String(panelId));
    if (!panel || panel.locked) {
      return null;
    }
    panel.latlng = this._normalizeLatLng(latlng);
    return this._clonePanel(panel);
  }

  /**
   * Rotates a panel by setting an absolute rotation value in degrees.
   *
   * @param {string} panelId
   * @param {number} rotation
   * @returns {PanelModel|null}
   */
  rotatePanel(panelId, rotation) {
    const panel = this._panels.get(String(panelId));
    if (!panel || panel.locked) {
      return null;
    }
    panel.rotation = this._normalizeRotation(rotation);
    return this._clonePanel(panel);
  }

  /**
   * Locks a panel to prevent move/rotate updates.
   *
   * @param {string} panelId
   * @returns {PanelModel|null}
   */
  lockPanel(panelId) {
    const panel = this._panels.get(String(panelId));
    if (!panel) {
      return null;
    }
    panel.locked = true;
    return this._clonePanel(panel);
  }

  /**
   * Unlocks a panel to allow move/rotate updates.
   *
   * @param {string} panelId
   * @returns {PanelModel|null}
   */
  unlockPanel(panelId) {
    const panel = this._panels.get(String(panelId));
    if (!panel) {
      return null;
    }
    panel.locked = false;
    return this._clonePanel(panel);
  }

  /**
   * Selects a panel.
   *
   * @param {string} panelId
   * @param {{additive?: boolean}=} options
   * @returns {PanelModel|null}
   */
  selectPanel(panelId, options = {}) {
    const targetId = String(panelId);
    const panel = this._panels.get(targetId);
    if (!panel) {
      return null;
    }

    if (options.additive !== true) {
      this._panels.forEach((item) => {
        item.selected = false;
      });
    }

    panel.selected = true;
    return this._clonePanel(panel);
  }

  /**
   * Deselects a panel.
   *
   * @param {string} panelId
   * @returns {PanelModel|null}
   */
  deselectPanel(panelId) {
    const panel = this._panels.get(String(panelId));
    if (!panel) {
      return null;
    }
    panel.selected = false;
    return this._clonePanel(panel);
  }

  /**
   * Returns all panels attached to one roof.
   *
   * @param {string} roofId
   * @returns {PanelModel[]}
   */
  getPanelsByRoof(roofId) {
    const key = String(roofId);
    return Array.from(this._panels.values())
      .filter((panel) => panel.roofId === key)
      .map((panel) => this._clonePanel(panel));
  }

  /**
   * Serializes manager state to plain JSON-compatible data.
   *
   * @returns {{panels: PanelModel[]}}
   */
  serialize() {
    return {
      panels: Array.from(this._panels.values()).map((panel) => this._clonePanel(panel))
    };
  }

  /**
   * Replaces manager state from serialized data.
   *
   * @param {{panels?: Array<Partial<PanelModel>>}|null|undefined} snapshot
   * @returns {PanelModel[]}
   */
  deserialize(snapshot) {
    this._panels.clear();
    const inputPanels = Array.isArray(snapshot?.panels) ? snapshot.panels : [];

    inputPanels.forEach((raw) => {
      const normalized = this._normalizePanel({
        id: raw?.id || this._idFactory(),
        roofId: raw?.roofId,
        latlng: raw?.latlng ?? null,
        rotation: raw?.rotation ?? 0,
        orientation: raw?.orientation ?? "portrait",
        locked: raw?.locked === true,
        selected: raw?.selected === true
      });
      this._panels.set(normalized.id, normalized);
    });

    return Array.from(this._panels.values()).map((panel) => this._clonePanel(panel));
  }

  /**
   * @private
   * @param {any} panel
   * @returns {PanelModel}
   */
  _normalizePanel(panel) {
    return {
      id: String(panel?.id || this._idFactory()),
      roofId: String(panel?.roofId || ""),
      latlng: this._normalizeLatLng(panel?.latlng ?? null),
      rotation: this._normalizeRotation(panel?.rotation ?? 0),
      orientation: this._normalizeOrientation(panel?.orientation),
      locked: panel?.locked === true,
      selected: panel?.selected === true
    };
  }

  /**
   * @private
   * @param {any} latlng
   * @returns {{lat:number,lng:number}|null}
   */
  _normalizeLatLng(latlng) {
    if (!latlng) {
      return null;
    }
    const lat = Number(latlng.lat);
    const lng = Number(latlng.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return null;
    }
    return { lat, lng };
  }

  /**
   * @private
   * @param {any} value
   * @returns {PanelOrientation}
   */
  _normalizeOrientation(value) {
    return String(value).toLowerCase() === "paysage"
      ? "paysage"
      : "portrait";
  }

  /**
   * @private
   * @param {any} value
   * @returns {number}
   */
  _normalizeRotation(value) {
    const rotation = Number(value);
    if (!Number.isFinite(rotation)) {
      return 0;
    }
    let normalized = rotation % 360;
    if (normalized < 0) {
      normalized += 360;
    }
    return normalized;
  }

  /**
   * @private
   * @param {PanelModel} panel
   * @returns {PanelModel}
   */
  _clonePanel(panel) {
    return {
      id: panel.id,
      roofId: panel.roofId,
      latlng: panel.latlng ? { ...panel.latlng } : null,
      rotation: panel.rotation,
      orientation: panel.orientation,
      locked: panel.locked,
      selected: panel.selected
    };
  }
}
