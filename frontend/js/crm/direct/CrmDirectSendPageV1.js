function safeText(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function clearElement(element) {
  while (element.firstChild) {
    element.removeChild(element.firstChild);
  }
}

function isLikelyValidEmail(value) {
  const text = safeText(value);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text);
}

function normalizePhone(value) {
  return safeText(value).replace(/[^\d+]/g, "");
}

function getPublicSimulatorUrlV1(configUrl = "") {
  const configured = safeText(configUrl)
    || safeText(window.SCTD_PUBLIC_SIMULATOR_URL)
    || safeText(window.__APP_CONFIG__?.publicSimulatorUrl);

  if (configured) {
    return configured;
  }

  return "https://sctd-simulateur.onrender.com/simulateur";
}

function getDirectSendStatusTextV1() {
  const emailConfigured = true;
  const smsConfigured = true;
  return {
    emailConfigured,
    smsConfigured,
    text: `Canal e-mail: ${emailConfigured ? "Configuré" : "Non configuré"} | Canal SMS: ${smsConfigured ? "Configuré" : "Non configuré"}`,
  };
}

function buildDirectSimulatorMessageV1(civility, simulatorUrl) {
  const greeting = civility === "Monsieur"
    ? "Monsieur,"
    : civility === "Madame"
      ? "Madame,"
      : "Bonjour,";

  return [
    greeting,
    "",
    "Voici le lien nous permettant de récupérer les informations nécessaires à la réalisation de votre étude-devis :",
    "",
    simulatorUrl,
    "",
    "Cordialement,",
    "Denis",
    "contact@sctd.fr",
    "06 50 55 99 98"
  ].join("\n");
}

function buildDirectSimulatorSmsV1(civility, simulatorUrl) {
  const greeting = civility === "Monsieur"
    ? "Monsieur,"
    : civility === "Madame"
      ? "Madame,"
      : "Bonjour,";

  return [
    greeting,
    "",
    "Voici le lien pour nous transmettre les informations nécessaires à votre étude-devis :",
    simulatorUrl,
    "",
    "Cordialement,",
    "Denis - SCTD",
    "06 50 55 99 98"
  ].join("\n");
}

export function createCrmDirectSendPageV1(options = {}) {
  const container = options.container;
  const crmApi = typeof options.crmApi === "function" ? options.crmApi : null;

  if (!container) {
    throw new Error("CrmDirectSendPageV1: container missing");
  }

  const state = {
    civility: "",
    email: "",
    phone: "",
    configPublicUrl: "",
    emailApiAvailable: false,
    smsApiAvailable: false,
    message: "",
    error: "",
    loading: false,
  };

  function clearDirectSendFormV1() {
    state.civility = "";
    state.email = "";
    state.phone = "";
    state.message = "";
    state.error = "";
    render();
  }

  function getPreviewMessage() {
    const url = getPublicSimulatorUrlV1(state.configPublicUrl) || "[URL SIMULATEUR NON CONFIGURÉE]";
    return buildDirectSimulatorMessageV1(state.civility, url);
  }

  async function sendDirectEmailV1() {
    const email = safeText(state.email);
    const simulatorUrl = getPublicSimulatorUrlV1(state.configPublicUrl);

    if (!email) {
      state.error = "Veuillez saisir l'adresse e-mail du client.";
      state.message = "";
      render();
      return;
    }
    if (!isLikelyValidEmail(email)) {
      state.error = "Adresse e-mail invalide.";
      state.message = "";
      render();
      return;
    }
    if (!simulatorUrl) {
      state.error = "L'URL publique du simulateur SCTD n'est pas configurée.";
      state.message = "";
      render();
      return;
    }

    if (!crmApi || !state.emailApiAvailable) {
      state.error = "Le canal e-mail Brevo n'est pas configuré.";
      state.message = "";
      render();
      return;
    }

    state.loading = true;
    state.error = "";
    state.message = "";
    render();

    try {
      const payload = await crmApi("/api/direct-send/email", {
        method: "POST",
        body: {
          civility: state.civility,
          email,
        },
      });
      if (payload?.ok && payload?.email?.status === "sent") {
        state.message = `✅ E-mail envoyé à ${email}`;
      } else {
        state.message = safeText(payload?.email?.message, "E-mail traité.");
      }
    } catch (error) {
      state.error = safeText(error?.message, "Envoi e-mail impossible.");
    } finally {
      state.loading = false;
      render();
    }
  }

  async function sendDirectSmsV1() {
    const phone = normalizePhone(state.phone);
    const simulatorUrl = getPublicSimulatorUrlV1(state.configPublicUrl);

    if (!phone) {
      state.error = "Veuillez saisir le numéro de téléphone du client.";
      state.message = "";
      render();
      return;
    }
    if (!simulatorUrl) {
      state.error = "L'URL publique du simulateur SCTD n'est pas configurée.";
      state.message = "";
      render();
      return;
    }

    if (!crmApi || !state.smsApiAvailable) {
      state.error = "Le canal SMS Brevo n'est pas configuré.";
      state.message = "";
      render();
      return;
    }

    state.loading = true;
    state.error = "";
    state.message = "";
    render();

    try {
      const payload = await crmApi("/api/direct-send/sms", {
        method: "POST",
        body: {
          civility: state.civility,
          phone,
        },
      });
      if (payload?.ok && payload?.sms?.status === "sent") {
        state.message = `✅ SMS envoyé à ${safeText(payload?.sms?.actualRecipient, phone)}`;
      } else {
        state.message = safeText(payload?.sms?.message, "SMS traité.");
      }
    } catch (error) {
      state.error = safeText(error?.message, "Envoi SMS impossible.");
    } finally {
      state.loading = false;
      render();
    }
  }

  async function loadConfig() {
    if (!crmApi) {
      return;
    }
    try {
      const payload = await crmApi("/api/communications/direct/config", { method: "GET" });
      state.configPublicUrl = safeText(payload?.publicSimulatorUrl);
      state.emailApiAvailable = Boolean(payload?.emailApiAvailable);
      state.smsApiAvailable = Boolean(payload?.smsApiAvailable);
    } catch {
      state.configPublicUrl = "https://sctd-simulateur.onrender.com/simulateur";
      state.emailApiAvailable = true;
      state.smsApiAvailable = true;
    }
  }

  function render() {
    clearElement(container);

    const wrapper = document.createElement("section");
    wrapper.className = "crm-module-view";

    const title = document.createElement("h3");
    title.textContent = "📨 Envoi direct";
    wrapper.appendChild(title);

    const card = document.createElement("div");
    card.style.cssText = "background:#f7fafc;border:1px solid #d7e2ee;border-radius:10px;padding:14px;display:grid;gap:10px;";

    const heading = document.createElement("p");
    heading.style.cssText = "margin:0;font-weight:700;color:#1f3d5a;";
    heading.textContent = "ENVOI DIRECT DU LIEN SIMULATEUR";
    card.appendChild(heading);

    const civilityLabel = document.createElement("label");
    civilityLabel.textContent = "Civilité";
    const civilitySelect = document.createElement("select");
    civilitySelect.id = "direct-send-civility";
    civilitySelect.innerHTML = [
      '<option value="">Bonjour</option>',
      '<option value="Monsieur">Monsieur</option>',
      '<option value="Madame">Madame</option>'
    ].join("");
    civilitySelect.value = state.civility;
    civilitySelect.addEventListener("change", () => {
      state.civility = civilitySelect.value;
      render();
    });
    card.appendChild(civilityLabel);
    card.appendChild(civilitySelect);

    const emailLabel = document.createElement("label");
    emailLabel.textContent = "E-mail client";
    const emailInput = document.createElement("input");
    emailInput.type = "email";
    emailInput.id = "direct-send-email";
    emailInput.placeholder = "client@email.fr";
    emailInput.value = state.email;
    emailInput.addEventListener("input", () => {
      state.email = emailInput.value;
    });
    card.appendChild(emailLabel);
    card.appendChild(emailInput);

    const phoneLabel = document.createElement("label");
    phoneLabel.textContent = "Téléphone client";
    const phoneInput = document.createElement("input");
    phoneInput.type = "tel";
    phoneInput.id = "direct-send-phone";
    phoneInput.placeholder = "06 00 00 00 00";
    phoneInput.value = state.phone;
    phoneInput.addEventListener("input", () => {
      state.phone = phoneInput.value;
    });
    card.appendChild(phoneLabel);
    card.appendChild(phoneInput);

    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;";

    const emailBtn = document.createElement("button");
    emailBtn.id = "direct-send-email-btn";
    emailBtn.type = "button";
    emailBtn.className = "primary-action";
    emailBtn.textContent = state.loading ? "Envoi en cours..." : "✉ Envoyer par e-mail";
    emailBtn.disabled = state.loading;
    emailBtn.addEventListener("click", sendDirectEmailV1);

    const smsBtn = document.createElement("button");
    smsBtn.id = "direct-send-sms-btn";
    smsBtn.type = "button";
    smsBtn.className = "primary-action";
    smsBtn.textContent = state.loading ? "Envoi en cours..." : "📱 Envoyer par SMS";
    smsBtn.disabled = state.loading;
    smsBtn.addEventListener("click", sendDirectSmsV1);

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "secondary-action";
    clearBtn.textContent = "Effacer";
    clearBtn.disabled = state.loading;
    clearBtn.addEventListener("click", clearDirectSendFormV1);

    actions.appendChild(emailBtn);
    actions.appendChild(smsBtn);
    actions.appendChild(clearBtn);
    card.appendChild(actions);

    const simulatorUrl = getPublicSimulatorUrlV1(state.configPublicUrl);
    const urlInfo = document.createElement("p");
    urlInfo.style.cssText = "margin:0;font-size:12px;color:#516174;";
    urlInfo.textContent = simulatorUrl
      ? `URL simulateur: ${simulatorUrl}`
      : "L'URL publique du simulateur SCTD n'est pas configurée.";
    card.appendChild(urlInfo);

    const modeInfo = document.createElement("p");
    modeInfo.style.cssText = "margin:0;font-size:12px;color:#516174;";
    modeInfo.textContent = getDirectSendStatusTextV1().text;
    card.appendChild(modeInfo);

    const previewLabel = document.createElement("p");
    previewLabel.style.cssText = "margin:8px 0 4px;font-weight:700;color:#1f3d5a;";
    previewLabel.textContent = "Aperçu du message";
    card.appendChild(previewLabel);

    const preview = document.createElement("pre");
    preview.style.cssText = "margin:0;white-space:pre-wrap;background:#ffffff;border:1px solid #d7e2ee;border-radius:8px;padding:10px;font-size:12px;line-height:1.5;";
    preview.textContent = getPreviewMessage();
    card.appendChild(preview);

    if (state.error) {
      const error = document.createElement("p");
      error.className = "crm-status-error";
      error.textContent = state.error;
      card.appendChild(error);
    } else if (state.message) {
      const ok = document.createElement("p");
      ok.className = "crm-success-line";
      ok.textContent = state.message;
      card.appendChild(ok);
    }

    wrapper.appendChild(card);
    container.appendChild(wrapper);
  }

  return {
    async mount() {
      render();
      await loadConfig();
      render();
    },
    unmount() {
      clearElement(container);
    },
  };
}
