import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

test("Vercel Build Output API v3 config enforces strict lockdown headers (connect-src none, self-hosted fonts, no sensors, noindex)", () => {
  const vercelJson = JSON.parse(readFileSync("vercel.json", "utf8"));
  assert.equal(vercelJson.framework, null);
  assert.equal(vercelJson.outputDirectory, null);
  assert.equal(vercelJson.buildCommand, "npm run build:pwa-preview");
  assert.equal(vercelJson.installCommand, "npm ci");

  const vercelIgnore = readFileSync(".vercelignore", "utf8");
  assert.match(vercelIgnore, /^Cargo\.toml$/m);
  assert.match(vercelIgnore, /^server\/$/m);

  assert.equal(existsSync(".vercel/output/config.json"), true);
  assert.equal(existsSync(".vercel/output/static/index.html"), true);
  assert.equal(existsSync(".vercel/output/static/showcase.html"), true);
  assert.equal(existsSync(".vercel/output/static/embed.html"), true);
  assert.equal(existsSync(".vercel/output/static/sw.js"), true);

  const cfg = JSON.parse(readFileSync(".vercel/output/config.json", "utf8"));
  assert.equal(cfg.version, 3);

  const globalRule = cfg.routes.find((r) => r.src === "/(.*)");
  assert.ok(globalRule, "global header route missing");
  assert.equal(globalRule.continue, true);

  const h = globalRule.headers;
  const csp = h["Content-Security-Policy"] ?? "";
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /font-src 'self'/);
  assert.match(csp, /connect-src 'none'/);
  assert.match(csp, /form-action 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /googleapis|gstatic|unsafe-eval/);

  assert.equal(h["X-Frame-Options"], "DENY");
  assert.equal(h["X-Content-Type-Options"], "nosniff");
  assert.equal(h["Referrer-Policy"], "no-referrer");
  assert.match(h["X-Robots-Tag"] ?? "", /noindex/);
  assert.match(h["Permissions-Policy"] ?? "", /camera=\(\)/);
  assert.match(h["Permissions-Policy"] ?? "", /geolocation=\(\)/);
  assert.match(h["Permissions-Policy"] ?? "", /payment=\(\)/);

  const fsHandler = cfg.routes.find((r) => r.handle === "filesystem");
  assert.ok(fsHandler, "filesystem handler route missing");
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
