import { listProjectAssets } from "./PdfContext.js";

function pushIssue(target, level, code, message, details = null) {
  target.push({ level, code, message, details });
}

export function runPdfDiagnostics(projectContext = {}, viewModel = null) {
  const issues = [];
  const assets = listProjectAssets(projectContext);
  const modules = projectContext?.requestedModules || {};
  const enabledModuleCount = Object.values(modules).filter((value) => value === true).length;

  if (!String(projectContext?.client?.firstName || "").trim() || !String(projectContext?.client?.lastName || "").trim()) {
    pushIssue(issues, "warning", "client.identity", "Le client est incomplet.");
  }

  if (!String(projectContext?.project?.reference || "").trim()) {
    pushIssue(issues, "warning", "project.reference", "La reference projet est absente.");
  }

  if (!Number.isFinite(Number(projectContext?.production?.annualProductionKwh || 0)) || Number(projectContext?.production?.annualProductionKwh || 0) <= 0) {
    pushIssue(issues, "warning", "production.annual", "La production annuelle n'est pas calculee.");
  }

  if (enabledModuleCount === 0) {
    pushIssue(issues, "error", "modules.empty", "Aucune page PDF n'est active.");
  }

  assets.forEach((asset) => {
    if (!asset.url) {
      pushIssue(issues, "warning", `asset.${asset.type}`, `Asset manquant: ${asset.title}.`);
    }
  });

  if (viewModel && !String(viewModel?.document?.reference || "").trim()) {
    pushIssue(issues, "error", "viewmodel.document.reference", "Le ViewModel PDF ne contient pas de reference document.");
  }

  return {
    ok: issues.every((issue) => issue.level !== "error"),
    errors: issues.filter((issue) => issue.level === "error"),
    warnings: issues.filter((issue) => issue.level === "warning"),
    assets,
    issues
  };
}