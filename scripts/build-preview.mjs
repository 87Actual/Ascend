import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const rootDir = process.cwd();
const outPath = path.join(rootDir, "prototype", "shareable-preview.html");

const [sampleRaw, tokensRaw] = await Promise.all([
  readFile(path.join(rootDir, "api", "sample-data.json"), "utf8"),
  readFile(path.join(rootDir, "design", "tokens.json"), "utf8"),
]);

const result = await build({
  entryPoints: [path.join(rootDir, "web", "src", "preview", "previewEntry.tsx")],
  bundle: true,
  write: false,
  format: "iife",
  target: ["es2022"],
  outdir: path.join(rootDir, "dist", "_preview_tmp"),
  entryNames: "preview",
  minify: true,
  jsx: "automatic",
  external: ["/fonts/*"],
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    "process.env.DEV_PERSON_SWITCH": JSON.stringify("true"),
  },
  logLevel: "warning",
});

const jsFile = result.outputFiles.find((f) => f.path.endsWith(".js"));
const cssFile = result.outputFiles.find((f) => f.path.endsWith(".css"));

if (!jsFile || !cssFile) {
  throw new Error("esbuild did not produce both preview JS and CSS outputs.");
}

// Inline self-hosted WOFF2 fonts as data URIs so the standalone preview works 100% offline with zero third-party calls.
const fontsDir = path.join(rootDir, "web", "public", "fonts");
let inlinedCss = cssFile.text;
const fontMatches = [...inlinedCss.matchAll(/url\(["']?\/fonts\/([^"')]+)["']?\)/g)];
const seenFonts = new Set();
for (const match of fontMatches) {
  const fileName = match[1];
  if (!fileName || seenFonts.has(fileName)) continue;
  seenFonts.add(fileName);
  const b64 = (await readFile(path.join(fontsDir, fileName))).toString("base64");
  const dataUri = `url("data:font/woff2;base64,${b64}")`;
  inlinedCss = inlinedCss
    .replaceAll(`url("/fonts/${fileName}")`, dataUri)
    .replaceAll(`url('/fonts/${fileName}')`, dataUri)
    .replaceAll(`url(/fonts/${fileName})`, dataUri);
}

const showcaseFontsCss = await (async () => {
  const faces = [
    ["Cormorant Garamond", 600, "cormorant-garamond-latin-600-normal.woff2"],
    ["Cormorant Garamond", 700, "cormorant-garamond-latin-700-normal.woff2"],
    ["Plus Jakarta Sans", 500, "plus-jakarta-sans-latin-500-normal.woff2"],
    ["Plus Jakarta Sans", 600, "plus-jakarta-sans-latin-600-normal.woff2"],
    ["Plus Jakarta Sans", 700, "plus-jakarta-sans-latin-700-normal.woff2"],
  ];
  const rules = [];
  for (const [family, weight, file] of faces) {
    const b64 = (await readFile(path.join(fontsDir, String(file)))).toString("base64");
    rules.push(
      `@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};font-display:swap;src:url("data:font/woff2;base64,${b64}") format("woff2");}`,
    );
  }
  return rules.join("\n");
})();

function escapeInlineScript(text) {
  return text.replace(/<\/script/gi, "<\\/script");
}

function escapeAttr(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

const innerAppDoc = `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Ascend — Aircraft owner portal</title>
  <style>${inlinedCss}</style>
</head>
<body>
  <div id="root"></div>
  <script>
    window.__ASCEND_SAMPLE_DATA__ = ${escapeInlineScript(sampleRaw)};
    window.__ASCEND_DESIGN_TOKENS__ = ${escapeInlineScript(tokensRaw)};
    window.__ASCEND_PREVIEW_THEME__ = "dark";
  </script>
  <script>${escapeInlineScript(jsFile.text)}</script>
</body>
</html>`;

const safeSrcDoc = escapeAttr(innerAppDoc);

const showcaseHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Ascend — Interactive Desktop & Mobile Prototype Preview</title>
  <style>
    ${showcaseFontsCss}
    :root {
      --stage-bg: #05080f;
      --stage-surface: rgba(16, 23, 35, 0.82);
      --stage-border: rgba(235, 212, 162, 0.22);
      --stage-ink: #f3f6fb;
      --stage-quiet: #96a4b8;
      --champagne: #c8a96e;
      --champagne-bright: #ebd4a2;
      --font-luxury: "Cormorant Garamond", "Iowan Old Style", Georgia, serif;
      --font-ui: "Plus Jakarta Sans", "Inter", system-ui, -apple-system, sans-serif;
    }

    *, *::before, *::after { box-sizing: border-box; }

    body {
      margin: 0;
      min-height: 100vh;
      background:
        radial-gradient(ellipse 70% 42% at 18% 0%, rgba(23, 70, 209, 0.24), transparent 65%),
        radial-gradient(ellipse 55% 38% at 85% 6%, rgba(200, 169, 110, 0.16), transparent 62%),
        var(--stage-bg);
      color: var(--stage-ink);
      font: 14px/1.5 var(--font-ui);
      -webkit-font-smoothing: antialiased;
    }

    .toolbar {
      position: sticky;
      top: 0;
      z-index: 10;
      background: var(--stage-surface);
      backdrop-filter: blur(22px) saturate(160%);
      -webkit-backdrop-filter: blur(22px) saturate(160%);
      border-bottom: 1px solid var(--stage-border);
      padding: 14px 24px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px 20px;
    }

    .title-block {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .crest {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      display: grid;
      place-items: center;
      font-weight: 700;
      font-size: 13px;
      letter-spacing: 0.06em;
      background: linear-gradient(135deg, #1746d1, #0b2266);
      border: 1px solid rgba(235, 212, 162, 0.45);
      box-shadow: 0 8px 22px -8px rgba(200, 169, 110, 0.45);
    }

    .title-block h1 {
      margin: 0;
      font-family: var(--font-luxury);
      font-size: 24px;
      font-weight: 700;
      line-height: 1.1;
      letter-spacing: 0.01em;
    }

    .title-block p {
      margin: 2px 0 0;
      color: var(--stage-quiet);
      font-size: 12px;
    }

    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
    }

    .seg {
      display: inline-flex;
      gap: 4px;
      padding: 4px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.12);
    }

    .seg button {
      cursor: pointer;
      min-height: 44px;
      border: 1px solid transparent;
      border-radius: 9px;
      background: transparent;
      color: var(--stage-quiet);
      font: 600 15px/1 var(--font-luxury);
      letter-spacing: 0.025em;
      padding: 8px 14px;
      transition: background 180ms ease, color 180ms ease, border-color 180ms ease;
    }

    .seg button:hover {
      color: var(--stage-ink);
    }

    .seg button[aria-pressed="true"] {
      background: rgba(255, 255, 255, 0.11);
      color: var(--stage-ink);
      border-color: rgba(235, 212, 162, 0.58);
      box-shadow: 0 0 18px -6px rgba(200, 169, 110, 0.45);
    }

    .stage {
      max-width: 1720px;
      margin: 0 auto;
      padding: 24px 24px 40px;
      display: flex;
      flex-wrap: nowrap;
      justify-content: center;
      align-items: flex-start;
      gap: 28px;
    }

    @media (max-width: 1024px) {
      .stage {
        flex-wrap: wrap;
      }
    }

    .device-col {
      display: grid;
      gap: 12px;
      justify-items: center;
    }

    .device-label {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--champagne-bright);
    }

    .device-label span {
      color: var(--stage-quiet);
      font-weight: 600;
      letter-spacing: 0.06em;
    }

    /* Desktop Bezel */
    .desktop-shell {
      border-radius: 20px;
      border: 1px solid rgba(235, 212, 162, 0.28);
      background: #0d1420;
      box-shadow:
        0 30px 70px -24px rgba(0, 0, 0, 0.85),
        0 0 36px -14px rgba(200, 169, 110, 0.24);
      overflow: hidden;
    }

    .desktop-chrome {
      height: 36px;
      padding: 0 14px;
      display: flex;
      align-items: center;
      gap: 8px;
      background: rgba(255, 255, 255, 0.04);
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    }

    .dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.18);
    }

    .url-bar {
      margin-inline: auto;
      padding: 4px 18px;
      border-radius: 999px;
      font-size: 12px;
      color: var(--stage-quiet);
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.08);
    }

    .desktop-viewport {
      position: relative;
      overflow: hidden;
      background: #070b12;
    }

    .desktop-viewport iframe {
      display: block;
      width: 1200px;
      height: 780px;
      border: 0;
      transform-origin: top left;
    }

    /* Titanium Mobile Bezel */
    .phone-shell {
      padding: 12px;
      border-radius: 44px;
      border: 1.5px solid rgba(235, 212, 162, 0.36);
      background: linear-gradient(160deg, #1b2434 0%, #0d131f 55%, #161f2e 100%);
      box-shadow:
        0 32px 72px -20px rgba(0, 0, 0, 0.88),
        0 0 38px -12px rgba(200, 169, 110, 0.28);
    }

    .phone-screen {
      width: 390px;
      height: 780px;
      border-radius: 34px;
      overflow: hidden;
      background: #070b12;
      border: 1px solid rgba(255, 255, 255, 0.1);
      position: relative;
    }

    .phone-screen iframe {
      display: block;
      width: 390px;
      height: 780px;
      border: 0;
    }

    .hidden {
      display: none !important;
    }

    @media (max-width: 440px) {
      .phone-screen {
        width: calc(100vw - 48px);
        max-width: 390px;
      }
      .phone-screen iframe {
        width: 100%;
      }
    }
  </style>
</head>
<body>
  <header class="toolbar">
    <div class="title-block">
      <div class="crest" aria-hidden="true">YC</div>
      <div>
        <h1>Aircraft Owner Portal — Shareable Prototype</h1>
        <p>Interactive desktop &amp; mobile preview · Sample aviation data · Works offline with no server</p>
      </div>
    </div>

    <div class="controls">
      <div class="seg" role="group" aria-label="Preview layout">
        <button type="button" data-mode="both" aria-pressed="true">Desktop + Mobile</button>
        <button type="button" data-mode="desktop" aria-pressed="false">Desktop (1200px)</button>
        <button type="button" data-mode="mobile" aria-pressed="false">Mobile (390px)</button>
      </div>
      <div class="seg" role="group" aria-label="Preview theme">
        <button type="button" data-theme-btn="dark" aria-pressed="true">Obsidian Dark</button>
        <button type="button" data-theme-btn="light" aria-pressed="false">Porcelain Light</button>
      </div>
    </div>
  </header>

  <main class="stage">
    <section id="col-desktop" class="device-col" aria-label="Desktop preview">
      <div class="device-label">Desktop Preview <span>1200 × 780</span></div>
      <div class="desktop-shell">
        <div class="desktop-chrome" aria-hidden="true">
          <span class="dot"></span>
          <span class="dot"></span>
          <span class="dot"></span>
          <div class="url-bar">portal.yourcompany.aero</div>
        </div>
        <div id="desktop-viewport" class="desktop-viewport">
          <iframe
            id="frame-desktop"
            title="Desktop Aircraft Owner Portal Prototype"
            srcdoc="${safeSrcDoc}"
          ></iframe>
        </div>
      </div>
    </section>

    <section id="col-mobile" class="device-col" aria-label="Mobile preview">
      <div class="device-label">Mobile Preview <span>390 × 780</span></div>
      <div class="phone-shell">
        <div class="phone-screen">
          <iframe
            id="frame-mobile"
            title="Mobile Aircraft Owner Portal Prototype"
            srcdoc="${safeSrcDoc}"
          ></iframe>
        </div>
      </div>
    </section>
  </main>

  <script>
    (function () {
      const colDesktop = document.getElementById("col-desktop");
      const colMobile = document.getElementById("col-mobile");
      const desktopViewport = document.getElementById("desktop-viewport");
      const frameDesktop = document.getElementById("frame-desktop");
      const frameMobile = document.getElementById("frame-mobile");
      const modeButtons = Array.from(document.querySelectorAll("[data-mode]"));
      const themeButtons = Array.from(document.querySelectorAll("[data-theme-btn]"));

      let currentMode = "both";
      let currentTheme = "dark";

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
        [frameDesktop, frameMobile].forEach((frame) => {
          if (frame && frame.contentWindow) {
            frame.contentWindow.postMessage({ type: "ascend-preview-theme", theme }, "*");
          }
        });
      }

      modeButtons.forEach((btn) => {
        btn.addEventListener("click", () => applyMode(btn.dataset.mode || "both"));
      });
      themeButtons.forEach((btn) => {
        btn.addEventListener("click", () => pushTheme(btn.dataset.themeBtn || "dark"));
      });

      [frameDesktop, frameMobile].forEach((frame) => {
        frame.addEventListener("load", () => {
          if (frame.contentWindow) {
            frame.contentWindow.postMessage({ type: "ascend-preview-theme", theme: currentTheme }, "*");
          }
        });
      });

      window.addEventListener("resize", fitDesktop);
      applyMode("both");
    })();
  </script>
</body>
</html>
`;

await mkdir(path.dirname(outPath), { recursive: true });
await writeFile(outPath, showcaseHtml, "utf8");
await mkdir(path.join(rootDir, "dist"), { recursive: true });
await writeFile(path.join(rootDir, "dist", "preview.html"), showcaseHtml, "utf8");

const kb = (Buffer.byteLength(showcaseHtml, "utf8") / 1024).toFixed(1);
console.log(`Built shareable desktop + mobile prototype preview: ${path.relative(rootDir, outPath)} (${kb} KB)`);
