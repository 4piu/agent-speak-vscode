import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Script } from "node:vm";

import { settingsViewHtml } from "../src/settings";

describe("Settings webview", () => {
  it("uses a nonce-only content security policy", () => {
    const html = settingsViewHtml();
    const match = html.match(/style-src 'nonce-([^']+)'/);
    assert.ok(match);
    assert.doesNotMatch(html, /unsafe-inline|unsafe-eval/);
    assert.ok(html.includes(`script-src 'nonce-${match[1]}'`));
    assert.equal(html.split(`nonce="${match[1]}"`).length - 1, 2);
  });

  it("offers structured core settings with the text editor as a fallback", () => {
    const html = settingsViewHtml();
    assert.match(html, />Open config\.toml</);
    assert.match(html, />Apply Changes</);
    assert.match(html, />Reload from Disk</);
    assert.doesNotMatch(html, /arbitrary-local-audio/, "local-file playback was removed from Agent Speak");
    assert.match(html, /id="minimum-gain-range"/);
    assert.match(html, /id="maximum-audio-seconds"/);
    assert.match(html, /id="default-concurrency"/);
    assert.match(html, /id="allow-mix"/);
    assert.match(html, /id="maximum-mix-streams"/);
    assert.match(html, /proportionally reduces gains/);
    assert.match(html, /id="tts-enabled"/);
    assert.match(html, /id="default-outputs"/);
    assert.match(html, /id="default-output-warning"/);
    assert.match(html, /defaultDevices: selectedDefaultOutputs\(\)/);
    assert.doesNotMatch(html, /default-output-target|defaultTarget/);
    assert.match(html, /id="system-voice"/);
    assert.match(html, /type: "refreshInventory"/);
    assert.match(html, /data\.type === "inventoryState"/);
    assert.match(html, /disconnected\s+output keeps its tag/);
    assert.match(html, /provider voices remain in\s+<code>provider_options<\/code>/);
    assert.match(html, /id="logging-level"/);
    assert.doesNotMatch(html, /Choose Existing Profile|Use Managed Profile/);
    assert.doesNotMatch(html, /Validate Saved Profile/);
    assert.doesNotMatch(html, /id="profile-name"/);
    assert.match(
      html,
      /id="minimum-gain-range"[^>]+step="0\.01"/
    );
    assert.match(html, /Number\(range\.value\)\.toFixed\(2\)/);
    assert.match(html, /id="audio-cue-template"/);
    assert.match(html, /class="primary" id="add-audio-cue"/);
    assert.match(html, /class="danger cue-remove"/);
    assert.match(html, /button\.danger/);
    assert.match(html, /type: "chooseAudioFile"/);
    assert.match(html, /audioFileSelected/);
    assert.match(html, />Playback activity</);
    assert.match(html, /id="emergency-stop"/);
    assert.match(html, /type: "cancelPlayback"/);
    assert.match(html, /send\("refreshPlayback"\)/);
    assert.match(html, /data\.type === "playbackState"/);
    assert.match(html, /spoken text and file\s+paths stay private/);
  });

  it("keeps profile data out of markup sinks and sends revisioned updates", () => {
    const html = settingsViewHtml();
    assert.doesNotMatch(html, /\.innerHTML\s*=/);
    assert.match(html, /textContent = state\.summary\.ttsProvider/);
    assert.match(html, /expectedRevision: revision/);
    assert.match(html, /type: "apply"/);
    assert.match(html, /send\("reload"\)/);
    assert.match(html, /data\.type === "externalChange"/);
    assert.match(html, /spoken text may leave this machine/);
  });

  it("emits syntactically valid webview JavaScript", () => {
    const script = settingsViewHtml().match(
      /<script nonce="[^"]+">([\s\S]+)<\/script>/
    );
    assert.ok(script);
    assert.doesNotThrow(() => new Script(script[1]));
  });
});
