import { constants as fsConstants } from "node:fs";
import { access } from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";

import { CommandError, runCommand } from "./process";
import {
  AGENT_SPEAK_VERSION,
  MCP_PROVIDER_ID,
  buildConfiguredArguments,
  buildControlledPath,
  buildServeArguments,
  executableName,
  inheritedPathEnvironment,
  resolveTarget
} from "./runtime";
import {
  type SettingsViewMessage,
  settingsViewHtml
} from "./settings";

const OUTPUT_CHANNEL_NAME = "Agent Speak";

class AgentSpeakExtension {
  private readonly definitionChanged = new vscode.EventEmitter<void>();
  private readonly output: vscode.OutputChannel;
  private readonly runtimeDirectory: vscode.Uri;
  private readonly executable: vscode.Uri;
  private readonly managedProfile: vscode.Uri;
  private readonly providerDirectory: vscode.Uri;
  private settingsPanel: vscode.WebviewPanel | undefined;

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
    await this.ensureRuntime();
    await this.ensureProfile();

    const provider: vscode.McpServerDefinitionProvider<vscode.McpStdioServerDefinition> = {
      onDidChangeMcpServerDefinitions: this.definitionChanged.event,
      provideMcpServerDefinitions: () => [this.createServerDefinition()],
      resolveMcpServerDefinition: async () => {
        try {
          await this.ensureRuntime();
          const profile = await this.ensureProfile();
          return this.createServerDefinition(profile);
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
      this.registerCommand("agentSpeak.openProfile", () => this.openProfile()),
      this.registerCommand("agentSpeak.showVoices", () =>
        this.runAndShow("Available voices", ["voices"])
      ),
      this.registerCommand("agentSpeak.showDevices", () =>
        this.runAndShow("Audio devices", ["devices"])
      ),
      this.registerCommand("agentSpeak.showHostDiagnostics", () =>
        this.showHostDiagnostics()
      ),
      this.registerCommand("agentSpeak.openSettings", () =>
        this.openSettings()
      ),
      this.registerCommand("agentSpeak.openProviderFolder", () =>
        this.openProviderFolder()
      ),
      vscode.workspace.onDidSaveTextDocument((document) =>
        this.validateSavedProfile(document)
      ),
      vscode.commands.registerCommand("agentSpeak.showLogs", () =>
        this.output.show(true)
      )
    );
  }

  private createServerDefinition(
    profile: vscode.Uri = this.managedProfile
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

  private async ensureProfile(): Promise<vscode.Uri> {
    await this.ensureRuntime();
    if (!(await this.fileExists(this.managedProfile))) {
      await vscode.workspace.fs.createDirectory(this.context.globalStorageUri);
      try {
        await this.runCli(["init", "--output", this.managedProfile.fsPath]);
        this.output.appendLine(
          `Created managed profile: ${this.managedProfile.fsPath}`
        );
      } catch (error) {
        // Multiple local extension hosts share global storage and can activate
        // concurrently. The losing initializer can safely use the completed
        // file created by the other window.
        if (!(await this.fileExists(this.managedProfile))) {
          throw error;
        }
      }
    }
    return this.managedProfile;
  }

  private async openProfile(): Promise<void> {
    const profile = await this.ensureProfile();
    const document = await vscode.workspace.openTextDocument(profile);
    await vscode.window.showTextDocument(document);
  }

  private async showHostDiagnostics(): Promise<Record<string, unknown>> {
    const diagnostics = {
      extensionHostPolicy: "local UI",
      remoteName: vscode.env.remoteName ?? null,
      runtimeTarget: resolveTarget(),
      extensionPath: this.context.extensionUri.fsPath,
      globalStoragePath: this.context.globalStorageUri.fsPath,
      profilePath: this.managedProfile.fsPath,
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

  private async openSettings(): Promise<void> {
    if (this.settingsPanel !== undefined) {
      this.settingsPanel.reveal(vscode.ViewColumn.Active);
      await this.postSettingsState(this.settingsPanel);
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      "agentSpeak.settings",
      "Agent Speak Settings",
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        localResourceRoots: [],
        retainContextWhenHidden: true
      }
    );
    this.settingsPanel = panel;
    panel.webview.html = settingsViewHtml();

    panel.onDidDispose(
      () => {
        if (this.settingsPanel === panel) {
          this.settingsPanel = undefined;
        }
      },
      undefined,
      this.context.subscriptions
    );
    panel.webview.onDidReceiveMessage(
      (message: SettingsViewMessage) =>
        this.handleSettingsMessage(panel, message),
      undefined,
      this.context.subscriptions
    );
  }

  private async handleSettingsMessage(
    panel: vscode.WebviewPanel,
    message: SettingsViewMessage
  ): Promise<void> {
    try {
      switch (message.type) {
        case "ready":
          await this.postSettingsState(panel);
          break;
        case "openProfile":
          await this.openProfile();
          break;
        case "openVoices":
          await this.runAndShow("Available voices", ["voices"]);
          break;
        case "openDevices":
          await this.runAndShow("Audio devices", ["devices"]);
          break;
        case "openProviderFolder":
          await this.openProviderFolder();
          break;
        case "openDiagnostics":
          await this.showHostDiagnostics();
          break;
      }
    } catch (error) {
      await panel.webview.postMessage({
        type: "error",
        message: this.settingsErrorMessage(error)
      });
    }
  }

  private async postSettingsState(panel: vscode.WebviewPanel): Promise<void> {
    const profile = await this.ensureProfile();
    await panel.webview.postMessage({
      type: "state",
      state: {
        profilePath: profile.fsPath,
        remoteName: vscode.env.remoteName ?? null,
        runtimeTarget: resolveTarget()
      }
    });
  }

  private async validateSavedProfile(
    document: vscode.TextDocument
  ): Promise<void> {
    if (document.uri.toString() !== this.managedProfile.toString()) {
      return;
    }

    try {
      await this.ensureRuntime();
      await this.runCli(
        buildConfiguredArguments(["validate"], this.managedProfile.fsPath)
      );
      this.definitionChanged.fire();
      this.output.appendLine(`Validated profile: ${this.managedProfile.fsPath}`);
      void vscode.window.setStatusBarMessage(
        "Agent Speak: config.toml is valid",
        3_000
      );
    } catch (error) {
      this.reportError("Profile validation", error);
    }
  }

  private settingsErrorMessage(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof CommandError && error.stderr.trim()) {
      return `${message}: ${error.stderr.trim().slice(0, 2_000)}`;
    }
    return message;
  }

  private async openProviderFolder(): Promise<void> {
    await vscode.workspace.fs.createDirectory(this.providerDirectory);
    await vscode.commands.executeCommand(
      "revealFileInOS",
      this.providerDirectory
    );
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
