const STUDY_QUOTE_STEPS = [
  { id: "client-page", label: "1. Coordonnees client" },
  { id: "layout-page-v11", label: "2. Localisation et calepinage" },
  { id: "production-study-page", label: "3. Etude de production" },
  { id: "financial-data-page", label: "4. Analyse financiere" },
  { id: "quote-page", label: "5. Devis" },
  { id: "report-page", label: "6. Rapport / PDF" }
];

function clearElement(element) {
  while (element.firstChild) {
    element.removeChild(element.firstChild);
  }
}

function buildStatusLabel(state, stepId) {
  const client = state?.client || {};
  const production = state?.production?.totals || {};
  const profitability = state?.profitability?.summary || {};
  const quote = state?.quote || {};
  const panelCount = Number(production.panelCount || 0);
  const annualProduction = Number(production.annualProductionKwh || 0);

  if (stepId === "client-page") {
    const ready = String(client.firstName || "").trim() && String(client.lastName || "").trim();
    return ready ? "complete" : "todo";
  }

  if (stepId === "layout-page-v11") {
    if (panelCount > 0) {
      return "complete";
    }
    return "in_progress";
  }

  if (stepId === "production-study-page") {
    if (annualProduction > 0) {
      return "complete";
    }
    return panelCount > 0 ? "in_progress" : "todo";
  }

  if (stepId === "financial-data-page") {
    const hasFinancial = Number(profitability.firstYearSavingEuro || 0) > 0 || Number(profitability.simplePaybackYears || 0) > 0;
    return hasFinancial ? "complete" : (annualProduction > 0 ? "in_progress" : "todo");
  }

  if (stepId === "quote-page") {
    const hasQuoteLines = Array.isArray(quote.items) && quote.items.some((item) => item && item.notice !== true);
    const status = String(quote.status || "").toLowerCase();
    if (hasQuoteLines && status === "validated") {
      return "complete";
    }
    if (hasQuoteLines) {
      return "in_progress";
    }
    return "todo";
  }

  if (stepId === "report-page") {
    return annualProduction > 0 ? "in_progress" : "todo";
  }

  return "todo";
}

function statusMeta(status) {
  if (status === "complete") {
    return { icon: "\u2713", label: "Complete" };
  }
  if (status === "in_progress") {
    return { icon: "\u25cf", label: "En cours" };
  }
  if (status === "error") {
    return { icon: "!", label: "Erreur" };
  }
  return { icon: "\u25cb", label: "A completer" };
}

function createStepButton(step, index, active, status, onSelect) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "study-quote-step-button";
  if (active) {
    button.classList.add("is-active");
  }

  const meta = statusMeta(status);
  const icon = document.createElement("span");
  icon.className = "study-quote-step-icon";
  icon.textContent = meta.icon;

  const label = document.createElement("span");
  label.className = "study-quote-step-label";
  label.textContent = step.label;

  const stateLabel = document.createElement("small");
  stateLabel.className = "study-quote-step-status";
  stateLabel.textContent = meta.label;

  button.appendChild(icon);
  button.appendChild(label);
  button.appendChild(stateLabel);
  button.addEventListener("click", () => onSelect(index));

  return button;
}

export function createStudyQuoteWorkspace(options = {}) {
  const pageRoot = options.pageRoot;
  if (!pageRoot) {
    throw new Error("StudyQuoteWorkspace: pageRoot missing");
  }

  const onOpenPage = typeof options.onOpenPage === "function" ? options.onOpenPage : (() => {});
  const onSave = typeof options.onSave === "function" ? options.onSave : (() => {});
  const onDownloadPdf = typeof options.onDownloadPdf === "function" ? options.onDownloadPdf : (() => {});
  const getState = typeof options.getState === "function" ? options.getState : (() => ({}));
  const getCurrentPageId = typeof options.getCurrentPageId === "function" ? options.getCurrentPageId : (() => "client-page");

  let mounted = false;

  function getActiveIndex() {
    const currentPageId = String(getCurrentPageId() || "client-page");
    const index = STUDY_QUOTE_STEPS.findIndex((step) => step.id === currentPageId);
    return index >= 0 ? index : 0;
  }

  function render() {
    clearElement(pageRoot);

    const wrapper = document.createElement("section");
    wrapper.className = "study-quote-workspace";

    const header = document.createElement("header");
    header.className = "study-quote-header";

    const title = document.createElement("h2");
    title.textContent = "ETUDE DEVIS";

    const subtitle = document.createElement("p");
    subtitle.textContent = "Navigation unifiee des 6 pages existantes (sans duplication de logique).";

    const headerActions = document.createElement("div");
    headerActions.className = "study-quote-header-actions";

    const openCurrent = document.createElement("button");
    openCurrent.type = "button";
    openCurrent.className = "secondary-action";
    openCurrent.textContent = "Ouvrir la page active";
    openCurrent.addEventListener("click", () => {
      const idx = getActiveIndex();
      onOpenPage(STUDY_QUOTE_STEPS[idx].id);
    });

    const pdfButton = document.createElement("button");
    pdfButton.type = "button";
    pdfButton.className = "primary-action";
    pdfButton.textContent = "Telecharger l'etude et le devis en PDF";
    pdfButton.addEventListener("click", () => onDownloadPdf());

    headerActions.appendChild(openCurrent);
    headerActions.appendChild(pdfButton);
    header.appendChild(title);
    header.appendChild(subtitle);
    header.appendChild(headerActions);

    const stepNav = document.createElement("div");
    stepNav.className = "study-quote-step-nav";

    const state = getState();
    const activeIndex = getActiveIndex();
    STUDY_QUOTE_STEPS.forEach((step, index) => {
      const status = buildStatusLabel(state, step.id);
      const button = createStepButton(step, index, index === activeIndex, status, (targetIndex) => {
        onOpenPage(STUDY_QUOTE_STEPS[targetIndex].id);
      });
      stepNav.appendChild(button);
    });

    const footerActions = document.createElement("div");
    footerActions.className = "study-quote-footer-actions";

    const previousButton = document.createElement("button");
    previousButton.type = "button";
    previousButton.className = "secondary-action";
    previousButton.textContent = "\u2190 Precedent";
    previousButton.disabled = activeIndex <= 0;
    previousButton.addEventListener("click", () => {
      const target = Math.max(0, activeIndex - 1);
      onOpenPage(STUDY_QUOTE_STEPS[target].id);
    });

    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.className = "secondary-action";
    saveButton.textContent = "Enregistrer";
    saveButton.addEventListener("click", () => onSave());

    const nextButton = document.createElement("button");
    nextButton.type = "button";
    nextButton.className = "primary-action";
    nextButton.textContent = "Suivant \u2192";
    nextButton.disabled = activeIndex >= STUDY_QUOTE_STEPS.length - 1;
    nextButton.addEventListener("click", () => {
      const target = Math.min(STUDY_QUOTE_STEPS.length - 1, activeIndex + 1);
      onSave();
      onOpenPage(STUDY_QUOTE_STEPS[target].id);
    });

    footerActions.appendChild(previousButton);
    footerActions.appendChild(saveButton);
    footerActions.appendChild(nextButton);

    wrapper.appendChild(header);
    wrapper.appendChild(stepNav);
    wrapper.appendChild(footerActions);
    pageRoot.appendChild(wrapper);
    mounted = true;
  }

  return {
    mount() {
      render();
    },
    refresh() {
      if (mounted) {
        render();
      }
    },
    open() {
      const state = getState();
      const lastPage = String(state?.studyQuoteLastPageId || "");
      const known = STUDY_QUOTE_STEPS.some((step) => step.id === lastPage) ? lastPage : null;
      if (known) {
        onOpenPage(known);
        return;
      }

      const firstTodo = STUDY_QUOTE_STEPS.find((step) => buildStatusLabel(state, step.id) !== "complete");
      onOpenPage(firstTodo ? firstTodo.id : "client-page");
    },
    getSteps() {
      return [...STUDY_QUOTE_STEPS];
    }
  };
}
