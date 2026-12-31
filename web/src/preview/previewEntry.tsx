import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../App.js";
import type { DesignTokens } from "../lib/tokens.js";
import "../styles/tokens.css";
import { installPreviewFetch, type PreviewSampleData } from "./mockFetch.js";

declare global {
  interface Window {
    __ASCEND_SAMPLE_DATA__?: PreviewSampleData;
    __ASCEND_DESIGN_TOKENS__?: DesignTokens;
    __ASCEND_PREVIEW_THEME__?: "dark" | "light";
  }
}

if (window.__ASCEND_SAMPLE_DATA__ && window.__ASCEND_DESIGN_TOKENS__) {
  installPreviewFetch(window.__ASCEND_SAMPLE_DATA__, window.__ASCEND_DESIGN_TOKENS__);
}

const initialTheme = window.__ASCEND_PREVIEW_THEME__ ?? "dark";
document.documentElement.dataset.theme = initialTheme;

window.addEventListener("message", (event: MessageEvent<unknown>) => {
  const data = event.data as { type?: string; theme?: string } | null;
  if (
    data &&
    data.type === "ascend-preview-theme" &&
    (data.theme === "dark" || data.theme === "light")
  ) {
    document.documentElement.dataset.theme = data.theme;
  }
});

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
