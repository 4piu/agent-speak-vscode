# Changelog

## 0.0.5 - 2026-12-13

- Bundle Agent Speak 0.3.1. On Linux the bundled program now starts on
  glibc 2.39 and later (Ubuntu 24.04, Debian 13, Fedora 40 or newer); 0.0.4's
  needed glibc 2.43.
- Agent Speak 0.3.1 says when a profile was written for an older version and
  how to replace it, and tells an agent when no speech engine is set up yet.

## 0.0.4 - 2026-12-12

- Bundle Agent Speak 0.3.0 and, on Linux, eSpeak NG 0.2.0. Speech engines you
  installed yourself need updating too (eSpeak NG 0.2.0, Pocket TTS 0.3.0,
  OpenAI HTTP 0.2.0 or later).
- Remove the setting that let agents play any local audio file; Agent Speak
  0.3.0 no longer offers it. Audio cues still play the files they name.
- Support Agent Speak profile schema 2: outputs are `[[outputs.devices]]`
  with names and tags, and Settings chooses which outputs carry the
  `default` tag instead of a single default output target.
- Identify the extension at a glance as an MCP text-to-speech server in its
  Marketplace display name, short description, keywords, and listing heading.
- Clarify compatibility with VS Code Agent Host sessions and the separate MCP
  configuration required by independent agent extensions or terminal clients.

## 0.0.3 - 2026-08-12

- Use a concise, user-facing Marketplace guide inside the VSIX while keeping
  repository development and CI documentation in the repository README.

## 0.0.2 - 2026-08-12

- Support Remote SSH windows while keeping the runtime, profile, providers,
  MCP child, and audio on the local VS Code desktop host.
- Add local-host diagnostics and keep the managed profile on the local
  filesystem when a remote workspace is open.
- Automatically create the isolated managed profile on first activation and
  pass it explicitly to every configuration-aware child process.
- Add a gear-menu Settings panel, an **Open config.toml** route, and automatic
  profile validation when the TOML document is saved in VS Code.
- Document the design requirements for a structured, human-friendly settings
  interface without competing configuration authorities.
- Reveal the desktop-host provider directory correctly from Remote SSH windows.
- Add a structured stable-core Settings prototype with draft/apply behavior,
  formatting-preserving TOML edits, authoritative runtime validation, atomic
  replacement, and stale/concurrent edit protection.
- Add dynamic speech/audio-file cue cards with add, remove, reorder, local file
  selection, cross-field validation, and whole-block TOML replacement.
- Add a privacy-preserving playback activity view with targeted cancellation
  and emergency stop for the current extension-owned MCP server session.
- Add runtime-backed default-output selection among configured aliases and
  built-in system-voice selection, preserving unavailable values without
  silent fallback.
- Add opt-in playback mixing controls for the allowed/default concurrency mode
  and the bounded active-stream limit, with intelligibility and proportional
  gain-headroom guidance.

## 0.0.1 - 2026-08-08

- Add an Agent Speak extension icon and use the concise **Settings** label in
  the extension context menu while retaining the **Agent Speak** Command
  Palette category.
- Scaffold the local/UI VS Code extension.
- Register the bundled Agent Speak stdio MCP server.
- Add local profile setup, validation, voice and device inventory, provider
  directory access, and diagnostics.
- Add controlled provider discovery paths and native runtime staging checks.
- Exercise installed platform-specific VSIX packages on macOS, Windows, and
  Linux CI hosts.
- Bundle the self-contained eSpeak provider and its required legal files in the
  Linux x64 package.
