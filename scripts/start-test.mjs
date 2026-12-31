import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const rootDir = process.cwd();

function findCargo() {
  const probe = spawnSync("cargo", ["--version"], { stdio: "ignore" });
  if (probe.status === 0) return "cargo";
  const home = process.env.HOME;
  if (home) {
    const candidate = path.join(home, ".cargo", "bin", "cargo");
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

const cargo = findCargo();
const debugBin = path.join(rootDir, "target", "debug", "ascend-owner-portal");
const releaseBin = path.join(rootDir, "target", "release", "ascend-owner-portal");

let child;
if (cargo) {
  child = spawn(cargo, ["run", "--manifest-path", "server/Cargo.toml"], {
    cwd: rootDir,
    stdio: "inherit",
  });
} else if (existsSync(releaseBin)) {
  child = spawn(releaseBin, [], { cwd: rootDir, stdio: "inherit" });
} else if (existsSync(debugBin)) {
  child = spawn(debugBin, [], { cwd: rootDir, stdio: "inherit" });
} else {
  console.error(
    "Neither cargo nor a compiled server binary was found. Install Rust (rustup) or build target/debug/ascend-owner-portal first.",
  );
  process.exit(1);
}

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => child.kill(sig));
}
child.on("exit", (code) => process.exit(code ?? 0));
