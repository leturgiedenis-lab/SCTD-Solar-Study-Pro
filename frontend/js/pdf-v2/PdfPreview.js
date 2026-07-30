import { createPdfBlobUrl, revokePdfBlobUrl } from "./PdfAssets.js";

export function createPdfPreviewManager() {
  let currentUrl = "";

  return {
    showHtml(frame, html) {
      if (!frame) {
        return;
      }
      if (currentUrl) {
        revokePdfBlobUrl(currentUrl);
        currentUrl = "";
      }
      frame.removeAttribute("src");
      frame.srcdoc = html;
    },
    showPdf(frame, blob) {
      if (!frame) {
        return "";
      }
      if (currentUrl) {
        revokePdfBlobUrl(currentUrl);
      }
      frame.removeAttribute("srcdoc");
      currentUrl = createPdfBlobUrl(blob);
      frame.src = currentUrl;
      return currentUrl;
    },
    clear(frame) {
      if (frame) {
        frame.removeAttribute("srcdoc");
        frame.src = "about:blank";
      }
      if (currentUrl) {
        revokePdfBlobUrl(currentUrl);
        currentUrl = "";
      }
    }
  };
}