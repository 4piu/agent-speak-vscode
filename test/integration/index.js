const assert = require("node:assert/strict");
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
  for (let attempt = 0; attempt < 40; attempt += 1) {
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
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail("Agent Speak Settings webview did not open");
}

async function run() {
  const extension = vscode.extensions.getExtension(extensionIdentifier);
  assert.ok(extension, `${extensionIdentifier} was not loaded`);
  await extension.activate();
  assert.equal(extension.isActive, true);

  const contribution =
    extension.packageJSON.contributes?.mcpServerDefinitionProviders;
  assert.deepEqual(contribution, [
    { id: extensionIdentifier, label: "Agent Speak" }
  ]);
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

  const registeredCommands = new Set(await vscode.commands.getCommands(true));
  for (const command of expectedCommands) {
    assert.ok(registeredCommands.has(command), `${command} was not registered`);
  }

  const diagnostics = await vscode.commands.executeCommand(
    "agentSpeak.showHostDiagnostics"
  );
  assert.equal(diagnostics.extensionHostPolicy, "local UI");
  assert.equal(diagnostics.remoteName, vscode.env.remoteName ?? null);
  assert.equal(diagnostics.runtimeTarget, `${process.platform}-${process.arch}`);
  assert.match(diagnostics.controlDescriptorPath, /control-.*\.json$/);

  await vscode.commands.executeCommand("agentSpeak.showVoices");
  await vscode.commands.executeCommand("agentSpeak.showDevices");
  const settingsTab = await openSettingsTab();
  await vscode.window.tabGroups.close(settingsTab);
}

module.exports = { run };
