# Settings UI design investigation

Status: stable-core, audio-cue, runtime inventory selectors, and local
playback-control views implemented; output-target management, provider,
history, and preview controls remain deferred

Opened: 2026-08-08

## Goal

Let a person configure Agent Speak safely without needing to understand the
complete TOML schema. Direct TOML editing remains an advanced and recovery
route, not the primary settings experience.

## Decisions already made

- The extension automatically creates and exclusively uses its isolated
  `config.toml` under local VS Code global storage.
- That managed TOML profile is the authoritative configuration passed to every
  configuration-aware Agent Speak process.
- The extension does not import a host Agent Speak profile.
- The settings experience and all profile paths remain on the desktop UI host
  in Remote SSH windows.
- **Open config.toml** opens the authoritative file in VS Code's normal text
  editor. The extension validates the profile whenever that document is saved.
- A plain textarea embedded in a webview is not an acceptable settings UI.
- The extension owns the UI projection, revision check, and formatting-
  preserving TOML patch. The bundled Agent Speak executable remains the
  authority for complete profile validation and runtime discovery.
- Form changes use an explicit **Apply** boundary. The extension validates a
  private sibling candidate before atomically replacing the active profile.
- `profile_name` is descriptive capability metadata only. The extension has a
  single managed profile, so the prototype leaves this field in the advanced
  TOML route instead of presenting a misleading selector-like control.

## Configuration inventory

| Area | Likely controls | Dynamic or compound behavior |
| --- | --- | --- |
| General | Read-only profile facts | `schema_version` and descriptive `profile_name` remain in TOML. |
| Permissions | Checkboxes with explicit risk descriptions | Tool availability changes after apply. |
| Playback | Numeric controls and concurrency choices | Gain values and allowed/default concurrency have cross-field constraints. |
| Outputs | Default-output checklist (which outputs carry the `default` tag) | Device inventory is runtime-discovered; outputs are structured records with names and tags (profile schema 2). |
| Speech | Enable switch, provider and voice selectors, character limit | Voices and installed provider executables are runtime-discovered. |
| Logging | Level selector, history switches, path picker | History path is conditional and must resolve on the local host. |
| Audio cues | Add/edit/remove cards for speech and audio-file cues | Fields depend on cue kind; audio files need a local file picker. |
| Providers | Schema-driven controls, catalogs, and management actions | Provider schemas, resources, licenses, imports, and secrets vary by provider. |

## VS Code native Settings UI

`contributes.configuration` can render booleans, strings, numbers, fixed enums,
primitive arrays, and simple flat objects. It does not directly provide:

- sliders;
- file or folder pickers;
- runtime-populated dropdowns for voices, devices, providers, or catalogs;
- a friendly editor for nested arrays of records such as output targets or
  audio cues;
- cross-field validation; or
- a way to bind controls directly to values stored in `config.toml`.

Native extension settings are persisted in VS Code's `settings.json`. Mirroring
profile fields there would create two authorities and ambiguous behavior when
the TOML backup is edited. For that reason, native settings should be reserved
for future extension behavior that is genuinely separate from the Agent Speak
profile. They should not be the primary profile editor.

## Candidate implementations

### 1. Schema-driven custom settings view — selected direction

Keep the managed TOML profile authoritative. Render normal form controls in a
VS Code webview, populated from a narrow typed projection of the profile.
Submit structured patches, validate them through Agent Speak, and atomically
update the profile only on success.

The form should use VS Code theme variables, keyboard navigation, visible
labels, descriptions, validation summaries, and standard undo expectations.
Dynamic selectors come from Agent Speak's versioned JSON voice and device
inspection commands rather than duplicated extension constants. The first
runtime-backed slice edits the built-in system voice and selects a default
among existing output aliases. Provider voices and adding/removing output
targets remain outside the stable-core projection.

The implemented editor parses the complete source with the pinned
`@decimalturn/toml-patch` library, exposes only an allowlisted projection to the
webview, mutates only form-owned fields, and preserves unknown/provider tables
and surrounding formatting. A SHA-256 revision and cross-process lock prevent
lost updates. A candidate beside `config.toml` is validated by the bundled
Agent Speak executable before atomic replacement. Provider values are never
sent to the webview. Audio-cue fields are now form-owned and are sent only to
the nonce-protected settings webview; they are not written to extension logs.

### 2. Optional custom text editor

Consider a `CustomTextEditorProvider` for the managed profile. This would tie a
form to a real VS Code text document and provide familiar save, dirty-state,
undo, and external-change behavior, while **Reopen Editor With... Text Editor**
remains the advanced route. It still needs a safe typed parse/patch mechanism
and a strategy for provider-defined fields.

### 3. `contributes.configuration` plus generated TOML

This is attractive visually but makes `settings.json` the real authority and
turns `config.toml` into generated output. Supporting direct TOML edits then
requires two-way synchronization and conflict resolution. Do not choose this
without deliberately dropping TOML editing as a supported configuration path.

### 4. Extension-side TOML parsing and full serialization — rejected

This duplicates Agent Speak's schema, risks discarding comments or future
provider fields, and can drift from the pinned runtime. The selected approach
is deliberately narrower: it patches an allowlist in the complete original
document and never performs full serialization from the form model.

## Questions to resolve

1. How should credentials be entered, revealed, and stored while providers
   currently consume plaintext `provider_options`?
2. **Resolved for current selectors:** missing voices and disconnected output
   devices remain visible as unavailable; the extension never substitutes a
   different configured value.
3. Which provider management actions belong in Settings, and which should stay
   explicit commands because they download assets, require licenses, or delete
   data?
4. Should voice/audio previews be offered, and what confirmation and gain
   policy applies to those audible side effects?
5. Should history use a managed default path, a desktop-host file picker, or
   both, and how should its spoken-text privacy warning be presented?

## Delivery slices

1. **Complete:** read-only overview of schema/provider/output/cue/history state.
2. **Complete:** editable stable core scalars: permissions, playback limits,
   TTS enabled/character limit, and logging level. This includes opt-in `mix`,
   its default/allowlist state, and the bounded active-stream limit with
   intelligibility/headroom guidance.
3. **Complete:** structured audio-cue management with local file selection;
   applying a cue edit may rewrite the complete `audio_cues` block.
4. **Complete for existing aliases and system TTS:** runtime-backed system
   voice selection and default-output selection. Raw output device IDs stay in
   the extension host and are not posted to the webview. Adding/removing output
   targets and provider-specific voice catalogs remain deferred.
5. **Deferred:** user-confirmed audible preview. Preview must be an explicit
   action, visibly report that it is audible, use a bounded gain policy, and
   support cancellation before it can ship.
6. **Deferred:** provider-schema controls and catalog/resource management.
7. **Complete except mute:** show sanitized status for the current
   extension-owned server session and provide targeted cancellation plus
   emergency stop through Agent Speak's opt-in authenticated loopback channel.
   The descriptor and bearer token remain in the local extension host and are
   never posted to the webview. Global mute remains deferred because it needs
   persistent rejection semantics for future playback, not just queue clearing.

Each slice must continue to offer **Open config.toml** and must fail without
replacing the active profile when complete validation does not pass.

## Acceptance criteria

- A typical user can configure native system speech without editing TOML.
- The interface explains security-sensitive permissions before enabling them.
- Dynamic choices reflect the local desktop host in local and Remote SSH
  windows.
- Invalid edits identify their fields and never replace the last valid profile.
- Applying a valid edit refreshes the MCP definition predictably.
- Unknown and provider-defined profile data is not silently discarded.
- Keyboard-only navigation, screen-reader labels, and VS Code light, dark, and
  high-contrast themes are supported.
- The TOML editor remains a reliable advanced and recovery route.
