import { PanelManager } from "./PanelManager.js";

/**
 * Architecture-level interaction controller for panel operations.
 *
 * This controller is intentionally UI-agnostic in Sprint 3 Phase 1.
 * It exposes explicit methods that an event layer may call later,
 * without attaching any DOM or Leaflet listeners here.
 */
export class PanelInteractionController {
	/**
	 * @param {{panelManager: PanelManager}} dependencies
	 */
	constructor(dependencies) {
		if (!(dependencies?.panelManager instanceof PanelManager)) {
			throw new Error("PanelInteractionController requires a PanelManager instance.");
		}

		this.panelManager = dependencies.panelManager;
	}

	/**
	 * Creates a panel through the panel domain manager.
	 *
	 * @param {{
	 *   id?: string,
	 *   roofId: string,
	 *   latlng?: {lat:number,lng:number}|null,
	 *   rotation?: number,
	 *   orientation?: "portrait"|"paysage",
	 *   locked?: boolean,
	 *   selected?: boolean
	 * }} payload
	 */
	createPanel(payload) {
		return this.panelManager.createPanel(payload);
	}

	/**
	 * Deletes one panel.
	 *
	 * @param {string} panelId
	 */
	deletePanel(panelId) {
		return this.panelManager.deletePanel(panelId);
	}

	/**
	 * Moves one panel by center coordinates.
	 *
	 * @param {string} panelId
	 * @param {{lat:number,lng:number}|null} latlng
	 */
	movePanel(panelId, latlng) {
		return this.panelManager.movePanel(panelId, latlng);
	}

	/**
	 * Rotates one panel with an absolute angle.
	 *
	 * @param {string} panelId
	 * @param {number} rotation
	 */
	rotatePanel(panelId, rotation) {
		return this.panelManager.rotatePanel(panelId, rotation);
	}

	/**
	 * Locks one panel.
	 *
	 * @param {string} panelId
	 */
	lockPanel(panelId) {
		return this.panelManager.lockPanel(panelId);
	}

	/**
	 * Unlocks one panel.
	 *
	 * @param {string} panelId
	 */
	unlockPanel(panelId) {
		return this.panelManager.unlockPanel(panelId);
	}

	/**
	 * Selects one panel.
	 *
	 * @param {string} panelId
	 * @param {{additive?: boolean}=} options
	 */
	selectPanel(panelId, options = {}) {
		return this.panelManager.selectPanel(panelId, options);
	}

	/**
	 * Deselects one panel.
	 *
	 * @param {string} panelId
	 */
	deselectPanel(panelId) {
		return this.panelManager.deselectPanel(panelId);
	}

	/**
	 * Returns panels for one roof.
	 *
	 * @param {string} roofId
	 */
	getPanelsByRoof(roofId) {
		return this.panelManager.getPanelsByRoof(roofId);
	}

	/**
	 * Serializes panel state.
	 */
	serialize() {
		return this.panelManager.serialize();
	}

	/**
	 * Deserializes panel state.
	 *
	 * @param {{panels?: Array<any>}|null|undefined} snapshot
	 */
	deserialize(snapshot) {
		return this.panelManager.deserialize(snapshot);
	}
}
