import type { OutputCategory, ProfileOutputTarget } from "./profile";

const MAXIMUM_INVENTORY_ITEMS = 2_048;
const MAXIMUM_INVENTORY_TEXT_CHARACTERS = 8_192;

export interface AudioDeviceInventoryItem {
  readonly deviceId: string;
  readonly displayName: string;
  readonly isDefault: boolean;
}

export interface SystemVoiceInventoryItem {
  readonly description: string;
  readonly displayName: string;
  readonly gender: string;
  readonly id: string;
  readonly isDefault: boolean;
  readonly language: string;
}

export type RuntimeAvailability = "available" | "unavailable" | "unknown";

export interface ConfiguredOutputView {
  readonly allow: readonly OutputCategory[];
  readonly availability: RuntimeAvailability;
  readonly description: string;
  readonly displayName: string | null;
  readonly id: string;
  readonly kind: "device" | "system_default";
}

export interface RuntimeInventoryViewState {
  readonly outputMessage: string;
  readonly outputTargets: readonly ConfiguredOutputView[];
  readonly voiceMessage: string;
  readonly voiceSelectable: boolean;
  readonly voices: readonly SystemVoiceInventoryItem[];
}

export function parseAudioDeviceInventory(
  source: string
): AudioDeviceInventoryItem[] {
  const root = exactRecord(
    parseJson(source, "audio-device inventory"),
    ["devices", "schema_version"],
    "audio-device inventory"
  );
  if (root.schema_version !== 1 || !Array.isArray(root.devices)) {
    throw new Error("Agent Speak audio-device inventory is incompatible.");
  }
  const devices = boundedList(root.devices, "audio devices").map(
    (value, index) => {
      const device = exactRecord(
        value,
        ["device_id", "display_name", "is_default"],
        `audio device ${index + 1}`
      );
      return {
        deviceId: boundedText(device.device_id, "Audio device ID", false),
        displayName: boundedText(device.display_name, "Audio device name", true),
        isDefault: boolean(device.is_default, "Audio device default status")
      };
    }
  );
  requireUnique(devices.map((device) => device.deviceId), "audio device IDs");
  requireSingleDefault(devices, "audio-device inventory");
  return devices;
}

export function parseSystemVoiceInventory(
  source: string
): SystemVoiceInventoryItem[] {
  const root = exactRecord(
    parseJson(source, "system-voice inventory"),
    ["schema_version", "voices"],
    "system-voice inventory"
  );
  if (root.schema_version !== 1 || !Array.isArray(root.voices)) {
    throw new Error("Agent Speak system-voice inventory is incompatible.");
  }
  const voices = boundedList(root.voices, "system voices").map(
    (value, index) => {
      const voice = exactRecord(
        value,
        [
          "description",
          "display_name",
          "gender",
          "id",
          "is_default",
          "language"
        ],
        `system voice ${index + 1}`
      );
      return {
        description: boundedText(
          voice.description,
          "System voice description",
          true
        ),
        displayName: boundedText(
          voice.display_name,
          "System voice name",
          true
        ),
        gender: boundedText(voice.gender, "System voice gender", true),
        id: boundedText(voice.id, "System voice ID", false),
        isDefault: boolean(voice.is_default, "System voice default status"),
        language: boundedText(voice.language, "System voice language", true)
      };
    }
  );
  requireUnique(voices.map((voice) => voice.id), "system voice IDs");
  requireSingleDefault(voices, "system-voice inventory");
  return voices;
}

export function configuredOutputViews(
  targets: readonly ProfileOutputTarget[],
  devices: readonly AudioDeviceInventoryItem[] | null
): ConfiguredOutputView[] {
  const defaultDevice = devices?.find((device) => device.isDefault);
  return targets.map((target) => {
    const device =
      target.kind === "device" && target.deviceId !== null
        ? devices?.find((candidate) => candidate.deviceId === target.deviceId)
        : defaultDevice;
    return {
      allow: [...target.allow],
      availability:
        devices === null
          ? "unknown"
          : device === undefined
            ? "unavailable"
            : "available",
      description: target.description,
      displayName: device?.displayName ?? null,
      id: target.id,
      kind: target.kind
    };
  });
}

function parseJson(source: string, name: string): unknown {
  try {
    return JSON.parse(source);
  } catch {
    throw new Error(`Agent Speak ${name} is not valid JSON.`);
  }
}

function boundedList(value: unknown[], name: string): unknown[] {
  if (value.length > MAXIMUM_INVENTORY_ITEMS) {
    throw new Error(`Agent Speak returned too many ${name}.`);
  }
  return value;
}

function boundedText(value: unknown, name: string, allowEmpty: boolean): string {
  if (
    typeof value !== "string" ||
    (!allowEmpty && value.length === 0) ||
    Array.from(value).length > MAXIMUM_INVENTORY_TEXT_CHARACTERS
  ) {
    throw new Error(`${name} is invalid.`);
  }
  return value;
}

function boolean(value: unknown, name: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(`${name} is invalid.`);
  }
  return value;
}

function exactRecord(
  value: unknown,
  keys: readonly string[],
  name: string
): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${name} must be an object.`);
  }
  const record = value as Record<string, unknown>;
  const actual = Object.keys(record).sort();
  const expected = [...keys].sort();
  if (
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  ) {
    throw new Error(`${name} has unexpected fields.`);
  }
  return record;
}

function requireUnique(values: readonly string[], name: string): void {
  if (new Set(values).size !== values.length) {
    throw new Error(`Agent Speak returned duplicate ${name}.`);
  }
}

function requireSingleDefault(
  values: readonly { readonly isDefault: boolean }[],
  name: string
): void {
  if (values.filter((value) => value.isDefault).length > 1) {
    throw new Error(`Agent Speak ${name} has multiple defaults.`);
  }
}
