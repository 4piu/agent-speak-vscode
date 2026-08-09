import * as path from "node:path";

import expectedRuntime from "../runtime/expected.json";

export const AGENT_SPEAK_VERSION = expectedRuntime.agent_speak_version;
export const MCP_PROVIDER_ID = "4piu.agent-speak";

export type SupportedTarget =
  | "darwin-arm64"
  | "darwin-x64"
  | "linux-x64"
  | "win32-x64";

export function resolveTarget(
  platform: NodeJS.Platform = process.platform,
  architecture: string = process.arch
): SupportedTarget {
  const key = `${platform}-${architecture}`;
  switch (key) {
    case "darwin-arm64":
    case "darwin-x64":
    case "linux-x64":
    case "win32-x64":
      return key;
    default:
      throw new Error(
        `Agent Speak does not provide a VS Code runtime for ${platform}/${architecture}`
      );
  }
}

export function executableName(
  basename: string,
  platform: NodeJS.Platform = process.platform
): string {
  return platform === "win32" ? `${basename}.exe` : basename;
}

export function buildServeArguments(
  profilePath: string,
  controlDescriptorPath?: string
): string[] {
  const arguments_ = buildConfiguredArguments(["serve"], profilePath);
  if (controlDescriptorPath === undefined) {
    return arguments_;
  }
  if (!path.isAbsolute(controlDescriptorPath)) {
    throw new Error("the Agent Speak control descriptor path must be absolute");
  }
  return [...arguments_, "--control-file", controlDescriptorPath];
}

export function buildConfiguredArguments(
  command: readonly string[],
  profilePath: string,
  remainingArguments: readonly string[] = []
): string[] {
  if (!path.isAbsolute(profilePath)) {
    throw new Error("the Agent Speak profile path must be absolute");
  }
  return [...command, "--config", profilePath, ...remainingArguments];
}

export interface ControlledPathOptions {
  readonly managedProviderDirectory: string;
  readonly bundledRuntimeDirectory: string;
  readonly inheritedPath?: string;
  readonly platform?: NodeJS.Platform;
}

export function buildControlledPath(options: ControlledPathOptions): string {
  const platform = options.platform ?? process.platform;
  const pathImplementation = platform === "win32" ? path.win32 : path.posix;
  const delimiter = platform === "win32" ? ";" : ":";
  const required = [
    options.managedProviderDirectory,
    options.bundledRuntimeDirectory
  ];

  for (const entry of required) {
    if (!pathImplementation.isAbsolute(entry)) {
      throw new Error(`managed executable directory is not absolute: ${entry}`);
    }
  }

  const inherited = (options.inheritedPath ?? "").split(delimiter);
  const candidates = [...required, ...inherited];
  const seen = new Set<string>();
  const accepted: string[] = [];

  for (const candidate of candidates) {
    const trimmed = candidate.trim();
    if (!trimmed || trimmed === "." || !pathImplementation.isAbsolute(trimmed)) {
      continue;
    }

    const normalized = pathImplementation.normalize(trimmed);
    const identity = platform === "win32" ? normalized.toLowerCase() : normalized;
    if (!seen.has(identity)) {
      seen.add(identity);
      accepted.push(normalized);
    }
  }

  return accepted.join(delimiter);
}

export function inheritedPathEnvironment(): {
  readonly key: string;
  readonly value: string;
} {
  if (process.platform !== "win32") {
    return { key: "PATH", value: process.env.PATH ?? "" };
  }

  const key = Object.keys(process.env).find(
    (candidate) => candidate.toLowerCase() === "path"
  );
  return { key: key ?? "Path", value: key ? (process.env[key] ?? "") : "" };
}
