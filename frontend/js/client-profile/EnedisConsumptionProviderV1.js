// Connecteur Enedis/Linky — AUCUNE simulation de reussite tant que l'API
// reelle n'est pas branchee. Tant que window.__APP_CONFIG__.enedisApiConfigured
// n'est pas explicitement true, toute tentative retourne un statut "non configure".

export const ENEDIS_DATA_STATUS_V1 = Object.freeze({
  NOT_CONFIGURED: "NOT_CONFIGURED",
  FETCHING: "FETCHING",
  READY: "READY",
  ERROR: "ERROR"
});

export function isEnedisConnectorConfiguredV1() {
  return window?.__APP_CONFIG__?.enedisApiConfigured === true;
}

// Retourne toujours un echec explicite tant que le connecteur reel n'existe pas.
// Ne jamais renvoyer de fausses donnees ni un statut READY factice.
export async function fetchEnedisConsumptionV1(pdlPrm) {
  const pdl = String(pdlPrm || "").trim();
  if (!isEnedisConnectorConfiguredV1()) {
    return {
      ok: false,
      status: ENEDIS_DATA_STATUS_V1.NOT_CONFIGURED,
      message: "Connexion Enedis non configurée",
      pdlPrm: pdl,
      curve: null
    };
  }

  // Emplacement du futur appel reel (API Enedis Data Connect / DataHub) une
  // fois le connecteur officiel disponible. Volontairement non implemente.
  try {
    const response = await fetch(`/api/enedis/consumption?pdl=${encodeURIComponent(pdl)}`, {
      headers: { Accept: "application/json" }
    });
    if (!response.ok) {
      return {
        ok: false,
        status: ENEDIS_DATA_STATUS_V1.ERROR,
        message: "Données Enedis indisponibles",
        pdlPrm: pdl,
        curve: null
      };
    }
    const payload = await response.json();
    return {
      ok: true,
      status: ENEDIS_DATA_STATUS_V1.READY,
      message: "Données Linky récupérées",
      pdlPrm: pdl,
      curve: payload
    };
  } catch {
    return {
      ok: false,
      status: ENEDIS_DATA_STATUS_V1.ERROR,
      message: "Données Enedis indisponibles",
      pdlPrm: pdl,
      curve: null
    };
  }
}
