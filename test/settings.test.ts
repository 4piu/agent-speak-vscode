import * as assert from "node:assert/strict";
import { describe, it } from "node:test";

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

  it("uses the VS Code text editor as the configuration fallback", () => {
    const html = settingsViewHtml();
    assert.match(html, />Open config\.toml</);
    assert.match(html, /validates it automatically/);
    assert.doesNotMatch(html, /<textarea|Save and Apply|Reload from Disk/);
    assert.doesNotMatch(html, /Choose Existing Profile|Use Managed Profile/);
    assert.doesNotMatch(html, /Validate Saved Profile/);
  });
});
