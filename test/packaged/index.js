const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { constants: fsConstants } = require("node:fs");
const { access, readFile, stat } = require("node:fs/promises");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const vscode = require("vscode");

const extensionIdentifier = "4piu.agent-speak";
const expectedCommands = [
  "agentSpeak.emergencyStop",
  "agentSpeak.openProfile",
  "agentSpeak.openProviderFolder",
  "agentSpeak.openSettings",
  "agentSpeak.showDevices",
  "agentSpeak.showHostDiagnostics",
  "agentSpeak.showLogs",
  "agentSpeak.showVoices"
];

async function openSettingsTab() {
  await vscode.commands.executeCommand("agentSpeak.openSettings");
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const tab = vscode.window.tabGroups.all
      .flatMap((group) => group.tabs)
      .find(
        (candidate) =>
          candidate.input?.viewType === "agentSpeak.settings" ||
          candidate.label === "Agent Speak Settings"
      );
    if (tab) {
      return tab;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail("Agent Speak Settings webview did not open");
}

async function sha256(filename) {
  return createHash("sha256").update(await readFile(filename)).digest("hex");
}

function expectedTarget() {
  const target = `${process.platform}-${process.arch}`;
  assert.ok(
    new Set(["darwin-arm64", "darwin-x64", "linux-x64", "win32-x64"]).has(
      target
    ),
    `unsupported packaged-test target: ${target}`
  );
  return target;
}

function assertSamePath(actual, expected, message) {
  assert.equal(
    path.relative(path.resolve(actual), path.resolve(expected)),
    "",
    message
  );
}

async function run() {
  const extensionsDirectory =
    process.env.AGENT_SPEAK_PACKAGED_EXTENSIONS_DIR;
  const userDataDirectory = process.env.AGENT_SPEAK_PACKAGED_USER_DATA_DIR;
  assert.ok(extensionsDirectory, "packaged extensions directory was not provided");
  assert.ok(userDataDirectory, "packaged user-data directory was not provided");

  const extension = vscode.extensions.getExtension(extensionIdentifier);
  assert.ok(extension, `${extensionIdentifier} was not installed`);
  assertSamePath(
    path.dirname(extension.extensionPath),
    extensionsDirectory,
    "the test must activate the installed VSIX, not a development copy"
  );

  await extension.activate();
  assert.equal(extension.isActive, true);
  assert.equal(extension.extensionKind, vscode.ExtensionKind.UI);
  assert.deepEqual(
    extension.packageJSON.contributes?.mcpServerDefinitionProviders,
    [{ id: extensionIdentifier, label: "Agent Speak" }]
  );
  assert.deepEqual(extension.packageJSON.contributes?.menus?.["extension/context"], [
    {
      command: "agentSpeak.openSettings",
      group: "2_configure",
      when: `extension == ${extensionIdentifier}`
    }
  ]);
  assert.deepEqual(
    extension.packageJSON.contributes?.commands?.find(
      ({ command }) => command === "agentSpeak.openSettings"
    ),
    {
      command: "agentSpeak.openSettings",
      title: "Settings",
      category: "Agent Speak"
    }
  );
  assert.equal(extension.packageJSON.icon, "resources/icon.png");
  await access(path.join(extension.extensionPath, "resources", "icon.png"));

  const registeredCommands = new Set(await vscode.commands.getCommands(true));
  for (const command of expectedCommands) {
    assert.ok(registeredCommands.has(command), `${command} was not registered`);
  }

  const runtimeManifestPath = path.join(
    extension.extensionPath,
    "runtime",
    "manifest.json"
  );
  const runtimeManifest = JSON.parse(await readFile(runtimeManifestPath, "utf8"));
  await access(
    path.join(extension.extensionPath, "THIRD_PARTY_NOTICES.md"),
    fsConstants.F_OK
  );
  assert.equal(runtimeManifest.schema_version, 1);
  assert.equal(runtimeManifest.target, expectedTarget());
  assert.equal(
    runtimeManifest.providers.length,
    process.platform === "linux" ? 1 : 0
  );

  const runtimeExecutable = path.join(
    extension.extensionPath,
    "runtime",
    "bin",
    runtimeManifest.agent_speak.filename
  );
  const runtimeStat = await stat(runtimeExecutable);
  assert.equal(runtimeStat.isFile(), true);
  await access(
    runtimeExecutable,
    process.platform === "win32" ? fsConstants.F_OK : fsConstants.X_OK
  );
  assert.equal(
    await sha256(runtimeExecutable),
    runtimeManifest.agent_speak.sha256
  );

  const version = spawnSync(runtimeExecutable, ["--version"], {
    encoding: "utf8",
    shell: false,
    timeout: 10_000
  });
  assert.equal(version.status, 0, version.stderr);
  assert.equal(version.stdout.trim(), runtimeManifest.agent_speak.reported_version);

  if (process.platform === "linux") {
    const provider = runtimeManifest.providers[0];
    assert.equal(provider.filename, "utterpipe-espeak-ng");
    assert.deepEqual(
      provider.legal_files.map((entry) => entry.filename).sort(),
      [
        "licenses/utterpipe-espeak-ng/LICENSE",
        "licenses/utterpipe-espeak-ng/THIRD_PARTY.md",
        "licenses/utterpipe-espeak-ng/THIRD_PARTY_LICENSES.html"
      ]
    );

    const providerExecutable = path.join(
      extension.extensionPath,
      "runtime",
      "bin",
      provider.filename
    );
    await access(providerExecutable, fsConstants.X_OK);
    assert.equal(await sha256(providerExecutable), provider.sha256);

    for (const entry of provider.legal_files) {
      const filename = path.join(
        extension.extensionPath,
        "runtime",
        ...entry.filename.split("/")
      );
      assert.equal((await stat(filename)).isFile(), true);
      assert.equal(await sha256(filename), entry.sha256);
    }
  }

  const globalStorage = path.join(
    userDataDirectory,
    "User",
    "globalStorage",
    extensionIdentifier
  );
  const providerDirectory = path.join(globalStorage, "providers", "bin");
  assert.equal((await stat(globalStorage)).isDirectory(), true);
  assert.equal((await stat(providerDirectory)).isDirectory(), true);

  const diagnostics = await vscode.commands.executeCommand(
    "agentSpeak.showHostDiagnostics"
  );
  assert.equal(diagnostics.extensionHostPolicy, "local UI");
  assert.equal(diagnostics.remoteName, vscode.env.remoteName ?? null);
  assert.equal(diagnostics.runtimeTarget, expectedTarget());
  assertSamePath(diagnostics.extensionPath, extension.extensionPath);
  assertSamePath(diagnostics.globalStoragePath, globalStorage);
  assertSamePath(diagnostics.executablePath, runtimeExecutable);
  assertSamePath(diagnostics.providerDirectoryPath, providerDirectory);
  assertSamePath(diagnostics.mcpWorkingDirectory, globalStorage);
  assert.match(diagnostics.controlDescriptorPath, /control-.*\.json$/);

  const managedProfile = path.join(globalStorage, "config.toml");
  await access(managedProfile, fsConstants.F_OK);
  if (process.platform !== "win32") {
    assert.equal((await stat(managedProfile)).mode & 0o777, 0o600);
  }
  const profileSource = await readFile(managedProfile, "utf8");
  assert.match(profileSource, /^schema_version = 2$/m);
  assert.match(profileSource, /^profile_name = "local"$/m);
  assertSamePath(diagnostics.profilePath, managedProfile);

  await vscode.commands.executeCommand("agentSpeak.showVoices");
  await vscode.commands.executeCommand("agentSpeak.showDevices");
  const settingsTab = await openSettingsTab();
  await vscode.window.tabGroups.close(settingsTab);
}

module.exports = { run };
