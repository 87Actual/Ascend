import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../App.js";
import type { DesignTokens } from "../lib/tokens.js";
import "../styles/tokens.css";
import { installPreviewFetch, type PreviewSampleData } from "./mockFetch.js";

declare const __PWA_SAMPLE_DATA__: PreviewSampleData;
declare const __PWA_DESIGN_TOKENS__: DesignTokens;

installPreviewFetch(__PWA_SAMPLE_DATA__, __PWA_DESIGN_TOKENS__);

const params = new URLSearchParams(window.location.search);
const themeParam = params.get("theme");
const initialTheme = themeParam === "light" ? "light" : "dark";
document.documentElement.dataset.theme = initialTheme;

if (params.get("clean") === "1") {
  document.documentElement.dataset.presentation = "clean";
}

window.addEventListener("message", (event: MessageEvent<unknown>) => {
  if (event.origin !== window.location.origin) return;
  const data = event.data as {
    type?: string;
    theme?: string;
    clean?: boolean;
  } | null;
  if (!data) return;

  if (data.type === "ascend-preview-theme" && (data.theme === "dark" || data.theme === "light")) {
    document.documentElement.dataset.theme = data.theme;
  }
  if (data.type === "ascend-preview-presentation" && typeof data.clean === "boolean") {
    if (data.clean) {
      document.documentElement.dataset.presentation = "clean";
    } else {
      delete document.documentElement.dataset.presentation;
    }
  }
});

// Register static-shell-only Service Worker for top-level PWA offline installability.
if (
  window.self === window.top &&
  "serviceWorker" in navigator &&
  (window.location.protocol === "https:" || window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost")
) {
  const registerSw = () => {
    void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Ignore SW registration failures in restricted environments
    });
  };
  if (document.readyState === "complete") {
    registerSw();
  } else {
    window.addEventListener("load", registerSw, { once: true });
  }
}

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
