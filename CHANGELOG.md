# Changelog

## Unreleased

- Scaffold the local/UI VS Code extension.
- Register the bundled Agent Speak stdio MCP server.
- Add local profile setup, validation, voice and device inventory, provider
  directory access, and diagnostics.
- Add controlled provider discovery paths and native runtime staging checks.
- Exercise installed platform-specific VSIX packages on macOS, Windows, and
  Linux CI hosts.
- Bundle the self-contained eSpeak provider and its required legal files in the
  Linux x64 package.
- Support Remote SSH windows while keeping the runtime, profile, providers,
  MCP child, and audio on the local VS Code desktop host.
- Add local-host diagnostics and keep profile selection on the local filesystem
  when a remote workspace is open.
