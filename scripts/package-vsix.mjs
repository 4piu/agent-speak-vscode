import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const targetIndex = process.argv.indexOf("--target");
const requestedTarget = targetIndex === -1 ? undefined : process.argv[targetIndex + 1];
if (!requestedTarget) {
  throw new Error("package:vsix requires --target <platform-architecture>");
}

const manifest = JSON.parse(
  await readFile(path.join(repositoryRoot, "runtime", "manifest.json"), "utf8")
);
if (manifest.target !== requestedTarget) {
  throw new Error(
    `refusing to label a ${manifest.target} runtime as ${requestedTarget}`
  );
}

const vsce = path.join(
  repositoryRoot,
  "node_modules",
  "@vscode",
  "vsce",
  "vsce"
);
const result = spawnSync(
  process.execPath,
  [
    vsce,
    "package",
    "--no-dependencies",
    "--readme-path",
    "MARKETPLACE.md",
    "--target",
    requestedTarget
  ],
  {
    cwd: repositoryRoot,
    encoding: "utf8",
    shell: false,
    stdio: "inherit"
  }
);
if (result.error) {
  throw result.error;
}
if (result.status !== 0) {
  process.exitCode = result.status ?? 1;
}
