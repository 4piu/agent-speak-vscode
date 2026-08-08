import { randomBytes } from "node:crypto";

export type SettingsViewMessage =
  | { readonly type: "openDevices" }
  | { readonly type: "openDiagnostics" }
  | { readonly type: "openProfile" }
  | { readonly type: "openProviderFolder" }
  | { readonly type: "openVoices" }
  | { readonly type: "ready" };

export function settingsViewHtml(): string {
  const nonce = randomBytes(24).toString("base64");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta
    http-equiv="Content-Security-Policy"
    content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';"
  >
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Agent Speak Settings</title>
  <style nonce="${nonce}">
    :root { color-scheme: light dark; }
    body {
      box-sizing: border-box;
      color: var(--vscode-foreground);
      font-family: var(--vscode-font-family);
      margin: 0 auto;
      max-width: 1080px;
      padding: 24px;
    }
    h1 { font-size: 24px; margin: 0 0 6px; }
    h2 { font-size: 16px; margin: 0 0 12px; }
    p { line-height: 1.5; }
    .muted { color: var(--vscode-descriptionForeground); }
    .card {
      background: var(--vscode-editor-background);
      border: 1px solid var(--vscode-widget-border);
      border-radius: 6px;
      margin-top: 18px;
      padding: 16px;
    }
    .facts {
      display: grid;
      gap: 8px 18px;
      grid-template-columns: max-content minmax(0, 1fr);
      margin: 0;
    }
    .facts dt { color: var(--vscode-descriptionForeground); }
    .facts dd { margin: 0; min-width: 0; }
    code { overflow-wrap: anywhere; }
    .toolbar { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
    button {
      background: var(--vscode-button-secondaryBackground);
      border: 1px solid transparent;
      color: var(--vscode-button-secondaryForeground);
      cursor: pointer;
      font: inherit;
      padding: 6px 12px;
    }
    button:hover { background: var(--vscode-button-secondaryHoverBackground); }
    button.primary {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
    }
    button.primary:hover { background: var(--vscode-button-hoverBackground); }
    #status { min-height: 1.5em; margin: 10px 0 0; }
    #status.error { color: var(--vscode-errorForeground); }
  </style>
</head>
<body>
  <h1>Agent Speak Settings</h1>
  <p class="muted">
    This profile is local to the VS Code desktop host, including in remote
    workspaces.
  </p>

  <section class="card" aria-labelledby="profile-heading">
    <h2 id="profile-heading">Active profile</h2>
    <dl class="facts">
      <dt>Profile</dt><dd><code id="profile-path">Loading…</code></dd>
      <dt>Ownership</dt><dd>Extension-managed</dd>
      <dt>Runtime</dt><dd><code id="runtime-target">Loading…</code></dd>
      <dt>Workspace</dt><dd id="remote-name">Loading…</dd>
    </dl>
  </section>

  <section class="card" aria-labelledby="configuration-heading">
    <h2 id="configuration-heading">Configuration</h2>
    <p>
      Open the managed profile in VS Code's text editor to change the complete
      Agent Speak configuration. The extension validates it automatically
      whenever you save.
    </p>
    <div class="toolbar">
      <button class="primary" id="open-profile">Open config.toml</button>
    </div>
  </section>

  <section class="card" aria-labelledby="tools-heading">
    <h2 id="tools-heading">Local runtime tools</h2>
    <div class="toolbar">
      <button id="open-voices">Show Voices</button>
      <button id="open-devices">Show Audio Devices</button>
      <button id="open-provider-folder">Open Provider Folder</button>
      <button id="open-diagnostics">Show Host Diagnostics</button>
    </div>
  </section>

  <p id="status" class="muted" role="status" aria-live="polite"></p>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const status = document.getElementById("status");

    function send(type) { vscode.postMessage({ type }); }
    function setStatus(message, isError = false) {
      status.textContent = message;
      status.className = isError ? "error" : "muted";
    }
    document.getElementById("open-profile").addEventListener("click", () => send("openProfile"));
    document.getElementById("open-voices").addEventListener("click", () => send("openVoices"));
    document.getElementById("open-devices").addEventListener("click", () => send("openDevices"));
    document.getElementById("open-provider-folder").addEventListener("click", () => send("openProviderFolder"));
    document.getElementById("open-diagnostics").addEventListener("click", () => send("openDiagnostics"));
    window.addEventListener("message", ({ data }) => {
      if (data.type === "state") {
        document.getElementById("profile-path").textContent = data.state.profilePath;
        document.getElementById("runtime-target").textContent = data.state.runtimeTarget;
        document.getElementById("remote-name").textContent =
          data.state.remoteName ?? "Local window";
        setStatus("");
      } else if (data.type === "error") {
        setStatus(data.message, true);
      }
    });

    vscode.postMessage({ type: "ready" });
  </script>
</body>
</html>`;
}
