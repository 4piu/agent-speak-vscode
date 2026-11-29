import * as assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildConfiguredArguments,
  buildControlledPath,
  buildServeArguments,
  executableName,
  resolveTarget
} from "../src/runtime";

describe("runtime target resolution", () => {
  it("maps every initially packaged target", () => {
    assert.equal(resolveTarget("darwin", "arm64"), "darwin-arm64");
    assert.equal(resolveTarget("darwin", "x64"), "darwin-x64");
    assert.equal(resolveTarget("linux", "x64"), "linux-x64");
    assert.equal(resolveTarget("win32", "x64"), "win32-x64");
  });

  it("rejects targets without a released Agent Speak binary", () => {
    assert.throws(
      () => resolveTarget("linux", "arm64"),
      /does not provide a VS Code runtime/
    );
  });

  it("uses the Windows executable suffix only on Windows", () => {
    assert.equal(executableName("agent-speak", "win32"), "agent-speak.exe");
    assert.equal(executableName("agent-speak", "darwin"), "agent-speak");
  });
});

describe("MCP launch construction", () => {
  it("uses an absolute authoritative profile", () => {
    assert.deepEqual(buildServeArguments("/profiles/config.toml"), [
      "serve",
      "--config",
      "/profiles/config.toml"
    ]);
    assert.throws(() => buildServeArguments("config.toml"), /must be absolute/);
  });

  it("adds an absolute extension-owned playback control descriptor", () => {
    assert.deepEqual(
      buildServeArguments("/profiles/config.toml", "/storage/control.json"),
      [
        "serve",
        "--config",
        "/profiles/config.toml",
        "--control-file",
        "/storage/control.json"
      ]
    );
    assert.throws(
      () => buildServeArguments("/profiles/config.toml", "control.json"),
      /control descriptor path must be absolute/
    );
  });

  it("passes an explicit profile to every config-aware command", () => {
    assert.deepEqual(
      buildConfiguredArguments(["config", "validate"], "/profiles/config.toml"),
      ["config", "validate", "--config", "/profiles/config.toml"]
    );
    assert.deepEqual(
      buildConfiguredArguments(["provider", "info"], "/profiles/config.toml"),
      ["provider", "info", "--config", "/profiles/config.toml"]
    );
  });

  it("prepends managed directories and removes unsafe POSIX entries", () => {
    assert.equal(
      buildControlledPath({
        bundledRuntimeDirectory: "/extension/runtime/bin",
        inheritedPath: "/usr/bin:.:relative:/usr/local/bin:/usr/bin::",
        managedProviderDirectory: "/global/providers/bin",
        platform: "darwin"
      }),
      "/global/providers/bin:/extension/runtime/bin:/usr/bin:/usr/local/bin"
    );
  });

  it("deduplicates Windows entries case-insensitively", () => {
    assert.equal(
      buildControlledPath({
        bundledRuntimeDirectory: "C:\\Extension\\runtime\\bin",
        inheritedPath:
          "C:\\Windows\\System32;.;relative;C:\\extension\\RUNTIME\\bin",
        managedProviderDirectory: "C:\\AgentSpeak\\providers\\bin",
        platform: "win32"
      }),
      "C:\\AgentSpeak\\providers\\bin;C:\\Extension\\runtime\\bin;C:\\Windows\\System32"
    );
  });

  it("rejects a relative managed executable directory", () => {
    assert.throws(
      () =>
        buildControlledPath({
          bundledRuntimeDirectory: "/extension/runtime/bin",
          managedProviderDirectory: "providers/bin",
          platform: "linux"
        }),
      /not absolute/
    );
  });
});
