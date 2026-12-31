(function () {
  const colDesktop = document.getElementById("col-desktop");
  const colMobile = document.getElementById("col-mobile");
  const desktopViewport = document.getElementById("desktop-viewport");
  const frameDesktop = document.getElementById("frame-desktop");
  const frameMobile = document.getElementById("frame-mobile");
  const modeButtons = Array.from(document.querySelectorAll("[data-mode]"));
  const themeButtons = Array.from(document.querySelectorAll("[data-theme-btn]"));
  const cleanButton = document.getElementById("toggle-clean");

  let currentMode = "both";
  let currentTheme = "dark";
  let cleanMode = false;

  function fitDesktop() {
    const clientW = document.documentElement.clientWidth || window.innerWidth;
    const sideBySide = currentMode === "both" && clientW > 1024;
    const margin = sideBySide ? 516 : 64;
    const available = Math.max(320, Math.min(1200, clientW - margin));
    const scale = available / 1200;
    desktopViewport.style.width = Math.round(1200 * scale) + "px";
    desktopViewport.style.height = Math.round(780 * scale) + "px";
    frameDesktop.style.transform = "scale(" + scale + ")";
  }

  function postToFrames(payload) {
    const targetOrigin = window.location.origin;
    [frameDesktop, frameMobile].forEach((frame) => {
      if (frame && frame.contentWindow) {
        frame.contentWindow.postMessage(payload, targetOrigin);
      }
    });
  }

  function applyMode(mode) {
    currentMode = mode;
    colDesktop.classList.toggle("hidden", mode === "mobile");
    colMobile.classList.toggle("hidden", mode === "desktop");
    modeButtons.forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.mode === mode));
    });
    fitDesktop();
  }

  function pushTheme(theme) {
    currentTheme = theme;
    themeButtons.forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.themeBtn === theme));
    });
    postToFrames({ type: "ascend-preview-theme", theme });
  }

  function toggleClean() {
    cleanMode = !cleanMode;
    cleanButton.setAttribute("aria-pressed", String(cleanMode));
    cleanButton.textContent = cleanMode ? "Client view: On" : "Client view";
    postToFrames({ type: "ascend-preview-presentation", clean: cleanMode });
  }

  modeButtons.forEach((btn) => {
    btn.addEventListener("click", () => applyMode(btn.dataset.mode || "both"));
  });
  themeButtons.forEach((btn) => {
    btn.addEventListener("click", () => pushTheme(btn.dataset.themeBtn || "dark"));
  });
  if (cleanButton) {
    cleanButton.addEventListener("click", toggleClean);
  }

  [frameDesktop, frameMobile].forEach((frame) => {
    frame.addEventListener("load", () => {
      postToFrames({ type: "ascend-preview-theme", theme: currentTheme });
      postToFrames({ type: "ascend-preview-presentation", clean: cleanMode });
    });
  });

  window.addEventListener("resize", fitDesktop);
  applyMode("both");
})();
