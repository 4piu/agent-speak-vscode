const assert = require("node:assert/strict");
const vscode = require("vscode");

const extensionIdentifier = "4piu.agent-speak";
const expectedCommands = [
  "agentSpeak.openProfile",
  "agentSpeak.openProviderFolder",
  "agentSpeak.selectProfile",
  "agentSpeak.setup",
  "agentSpeak.showDevices",
  "agentSpeak.showHostDiagnostics",
  "agentSpeak.showLogs",
  "agentSpeak.showVoices",
  "agentSpeak.validateProfile"
];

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

  await vscode.commands.executeCommand("agentSpeak.showVoices");
  await vscode.commands.executeCommand("agentSpeak.showDevices");
}

module.exports = { run };
