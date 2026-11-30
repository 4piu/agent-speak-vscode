import { randomBytes } from "node:crypto";

import type { CoreProfileSettings, ProfileSummary } from "./profile";
import type { PlaybackControlViewState } from "./control";
import type { RuntimeInventoryViewState } from "./inventory";

export interface SettingsViewState {
  readonly profilePath: string;
  readonly playback: PlaybackControlViewState;
  readonly remoteName: string | null;
  readonly revision: string;
  readonly runtimeInventory: RuntimeInventoryViewState;
  readonly runtimeTarget: string;
  readonly settings: CoreProfileSettings;
  readonly summary: ProfileSummary;
}

export type SettingsViewMessage =
  | {
      readonly expectedRevision: string;
      readonly settings: unknown;
      readonly type: "apply";
    }
  | { readonly requestId: string; readonly type: "chooseAudioFile" }
  | { readonly playbackId: string; readonly type: "cancelPlayback" }
  | { readonly type: "emergencyStop" }
  | { readonly type: "openDevices" }
  | { readonly type: "openDiagnostics" }
  | { readonly type: "openProfile" }
  | { readonly type: "openProviderFolder" }
  | { readonly type: "openVoices" }
  | { readonly type: "ready" }
  | { readonly expectedRevision: string; readonly type: "refreshInventory" }
  | { readonly type: "refreshPlayback" }
  | { readonly type: "reload" };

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
    * { box-sizing: border-box; }
    body {
      color: var(--vscode-foreground);
      font-family: var(--vscode-font-family);
      margin: 0 auto;
      max-width: 1080px;
      padding: 24px;
    }
    h1 { font-size: 24px; margin: 0 0 6px; }
    h2 { font-size: 17px; margin: 0 0 14px; }
    h3 { font-size: 14px; margin: 20px 0 10px; }
    p { line-height: 1.5; }
    button, input, select, textarea { font: inherit; }
    .muted, .help { color: var(--vscode-descriptionForeground); }
    .intro { margin: 0; }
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
      grid-template-columns: minmax(8rem, max-content) minmax(0, 1fr);
      margin: 0;
    }
    .facts dt { color: var(--vscode-descriptionForeground); }
    .facts dd { margin: 0; min-width: 0; }
    code { overflow-wrap: anywhere; }
    .field-grid {
      display: grid;
      gap: 16px 22px;
      grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
    }
    .field { min-width: 0; }
    .field > label:not(.check-row), .field > .label {
      display: block;
      font-weight: 600;
      margin-bottom: 6px;
    }
    .field input[type="text"],
    .field input[type="number"],
    .field select,
    .field textarea {
      background: var(--vscode-input-background);
      border: 1px solid var(--vscode-input-border, transparent);
      color: var(--vscode-input-foreground);
      min-height: 28px;
      padding: 4px 7px;
      width: 100%;
    }
    .field input:focus, .field select:focus, .field textarea:focus,
    button:focus-visible {
      outline: 1px solid var(--vscode-focusBorder);
      outline-offset: 1px;
    }
    .help { font-size: 12px; line-height: 1.4; margin: 6px 0 0; }
    .check-row {
      align-items: start;
      display: flex;
      gap: 8px;
      line-height: 1.4;
    }
    .check-row input { margin-top: 3px; }
    .notice {
      background: var(--vscode-textBlockQuote-background);
      border-left: 3px solid var(--vscode-textBlockQuote-border);
      margin: 12px 0 0;
      padding: 8px 10px;
    }
    .warning { color: var(--vscode-editorWarning-foreground); }
    .gain-grid {
      align-items: center;
      display: grid;
      gap: 8px;
      grid-template-columns: minmax(100px, 1fr) 6.5rem;
    }
    .gain-grid input[type="range"] { margin: 0; width: 100%; }
    .choice-group {
      border: 0;
      margin: 0;
      padding: 0;
    }
    .choice-group legend { font-weight: 600; margin-bottom: 6px; padding: 0; }
    .choice-group .check-row { margin-top: 4px; }
    .cue-list { display: grid; gap: 12px; margin-top: 14px; }
    .cue-card {
      border: 1px solid var(--vscode-widget-border);
      border-radius: 5px;
      padding: 14px;
    }
    .cue-card > .field { margin-top: 14px; }
    .cue-header {
      align-items: center;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: space-between;
      margin-bottom: 14px;
    }
    .cue-header h3 { margin: 0; }
    .cue-actions { display: flex; flex-wrap: wrap; gap: 6px; }
    .cue-actions button { padding: 3px 8px; }
    .empty-state {
      border: 1px dashed var(--vscode-widget-border);
      color: var(--vscode-descriptionForeground);
      margin: 0;
      padding: 14px;
    }
    .playback-list { display: grid; gap: 8px; margin-top: 12px; }
    .playback-row {
      align-items: center;
      border: 1px solid var(--vscode-widget-border);
      border-radius: 5px;
      display: grid;
      gap: 8px 12px;
      grid-template-columns: minmax(0, 1fr) max-content max-content;
      padding: 9px 10px;
    }
    .playback-identity { min-width: 0; }
    .playback-identity code { display: block; }
    .status-badge {
      background: var(--vscode-badge-background);
      border-radius: 999px;
      color: var(--vscode-badge-foreground);
      font-size: 12px;
      line-height: 1;
      padding: 4px 8px;
      text-transform: capitalize;
    }
    .status-failed { color: var(--vscode-errorForeground); }
    .status-interrupted { color: var(--vscode-editorWarning-foreground); }
    #playback-message { min-height: 1.5em; margin: 10px 0 0; }
    #playback-message.error { color: var(--vscode-errorForeground); }
    .path-row { display: flex; gap: 8px; }
    .path-row input { min-width: 0; }
    .path-row button { flex: none; }
    .toolbar {
      align-items: center;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 14px;
    }
    button {
      background: var(--vscode-button-secondaryBackground);
      border: 1px solid transparent;
      color: var(--vscode-button-secondaryForeground);
      cursor: pointer;
      padding: 6px 12px;
    }
    button:hover:not(:disabled) {
      background: var(--vscode-button-secondaryHoverBackground);
    }
    button.primary {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
    }
    button.primary:hover:not(:disabled) {
      background: var(--vscode-button-hoverBackground);
    }
    button.danger {
      background: var(--vscode-inputValidation-errorBackground, var(--vscode-editor-background));
      border-color: var(--vscode-inputValidation-errorBorder, var(--vscode-errorForeground));
      color: var(--vscode-errorForeground);
    }
    button.danger:hover:not(:disabled) {
      background: var(--vscode-button-secondaryHoverBackground, var(--vscode-inputValidation-errorBackground));
    }
    button:disabled { cursor: default; opacity: 0.55; }
    #status { min-height: 1.5em; margin: 14px 0 0; }
    #status.error { color: var(--vscode-errorForeground); }
    #dirty-indicator { font-size: 12px; }
    [hidden] { display: none !important; }
    @media (max-width: 520px) {
      body { padding: 16px; }
      .facts { grid-template-columns: 1fr; }
      .facts dd { margin: -4px 0 4px; }
      .gain-grid { grid-template-columns: 1fr; }
      .playback-row { grid-template-columns: minmax(0, 1fr) max-content; }
      .playback-row button { grid-column: 1 / -1; }
    }
  </style>
</head>
<body>
  <h1>Agent Speak Settings</h1>
  <p class="muted intro">
    Configure the profile managed by this VS Code installation. Provider,
    advanced output, and history details remain in <code>config.toml</code>.
  </p>

  <section class="card" aria-labelledby="profile-heading">
    <h2 id="profile-heading">Active profile</h2>
    <dl class="facts">
      <dt>Profile</dt><dd><code id="profile-path">Loading…</code></dd>
      <dt>Ownership</dt><dd>Extension-managed</dd>
      <dt>Runtime</dt><dd><code id="runtime-target">Loading…</code></dd>
      <dt>Workspace</dt><dd id="remote-name">Loading…</dd>
      <dt>Schema version</dt><dd id="schema-version">Loading…</dd>
      <dt>Speech provider</dt><dd><code id="tts-provider">Loading…</code></dd>
      <dt>Default outputs</dt><dd><code id="default-devices">Loading…</code></dd>
      <dt>Audio cues</dt><dd id="audio-cue-count">Loading…</dd>
      <dt>History</dt><dd id="history-enabled">Loading…</dd>
    </dl>
  </section>

  <section class="card" aria-labelledby="playback-activity-heading">
    <h2 id="playback-activity-heading">Playback activity</h2>
    <p class="muted">
      Recent lifecycle states from this extension's current desktop-host MCP
      server. Only playback IDs and states are shown; spoken text and file
      paths stay private.
    </p>
    <div class="toolbar">
      <button id="refresh-playback" type="button">Refresh</button>
      <button class="danger" id="emergency-stop" type="button" disabled>Emergency Stop</button>
    </div>
    <p id="playback-message" class="muted" role="status" aria-live="polite">Waiting for the MCP server…</p>
    <div id="playback-list" class="playback-list" role="list"></div>
  </section>

  <form id="settings-form">
    <section class="card" aria-labelledby="permissions-heading">
      <h2 id="permissions-heading">Permissions</h2>
      <div class="field-grid">
        <div class="field">
          <label class="check-row" for="arbitrary-text">
            <input id="arbitrary-text" type="checkbox">
            <span>Allow arbitrary text for speech</span>
          </label>
          <p class="help">Lets agents send their own text to the configured speech provider.</p>
        </div>
        <div class="field">
          <label class="check-row" for="arbitrary-local-audio">
            <input id="arbitrary-local-audio" type="checkbox">
            <span>Allow arbitrary local audio</span>
          </label>
          <p class="help">Lets agents request playback of local audio files visible to Agent Speak.</p>
        </div>
      </div>
      <p id="local-audio-warning" class="notice warning" hidden>
        Local audio access broadens what agents can play. Enable it only when
        you trust the agents using this profile.
      </p>
      <p id="speech-availability" class="notice" hidden></p>
      <p id="provider-warning" class="notice warning" hidden></p>
    </section>

    <section class="card" aria-labelledby="outputs-heading">
      <h2 id="outputs-heading">Output</h2>
      <fieldset class="choice-group field">
        <legend>Default outputs</legend>
        <div id="default-outputs"></div>
        <p class="help">
          Agents that name no device or tag play on the outputs tagged
          <code>default</code>. Choose which outputs from
          <code>config.toml</code> carry that tag; their other tags, and
          adding or removing outputs, stay in <code>config.toml</code>. A
          disconnected output keeps its tag and is never replaced
          automatically.
        </p>
      </fieldset>
      <p id="default-output-warning" class="notice warning" hidden></p>
      <div class="toolbar">
        <button id="refresh-inventory" type="button">Refresh Voices and Outputs</button>
      </div>
      <p id="output-inventory-message" class="muted" role="status" aria-live="polite"></p>
    </section>

    <section class="card" aria-labelledby="playback-heading">
      <h2 id="playback-heading">Playback</h2>
      <div class="field-grid">
        <div class="field">
          <label for="minimum-gain-number">Minimum gain</label>
          <div class="gain-grid">
            <input id="minimum-gain-range" type="range" min="0" max="1" step="0.01" aria-label="Minimum gain slider">
            <input id="minimum-gain-number" type="number" min="0" max="1" step="any" required>
          </div>
          <p class="help">Lowest gain a request may use, from 0 to 1.</p>
        </div>
        <div class="field">
          <label for="default-gain-number">Default gain</label>
          <div class="gain-grid">
            <input id="default-gain-range" type="range" min="0" max="1" step="0.01" aria-label="Default gain slider">
            <input id="default-gain-number" type="number" min="0" max="1" step="any" required>
          </div>
          <p class="help">Used when a request does not specify gain.</p>
        </div>
        <div class="field">
          <label for="maximum-gain-number">Maximum gain</label>
          <div class="gain-grid">
            <input id="maximum-gain-range" type="range" min="0" max="1" step="0.01" aria-label="Maximum gain slider">
            <input id="maximum-gain-number" type="number" min="0" max="1" step="any" required>
          </div>
          <p class="help">Highest gain a request may use, from 0 to 1.</p>
        </div>
      </div>

      <h3>Concurrency</h3>
      <div class="field-grid">
        <div class="field">
          <label for="default-concurrency">Default behavior</label>
          <select id="default-concurrency">
            <option value="enqueue">Enqueue</option>
            <option value="interrupt">Interrupt</option>
            <option value="mix">Mix</option>
          </select>
          <p class="help">How new playback behaves when audio is already playing.</p>
        </div>
        <fieldset class="choice-group field">
          <legend>Allowed behaviors</legend>
          <label class="check-row" for="allow-enqueue">
            <input id="allow-enqueue" type="checkbox" value="enqueue">
            <span>Enqueue</span>
          </label>
          <label class="check-row" for="allow-interrupt">
            <input id="allow-interrupt" type="checkbox" value="interrupt">
            <span>Interrupt</span>
          </label>
          <label class="check-row" for="allow-mix">
            <input id="allow-mix" type="checkbox" value="mix">
            <span>Mix</span>
          </label>
          <p class="help">The default behavior is always allowed.</p>
        </fieldset>
      </div>
      <p id="mix-warning" class="notice warning" hidden>
        Mixed speech can be difficult to understand. Agent Speak preserves
        relative levels and proportionally reduces gains only when their sum
        would exceed 1.0 on the same output.
      </p>

      <h3>Limits</h3>
      <div class="field-grid">
        <div class="field">
          <label for="maximum-queue-items">Maximum queued items</label>
          <input id="maximum-queue-items" type="number" min="1" max="1024" step="1" required>
          <p class="help">Between 1 and 1,024 queued items.</p>
        </div>
        <div class="field">
          <label for="maximum-mix-streams">Maximum mixed streams</label>
          <input id="maximum-mix-streams" type="number" min="1" max="32" step="1" required>
          <p class="help">Between 1 and 32 active streams; additional mix requests wait in the FIFO.</p>
        </div>
        <div class="field">
          <label for="maximum-audio-seconds">Maximum audio seconds</label>
          <input id="maximum-audio-seconds" type="text" inputmode="numeric" pattern="(0|[1-9][0-9]*)" required autocomplete="off">
          <p class="help">Use 0 for unlimited. Existing cues must also fit this limit.</p>
        </div>
      </div>
    </section>

    <section class="card" aria-labelledby="speech-heading">
      <h2 id="speech-heading">Speech</h2>
      <div class="field-grid">
        <div class="field">
          <label class="check-row" for="tts-enabled">
            <input id="tts-enabled" type="checkbox">
            <span>Enable text-to-speech</span>
          </label>
          <p class="help">The speech tool is available only when this and arbitrary text permission are enabled.</p>
        </div>
        <div class="field">
          <label for="maximum-characters">Maximum characters per request</label>
          <input id="maximum-characters" type="number" min="1" max="10000" step="1" required>
          <p class="help">Between 1 and 10,000 characters.</p>
        </div>
        <div class="field">
          <label for="system-voice">System voice</label>
          <select id="system-voice"></select>
          <p class="help">
            Available for the built-in system provider. The default follows
            Agent Speak and the operating system; provider voices remain in
            <code>provider_options</code>.
          </p>
        </div>
      </div>
      <p id="voice-inventory-message" class="muted" role="status" aria-live="polite"></p>
    </section>

    <section class="card" aria-labelledby="audio-cues-heading">
      <h2 id="audio-cues-heading">Audio cues</h2>
      <p class="muted">
        Cues are named, pre-approved notifications agents can discover and
        play. Changes to this list rewrite the complete
        <code>[[audio_cues]]</code> block when applied.
      </p>
      <div id="audio-cue-list" class="cue-list"></div>
      <div class="toolbar">
        <button class="primary" id="add-audio-cue" type="button">Add Cue</button>
      </div>
      <p class="help">Up to 256 cues. Removal remains a draft until you apply changes.</p>
    </section>

    <section class="card" aria-labelledby="logging-heading">
      <h2 id="logging-heading">Logging</h2>
      <div class="field">
        <label for="logging-level">Log level</label>
        <select id="logging-level">
          <option value="error">Error</option>
          <option value="warning">Warning</option>
          <option value="info">Info</option>
          <option value="debug">Debug</option>
          <option value="trace">Trace</option>
        </select>
        <p class="help">More detailed levels can expose request metadata in logs.</p>
      </div>
    </section>

    <section class="card" aria-labelledby="apply-heading">
      <h2 id="apply-heading">Apply changes</h2>
      <p class="muted">
        The extension preserves settings not shown here and validates the
        complete profile before replacing <code>config.toml</code>.
      </p>
      <div class="toolbar">
        <button class="primary" id="apply-settings" type="submit" disabled>Apply Changes</button>
        <button id="reload-settings" type="button" disabled>Reload from Disk</button>
        <button id="open-profile" type="button">Open config.toml</button>
        <span id="dirty-indicator" class="muted" hidden>Unsaved changes</span>
      </div>
      <p id="status" class="muted" role="status" aria-live="polite"></p>
    </section>
  </form>

  <section class="card" aria-labelledby="tools-heading">
    <h2 id="tools-heading">Local runtime tools</h2>
    <div class="toolbar">
      <button id="open-voices" type="button">Show Voices</button>
      <button id="open-devices" type="button">Show Audio Devices</button>
      <button id="open-provider-folder" type="button">Open Provider Folder</button>
      <button id="open-diagnostics" type="button">Show Host Diagnostics</button>
    </div>
  </section>

  <template id="audio-cue-template">
    <article class="cue-card">
      <div class="cue-header">
        <h3 class="cue-title"></h3>
        <div class="cue-actions">
          <button class="cue-move-up" type="button">Move Up</button>
          <button class="cue-move-down" type="button">Move Down</button>
          <button class="danger cue-remove" type="button">Remove</button>
        </div>
      </div>
      <div class="field-grid">
        <div class="field">
          <label class="cue-id-label">Cue ID</label>
          <input class="cue-id" type="text" maxlength="64" required autocomplete="off">
          <p class="help">Letters, numbers, periods, underscores, and hyphens.</p>
        </div>
        <div class="field">
          <label class="cue-kind-label">Kind</label>
          <select class="cue-kind">
            <option value="speech">Speech</option>
            <option value="audio_file">Audio file</option>
          </select>
        </div>
        <div class="field">
          <label class="cue-gain-label">Default gain</label>
          <div class="gain-grid">
            <input class="cue-gain-range" type="range" min="0" max="1" step="0.01" aria-label="Cue default gain slider">
            <input class="cue-gain-number" type="number" min="0" max="1" step="any" required>
          </div>
        </div>
      </div>
      <div class="field cue-speech-field">
        <label class="cue-text-label">Speech text</label>
        <textarea class="cue-text" rows="3" required></textarea>
      </div>
      <div class="field cue-source-field">
        <label class="cue-source-label">Audio source</label>
        <div class="path-row">
          <input class="cue-source" type="text" required autocomplete="off">
          <button class="cue-browse" type="button">Browse…</button>
        </div>
        <p class="help">A local file on the VS Code desktop host.</p>
      </div>
      <div class="field">
        <label class="cue-description-label">Description</label>
        <textarea class="cue-description" rows="2" maxlength="1000"></textarea>
        <p class="help">Explains to agents when this cue is appropriate.</p>
      </div>
    </article>
  </template>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const form = document.getElementById("settings-form");
    const status = document.getElementById("status");
    const applyButton = document.getElementById("apply-settings");
    const reloadButton = document.getElementById("reload-settings");
    const dirtyIndicator = document.getElementById("dirty-indicator");
    const maximumUnsignedInteger = 18446744073709551615n;
    const maximumAudioCues = 256;
    const gainNames = ["minimum", "default", "maximum"];
    const pendingAudioFiles = new Map();
    let audioCues = [];
    let cueControls = [];
    let fileRequestSequence = 0;
    let revision = null;
    let dirty = false;
    let busy = true;
    let inventoryBusy = true;
    let runtimeInventory = null;
    let stale = false;
    let speechProvider = "";

    function byId(identifier) {
      return document.getElementById(identifier);
    }

    function send(type) {
      vscode.postMessage({ type: type });
    }

    function setStatus(message, isError) {
      status.textContent = message;
      status.className = isError ? "error" : "muted";
    }

    function setPlaybackMessage(message, isError) {
      const element = byId("playback-message");
      element.textContent = message;
      element.className = isError ? "error" : "muted";
    }

    function populatePlayback(playback, notice) {
      const list = byId("playback-list");
      const emergencyButton = byId("emergency-stop");
      list.replaceChildren();
      const active = playback.items.some((item) => !item.terminal);
      emergencyButton.disabled = !playback.available || !active;
      setPlaybackMessage(
        typeof notice === "string" && notice.length > 0
          ? notice
          : playback.message,
        !playback.available
      );

      if (playback.items.length === 0) {
        const empty = document.createElement("p");
        empty.className = "empty-state";
        empty.textContent = playback.available
          ? "No recent playback in this server session."
          : "Playback controls will appear after the MCP server starts.";
        list.append(empty);
        return;
      }

      for (const item of playback.items) {
        const row = document.createElement("div");
        row.className = "playback-row";
        row.setAttribute("role", "listitem");

        const identity = document.createElement("div");
        identity.className = "playback-identity";
        const identifier = document.createElement("code");
        identifier.textContent = item.playbackId.slice(0, 8);
        identifier.title = item.playbackId;
        identity.append(identifier);
        if (item.errorCode === "playback_unavailable") {
          const detail = document.createElement("span");
          detail.className = "help status-failed";
          detail.textContent = "Playback backend unavailable";
          identity.append(detail);
        }

        const badge = document.createElement("span");
        badge.className = "status-badge status-" + item.status;
        badge.textContent = item.status;

        row.append(identity, badge);
        if (!item.terminal) {
          const cancel = document.createElement("button");
          cancel.type = "button";
          cancel.textContent = "Cancel";
          cancel.setAttribute("aria-label", "Cancel playback " + item.playbackId);
          cancel.addEventListener("click", () => {
            cancel.disabled = true;
            setPlaybackMessage("Cancelling playback…", false);
            vscode.postMessage({
              type: "cancelPlayback",
              playbackId: item.playbackId
            });
          });
          row.append(cancel);
        }
        list.append(row);
      }
    }

    function selectedDefaultOutputs() {
      return Array.from(
        byId("default-outputs").querySelectorAll("input[type=checkbox]")
      )
        .filter((checkbox) => checkbox.checked)
        .map((checkbox) => checkbox.value);
    }

    function defaultOutputRow(name, label, checked) {
      const row = document.createElement("label");
      row.className = "check-row";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = name;
      checkbox.checked = checked;
      const text = document.createElement("span");
      text.textContent = label;
      row.append(checkbox, text);
      return row;
    }

    function populateInventory(inventory, defaultOutputs, voiceValue) {
      runtimeInventory = inventory;

      const outputList = byId("default-outputs");
      outputList.replaceChildren();
      for (const name of defaultOutputs) {
        if (!inventory.outputDevices.some((output) => output.name === name)) {
          outputList.append(defaultOutputRow(
            name,
            name + " — not present in the loaded profile",
            true
          ));
        }
      }
      for (const output of inventory.outputDevices) {
        const device = output.kind === "system_default"
          ? "System default" +
            (output.displayName === null ? "" : " — " + output.displayName)
          : output.displayName;
        const otherTags = output.tags.filter((tag) => tag !== "default");
        outputList.append(defaultOutputRow(
          output.name,
          output.name +
            (device === null ? "" : " — " + device) +
            (otherTags.length > 0 ? " (tags: " + otherTags.join(", ") + ")" : "") +
            (output.availability === "unavailable" ? " — unavailable" : ""),
          defaultOutputs.includes(output.name)
        ));
      }
      if (outputList.childElementCount === 0) {
        const empty = document.createElement("p");
        empty.className = "help";
        empty.textContent = "No outputs are configured in config.toml.";
        outputList.append(empty);
      }

      const unavailableOutput = inventory.outputDevices.some(
        (output) => output.availability === "unavailable"
      );
      const outputMessage = byId("output-inventory-message");
      outputMessage.textContent = inventory.outputMessage.length > 0
        ? inventory.outputMessage
        : unavailableOutput
          ? "One or more configured output devices are not currently available."
          : "Output availability is current.";
      outputMessage.className = inventory.outputMessage.length > 0 || unavailableOutput
        ? "warning"
        : "muted";

      const voiceSelect = byId("system-voice");
      voiceSelect.replaceChildren();
      if (speechProvider !== "system") {
        const managed = document.createElement("option");
        managed.value = "";
        managed.textContent = "Managed by provider settings";
        voiceSelect.append(managed);
      } else {
        const defaultVoice = inventory.voices.find((voice) => voice.isDefault);
        const automatic = document.createElement("option");
        automatic.value = "";
        automatic.textContent = defaultVoice === undefined
          ? "Agent Speak default"
          : "Agent Speak default — " + defaultVoice.displayName;
        voiceSelect.append(automatic);
        for (const voice of inventory.voices) {
          const option = document.createElement("option");
          option.value = voice.id;
          option.textContent = voice.displayName +
            (voice.language.length > 0 ? " — " + voice.language : "") +
            (voice.gender.length > 0 ? " — " + voice.gender : "");
          option.title = voice.description.length > 0
            ? voice.description + " (" + voice.id + ")"
            : voice.id;
          voiceSelect.append(option);
        }
        if (
          voiceValue !== null &&
          voiceValue.length > 0 &&
          !inventory.voices.some((voice) => voice.id === voiceValue)
        ) {
          const missing = document.createElement("option");
          missing.value = voiceValue;
          missing.textContent = voiceValue + " — unavailable";
          voiceSelect.prepend(missing);
        }
        voiceSelect.value = voiceValue === null ? "" : voiceValue;
      }

      const missingVoice =
        speechProvider === "system" &&
        voiceValue !== null &&
        voiceValue.length > 0 &&
        !inventory.voices.some((voice) => voice.id === voiceValue);
      const voiceMessage = byId("voice-inventory-message");
      voiceMessage.textContent = inventory.voiceMessage.length > 0
        ? inventory.voiceMessage
        : missingVoice
          ? "The configured system voice is not currently available."
          : "System voice availability is current.";
      voiceMessage.className = inventory.voiceMessage.length > 0 || missingVoice
        ? "warning"
        : "muted";
      syncInventoryControls();
    }

    function syncInventoryControls() {
      const voiceSelect = byId("system-voice");
      for (const checkbox of byId("default-outputs").querySelectorAll("input")) {
        checkbox.disabled = busy || inventoryBusy;
      }
      voiceSelect.disabled =
        busy ||
        inventoryBusy ||
        speechProvider !== "system" ||
        runtimeInventory === null ||
        !runtimeInventory.voiceSelectable;
      byId("refresh-inventory").disabled = busy || inventoryBusy;
    }

    function markDraftChanged(message) {
      updateDirty(true);
      updateDerivedNotices();
      if (!stale) {
        setStatus(message || "");
      }
    }

    function connectLabel(card, labelSelector, control, identifier) {
      control.id = identifier;
      card.querySelector(labelSelector).htmlFor = identifier;
    }

    function nextCueId() {
      const identifiers = new Set(audioCues.map((cue) => cue.id));
      let suffix = 1;
      while (identifiers.has(suffix === 1 ? "new-cue" : "new-cue-" + suffix)) {
        suffix += 1;
      }
      return suffix === 1 ? "new-cue" : "new-cue-" + suffix;
    }

    function syncAudioCueControls() {
      const addButton = byId("add-audio-cue");
      addButton.disabled = busy || audioCues.length >= maximumAudioCues;
      for (const controls of cueControls) {
        const speech = controls.cue.kind === "speech";
        for (const control of [
          controls.id,
          controls.kind,
          controls.gainRange,
          controls.gainNumber,
          controls.description
        ]) {
          control.disabled = busy;
        }
        controls.speechField.hidden = !speech;
        controls.sourceField.hidden = speech;
        controls.text.disabled = busy || !speech;
        controls.source.disabled = busy || speech;
        controls.browse.disabled = busy || speech;
        controls.moveUp.disabled = busy || controls.index === 0;
        controls.moveDown.disabled =
          busy || controls.index === audioCues.length - 1;
        controls.remove.disabled = busy;
      }
    }

    function renderAudioCues() {
      const list = byId("audio-cue-list");
      const template = byId("audio-cue-template");
      list.replaceChildren();
      cueControls = [];
      byId("audio-cue-count").textContent = String(audioCues.length);
      if (audioCues.length === 0) {
        const empty = document.createElement("p");
        empty.className = "empty-state";
        empty.textContent = "No audio cues are configured.";
        list.append(empty);
        syncAudioCueControls();
        return;
      }

      audioCues.forEach((cue, index) => {
        const fragment = template.content.cloneNode(true);
        const card = fragment.querySelector(".cue-card");
        const prefix = "audio-cue-" + index + "-";
        const title = card.querySelector(".cue-title");
        title.id = prefix + "heading";
        title.textContent = "Cue " + (index + 1);
        card.setAttribute("aria-labelledby", title.id);

        const id = card.querySelector(".cue-id");
        const kind = card.querySelector(".cue-kind");
        const gainRange = card.querySelector(".cue-gain-range");
        const gainNumber = card.querySelector(".cue-gain-number");
        const text = card.querySelector(".cue-text");
        const source = card.querySelector(".cue-source");
        const description = card.querySelector(".cue-description");
        const speechField = card.querySelector(".cue-speech-field");
        const sourceField = card.querySelector(".cue-source-field");
        const browse = card.querySelector(".cue-browse");
        const moveUp = card.querySelector(".cue-move-up");
        const moveDown = card.querySelector(".cue-move-down");
        const remove = card.querySelector(".cue-remove");
        moveUp.setAttribute("aria-label", "Move cue " + (index + 1) + " up");
        moveDown.setAttribute("aria-label", "Move cue " + (index + 1) + " down");
        remove.setAttribute("aria-label", "Remove cue " + (index + 1));

        connectLabel(card, ".cue-id-label", id, prefix + "id");
        connectLabel(card, ".cue-kind-label", kind, prefix + "kind");
        connectLabel(card, ".cue-gain-label", gainNumber, prefix + "gain");
        connectLabel(card, ".cue-text-label", text, prefix + "text");
        connectLabel(card, ".cue-source-label", source, prefix + "source");
        connectLabel(
          card,
          ".cue-description-label",
          description,
          prefix + "description"
        );

        id.value = cue.id;
        kind.value = cue.kind;
        gainRange.value = String(cue.defaultGain);
        gainNumber.value = String(cue.defaultGain);
        text.value = cue.text;
        source.value = cue.source;
        description.value = cue.description;

        id.addEventListener("input", () => { cue.id = id.value; });
        kind.addEventListener("change", () => {
          cue.kind = kind.value;
          renderAudioCues();
          markDraftChanged();
        });
        gainRange.addEventListener("input", () => {
          gainNumber.value = Number(gainRange.value).toFixed(2);
          cue.defaultGain = Number(gainNumber.value);
        });
        gainNumber.addEventListener("input", () => {
          cue.defaultGain = gainNumber.value === ""
            ? Number.NaN
            : Number(gainNumber.value);
          if (gainNumber.validity.valid && gainNumber.value !== "") {
            gainRange.value = gainNumber.value;
          }
        });
        text.addEventListener("input", () => { cue.text = text.value; });
        source.addEventListener("input", () => { cue.source = source.value; });
        description.addEventListener("input", () => {
          cue.description = description.value;
        });
        browse.addEventListener("click", () => {
          const requestId = String(++fileRequestSequence);
          pendingAudioFiles.set(requestId, cue);
          vscode.postMessage({ type: "chooseAudioFile", requestId: requestId });
        });
        moveUp.addEventListener("click", () => {
          [audioCues[index - 1], audioCues[index]] =
            [audioCues[index], audioCues[index - 1]];
          renderAudioCues();
          markDraftChanged("Cue order changed in the draft.");
        });
        moveDown.addEventListener("click", () => {
          [audioCues[index], audioCues[index + 1]] =
            [audioCues[index + 1], audioCues[index]];
          renderAudioCues();
          markDraftChanged("Cue order changed in the draft.");
        });
        remove.addEventListener("click", () => {
          audioCues.splice(index, 1);
          renderAudioCues();
          markDraftChanged("Cue removed from the draft.");
        });

        cueControls.push({
          browse,
          cue,
          description,
          gainNumber,
          gainRange,
          id,
          index,
          kind,
          moveDown,
          moveUp,
          remove,
          source,
          sourceField,
          speechField,
          text
        });
        list.append(fragment);
      });
      syncAudioCueControls();
    }

    function setBusy(value) {
      busy = value;
      form.setAttribute("aria-busy", String(value));
      for (const control of form.querySelectorAll("input, select, textarea")) {
        control.disabled = value;
      }
      if (!value) {
        syncDefaultConcurrency();
      }
      syncAudioCueControls();
      syncInventoryControls();
      applyButton.disabled = value || !dirty;
      reloadButton.disabled = value || revision === null;
    }

    function updateDirty(value) {
      dirty = value;
      dirtyIndicator.hidden = !value;
      applyButton.disabled = busy || !value;
    }

    function updateDerivedNotices() {
      byId("local-audio-warning").hidden = !byId("arbitrary-local-audio").checked;
      const textAllowed = byId("arbitrary-text").checked;
      const ttsEnabled = byId("tts-enabled").checked;
      const availability = byId("speech-availability");
      if (textAllowed && ttsEnabled) {
        availability.hidden = true;
        availability.textContent = "";
      } else {
        availability.hidden = false;
        availability.textContent = !textAllowed && !ttsEnabled
          ? "Speech requests are unavailable because arbitrary text permission and text-to-speech are disabled."
          : !textAllowed
            ? "Speech requests are unavailable because arbitrary text permission is disabled."
            : "Speech requests are unavailable because text-to-speech is disabled.";
      }
      const providerWarning = byId("provider-warning");
      const nativeProvider = speechProvider.startsWith("utterpipe-");
      providerWarning.hidden = !ttsEnabled || !nativeProvider;
      providerWarning.textContent = nativeProvider
        ? "Text-to-speech executes the configured " + speechProvider +
          " provider. Depending on that provider, spoken text may leave this machine."
        : "";
      byId("mix-warning").hidden = !byId("allow-mix").checked;
      const defaultOutputWarning = byId("default-output-warning");
      const defaultCount = selectedDefaultOutputs().length;
      const outputCount = byId("default-outputs").querySelectorAll("input").length;
      defaultOutputWarning.hidden = outputCount === 0 || defaultCount === 1;
      defaultOutputWarning.textContent = defaultCount === 0
        ? "No output carries the default tag, so agents must name a device or tag to be heard."
        : defaultCount > 1
          ? "Several outputs carry the default tag. Agent Speak cannot yet play on several devices at once, so a request without a device or tag fails while more than one of them is listening."
          : "";
    }

    function syncDefaultConcurrency() {
      const selected = byId("default-concurrency").value;
      for (const identifier of ["allow-enqueue", "allow-interrupt", "allow-mix"]) {
        const checkbox = byId(identifier);
        const isDefault = checkbox.value === selected;
        if (isDefault) {
          checkbox.checked = true;
        }
        checkbox.disabled = busy || isDefault;
      }
    }

    function settingsFromForm() {
      const allowedConcurrency = [];
      if (byId("allow-enqueue").checked) {
        allowedConcurrency.push("enqueue");
      }
      if (byId("allow-interrupt").checked) {
        allowedConcurrency.push("interrupt");
      }
      if (byId("allow-mix").checked) {
        allowedConcurrency.push("mix");
      }
      return {
        audioCues: audioCues.map((cue) => cue.kind === "speech"
          ? {
              defaultGain: cue.defaultGain,
              description: cue.description,
              id: cue.id,
              kind: cue.kind,
              text: cue.text
            }
          : {
              defaultGain: cue.defaultGain,
              description: cue.description,
              id: cue.id,
              kind: cue.kind,
              source: cue.source
            }
        ),
        permissions: {
          arbitraryLocalAudio: byId("arbitrary-local-audio").checked,
          arbitraryText: byId("arbitrary-text").checked
        },
        outputs: {
          defaultDevices: selectedDefaultOutputs()
        },
        playback: {
          allowedConcurrency: allowedConcurrency,
          defaultConcurrency: byId("default-concurrency").value,
          defaultGain: Number(byId("default-gain-number").value),
          maximumAudioSeconds: byId("maximum-audio-seconds").value,
          maximumGain: Number(byId("maximum-gain-number").value),
          maximumMixStreams: Number(byId("maximum-mix-streams").value),
          maximumQueueItems: Number(byId("maximum-queue-items").value),
          minimumGain: Number(byId("minimum-gain-number").value)
        },
        tts: {
          enabled: byId("tts-enabled").checked,
          maximumCharacters: Number(byId("maximum-characters").value),
          systemVoiceId: speechProvider === "system"
            ? byId("system-voice").value
            : null
        },
        logging: {
          level: byId("logging-level").value
        }
      };
    }

    function clearCustomValidity() {
      for (const control of form.querySelectorAll("input, select, textarea")) {
        control.setCustomValidity("");
      }
    }

    function validateDraft() {
      clearCustomValidity();
      const maximumAudioSeconds = byId("maximum-audio-seconds");
      if (/^(0|[1-9][0-9]*)$/.test(maximumAudioSeconds.value)) {
        try {
          if (BigInt(maximumAudioSeconds.value) > maximumUnsignedInteger) {
            maximumAudioSeconds.setCustomValidity("Maximum audio seconds exceeds Agent Speak's supported range.");
          }
        } catch {
          maximumAudioSeconds.setCustomValidity("Maximum audio seconds must be a non-negative integer.");
        }
      }

      const minimumGain = Number(byId("minimum-gain-number").value);
      const defaultGain = Number(byId("default-gain-number").value);
      const maximumGain = Number(byId("maximum-gain-number").value);
      if (Number.isFinite(minimumGain) && Number.isFinite(maximumGain) && minimumGain > maximumGain) {
        byId("maximum-gain-number").setCustomValidity("Maximum gain must be at least minimum gain.");
      } else if (
        Number.isFinite(defaultGain) &&
        Number.isFinite(minimumGain) &&
        Number.isFinite(maximumGain) &&
        (defaultGain < minimumGain || defaultGain > maximumGain)
      ) {
        byId("default-gain-number").setCustomValidity("Default gain must be between minimum and maximum gain.");
      }

      const identifierCounts = new Map();
      for (const cue of audioCues) {
        identifierCounts.set(cue.id, (identifierCounts.get(cue.id) || 0) + 1);
      }
      const maximumCharacters = Number(byId("maximum-characters").value);
      const ttsEnabled = byId("tts-enabled").checked;
      for (const controls of cueControls) {
        const cue = controls.cue;
        if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(cue.id)) {
          controls.id.setCustomValidity(
            "Cue ID must start with a letter or number and use only letters, numbers, periods, underscores, or hyphens."
          );
        } else if (identifierCounts.get(cue.id) > 1) {
          controls.id.setCustomValidity("Cue IDs must be unique.");
        }
        if (Array.from(cue.description).length > 1000) {
          controls.description.setCustomValidity(
            "Description must contain no more than 1,000 characters."
          );
        }
        if (
          !Number.isFinite(cue.defaultGain) ||
          cue.defaultGain < minimumGain ||
          cue.defaultGain > maximumGain
        ) {
          controls.gainNumber.setCustomValidity(
            "Cue gain must be within the configured playback range."
          );
        }
        if (cue.kind === "speech") {
          if (!ttsEnabled) {
            controls.kind.setCustomValidity(
              "Speech cues require text-to-speech to be enabled."
            );
          }
          if (cue.text.trim().length === 0) {
            controls.text.setCustomValidity("Speech text must not be empty.");
          } else if (
            Number.isFinite(maximumCharacters) &&
            Array.from(cue.text).length > maximumCharacters
          ) {
            controls.text.setCustomValidity(
              "Speech text exceeds the configured character limit."
            );
          }
        } else if (cue.source.length === 0) {
          controls.source.setCustomValidity("Choose or enter an audio source file.");
        }
      }

      if (!form.reportValidity()) {
        setStatus("Correct the highlighted settings before applying.", true);
        return false;
      }
      return true;
    }

    function populate(state) {
      revision = state.revision;
      stale = false;
      byId("profile-path").textContent = state.profilePath;
      byId("runtime-target").textContent = state.runtimeTarget;
      byId("remote-name").textContent = state.remoteName === null
        ? "Local window"
        : state.remoteName;
      byId("schema-version").textContent = String(state.summary.schemaVersion);
      speechProvider = state.summary.ttsProvider;
      byId("tts-provider").textContent = state.summary.ttsProvider;
      byId("default-devices").textContent = state.summary.defaultDevices.length > 0
        ? state.summary.defaultDevices.join(", ")
        : "none";
      byId("audio-cue-count").textContent = String(state.summary.audioCueCount);
      byId("history-enabled").textContent = state.summary.historyEnabled ? "Enabled" : "Disabled";
      populatePlayback(state.playback);
      inventoryBusy = false;
      populateInventory(
        state.runtimeInventory,
        state.settings.outputs.defaultDevices,
        state.settings.tts.systemVoiceId
      );

      pendingAudioFiles.clear();
      audioCues = state.settings.audioCues.map((cue) => ({
        defaultGain: cue.defaultGain,
        description: cue.description,
        id: cue.id,
        kind: cue.kind,
        source: cue.kind === "audio_file" ? cue.source : "",
        text: cue.kind === "speech" ? cue.text : ""
      }));
      renderAudioCues();

      byId("arbitrary-local-audio").checked = state.settings.permissions.arbitraryLocalAudio;
      byId("arbitrary-text").checked = state.settings.permissions.arbitraryText;
      byId("default-concurrency").value = state.settings.playback.defaultConcurrency;
      byId("allow-enqueue").checked = state.settings.playback.allowedConcurrency.includes("enqueue");
      byId("allow-interrupt").checked = state.settings.playback.allowedConcurrency.includes("interrupt");
      byId("allow-mix").checked = state.settings.playback.allowedConcurrency.includes("mix");
      byId("maximum-mix-streams").value = String(state.settings.playback.maximumMixStreams);
      byId("maximum-queue-items").value = String(state.settings.playback.maximumQueueItems);
      byId("maximum-audio-seconds").value = state.settings.playback.maximumAudioSeconds;
      byId("tts-enabled").checked = state.settings.tts.enabled;
      byId("maximum-characters").value = String(state.settings.tts.maximumCharacters);
      byId("logging-level").value = state.settings.logging.level;
      for (const name of gainNames) {
        const value = state.settings.playback[name + "Gain"];
        byId(name + "-gain-range").value = String(value);
        byId(name + "-gain-number").value = String(value);
      }
      clearCustomValidity();
      updateDerivedNotices();
      updateDirty(false);
      setBusy(false);
    }

    for (const name of gainNames) {
      const range = byId(name + "-gain-range");
      const number = byId(name + "-gain-number");
      range.addEventListener("input", () => {
        number.value = Number(range.value).toFixed(2);
      });
      number.addEventListener("input", () => {
        if (number.validity.valid && number.value !== "") {
          range.value = number.value;
        }
      });
    }

    byId("add-audio-cue").addEventListener("click", () => {
      if (busy || audioCues.length >= maximumAudioCues) {
        return;
      }
      const defaultGain = Number(byId("default-gain-number").value);
      audioCues.push({
        defaultGain: Number.isFinite(defaultGain) ? defaultGain : 0.4,
        description: "",
        id: nextCueId(),
        kind: byId("tts-enabled").checked ? "speech" : "audio_file",
        source: "",
        text: ""
      });
      renderAudioCues();
      markDraftChanged("Cue added to the draft.");
      cueControls[cueControls.length - 1].id.focus();
      cueControls[cueControls.length - 1].id.select();
    });

    form.addEventListener("input", () => {
      updateDirty(true);
      updateDerivedNotices();
      if (!stale) {
        setStatus("");
      }
    });
    form.addEventListener("change", (event) => {
      if (event.target === byId("default-concurrency")) {
        syncDefaultConcurrency();
      }
      updateDirty(true);
      updateDerivedNotices();
      if (!stale) {
        setStatus("");
      }
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (busy || revision === null) {
        return;
      }
      if (stale) {
        setStatus(
          "config.toml changed on disk. Reload before applying these settings.",
          true
        );
        return;
      }
      if (!validateDraft()) {
        return;
      }
      const settings = settingsFromForm();
      setBusy(true);
      setStatus("Validating and applying settings…");
      vscode.postMessage({
        type: "apply",
        expectedRevision: revision,
        settings: settings
      });
    });

    byId("reload-settings").addEventListener("click", () => {
      if (dirty && !window.confirm("Discard unsaved Agent Speak settings and reload from disk?")) {
        return;
      }
      setBusy(true);
      setStatus("Reloading settings from disk…");
      send("reload");
    });
    byId("open-profile").addEventListener("click", () => send("openProfile"));
    byId("open-voices").addEventListener("click", () => send("openVoices"));
    byId("open-devices").addEventListener("click", () => send("openDevices"));
    byId("open-provider-folder").addEventListener("click", () => send("openProviderFolder"));
    byId("open-diagnostics").addEventListener("click", () => send("openDiagnostics"));
    byId("refresh-inventory").addEventListener("click", () => {
      inventoryBusy = true;
      syncInventoryControls();
      byId("output-inventory-message").textContent = "Refreshing output availability…";
      byId("output-inventory-message").className = "muted";
      byId("voice-inventory-message").textContent = "Refreshing system voices…";
      byId("voice-inventory-message").className = "muted";
      vscode.postMessage({
        type: "refreshInventory",
        expectedRevision: revision
      });
    });
    byId("refresh-playback").addEventListener("click", () => {
      setPlaybackMessage("Refreshing playback activity…", false);
      send("refreshPlayback");
    });
    byId("emergency-stop").addEventListener("click", () => {
      byId("emergency-stop").disabled = true;
      setPlaybackMessage("Stopping active and queued playback…", false);
      send("emergencyStop");
    });

    window.addEventListener("keydown", (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (!applyButton.disabled) {
          form.requestSubmit();
        }
      }
    });
    window.addEventListener("message", ({ data }) => {
      if (data.type === "state") {
        populate(data.state);
        setStatus(typeof data.notice === "string" ? data.notice : "");
      } else if (data.type === "playbackState") {
        populatePlayback(data.playback, data.notice);
      } else if (data.type === "inventoryState") {
        const outputValue = selectedDefaultOutputs();
        const voiceValue = speechProvider === "system"
          ? byId("system-voice").value
          : null;
        inventoryBusy = false;
        populateInventory(data.runtimeInventory, outputValue, voiceValue);
        updateDerivedNotices();
      } else if (data.type === "error") {
        inventoryBusy = false;
        if (revision === null) {
          setBusy(true);
          reloadButton.disabled = false;
        } else {
          setBusy(false);
        }
        setStatus(data.message, true);
      } else if (data.type === "externalChange") {
        if (typeof data.revision === "string" && data.revision === revision) {
          return;
        }
        stale = true;
        reloadButton.disabled = busy;
        setStatus(
          "config.toml changed on disk. Reload before applying these settings.",
          true
        );
      } else if (data.type === "audioFileSelected") {
        const cue = pendingAudioFiles.get(data.requestId);
        pendingAudioFiles.delete(data.requestId);
        if (
          cue !== undefined &&
          typeof data.path === "string" &&
          audioCues.includes(cue)
        ) {
          cue.source = data.path;
          cue.kind = "audio_file";
          renderAudioCues();
          markDraftChanged("Selected a local audio source for the cue.");
        }
      }
    });

    window.setInterval(() => {
      if (!document.hidden) {
        send("refreshPlayback");
      }
    }, 1500);

    setBusy(true);
    vscode.postMessage({ type: "ready" });
  </script>
</body>
</html>`;
}
