import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

test("vercel.json enforces strict lockdown headers (connect-src none, self-hosted fonts, no sensors, noindex)", () => {
  const cfg = JSON.parse(readFileSync("vercel.json", "utf8"));
  assert.equal(cfg.outputDirectory, "preview-dist");
  assert.equal(cfg.buildCommand, "npm run build:pwa-preview");
  assert.equal(cfg.installCommand, "npm ci");

  const globalRule = cfg.headers.find((h) => h.source === "/(.*)");
  assert.ok(globalRule, "global header rule missing");
  const headerMap = new Map(globalRule.headers.map((h) => [h.key, h.value]));

  const csp = headerMap.get("Content-Security-Policy") ?? "";
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /font-src 'self'/);
  assert.match(csp, /connect-src 'none'/);
  assert.match(csp, /form-action 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /googleapis|gstatic|unsafe-eval/);

  assert.equal(headerMap.get("X-Frame-Options"), "DENY");
  assert.equal(headerMap.get("X-Content-Type-Options"), "nosniff");
  assert.equal(headerMap.get("Referrer-Policy"), "no-referrer");
  assert.match(headerMap.get("X-Robots-Tag") ?? "", /noindex/);
  assert.match(headerMap.get("Permissions-Policy") ?? "", /camera=\(\)/);
  assert.match(headerMap.get("Permissions-Policy") ?? "", /geolocation=\(\)/);
  assert.match(headerMap.get("Permissions-Policy") ?? "", /payment=\(\)/);
});

test("preview-dist contains a locked-down installable PWA with zero inline scripts, zero Google calls, and zero browser storage", () => {
  assert.equal(existsSync("preview-dist/index.html"), true);
  assert.equal(existsSync("preview-dist/embed.html"), true);
  assert.equal(existsSync("preview-dist/showcase.html"), true);
  assert.equal(existsSync("preview-dist/sw.js"), true);
  assert.equal(existsSync("preview-dist/robots.txt"), true);
  assert.equal(existsSync("preview-dist/apple-touch-icon.png"), true);
  assert.equal(existsSync("preview-dist/fonts/cormorant-garamond-latin-600-normal.woff2"), true);
  assert.equal(existsSync("preview-dist/fonts/plus-jakarta-sans-latin-600-normal.woff2"), true);

  const indexHtml = readFileSync("preview-dist/index.html", "utf8");
  const showcaseHtml = readFileSync("preview-dist/showcase.html", "utf8");
  const appJs = readFileSync("preview-dist/assets/app.js", "utf8");
  const swJs = readFileSync("preview-dist/sw.js", "utf8");
  const manifest = JSON.parse(readFileSync("preview-dist/manifest.webmanifest", "utf8"));
  const robots = readFileSync("preview-dist/robots.txt", "utf8");

  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "/");
  assert.match(robots, /Disallow:\s*\//);

  // Zero inline scripts so script-src 'self' works cleanly
  assert.doesNotMatch(indexHtml, /<script(?![^>]*\bsrc=)[^>]*>/i);
  assert.doesNotMatch(showcaseHtml, /<script(?![^>]*\bsrc=)[^>]*>/i);

  // Zero third-party font or tracking domains
  assert.doesNotMatch(indexHtml + showcaseHtml + appJs, /fonts\.googleapis\.com|fonts\.gstatic\.com/);

  // Zero persistent private browser storage
  assert.doesNotMatch(appJs, /localStorage|sessionStorage|indexedDB/);

  // Service worker strictly restricts caching to same-origin GET static shell allowlist
  assert.match(swJs, /url\.origin !== self\.location\.origin/);
  assert.match(swJs, /STATIC_ASSETS\.includes\(url\.pathname\)/);
});
