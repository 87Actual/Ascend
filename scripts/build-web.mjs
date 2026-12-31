import { build, context } from "esbuild";
import { existsSync } from "node:fs";
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";

const watchMode = process.argv.includes("--watch");
const devPersonSwitch = process.env.PORTAL_PRODUCTION_BUILD === "1" ? "false" : "true";
const rootDir = process.cwd();
const distDir = path.join(rootDir, "dist");

await rm(distDir, { recursive: true, force: true });
await mkdir(distDir, { recursive: true });
await cp(path.join(rootDir, "web", "index.html"), path.join(distDir, "index.html"));
await cp(path.join(rootDir, "web", "public"), distDir, { recursive: true });
const previewSrc = path.join(rootDir, "prototype", "shareable-preview.html");
if (existsSync(previewSrc)) {
  await cp(previewSrc, path.join(distDir, "preview.html"));
}

/** @type {import("esbuild").BuildOptions} */
const buildOptions = {
  entryPoints: [path.join(rootDir, "web", "src", "main.tsx")],
  bundle: true,
  format: "esm",
  target: ["es2022"],
  outdir: path.join(distDir, "assets"),
  entryNames: "app",
  sourcemap: true,
  minify: !watchMode,
  jsx: "automatic",
  external: ["/fonts/*"],
  define: {
    "process.env.NODE_ENV": JSON.stringify(watchMode ? "development" : "production"),
    "process.env.DEV_PERSON_SWITCH": JSON.stringify(devPersonSwitch),
  },
  logLevel: "info",
};

if (watchMode) {
  const ctx = await context(buildOptions);
  await ctx.watch();
  console.log("esbuild watching web/src -> dist/assets (static build only; Rust serves dist/)");
} else {
  await build(buildOptions);
}
