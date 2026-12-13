# Agent Speak — MCP text-to-speech for VS Code

Agent Speak gives VS Code agents local, policy-controlled speech and audio
tools. The extension launches the existing Agent Speak MCP server; speech,
playback policy, and optional TTS providers remain implemented by their native
executables.

This repository is in early development. The current milestone supports VS
Code Desktop in local and Remote SSH windows.

## Architecture

```text
VS Code -> extension MCP definition -> agent-speak serve -> audio output
                                                    `-> utterpipe-* provider
```

The extension runs on VS Code's local UI extension host. It does not add an
entry to `mcp.json`, and it does not implement a second copy of the Agent Speak
tools or configuration.

Registration is model-neutral: supported agent sessions running through VS
Code's Agent Host can consume the MCP tools, including Copilot and supported
Claude or Codex adapters. Independent Claude Code, Codex, OpenCode, and other
extensions or terminal clients can keep a separate MCP registry and therefore
need the standalone Agent Speak server configured in that client.

## Local development

Requirements:

- VS Code 1.101 or newer
- Node.js and npm
- an Agent Speak 0.2.0 executable for the current platform

Install the development dependencies and stage the native runtime:

```sh
npm install
npm run stage:runtime -- --agent-speak /absolute/path/to/agent-speak
```

Then build, test, and create a local VSIX:

```sh
npm run check
npm run package:vsix -- --target darwin-arm64
```

On macOS, exercise the installed package in an isolated VS Code extension host:

```sh
npm run accept:package -- \
  --vsix "$PWD/agent-speak-darwin-arm64-0.0.5.vsix"
```

The harness uses the standard macOS installation when present and otherwise
downloads stable VS Code through `@vscode/test-electron`. Set
`VSCODE_EXECUTABLE_PATH` and optionally `VSCODE_CLI_PATH` to test a different
installation. Successful runs remove their temporary user-data and extensions
directories; set `KEEP_PACKAGED_TEST_DATA=1` to retain them for inspection.

Install the resulting VSIX with **Extensions: Install from VSIX...** in VS
Code. On first activation, Agent Speak automatically creates an isolated local
`config.toml` in the extension's global storage. The extension always uses this
managed profile and passes its absolute path to Agent Speak, keeping it isolated
from any separately installed host instance.

Open **Agent Speak: Settings** from the Command Palette or the extension's gear
menu. Its structured form edits the stable core profile settings: permissions,
playback policy, TTS enablement and character limit, logging level, and the
ordered list of speech or local-file audio cues. It also uses the bundled
runtime to show current desktop-host devices and system voices. The default
outputs checklist chooses which outputs already configured in the profile
carry the `default` tag (used when an agent names no device or tag), and the
system-voice picker edits the built-in system TTS provider. Disconnected outputs
and unavailable configured voices remain visible and are never silently
replaced. Playback policy can opt into `mix`, choose it as the default, and set
the 1–32 active-stream limit; the form warns that overlapping speech can reduce
intelligibility and explains proportional per-output gain headroom. Changes
remain a draft until
**Apply Changes** validates a private
candidate with the bundled Agent Speak runtime and atomically installs it.
Concurrent or stale edits are rejected without replacing the last valid
profile. Adding, renaming or otherwise tagging outputs, provider-specific voices, provider
options, and history settings remain in `config.toml` and are preserved by form
edits. Editing the cue list may rewrite the complete `[[audio_cues]]` block.

The same Settings tab shows recent playback activity for the current
extension-owned MCP server session. It displays only shortened playback IDs and
lifecycle states—never spoken text or local file paths. Use **Cancel** for one
active or queued item, or **Emergency Stop** to discard all queued items and
stop all active items. Emergency stop is also available from the Command Palette
as **Agent Speak: Emergency Stop**. Controls become available after VS Code has
started the MCP server and reset when that server process restarts.

Use **Open config.toml** as the advanced and recovery route for settings not yet
represented by the form. The extension validates the managed profile whenever
that document is saved in VS Code.

The extension passes the managed profile's absolute path to every
configuration-aware Agent Speak child, including the MCP server. The standalone
voice and device inventory commands do not load a profile; they report the
current VS Code desktop host even in Remote SSH windows.
The extension also gives that MCP child a private, extension-owned loopback
control descriptor for the human playback panel. The bearer token stays in the
local extension host and is never sent to the settings webview.

On Linux, runtime staging also requires the self-contained eSpeak provider:

```sh
npm run stage:runtime -- \
  --agent-speak /absolute/path/to/agent-speak \
  --espeak-provider /absolute/path/to/utterpipe-espeak-ng \
  --espeak-distribution /absolute/path/to/extracted/provider-release
```

The extracted provider release must contain `LICENSE`, `THIRD_PARTY.md`, and
`THIRD_PARTY_LICENSES.html`. Staging copies and hashes these files under
`runtime/licenses/utterpipe-espeak-ng` so they are carried by the Linux VSIX.

Additional `utterpipe-*` executables can be placed in the directory opened by
**Agent Speak: Open Provider Folder**.

## Remote SSH

Agent Speak supports Remote SSH windows in VS Code Desktop. The extension is a
local UI extension, so its bundled runtime, profile, providers, MCP child, and
audio output stay on the desktop even while the workspace and integrated
terminal are on an SSH host. Nothing needs to be installed on the remote host.

In a Remote SSH window, run **Agent Speak: Show Host Diagnostics** to inspect
the detected remote mode and the local runtime target and paths. Invoke its MCP
tools normally; speech should play from the desktop's audio device.

## Continuous integration

Pushes and pull requests run the Linux build and unit tests. To exercise all
four packaged targets, open the **CI** workflow in GitHub Actions and choose
**Run workflow**. Run that full matrix deliberately before a release or after
a platform-sensitive change; packaged artifacts are retained for three days.

## Current package targets

- macOS ARM64 and x64
- Windows x64
- Linux x64, including `utterpipe-espeak-ng` as a separate companion executable

Marketplace publication does not sign or notarize the bundled native runtime.
Release notes must continue to disclose that status; packaged runtime hashes
and required third-party notices remain part of every target-specific VSIX.

## License

Apache-2.0. Bundled dependency notices are in
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). The Linux package also
includes separately licensed eSpeak NG components and carries their license
and distribution notices under `runtime/licenses/utterpipe-espeak-ng`.
