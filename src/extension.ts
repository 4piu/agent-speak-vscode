import { constants as fsConstants } from "node:fs";
import { access } from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";

import { CommandError, runCommand } from "./process";
import {
  AGENT_SPEAK_VERSION,
  MCP_PROVIDER_ID,
  PROFILE_URI_STATE_KEY,
  buildControlledPath,
  buildServeArguments,
  executableName,
  inheritedPathEnvironment,
  resolveTarget
} from "./runtime";

const OUTPUT_CHANNEL_NAME = "Agent Speak";

class AgentSpeakExtension {
  private readonly definitionChanged = new vscode.EventEmitter<void>();
  private readonly output: vscode.OutputChannel;
  private readonly runtimeDirectory: vscode.Uri;
  private readonly executable: vscode.Uri;
  private readonly managedProfile: vscode.Uri;
  private readonly providerDirectory: vscode.Uri;

  public constructor(private readonly context: vscode.ExtensionContext) {
    this.output = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME);
    this.runtimeDirectory = vscode.Uri.file(
      context.asAbsolutePath(path.join("runtime", "bin"))
    );
    this.executable = vscode.Uri.joinPath(
      this.runtimeDirectory,
      executableName("agent-speak")
    );
    this.managedProfile = vscode.Uri.joinPath(
      context.globalStorageUri,
      "config.toml"
    );
    this.providerDirectory = vscode.Uri.joinPath(
      context.globalStorageUri,
      "providers",
      "bin"
    );
  }

  public async activate(): Promise<void> {
    resolveTarget();
    await vscode.workspace.fs.createDirectory(this.context.globalStorageUri);
    await vscode.workspace.fs.createDirectory(this.providerDirectory);

    const provider: vscode.McpServerDefinitionProvider<vscode.McpStdioServerDefinition> = {
      onDidChangeMcpServerDefinitions: this.definitionChanged.event,
      provideMcpServerDefinitions: () => [this.createServerDefinition()],
      resolveMcpServerDefinition: async () => {
        try {
          await this.ensureRuntime();
          const profile = await this.ensureProfile();
          return profile === undefined
            ? undefined
            : this.createServerDefinition(profile);
        } catch (error) {
          this.reportError("MCP startup", error);
          return undefined;
        }
      }
    };

    this.context.subscriptions.push(
      this.output,
      this.definitionChanged,
      vscode.lm.registerMcpServerDefinitionProvider(MCP_PROVIDER_ID, provider),
      this.registerCommand("agentSpeak.setup", () => this.setUp()),
      this.registerCommand("agentSpeak.openProfile", () => this.openProfile()),
      this.registerCommand("agentSpeak.selectProfile", () =>
        this.selectExistingProfile()
      ),
      this.registerCommand("agentSpeak.validateProfile", () =>
        this.validateProfile()
      ),
      this.registerCommand("agentSpeak.showVoices", () =>
        this.runAndShow("Available voices", ["voices"])
      ),
      this.registerCommand("agentSpeak.showDevices", () =>
        this.runAndShow("Audio devices", ["devices"])
      ),
      this.registerCommand("agentSpeak.showHostDiagnostics", () =>
        this.showHostDiagnostics()
      ),
      this.registerCommand("agentSpeak.openProviderFolder", () =>
        this.openProviderFolder()
      ),
      vscode.commands.registerCommand("agentSpeak.showLogs", () =>
        this.output.show(true)
      )
    );
  }

  private createServerDefinition(
    profile: vscode.Uri = this.activeProfile()
  ): vscode.McpStdioServerDefinition {
    const inherited = inheritedPathEnvironment();
    const controlledPath = buildControlledPath({
      bundledRuntimeDirectory: this.runtimeDirectory.fsPath,
      inheritedPath: inherited.value,
      managedProviderDirectory: this.providerDirectory.fsPath
    });
    const version = `${this.context.extension.packageJSON.version}/agent-speak-${AGENT_SPEAK_VERSION}`;
    const definition = new vscode.McpStdioServerDefinition(
      "Agent Speak",
      this.executable.fsPath,
      buildServeArguments(profile.fsPath),
      { [inherited.key]: controlledPath },
      version
    );
    definition.cwd = this.context.globalStorageUri;
    return definition;
  }

  private activeProfile(): vscode.Uri {
    const stored = this.context.globalState.get<string>(PROFILE_URI_STATE_KEY);
    if (stored !== undefined) {
      try {
        const parsed = vscode.Uri.parse(stored);
        if (parsed.scheme === "file") {
          return parsed;
        }
      } catch {
        this.output.appendLine("Ignored an invalid saved profile URI.");
      }
    }
    return this.managedProfile;
  }

  private async ensureRuntime(): Promise<void> {
    try {
      await access(
        this.executable.fsPath,
        process.platform === "win32" ? fsConstants.F_OK : fsConstants.X_OK
      );
    } catch {
      const message =
        `The Agent Speak runtime is missing or cannot be executed at ` +
        `${this.executable.fsPath}. Reinstall the package for ${resolveTarget()}.`;
      this.output.appendLine(message);
      this.output.show(true);
      throw new Error(message);
    }
  }

  private async ensureProfile(): Promise<vscode.Uri | undefined> {
    const active = this.activeProfile();
    if (await this.fileExists(active)) {
      return active;
    }

    const action = await vscode.window.showInformationMessage(
      "Agent Speak needs a local profile before its MCP server can start.",
      "Create Profile",
      "Select Existing Profile"
    );
    if (action === "Create Profile") {
      return this.createManagedProfile();
    }
    if (action === "Select Existing Profile") {
      return this.selectExistingProfile();
    }
    return undefined;
  }

  private async setUp(): Promise<vscode.Uri | undefined> {
    const choice = await vscode.window.showQuickPick(
      [
        {
          label: "Create a local profile",
          description: "Generate a complete starter config.toml"
        },
        {
          label: "Select an existing profile",
          description: "Use an existing Agent Speak TOML file"
        }
      ],
      { placeHolder: "Choose how Agent Speak should be configured" }
    );

    if (choice?.label === "Create a local profile") {
      return this.createManagedProfile();
    }
    if (choice?.label === "Select an existing profile") {
      return this.selectExistingProfile();
    }
    return undefined;
  }

  private async createManagedProfile(): Promise<vscode.Uri> {
    await this.ensureRuntime();
    if (!(await this.fileExists(this.managedProfile))) {
      await vscode.workspace.fs.createDirectory(this.context.globalStorageUri);
      await this.runCli([
        "init",
        "--output",
        this.managedProfile.fsPath
      ]);
    }

    await this.selectProfile(this.managedProfile);
    void vscode.window.showInformationMessage(
      "Agent Speak is configured with a local profile."
    );
    return this.managedProfile;
  }

  private async selectExistingProfile(): Promise<vscode.Uri | undefined> {
    const selected = await vscode.window.showOpenDialog({
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: false,
      defaultUri: vscode.Uri.file(path.dirname(this.activeProfile().fsPath)),
      filters: { TOML: ["toml"] },
      openLabel: "Use Agent Speak Profile",
      title: "Select an Agent Speak profile"
    });
    const profile = selected?.[0];
    if (profile === undefined || profile.scheme !== "file") {
      return undefined;
    }
    await this.selectProfile(profile);
    return profile;
  }

  private async selectProfile(profile: vscode.Uri): Promise<void> {
    if (!(await this.fileExists(profile))) {
      throw new Error(`Agent Speak profile does not exist: ${profile.fsPath}`);
    }
    await this.context.globalState.update(
      PROFILE_URI_STATE_KEY,
      profile.toString()
    );
    this.definitionChanged.fire();
    this.output.appendLine(`Selected profile: ${profile.fsPath}`);
  }

  private async openProfile(): Promise<void> {
    const profile = await this.ensureProfile();
    if (profile === undefined) {
      return;
    }
    const document = await vscode.workspace.openTextDocument(profile);
    await vscode.window.showTextDocument(document);
  }

  private async validateProfile(): Promise<void> {
    const profile = await this.ensureProfile();
    if (profile === undefined) {
      return;
    }
    await this.runAndShow("Profile validation", [
      "validate",
      "--config",
      profile.fsPath
    ]);
    this.definitionChanged.fire();
  }

  private async showHostDiagnostics(): Promise<Record<string, unknown>> {
    const diagnostics = {
      extensionHostPolicy: "local UI",
      remoteName: vscode.env.remoteName ?? null,
      runtimeTarget: resolveTarget(),
      extensionPath: this.context.extensionUri.fsPath,
      globalStoragePath: this.context.globalStorageUri.fsPath,
      profilePath: this.activeProfile().fsPath,
      executablePath: this.executable.fsPath,
      providerDirectoryPath: this.providerDirectory.fsPath,
      mcpWorkingDirectory: this.context.globalStorageUri.fsPath
    };

    this.output.appendLine("\nHost diagnostics");
    this.output.appendLine(
      `Extension host policy: ${diagnostics.extensionHostPolicy}`
    );
    this.output.appendLine(
      `Remote workspace: ${diagnostics.remoteName ?? "none (local window)"}`
    );
    this.output.appendLine(`Runtime target: ${diagnostics.runtimeTarget}`);
    this.output.appendLine(`Extension path: ${diagnostics.extensionPath}`);
    this.output.appendLine(`Global storage: ${diagnostics.globalStoragePath}`);
    this.output.appendLine(`Profile: ${diagnostics.profilePath}`);
    this.output.appendLine(`MCP executable: ${diagnostics.executablePath}`);
    this.output.appendLine(
      `Provider directory: ${diagnostics.providerDirectoryPath}`
    );
    this.output.appendLine(
      `MCP working directory: ${diagnostics.mcpWorkingDirectory}`
    );
    this.output.show(true);

    return diagnostics;
  }

  private async openProviderFolder(): Promise<void> {
    await vscode.workspace.fs.createDirectory(this.providerDirectory);
    const opened = await vscode.env.openExternal(this.providerDirectory);
    if (!opened) {
      void vscode.window.showErrorMessage(
        `Could not open ${this.providerDirectory.fsPath}`
      );
    }
  }

  private async runAndShow(
    heading: string,
    arguments_: readonly string[]
  ): Promise<void> {
    try {
      await this.ensureRuntime();
      const result = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `Agent Speak: ${heading}`
        },
        () => this.runCli(arguments_)
      );
      this.output.appendLine(`\n${heading}`);
      if (result.stdout.trim()) {
        this.output.appendLine(result.stdout.trimEnd());
      }
      if (result.stderr.trim()) {
        this.output.appendLine(result.stderr.trimEnd());
      }
      this.output.show(true);
    } catch (error) {
      this.reportError(heading, error);
    }
  }

  private async runCli(arguments_: readonly string[]) {
    const inherited = inheritedPathEnvironment();
    const controlledPath = buildControlledPath({
      bundledRuntimeDirectory: this.runtimeDirectory.fsPath,
      inheritedPath: inherited.value,
      managedProviderDirectory: this.providerDirectory.fsPath
    });
    return runCommand(this.executable.fsPath, arguments_, {
      cwd: this.context.globalStorageUri.fsPath,
      env: { ...process.env, [inherited.key]: controlledPath }
    });
  }

  private reportError(operation: string, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.output.appendLine(`\n${operation} failed: ${message}`);
    if (error instanceof CommandError) {
      if (error.stdout.trim()) {
        this.output.appendLine(error.stdout.trimEnd());
      }
      if (error.stderr.trim()) {
        this.output.appendLine(error.stderr.trimEnd());
      }
    }
    this.output.show(true);
    void vscode.window.showErrorMessage(`Agent Speak: ${message}`);
  }

  private registerCommand(
    identifier: string,
    operation: () => Promise<unknown>
  ): vscode.Disposable {
    return vscode.commands.registerCommand(identifier, async () => {
      try {
        return await operation();
      } catch (error) {
        this.reportError(identifier, error);
        return undefined;
      }
    });
  }

  private async fileExists(uri: vscode.Uri): Promise<boolean> {
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      return (stat.type & vscode.FileType.File) !== 0;
    } catch {
      return false;
    }
  }
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const extension = new AgentSpeakExtension(context);
  try {
    await extension.activate();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(`Agent Speak could not activate: ${message}`);
    throw error;
  }
}

export function deactivate(): void {}
