import { randomUUID } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { access, chmod, readFile, unlink } from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";

import { CommandError, runCommand } from "./process";
import {
  PlaybackControlError,
  type PlaybackControlViewState,
  cancelPlayback,
  emergencyStop,
  readPlaybackSnapshot
} from "./control";
import {
  type SavedProfile,
  type ProfileDocument,
  profileRevision,
  readProfileDocument,
  savePatchedProfile
} from "./profile";
import {
  type AudioDeviceInventoryItem,
  type RuntimeInventoryViewState,
  type SystemVoiceInventoryItem,
  configuredOutputViews,
  parseAudioDeviceInventory,
  parseSystemVoiceInventory
} from "./inventory";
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
  type SettingsViewState,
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
  private profileDefinitionRevision = "initial";
  private readonly controlDescriptor: vscode.Uri;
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
    this.controlDescriptor = vscode.Uri.joinPath(
      context.globalStorageUri,
      `control-${process.pid}-${randomUUID()}.json`
    );
  }

  public async activate(): Promise<void> {
    resolveTarget();
    await vscode.workspace.fs.createDirectory(this.context.globalStorageUri);
    await vscode.workspace.fs.createDirectory(this.providerDirectory);
    await this.ensureRuntime();
    const profile = await this.ensureProfile();
    this.profileDefinitionRevision = profileRevision(
      await readFile(profile.fsPath)
    );
    const profileWatcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(this.context.globalStorageUri, "config.toml")
    );

    const provider: vscode.McpServerDefinitionProvider<vscode.McpStdioServerDefinition> = {
      onDidChangeMcpServerDefinitions: this.definitionChanged.event,
      provideMcpServerDefinitions: () => [this.createServerDefinition()],
      resolveMcpServerDefinition: async () => {
        try {
          await this.ensureRuntime();
          const profile = await this.ensureProfile();
          await this.deleteControlDescriptor();
          return this.createServerDefinition(profile, this.controlDescriptor);
        } catch (error) {
          this.reportError("MCP startup", error);
          return undefined;
        }
      }
    };

    this.context.subscriptions.push(
      this.output,
      this.definitionChanged,
      new vscode.Disposable(() => {
        void this.deleteControlDescriptor();
      }),
      profileWatcher,
      profileWatcher.onDidChange(() => this.notifySettingsProfileChanged()),
      profileWatcher.onDidCreate(() => this.notifySettingsProfileChanged()),
      profileWatcher.onDidDelete(() => this.notifySettingsProfileChanged()),
      vscode.lm.registerMcpServerDefinitionProvider(MCP_PROVIDER_ID, provider),
      this.registerCommand("agentSpeak.openProfile", () => this.openProfile()),
      this.registerCommand("agentSpeak.showVoices", () =>
        this.runAndShow("Available voices", ["voices"])
      ),
      this.registerCommand("agentSpeak.showDevices", () =>
        this.runAndShow("Audio devices", ["device", "list"])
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
      this.registerCommand("agentSpeak.emergencyStop", () =>
        this.emergencyStopCommand()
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
    profile: vscode.Uri = this.managedProfile,
    controlDescriptor?: vscode.Uri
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
      buildServeArguments(profile.fsPath, controlDescriptor?.fsPath),
      { [inherited.key]: controlledPath },
      `${version}/profile-${this.profileDefinitionRevision}`
    );
    definition.cwd = this.context.globalStorageUri;
    return definition;
  }

  private async deleteControlDescriptor(): Promise<void> {
    try {
      await unlink(this.controlDescriptor.fsPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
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
        await this.runCli(["config", "create", "--output", this.managedProfile.fsPath]);
        this.output.appendLine(
          `Created managed profile: ${this.managedProfile.fsPath}`
        );
        if (process.platform !== "win32") {
          await chmod(this.managedProfile.fsPath, 0o600);
        }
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
      mcpWorkingDirectory: this.context.globalStorageUri.fsPath,
      controlDescriptorPath: this.controlDescriptor.fsPath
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
    this.output.appendLine(
      `Playback control descriptor: ${diagnostics.controlDescriptorPath}`
    );
    this.output.show(true);

    return diagnostics;
  }

  private async openSettings(): Promise<void> {
    if (this.settingsPanel !== undefined) {
      this.settingsPanel.reveal(vscode.ViewColumn.Active);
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
        case "reload":
          await this.postSettingsState(panel, "Reloaded from config.toml.");
          break;
        case "apply":
          await this.applySettings(
            panel,
            message.expectedRevision,
            message.settings
          );
          break;
        case "chooseAudioFile":
          await this.chooseAudioFile(panel, message.requestId);
          break;
        case "refreshPlayback":
          await this.postPlaybackState(panel);
          break;
        case "refreshInventory":
          await this.postInventoryState(panel, message.expectedRevision);
          break;
        case "cancelPlayback":
          try {
            await this.cancelPlaybackFromSettings(panel, message.playbackId);
          } catch (error) {
            await this.postPlaybackState(
              panel,
              this.playbackControlErrorMessage(error)
            );
          }
          break;
        case "emergencyStop":
          try {
            await this.emergencyStopFromSettings(panel);
          } catch (error) {
            await this.postPlaybackState(
              panel,
              this.playbackControlErrorMessage(error)
            );
          }
          break;
        case "openProfile":
          await this.openProfile();
          break;
        case "openVoices":
          await this.runAndShow("Available voices", ["voices"]);
          break;
        case "openDevices":
          await this.runAndShow("Audio devices", ["device", "list"]);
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

  private async postSettingsState(
    panel: vscode.WebviewPanel,
    notice?: string
  ): Promise<void> {
    const profile = await this.ensureProfile();
    const document = await readProfileDocument(profile.fsPath);
    this.profileDefinitionRevision = document.revision;
    const [playback, runtimeInventory] = await Promise.all([
      this.playbackViewState(),
      this.runtimeInventoryViewState(document)
    ]);
    const state: SettingsViewState = {
      profilePath: profile.fsPath,
      remoteName: vscode.env.remoteName ?? null,
      revision: document.revision,
      runtimeTarget: resolveTarget(),
      runtimeInventory,
      settings: document.settings,
      summary: document.summary,
      playback
    };
    await panel.webview.postMessage({
      type: "state",
      state,
      notice
    });
  }

  private async postPlaybackState(
    panel: vscode.WebviewPanel,
    notice?: string
  ): Promise<void> {
    await panel.webview.postMessage({
      type: "playbackState",
      playback: await this.playbackViewState(),
      notice
    });
  }

  private async postInventoryState(
    panel: vscode.WebviewPanel,
    expectedRevision: string
  ): Promise<void> {
    const document = await readProfileDocument(this.managedProfile.fsPath);
    if (document.revision !== expectedRevision) {
      await panel.webview.postMessage({
        type: "externalChange",
        revision: document.revision
      });
      return;
    }
    await panel.webview.postMessage({
      type: "inventoryState",
      runtimeInventory: await this.runtimeInventoryViewState(document)
    });
  }

  private async runtimeInventoryViewState(
    document: ProfileDocument
  ): Promise<RuntimeInventoryViewState> {
    const deviceRequest = this.runCli(["device", "list", "--format", "json"], 15_000);
    const voiceRequest =
      document.summary.ttsProvider === "system"
        ? this.runCli(["voices", "--format", "json"], 15_000)
        : undefined;
    const [deviceResult, voiceResult] = await Promise.allSettled([
      deviceRequest,
      voiceRequest ?? Promise.resolve(undefined)
    ]);

    let devices: AudioDeviceInventoryItem[] | null = null;
    let outputMessage = "";
    if (deviceResult.status === "fulfilled") {
      try {
        devices = parseAudioDeviceInventory(deviceResult.value.stdout);
        outputMessage =
          devices.length === 0
            ? "No audio output devices are currently available."
            : "";
      } catch {
        outputMessage = "Current audio-device availability could not be loaded.";
      }
    } else {
      outputMessage = "Current audio-device availability could not be loaded.";
    }

    let voices: SystemVoiceInventoryItem[] = [];
    let voiceMessage: string;
    let voiceSelectable = false;
    if (document.summary.ttsProvider !== "system") {
      voiceMessage =
        `Voice selection for ${document.summary.ttsProvider} remains in provider_options.`;
    } else if (voiceResult.status === "fulfilled" && voiceResult.value !== undefined) {
      try {
        voices = parseSystemVoiceInventory(voiceResult.value.stdout);
        voiceSelectable = voices.length > 0;
        voiceMessage =
          voices.length === 0
            ? "No system voices are currently available."
            : "";
      } catch {
        voiceMessage = "The system voice inventory could not be loaded.";
      }
    } else {
      voiceMessage = "The system voice inventory could not be loaded.";
    }

    return {
      outputMessage,
      outputDevices: configuredOutputViews(document.outputDevices, devices),
      voiceMessage,
      voiceSelectable,
      voices
    };
  }

  private async playbackViewState(): Promise<PlaybackControlViewState> {
    try {
      const snapshot = await readPlaybackSnapshot(this.controlDescriptor.fsPath);
      return {
        available: true,
        items: snapshot.items.slice(0, 64),
        message:
          snapshot.items.length === 0
            ? "No playback has been accepted by this server session."
            : "",
        sessionId: snapshot.sessionId
      };
    } catch (error) {
      const message =
        error instanceof PlaybackControlError && !error.retryable
          ? error.message
          : "Playback controls are waiting for the Agent Speak MCP server.";
      return {
        available: false,
        items: [],
        message,
        sessionId: null
      };
    }
  }

  private async cancelPlaybackFromSettings(
    panel: vscode.WebviewPanel,
    playbackId: unknown
  ): Promise<void> {
    if (typeof playbackId !== "string") {
      throw new Error("Playback ID is invalid.");
    }
    const result = await cancelPlayback(
      this.controlDescriptor.fsPath,
      playbackId
    );
    await this.postPlaybackState(
      panel,
      result.cancelled
        ? "Playback cancelled."
        : `Playback was already ${result.status}.`
    );
  }

  private async emergencyStopFromSettings(
    panel: vscode.WebviewPanel
  ): Promise<void> {
    const interrupted = await emergencyStop(this.controlDescriptor.fsPath);
    await this.postPlaybackState(
      panel,
      interrupted === 0
        ? "No active or queued playback needed stopping."
        : `Stopped ${interrupted} active or queued playback ${interrupted === 1 ? "item" : "items"}.`
    );
  }

  private async emergencyStopCommand(): Promise<number> {
    const interrupted = await emergencyStop(this.controlDescriptor.fsPath);
    const message =
      interrupted === 0
        ? "No active or queued playback needed stopping."
        : `Stopped ${interrupted} active or queued playback ${interrupted === 1 ? "item" : "items"}.`;
    void vscode.window.showInformationMessage(`Agent Speak: ${message}`);
    if (this.settingsPanel !== undefined) {
      await this.postPlaybackState(this.settingsPanel, message);
    }
    return interrupted;
  }

  private playbackControlErrorMessage(error: unknown): string {
    return error instanceof PlaybackControlError
      ? error.message
      : "The playback control request could not be completed.";
  }

  private notifySettingsProfileChanged(): void {
    const panel = this.settingsPanel;
    if (panel === undefined) {
      return;
    }
    void this.postExternalProfileRevision(panel);
  }

  private async postExternalProfileRevision(
    panel: vscode.WebviewPanel
  ): Promise<void> {
    let revision: string | null = null;
    try {
      revision = profileRevision(await readFile(this.managedProfile.fsPath));
    } catch {
      // A missing or temporarily unavailable profile still makes the draft stale.
    }
    try {
      await panel.webview.postMessage({
        type: "externalChange",
        revision
      });
    } catch {
      // The panel may have closed while the filesystem notification was read.
    }
  }

  private async applySettings(
    panel: vscode.WebviewPanel,
    expectedRevision: unknown,
    settings: unknown
  ): Promise<void> {
    if (typeof expectedRevision !== "string") {
      throw new Error("Settings revision is missing; reload before applying.");
    }
    const openProfile = vscode.workspace.textDocuments.find(
      (document) => document.uri.toString() === this.managedProfile.toString()
    );
    if (openProfile?.isDirty) {
      throw new Error(
        "config.toml has unsaved editor changes; save or revert them before applying Settings."
      );
    }

    await this.ensureRuntime();
    let result: SavedProfile;
    try {
      result = await savePatchedProfile({
        expectedRevision,
        profilePath: this.managedProfile.fsPath,
        settings,
        validate: async (temporaryPath) => {
          await this.runCli(
            buildConfiguredArguments(["config", "validate"], temporaryPath),
            60_000
          );
        }
      });
    } catch (error) {
      if (error instanceof CommandError) {
        this.output.appendLine(
          `\nSettings candidate validation failed: ${error.message}`
        );
        throw new Error(this.safeValidationMessage(error));
      }
      throw error;
    }

    this.profileDefinitionRevision = result.document.revision;
    if (result.changed) {
      this.definitionChanged.fire();
      this.output.appendLine(
        `Applied managed profile settings: ${this.managedProfile.fsPath}`
      );
    }
    await this.postSettingsState(
      panel,
      result.changed
        ? "Settings saved and applied."
        : "No changes to apply."
    );
  }

  private async chooseAudioFile(
    panel: vscode.WebviewPanel,
    requestId: unknown
  ): Promise<void> {
    if (typeof requestId !== "string" || !/^[0-9]{1,12}$/.test(requestId)) {
      throw new Error("Audio-file picker request is invalid.");
    }
    const selection = await vscode.window.showOpenDialog({
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: false,
      filters: {
        "Supported audio": ["wav", "mp3", "flac", "ogg", "oga"]
      },
      openLabel: "Use as Audio Cue"
    });
    await panel.webview.postMessage({
      type: "audioFileSelected",
      requestId,
      path: selection?.[0]?.fsPath ?? null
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
        buildConfiguredArguments(["config", "validate"], this.managedProfile.fsPath)
      );
      this.profileDefinitionRevision = (
        await readProfileDocument(this.managedProfile.fsPath)
      ).revision;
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

  private safeValidationMessage(error: CommandError): string {
    const issues = error.stderr
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) =>
        /^- (?:schema_version|profile_name|permissions|playback|outputs|tts|logging|audio_cues)(?:[.\[].*)?: /.test(
          line
        )
      )
      .slice(0, 12)
      .map((line) => line.slice(0, 400));
    if (issues.length > 0) {
      return `Agent Speak rejected these settings:\n${issues.join("\n")}`;
    }
    return (
      "Agent Speak could not validate this settings candidate. " +
      "The existing config.toml was left unchanged."
    );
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

  private async runCli(
    arguments_: readonly string[],
    timeoutMilliseconds?: number
  ) {
    const inherited = inheritedPathEnvironment();
    const controlledPath = buildControlledPath({
      bundledRuntimeDirectory: this.runtimeDirectory.fsPath,
      inheritedPath: inherited.value,
      managedProviderDirectory: this.providerDirectory.fsPath
    });
    return runCommand(this.executable.fsPath, arguments_, {
      cwd: this.context.globalStorageUri.fsPath,
      env: { ...process.env, [inherited.key]: controlledPath },
      timeoutMilliseconds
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
