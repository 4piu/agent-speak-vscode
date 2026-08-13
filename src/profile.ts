import { createHash, randomUUID } from "node:crypto";
import {
  chmod,
  lstat,
  open,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile
} from "node:fs/promises";

import { TomlDocument, stringify } from "@decimalturn/toml-patch";

export const MAXIMUM_PROFILE_BYTES = 1024 * 1024;
export const MAXIMUM_AUDIO_CUES = 256;

export type ConcurrencyMode = "enqueue" | "interrupt" | "mix";
export type LogLevel = "error" | "warning" | "info" | "debug" | "trace";
export type OutputCategory = "audio" | "speech";
export type OutputTargetKind = "device" | "system_default";
export type AudioCueSettings =
  | {
      readonly defaultGain: number;
      readonly description: string;
      readonly id: string;
      readonly kind: "audio_file";
      readonly source: string;
    }
  | {
      readonly defaultGain: number;
      readonly description: string;
      readonly id: string;
      readonly kind: "speech";
      readonly text: string;
    };

export interface CoreProfileSettings {
  readonly audioCues: readonly AudioCueSettings[];
  readonly permissions: {
    readonly arbitraryLocalAudio: boolean;
    readonly arbitraryText: boolean;
  };
  readonly outputs: {
    readonly defaultTarget: string;
  };
  readonly playback: {
    readonly allowedConcurrency: readonly ConcurrencyMode[];
    readonly defaultConcurrency: ConcurrencyMode;
    readonly defaultGain: number;
    readonly maximumAudioSeconds: string;
    readonly maximumGain: number;
    readonly maximumMixStreams: number;
    readonly maximumQueueItems: number;
    readonly minimumGain: number;
  };
  readonly tts: {
    readonly enabled: boolean;
    readonly maximumCharacters: number;
    readonly systemVoiceId: string | null;
  };
  readonly logging: {
    readonly level: LogLevel;
  };
}

export interface ProfileDocument {
  readonly outputTargets: readonly ProfileOutputTarget[];
  readonly revision: string;
  readonly settings: CoreProfileSettings;
  readonly summary: ProfileSummary;
  readonly source: string;
}

export interface ProfileOutputTarget {
  readonly allow: readonly OutputCategory[];
  readonly description: string;
  readonly deviceId: string | null;
  readonly id: string;
  readonly kind: OutputTargetKind;
}

export interface ProfileSummary {
  readonly audioCueCount: number;
  readonly defaultTarget: string;
  readonly historyEnabled: boolean;
  readonly schemaVersion: number;
  readonly ttsProvider: string;
}

export interface SavedProfile {
  readonly changed: boolean;
  readonly document: ProfileDocument;
}

type UnknownRecord = Record<string, unknown>;
const MAXIMUM_U64 = 18_446_744_073_709_551_615n;

export function profileRevision(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function readProfileDocument(
  profilePath: string
): Promise<ProfileDocument> {
  const profileStat = await stat(profilePath);
  if (profileStat.size > MAXIMUM_PROFILE_BYTES) {
    throw new Error("config.toml is too large to edit in Settings");
  }
  const bytes = await readFile(profilePath);
  if (bytes.byteLength > MAXIMUM_PROFILE_BYTES) {
    throw new Error("config.toml is too large to edit in Settings");
  }

  const source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const root = record(new TomlDocument(source).toJsObject, "profile");
  return {
    outputTargets: outputTargetsFromParsedProfile(root),
    revision: profileRevision(bytes),
    settings: settingsFromParsedProfile(root),
    summary: summaryFromParsedProfile(root),
    source
  };
}

export function settingsFromToml(source: string): CoreProfileSettings {
  const root = record(new TomlDocument(source).toJsObject, "profile");
  return settingsFromParsedProfile(root);
}

function settingsFromParsedProfile(root: UnknownRecord): CoreProfileSettings {
  const permissions = record(root.permissions, "permissions");
  const outputs = record(root.outputs, "outputs");
  const playback = record(root.playback, "playback");
  const tts = record(root.tts, "tts");
  const providerOptions =
    tts.provider_options === undefined
      ? {}
      : record(tts.provider_options, "tts.provider_options");
  const logging = record(root.logging, "logging");

  return validateCoreProfileSettings({
    audioCues: projectAudioCues(root.audio_cues),
    permissions: {
      arbitraryLocalAudio: permissions.arbitrary_local_audio,
      arbitraryText: permissions.arbitrary_text
    },
    outputs: {
      defaultTarget: outputs.default_target
    },
    playback: {
      allowedConcurrency: playback.allowed_concurrency,
      defaultConcurrency: playback.default_concurrency,
      defaultGain: playback.default_gain,
      maximumAudioSeconds: playback.maximum_audio_seconds,
      maximumGain: playback.maximum_gain,
      maximumMixStreams: playback.maximum_mix_streams ?? 2,
      maximumQueueItems: playback.maximum_queue_items,
      minimumGain: playback.minimum_gain
    },
    tts: {
      enabled: tts.enabled,
      maximumCharacters: tts.maximum_characters,
      systemVoiceId:
        tts.provider === "system"
          ? providerOptions.voice_id === undefined
            ? ""
            : providerOptions.voice_id
          : null
    },
    logging: {
      level: logging.level
    }
  });
}

function summaryFromParsedProfile(root: UnknownRecord): ProfileSummary {
  const outputs = record(root.outputs, "outputs");
  const tts = record(root.tts, "tts");
  const logging = record(root.logging, "logging");
  const audioCues = root.audio_cues ?? [];
  if (!Array.isArray(audioCues)) {
    throw new Error("audio_cues must be a list");
  }
  return {
    audioCueCount: audioCues.length,
    defaultTarget: stringValue(outputs.default_target, "outputs.default_target"),
    historyEnabled: booleanValue(
      logging.history_enabled,
      "logging.history_enabled"
    ),
    schemaVersion: integer(
      root.schema_version,
      "schema_version",
      0,
      Number.MAX_SAFE_INTEGER
    ),
    ttsProvider: stringValue(tts.provider, "tts.provider")
  };
}

export function validateCoreProfileSettings(
  value: unknown
): CoreProfileSettings {
  const root = exactRecord(
    value,
    ["audioCues", "permissions", "outputs", "playback", "tts", "logging"],
    "settings"
  );
  const permissions = exactRecord(
    root.permissions,
    ["arbitraryLocalAudio", "arbitraryText"],
    "settings.permissions"
  );
  const outputs = exactRecord(
    root.outputs,
    ["defaultTarget"],
    "settings.outputs"
  );
  const playback = exactRecord(
    root.playback,
    [
      "allowedConcurrency",
      "defaultConcurrency",
      "defaultGain",
      "maximumAudioSeconds",
      "maximumGain",
      "maximumMixStreams",
      "maximumQueueItems",
      "minimumGain"
    ],
    "settings.playback"
  );
  const tts = exactRecord(
    root.tts,
    ["enabled", "maximumCharacters", "systemVoiceId"],
    "settings.tts"
  );
  const logging = exactRecord(root.logging, ["level"], "settings.logging");

  const minimumGain = gain(playback.minimumGain, "Minimum gain");
  const maximumGain = gain(playback.maximumGain, "Maximum gain");
  const defaultGain = gain(playback.defaultGain, "Default gain");
  if (minimumGain > maximumGain) {
    throw new Error("Minimum gain must not exceed maximum gain.");
  }
  if (defaultGain < minimumGain || defaultGain > maximumGain) {
    throw new Error("Default gain must be between minimum and maximum gain.");
  }

  const allowedConcurrency = concurrencyList(playback.allowedConcurrency);
  const defaultConcurrency = concurrency(
    playback.defaultConcurrency,
    "Default concurrency"
  );
  if (!allowedConcurrency.includes(defaultConcurrency)) {
    throw new Error("Default concurrency must also be allowed.");
  }
  const ttsEnabled = booleanValue(tts.enabled, "TTS enabled");
  const systemVoiceId = nullableString(tts.systemVoiceId, "System voice ID");
  const maximumCharacters = integer(
    tts.maximumCharacters,
    "Maximum characters",
    1,
    10_000
  );
  const audioCues = validateAudioCues(root.audioCues, {
    maximumCharacters,
    maximumGain,
    minimumGain,
    ttsEnabled
  });

  return {
    audioCues,
    permissions: {
      arbitraryLocalAudio: booleanValue(
        permissions.arbitraryLocalAudio,
        "Allow arbitrary local audio"
      ),
      arbitraryText: booleanValue(
        permissions.arbitraryText,
        "Allow arbitrary text"
      )
    },
    outputs: {
      defaultTarget: entryId(outputs.defaultTarget, "Default output target")
    },
    playback: {
      allowedConcurrency,
      defaultConcurrency,
      defaultGain,
      maximumAudioSeconds: unsignedIntegerString(
        playback.maximumAudioSeconds,
        "Maximum audio seconds"
      ),
      maximumGain,
      maximumMixStreams: integer(
        playback.maximumMixStreams,
        "Maximum mixed streams",
        1,
        32
      ),
      maximumQueueItems: integer(
        playback.maximumQueueItems,
        "Maximum queue items",
        1,
        1_024
      ),
      minimumGain
    },
    tts: {
      enabled: ttsEnabled,
      maximumCharacters,
      systemVoiceId
    },
    logging: {
      level: logLevel(logging.level)
    }
  };
}

export function patchProfileSource(
  source: string,
  value: unknown
): string {
  const settings = validateCoreProfileSettings(value);
  const document = new TomlDocument(source);
  const root = record(document.toJsObject, "profile");
  const audioCuesChanged = !sameAudioCues(
    projectAudioCues(root.audio_cues),
    settings.audioCues
  );
  const permissions = record(root.permissions, "permissions");
  const outputs = record(root.outputs, "outputs");
  const playback = record(root.playback, "playback");
  const hasMaximumMixStreams = Object.prototype.hasOwnProperty.call(
    playback,
    "maximum_mix_streams"
  );
  const tts = record(root.tts, "tts");
  const providerOptions =
    tts.provider_options === undefined
      ? {}
      : record(tts.provider_options, "tts.provider_options");
  const logging = record(root.logging, "logging");
  const configuredOutputs = outputTargetsFromParsedProfile(root);
  if (!configuredOutputs.some((target) => target.id === settings.outputs.defaultTarget)) {
    throw new Error("Default output target must identify a configured output.");
  }
  const systemProvider = tts.provider === "system";
  if (systemProvider !== (settings.tts.systemVoiceId !== null)) {
    throw new Error(
      systemProvider
        ? "System TTS requires a system voice selection."
        : "Provider TTS voice settings remain in provider_options."
    );
  }

  permissions.arbitrary_text = settings.permissions.arbitraryText;
  permissions.arbitrary_local_audio =
    settings.permissions.arbitraryLocalAudio;
  outputs.default_target = settings.outputs.defaultTarget;
  playback.minimum_gain = settings.playback.minimumGain;
  playback.maximum_gain = settings.playback.maximumGain;
  playback.default_gain = settings.playback.defaultGain;
  playback.default_concurrency = settings.playback.defaultConcurrency;
  playback.allowed_concurrency = [...settings.playback.allowedConcurrency];
  playback.maximum_queue_items = settings.playback.maximumQueueItems;
  if (hasMaximumMixStreams) {
    playback.maximum_mix_streams = settings.playback.maximumMixStreams;
  }
  const maximumAudioSeconds = BigInt(settings.playback.maximumAudioSeconds);
  playback.maximum_audio_seconds =
    maximumAudioSeconds <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(maximumAudioSeconds)
      : maximumAudioSeconds;
  tts.enabled = settings.tts.enabled;
  tts.maximum_characters = settings.tts.maximumCharacters;
  if (settings.tts.systemVoiceId !== null) {
    providerOptions.voice_id = settings.tts.systemVoiceId;
    tts.provider_options = providerOptions;
  }
  logging.level = settings.logging.level;
  if (audioCuesChanged) {
    delete root.audio_cues;
  }

  document.patch(root);
  let patched = document.toTomlString;
  if (!hasMaximumMixStreams && settings.playback.maximumMixStreams !== 2) {
    patched = insertMaximumMixStreams(
      patched,
      settings.playback.maximumMixStreams
    );
  }
  return audioCuesChanged && settings.audioCues.length > 0
    ? appendAudioCueBlock(patched, settings.audioCues)
    : patched;
}

function insertMaximumMixStreams(source: string, value: number): string {
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(newline);
  const playbackHeader = lines.findIndex((line) =>
    /^\s*\[\s*playback\s*\]\s*(?:#.*)?$/.test(line)
  );
  const setting =
    playbackHeader >= 0
      ? `maximum_mix_streams = ${value}`
      : `playback.maximum_mix_streams = ${value}`;

  if (playbackHeader >= 0) {
    lines.splice(playbackHeader + 1, 0, setting);
  } else {
    const firstTable = lines.findIndex((line) => /^\s*\[/.test(line));
    lines.splice(firstTable >= 0 ? firstTable : lines.length, 0, setting);
  }
  return lines.join(newline);
}

function sameAudioCues(
  projected: readonly UnknownRecord[],
  settings: readonly AudioCueSettings[]
): boolean {
  if (projected.length !== settings.length) {
    return false;
  }
  return projected.every((cue, index) => {
    const setting = settings[index];
    return (
      cue.defaultGain === setting.defaultGain &&
      cue.description === setting.description &&
      cue.id === setting.id &&
      cue.kind === setting.kind &&
      (setting.kind === "speech"
        ? cue.text === setting.text
        : cue.source === setting.source)
    );
  });
}

function appendAudioCueBlock(
  source: string,
  settings: readonly AudioCueSettings[]
): string {
  const newLine = source.includes("\r\n") ? "\r\n" : "\n";
  const serialized = stringify(
    {
      audio_cues: settings.map((cue) =>
        cue.kind === "speech"
          ? {
              id: cue.id,
              kind: cue.kind,
              text: cue.text,
              description: cue.description,
              default_gain: cue.defaultGain
            }
          : {
              id: cue.id,
              kind: cue.kind,
              source: cue.source,
              description: cue.description,
              default_gain: cue.defaultGain
            }
      )
    },
    {
      newLine,
      trailingNewline: source.endsWith(newLine) ? 1 : 0
    }
  );
  const separator =
    source.length === 0 || source.endsWith(newLine + newLine)
      ? ""
      : source.endsWith(newLine)
        ? newLine
        : newLine + newLine;
  return source + separator + serialized;
}

function projectAudioCues(value: unknown): UnknownRecord[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error("audio_cues must be a list");
  }
  return value.map((candidate, index) => {
    const cue = record(candidate, `audio_cues[${index}]`);
    const shared = {
      defaultGain: cue.default_gain,
      description: cue.description,
      id: cue.id,
      kind: cue.kind
    };
    if (cue.kind === "speech") {
      return { ...shared, text: cue.text };
    }
    if (cue.kind === "audio_file") {
      return { ...shared, source: cue.source };
    }
    return shared;
  });
}

function outputTargetsFromParsedProfile(
  root: UnknownRecord
): ProfileOutputTarget[] {
  const outputs = record(root.outputs, "outputs");
  if (!Array.isArray(outputs.targets)) {
    throw new Error("outputs.targets must be a list");
  }
  return outputs.targets.map((value, index) => {
    const target = record(value, `outputs.targets[${index}]`);
    const kind = target.kind;
    if (kind !== "device" && kind !== "system_default") {
      throw new Error(`outputs.targets[${index}].kind is invalid`);
    }
    if (!Array.isArray(target.allow)) {
      throw new Error(`outputs.targets[${index}].allow must be a list`);
    }
    const allow = target.allow.map((value) => outputCategory(value));
    return {
      allow,
      description: stringValue(
        target.description,
        `outputs.targets[${index}].description`
      ),
      deviceId:
        kind === "device"
          ? stringValue(target.device_id, `outputs.targets[${index}].device_id`)
          : null,
      id: entryId(target.id, `outputs.targets[${index}].id`),
      kind
    };
  });
}

function validateAudioCues(
  value: unknown,
  policy: {
    readonly maximumCharacters: number;
    readonly maximumGain: number;
    readonly minimumGain: number;
    readonly ttsEnabled: boolean;
  }
): AudioCueSettings[] {
  if (!Array.isArray(value)) {
    throw new Error("Audio cues must be a list.");
  }
  if (value.length > MAXIMUM_AUDIO_CUES) {
    throw new Error(`Audio cues must contain no more than ${MAXIMUM_AUDIO_CUES} entries.`);
  }

  const identifiers = new Set<string>();
  return value.map((candidate, index) => {
    const loose = record(candidate, `Audio cue ${index + 1}`);
    const kind = loose.kind;
    const cue = exactRecord(
      loose,
      kind === "speech"
        ? ["defaultGain", "description", "id", "kind", "text"]
        : kind === "audio_file"
          ? ["defaultGain", "description", "id", "kind", "source"]
          : ["defaultGain", "description", "id", "kind"],
      `Audio cue ${index + 1}`
    );
    if (kind !== "speech" && kind !== "audio_file") {
      throw new Error(`Audio cue ${index + 1} has an invalid kind.`);
    }
    const id = stringValue(cue.id, `Audio cue ${index + 1} ID`);
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(id)) {
      throw new Error(
        `Audio cue ${index + 1} ID must match [a-zA-Z0-9][a-zA-Z0-9._-]{0,63}.`
      );
    }
    if (identifiers.has(id)) {
      throw new Error(`Audio cue ID “${id}” must be unique.`);
    }
    identifiers.add(id);

    const description = stringValue(
      cue.description,
      `Audio cue “${id}” description`
    );
    if ([...description].length > 1_000) {
      throw new Error(
        `Audio cue “${id}” description must contain no more than 1000 characters.`
      );
    }
    const defaultGain = gain(cue.defaultGain, `Audio cue “${id}” gain`);
    if (
      defaultGain < policy.minimumGain ||
      defaultGain > policy.maximumGain
    ) {
      throw new Error(
        `Audio cue “${id}” gain must be within the configured playback range.`
      );
    }

    if (kind === "speech") {
      const text = stringValue(cue.text, `Audio cue “${id}” speech text`);
      if (text.trim().length === 0) {
        throw new Error(`Audio cue “${id}” speech text must not be empty.`);
      }
      if ([...text].length > policy.maximumCharacters) {
        throw new Error(
          `Audio cue “${id}” exceeds the configured speech character limit.`
        );
      }
      if (!policy.ttsEnabled) {
        throw new Error(`Audio cue “${id}” requires text-to-speech to be enabled.`);
      }
      return { defaultGain, description, id, kind, text };
    }

    const source = stringValue(cue.source, `Audio cue “${id}” source`);
    if (source.length === 0) {
      throw new Error(`Audio cue “${id}” source must not be empty.`);
    }
    return { defaultGain, description, id, kind, source };
  });
}

export async function savePatchedProfile(options: {
  readonly expectedRevision: string;
  readonly profilePath: string;
  readonly settings: unknown;
  readonly validate: (temporaryPath: string) => Promise<void>;
}): Promise<SavedProfile> {
  const profileStat = await lstat(options.profilePath);
  if (
    !profileStat.isFile() ||
    profileStat.isSymbolicLink() ||
    profileStat.nlink !== 1
  ) {
    throw new Error(
      "Settings can only edit the extension-managed regular config.toml"
    );
  }
  const resolvedProfile = await realpath(options.profilePath);
  const lockPath = `${resolvedProfile}.agent-speak-settings.lock`;
  const lock = await acquireProfileLock(lockPath);
  try {
    const beforePatch = await readFile(options.profilePath);
    if (profileRevision(beforePatch) !== options.expectedRevision) {
      throw new Error(
        "config.toml changed on disk; reload Settings before applying"
      );
    }
    const source = new TextDecoder("utf-8", { fatal: true }).decode(beforePatch);
    const candidate = patchProfileSource(source, options.settings);
    if (candidate === source) {
      return {
        changed: false,
        document: await readProfileDocument(options.profilePath)
      };
    }
    if (Buffer.byteLength(candidate, "utf8") > MAXIMUM_PROFILE_BYTES) {
      throw new Error("config.toml is too large to save");
    }

    const temporaryPath = `${resolvedProfile}.agent-speak-${randomUUID()}.tmp`;
    try {
      await writeFile(temporaryPath, candidate, {
        encoding: "utf8",
        flag: "wx",
        mode: 0o600
      });
      if (process.platform !== "win32") {
        await chmod(temporaryPath, 0o600);
      }
      await options.validate(temporaryPath);

      const beforeReplace = await readFile(options.profilePath);
      if (profileRevision(beforeReplace) !== options.expectedRevision) {
        throw new Error(
          "config.toml changed during validation; reload Settings before applying"
        );
      }
      await rename(temporaryPath, resolvedProfile);
    } finally {
      await rm(temporaryPath, { force: true });
    }

    return {
      changed: true,
      document: await readProfileDocument(options.profilePath)
    };
  } finally {
    try {
      await lock.close();
    } finally {
      await rm(lockPath, { force: true });
    }
  }
}

async function acquireProfileLock(lockPath: string, retry = true) {
  try {
    const lock = await open(lockPath, "wx", 0o600);
    try {
      await lock.writeFile(`${process.pid}\n${Date.now()}\n`, "utf8");
    } catch (error) {
      await lock.close();
      await rm(lockPath, { force: true });
      throw error;
    }
    return lock;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      if (retry && (await profileLockIsStale(lockPath))) {
        await rm(lockPath, { force: true });
        return acquireProfileLock(lockPath, false);
      }
      throw new Error(
        "Another VS Code window is applying Agent Speak settings; try again shortly."
      );
    }
    throw error;
  }
}

async function profileLockIsStale(lockPath: string): Promise<boolean> {
  try {
    const [ownerSource, lockStat] = await Promise.all([
      readFile(lockPath, "utf8"),
      lstat(lockPath)
    ]);
    const [pidSource, createdSource] = ownerSource.trim().split(/\s+/);
    const pid = Number(pidSource);
    const createdAt = Number(createdSource);
    const ageMilliseconds =
      Date.now() - (Number.isFinite(createdAt) ? createdAt : lockStat.mtimeMs);
    if (ageMilliseconds > 5 * 60_000) {
      return true;
    }
    if (!Number.isSafeInteger(pid) || pid <= 0) {
      return false;
    }
    try {
      process.kill(pid, 0);
      return false;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ESRCH";
    }
  } catch {
    // The owner may still be creating the lock. Treat uncertainty as active.
    return false;
  }
}

function exactRecord(
  value: unknown,
  allowedKeys: readonly string[],
  name: string
): UnknownRecord {
  const result = record(value, name);
  const allowed = new Set(allowedKeys);
  const unexpected = Object.keys(result).find((key) => !allowed.has(key));
  if (unexpected !== undefined) {
    throw new Error(`${name} contains an unexpected field: ${unexpected}`);
  }
  return result;
}

function record(value: unknown, name: string): UnknownRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${name} must be a table`);
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error(`${name} must be a plain table`);
  }
  return value as UnknownRecord;
}

function stringValue(value: unknown, name: string): string {
  if (typeof value !== "string") {
    throw new Error(`${name} must be text`);
  }
  return value;
}

function nullableString(value: unknown, name: string): string | null {
  return value === null ? null : stringValue(value, name);
}

function entryId(value: unknown, name: string): string {
  const parsed = stringValue(value, name);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(parsed)) {
    throw new Error(`${name} must match [a-zA-Z0-9][a-zA-Z0-9._-]{0,63}`);
  }
  return parsed;
}

function outputCategory(value: unknown): OutputCategory {
  if (value !== "audio" && value !== "speech") {
    throw new Error("Output allow entries must be audio or speech");
  }
  return value;
}

function booleanValue(value: unknown, name: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(`${name} must be true or false`);
  }
  return value;
}

function gain(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${name} must be a finite number`);
  }
  if (value < 0 || value > 1) {
    throw new Error(`${name} must be between 0 and 1`);
  }
  return value;
}

function integer(
  value: unknown,
  name: string,
  minimum: number,
  maximum: number
): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new Error(
      `${name} must be an integer between ${minimum} and ${maximum}`
    );
  }
  return value;
}

function unsignedIntegerString(value: unknown, name: string): string {
  let parsed: bigint;
  if (typeof value === "bigint") {
    parsed = value;
  } else if (typeof value === "number" && Number.isSafeInteger(value)) {
    parsed = BigInt(value);
  } else if (typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value)) {
    parsed = BigInt(value);
  } else {
    throw new Error(`${name} must be a non-negative integer`);
  }
  if (parsed < 0 || parsed > MAXIMUM_U64) {
    throw new Error(`${name} exceeds Agent Speak's supported range`);
  }
  return parsed.toString();
}

function concurrency(value: unknown, name: string): ConcurrencyMode {
  if (value !== "enqueue" && value !== "interrupt" && value !== "mix") {
    throw new Error(`${name} must be enqueue, interrupt, or mix`);
  }
  return value;
}

function concurrencyList(value: unknown): ConcurrencyMode[] {
  if (!Array.isArray(value)) {
    throw new Error("Allowed concurrency must be a list");
  }
  const modes = value.map((entry) => concurrency(entry, "Allowed concurrency"));
  if (modes.length === 0 || new Set(modes).size !== modes.length) {
    throw new Error("Allowed concurrency must contain unique modes");
  }
  return modes;
}

function logLevel(value: unknown): LogLevel {
  if (
    value !== "error" &&
    value !== "warning" &&
    value !== "info" &&
    value !== "debug" &&
    value !== "trace"
  ) {
    throw new Error("Logging level is invalid");
  }
  return value;
}
