import { open } from "node:fs/promises";
import { createConnection } from "node:net";

const MAXIMUM_DESCRIPTOR_BYTES = 8 * 1024;
const MAXIMUM_RESPONSE_BYTES = 512 * 1024;
const CONTROL_TIMEOUT_MILLISECONDS = 2_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type PlaybackLifecycleState =
  | "accepted"
  | "playing"
  | "completed"
  | "interrupted"
  | "failed";

export interface PlaybackControlItem {
  readonly errorCode?: "playback_unavailable";
  readonly playbackId: string;
  readonly status: PlaybackLifecycleState;
  readonly terminal: boolean;
}

export interface PlaybackControlSnapshot {
  readonly items: readonly PlaybackControlItem[];
  readonly sessionId: string;
}

export interface PlaybackControlViewState {
  readonly available: boolean;
  readonly items: readonly PlaybackControlItem[];
  readonly message: string;
  readonly sessionId: string | null;
}

export interface PlaybackCancellation {
  readonly cancelled: boolean;
  readonly playbackId: string;
  readonly status: PlaybackLifecycleState;
  readonly terminal: boolean;
}

export class PlaybackControlError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
    public readonly retryable: boolean
  ) {
    super(message);
    this.name = "PlaybackControlError";
  }
}

interface ControlDescriptor {
  readonly host: "127.0.0.1";
  readonly port: number;
  readonly schemaVersion: 1;
  readonly sessionId: string;
  readonly token: string;
}

export async function readPlaybackSnapshot(
  descriptorPath: string
): Promise<PlaybackControlSnapshot> {
  const { descriptor, response } = await request(descriptorPath, {
    method: "snapshot"
  });
  const root = successfulResponse(response);
  const snapshot = record(root.snapshot, "control snapshot");
  const sessionId = string(snapshot.session_id, "control snapshot session ID");
  if (sessionId !== descriptor.sessionId) {
    throw invalidResponse("control session changed; refresh and retry");
  }
  if (!Array.isArray(snapshot.items) || snapshot.items.length > 2_048) {
    throw invalidResponse("control snapshot items are invalid");
  }
  return {
    sessionId,
    items: snapshot.items.map((value, index) => playbackItem(value, index))
  };
}

export async function cancelPlayback(
  descriptorPath: string,
  playbackId: string
): Promise<PlaybackCancellation> {
  if (!UUID.test(playbackId)) {
    throw new PlaybackControlError(
      "invalid_playback_id",
      "Playback ID is invalid.",
      false
    );
  }
  const { response } = await request(descriptorPath, {
    method: "cancel",
    playback_id: playbackId
  });
  const cancellation = record(
    successfulResponse(response).cancellation,
    "cancellation result"
  );
  const item = playbackItem(cancellation, 0);
  if (item.playbackId !== playbackId || typeof cancellation.cancelled !== "boolean") {
    throw invalidResponse("cancellation result is invalid");
  }
  return { ...item, cancelled: cancellation.cancelled };
}

export async function emergencyStop(
  descriptorPath: string
): Promise<number> {
  const { response } = await request(descriptorPath, {
    method: "emergency_stop"
  });
  const result = record(
    successfulResponse(response).emergency_stop,
    "emergency-stop result"
  );
  if (
    !Number.isInteger(result.interrupted_items) ||
    (result.interrupted_items as number) < 0 ||
    (result.interrupted_items as number) > 1_025
  ) {
    throw invalidResponse("emergency-stop count is invalid");
  }
  return result.interrupted_items as number;
}

async function request(
  descriptorPath: string,
  body: Record<string, unknown>
): Promise<{ descriptor: ControlDescriptor; response: unknown }> {
  const descriptor = await readDescriptor(descriptorPath);
  const response = await socketRequest(descriptor, {
    ...body,
    token: descriptor.token
  });
  return { descriptor, response };
}

async function readDescriptor(path: string): Promise<ControlDescriptor> {
  let source: string;
  try {
    const handle = await open(path, "r");
    try {
      const metadata = await handle.stat();
      if (!metadata.isFile() || metadata.size > MAXIMUM_DESCRIPTOR_BYTES) {
        throw controlUnavailable(true);
      }
      if (process.platform !== "win32" && (metadata.mode & 0o077) !== 0) {
        throw new PlaybackControlError(
          "control_unavailable",
          "Agent Speak rejected a non-private control descriptor.",
          false
        );
      }
      const buffer = Buffer.alloc(MAXIMUM_DESCRIPTOR_BYTES + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      if (bytesRead > MAXIMUM_DESCRIPTOR_BYTES) {
        throw controlUnavailable(true);
      }
      source = buffer.subarray(0, bytesRead).toString("utf8");
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (error instanceof PlaybackControlError) {
      throw error;
    }
    throw controlUnavailable(true);
  }

  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new PlaybackControlError(
      "control_unavailable",
      "Agent Speak control descriptor is invalid.",
      false
    );
  }
  const root = exactRecord(
    value,
    ["host", "port", "schema_version", "session_id", "token"],
    "control descriptor"
  );
  const host = string(root.host, "control host");
  const port = root.port;
  const schemaVersion = root.schema_version;
  const sessionId = string(root.session_id, "control session ID");
  const token = string(root.token, "control token");
  if (
    host !== "127.0.0.1" ||
    !Number.isInteger(port) ||
    (port as number) < 1 ||
    (port as number) > 65_535 ||
    schemaVersion !== 1 ||
    !UUID.test(sessionId) ||
    !/^[0-9a-f]{64}$/i.test(token)
  ) {
    throw new PlaybackControlError(
      "control_unavailable",
      "Agent Speak control descriptor is invalid.",
      false
    );
  }
  return {
    host,
    port: port as number,
    schemaVersion,
    sessionId,
    token
  };
}

function controlUnavailable(retryable: boolean): PlaybackControlError {
  return new PlaybackControlError(
    "control_unavailable",
    "Agent Speak playback controls are unavailable.",
    retryable
  );
}

function socketRequest(
  descriptor: ControlDescriptor,
  body: Record<string, unknown>
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({
      host: descriptor.host,
      port: descriptor.port
    });
    let settled = false;
    let response = Buffer.alloc(0);
    const finish = (error?: Error, value?: unknown): void => {
      if (settled) {
        return;
      }
      settled = true;
      socket.destroy();
      if (error !== undefined) {
        reject(error);
      } else {
        resolve(value);
      }
    };
    socket.setTimeout(CONTROL_TIMEOUT_MILLISECONDS);
    socket.once("timeout", () =>
      finish(
        new PlaybackControlError(
          "control_unavailable",
          "Agent Speak playback controls timed out.",
          true
        )
      )
    );
    socket.once("error", () =>
      finish(
        new PlaybackControlError(
          "control_unavailable",
          "Agent Speak playback controls are unavailable.",
          true
        )
      )
    );
    socket.once("connect", () => {
      socket.setNoDelay(true);
      socket.write(`${JSON.stringify(body)}\n`);
    });
    socket.on("data", (chunk: Buffer) => {
      response = Buffer.concat([response, chunk]);
      if (response.length > MAXIMUM_RESPONSE_BYTES) {
        finish(invalidResponse("control response is too large"));
        return;
      }
      const newline = response.indexOf(0x0a);
      if (newline < 0) {
        return;
      }
      try {
        finish(undefined, JSON.parse(response.subarray(0, newline).toString("utf8")));
      } catch {
        finish(invalidResponse("control response is not valid JSON"));
      }
    });
    socket.once("end", () => {
      if (!settled) {
        finish(invalidResponse("control response ended unexpectedly"));
      }
    });
  });
}

function successfulResponse(value: unknown): Record<string, unknown> {
  const root = record(value, "control response");
  if (root.ok === false) {
    const error = record(root.error, "control error");
    throw new PlaybackControlError(
      string(error.code, "control error code"),
      string(error.message, "control error message"),
      error.retryable === true
    );
  }
  if (root.ok !== true) {
    throw invalidResponse("control response status is invalid");
  }
  return root;
}

function playbackItem(value: unknown, index: number): PlaybackControlItem {
  const root = record(value, `playback item ${index + 1}`);
  const playbackId = string(root.playback_id, "playback ID");
  const status = string(root.status, "playback status");
  if (
    !UUID.test(playbackId) ||
    !["accepted", "playing", "completed", "interrupted", "failed"].includes(status) ||
    typeof root.terminal !== "boolean" ||
    root.terminal !== ["completed", "interrupted", "failed"].includes(status) ||
    !(
      root.error_code === undefined ||
      root.error_code === null ||
      root.error_code === "playback_unavailable"
    )
  ) {
    throw invalidResponse("playback item is invalid");
  }
  return {
    playbackId,
    status: status as PlaybackLifecycleState,
    terminal: root.terminal,
    ...(root.error_code === "playback_unavailable"
      ? { errorCode: "playback_unavailable" as const }
      : {})
  };
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalidResponse(`${label} must be an object`);
  }
  return value as Record<string, unknown>;
}

function exactRecord(
  value: unknown,
  keys: readonly string[],
  label: string
): Record<string, unknown> {
  const root = record(value, label);
  const actual = Object.keys(root).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    throw invalidResponse(`${label} has unexpected fields`);
  }
  return root;
}

function string(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw invalidResponse(`${label} must be text`);
  }
  return value;
}

function invalidResponse(message: string): PlaybackControlError {
  return new PlaybackControlError("invalid_control_response", message, false);
}
