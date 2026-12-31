import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const shouldZip = process.argv.includes("--zip");
const rootDir = process.cwd();
const outDir = path.join(rootDir, "preview-dist");
const assetsDir = path.join(outDir, "assets");
const zipPath = path.join(rootDir, "ascend-preview-pwa.zip");

const [sampleRaw, tokensRaw] = await Promise.all([
  readFile(path.join(rootDir, "api", "sample-data.json"), "utf8"),
  readFile(path.join(rootDir, "design", "tokens.json"), "utf8"),
]);

await rm(outDir, { recursive: true, force: true });
await mkdir(assetsDir, { recursive: true });

// Copy static icons and self-hosted WOFF2 fonts (zero third-party font calls)
await cp(path.join(rootDir, "web", "public", "fonts"), path.join(outDir, "fonts"), {
  recursive: true,
});
await cp(path.join(rootDir, "web", "public", "icon-192.png"), path.join(outDir, "icon-192.png"));
await cp(path.join(rootDir, "web", "public", "icon-512.png"), path.join(outDir, "icon-512.png"));
await cp(
  path.join(rootDir, "web", "public", "icon-192.png"),
  path.join(outDir, "apple-touch-icon.png"),
);

// Bundle the PWA app with in-memory sample data (zero backend, zero inline scripts)
await build({
  entryPoints: [path.join(rootDir, "web", "src", "preview", "pwaEntry.tsx")],
  bundle: true,
  format: "esm",
  target: ["es2022"],
  outdir: assetsDir,
  entryNames: "app",
  minify: true,
  jsx: "automatic",
  external: ["/fonts/*"],
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
    "process.env.DEV_PERSON_SWITCH": JSON.stringify("true"),
    __PWA_SAMPLE_DATA__: sampleRaw,
    __PWA_DESIGN_TOKENS__: tokensRaw,
  },
  logLevel: "warning",
});

// PWA Web App Manifest (Obsidian Dark standalone executive experience)
const manifest = {
  name: "Ascend — Aircraft owner portal (Preview)",
  short_name: "Ascend Portal",
  description: "Interactive aircraft owner portal preview using sample aviation data.",
  start_url: "/",
  scope: "/",
  display: "standalone",
  background_color: "#070b12",
  theme_color: "#070b12",
  icons: [
    { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any maskable" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any maskable" },
  ],
};
await writeFile(
  path.join(outDir, "manifest.webmanifest"),
  `${JSON.stringify(manifest, null, 2)}\n`,
  "utf8",
);

// Block all search-engine crawling/indexing of preview deployments
await writeFile(path.join(outDir, "robots.txt"), "User-agent: *\nDisallow: /\n", "utf8");

// Main installable PWA shell (also written to embed.html for same-origin showcase framing)
const appHtml = `<!DOCTYPE html>
<html lang="en" data-theme="dark">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="color-scheme" content="dark light" />
    <meta name="theme-color" content="#070b12" />
    <meta name="robots" content="noindex, nofollow, noarchive" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="Ascend Portal" />
    <title>Ascend — Aircraft owner portal</title>
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="icon" href="/icon-192.png" type="image/png" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <link rel="stylesheet" href="/assets/app.css" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/assets/app.js"></script>
  </body>
</html>
`;
await writeFile(path.join(outDir, "index.html"), appHtml, "utf8");
await writeFile(path.join(outDir, "embed.html"), appHtml, "utf8");

// Executive Desktop + Mobile Showcase (/showcase.html) with external CSS & JS (strict script-src 'self')
const showcaseCss = `@font-face {
  font-family: "Cormorant Garamond";
  font-style: normal;
  font-weight: 600;
  font-display: swap;
  src: url("/fonts/cormorant-garamond-latin-600-normal.woff2") format("woff2");
}
@font-face {
  font-family: "Cormorant Garamond";
  font-style: normal;
  font-weight: 700;
  font-display: swap;
  src: url("/fonts/cormorant-garamond-latin-700-normal.woff2") format("woff2");
}
@font-face {
  font-family: "Plus Jakarta Sans";
  font-style: normal;
  font-weight: 500;
  font-display: swap;
  src: url("/fonts/plus-jakarta-sans-latin-500-normal.woff2") format("woff2");
}
@font-face {
  font-family: "Plus Jakarta Sans";
  font-style: normal;
  font-weight: 600;
  font-display: swap;
  src: url("/fonts/plus-jakarta-sans-latin-600-normal.woff2") format("woff2");
}
@font-face {
  font-family: "Plus Jakarta Sans";
  font-style: normal;
  font-weight: 700;
  font-display: swap;
  src: url("/fonts/plus-jakarta-sans-latin-700-normal.woff2") format("woff2");
}

:root {
  --stage-bg: #05080f;
  --stage-surface: rgba(16, 23, 35, 0.84);
  --stage-border: rgba(235, 212, 162, 0.22);
  --stage-ink: #f3f6fb;
  --stage-quiet: #96a4b8;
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
  gap: 10px;
}

.seg {
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.12);
}

.seg button,
.open-app-link {
  cursor: pointer;
  min-height: 44px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: transparent;
  color: var(--stage-quiet);
  font: 600 15px/1 var(--font-luxury);
  letter-spacing: 0.025em;
  padding: 8px 14px;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  transition: background 180ms ease, color 180ms ease, border-color 180ms ease;
}

.seg button:hover,
.open-app-link:hover {
  color: var(--stage-ink);
}

.seg button[aria-pressed="true"] {
  background: rgba(255, 255, 255, 0.11);
  color: var(--stage-ink);
  border-color: rgba(235, 212, 162, 0.58);
  box-shadow: 0 0 18px -6px rgba(200, 169, 110, 0.45);
}

.open-app-link {
  border-color: rgba(235, 212, 162, 0.35);
  color: var(--champagne-bright);
  background: rgba(200, 169, 110, 0.08);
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
`;

const showcaseJs = `(function () {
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
`;

const showcaseHtml = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow, noarchive" />
    <title>Ascend — Desktop &amp; Mobile Prototype Showcase</title>
    <link rel="icon" href="/icon-192.png" type="image/png" />
    <link rel="stylesheet" href="/assets/showcase.css" />
  </head>
  <body>
    <header class="toolbar">
      <div class="title-block">
        <div class="crest" aria-hidden="true">YC</div>
        <div>
          <h1>Aircraft Owner Portal — Executive Showcase</h1>
          <p>Locked-down static PWA preview · Self-hosted fonts · Zero outbound network calls</p>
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
        <div class="seg" role="group" aria-label="Presentation mode">
          <button type="button" id="toggle-clean" aria-pressed="false">Client view</button>
        </div>
        <a class="open-app-link" href="/?clean=1">Open full PWA</a>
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
              src="/embed.html?theme=dark"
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
              src="/embed.html?theme=dark"
            ></iframe>
          </div>
        </div>
      </section>
    </main>

    <script src="/assets/showcase.js" defer></script>
  </body>
</html>
`;

await writeFile(path.join(assetsDir, "showcase.css"), showcaseCss, "utf8");
await writeFile(path.join(assetsDir, "showcase.js"), showcaseJs, "utf8");
await writeFile(path.join(outDir, "showcase.html"), showcaseHtml, "utf8");

// Static-shell-only Service Worker (caches ONLY public UI assets & self-hosted fonts; never user/API data)
const fontFiles = (await readdir(path.join(outDir, "fonts")))
  .filter((f) => f.endsWith(".woff2"))
  .map((f) => `/fonts/${f}`);

const staticAssets = [
  "/",
  "/index.html",
  "/embed.html",
  "/showcase.html",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
  "/assets/app.js",
  "/assets/app.css",
  "/assets/showcase.js",
  "/assets/showcase.css",
  ...fontFiles,
];

const swJs = `// Static-shell-only Service Worker for the Ascend Preview PWA.
// Strictly caches public UI shell assets and self-hosted fonts on the same origin.
// Never caches API calls, user input, or any cross-origin resource.
const CACHE_NAME = "ascend-preview-shell-v1";
const STATIC_ASSETS = ${JSON.stringify(staticAssets, null, 2)};

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!STATIC_ASSETS.includes(url.pathname)) return;

  event.respondWith(
    caches.match(url.pathname).then((cached) => cached || fetch(req)),
  );
});
`;
await writeFile(path.join(outDir, "sw.js"), swJs, "utf8");

// Emit Vercel Build Output API v3 (.vercel/output/static + .vercel/output/config.json)
// so Vercel deploys static assets + locked-down headers directly without static-build dir mismatches.
const vercelOutDir = path.join(rootDir, ".vercel", "output");
const vercelStaticDir = path.join(vercelOutDir, "static");
await rm(vercelOutDir, { recursive: true, force: true });
await mkdir(vercelStaticDir, { recursive: true });
await cp(outDir, vercelStaticDir, { recursive: true });

const vercelOutputConfig = {
  version: 3,
  routes: [
    {
      src: "/(.*)",
      headers: {
        "Content-Security-Policy":
          "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; manifest-src 'self'; worker-src 'self'; connect-src 'none'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; upgrade-insecure-requests",
        "Permissions-Policy":
          "camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=(), accelerometer=(), gyroscope=(), magnetometer=(), autoplay=(), display-capture=(), interest-cohort=()",
        "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
      },
      continue: true,
    },
    {
      src: "^/embed\\.html$",
      headers: {
        "Content-Security-Policy":
          "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; manifest-src 'self'; worker-src 'none'; connect-src 'none'; frame-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; object-src 'none'; upgrade-insecure-requests",
        "X-Frame-Options": "SAMEORIGIN",
      },
      continue: true,
    },
    {
      src: "^/sw\\.js$",
      headers: {
        "Content-Security-Policy": "default-src 'none'; script-src 'self'; connect-src 'self'",
        "Cache-Control": "no-cache, no-store, must-revalidate",
        "Service-Worker-Allowed": "/",
      },
      continue: true,
    },
    {
      src: "^/fonts/(.*)$",
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
      },
      continue: true,
    },
    {
      handle: "filesystem",
    },
  ],
};
await writeFile(
  path.join(vercelOutDir, "config.json"),
  `${JSON.stringify(vercelOutputConfig, null, 2)}\n`,
  "utf8",
);

console.log(
  `Built locked-down Vercel PWA preview in ${path.relative(rootDir, outDir)} and .vercel/output (${staticAssets.length} cached static shell assets)`,
);

if (shouldZip) {
  await rm(zipPath, { force: true });
  execFileSync(
    "python3",
    [
      "-c",
      `import os, zipfile, sys
src, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zf:
    for root, _, files in os.walk(src):
        for name in sorted(files):
            full = os.path.join(root, name)
            zf.write(full, os.path.relpath(full, src))
`,
      outDir,
      zipPath,
    ],
    { stdio: "inherit" },
  );
  const { statSync } = await import("node:fs");
  const kb = (statSync(zipPath).size / 1024).toFixed(1);
  console.log(`Packaged downloadable PWA archive: ${path.relative(rootDir, zipPath)} (${kb} KB)`);
}
