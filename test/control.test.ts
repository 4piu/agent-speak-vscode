import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, describe, it } from "node:test";

import {
  PlaybackControlError,
  cancelPlayback,
  emergencyStop,
  readPlaybackSnapshot
} from "../src/control";

const directories: string[] = [];
const token = "a".repeat(64);
const sessionId = "550e8400-e29b-41d4-a716-446655440000";

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true }))
  );
});

async function fixture(
  respond: (request: Record<string, unknown>) => unknown
): Promise<{ descriptorPath: string; close: () => Promise<void> }> {
  const server = createServer((socket) => {
    let source = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => {
      source += chunk;
      const newline = source.indexOf("\n");
      if (newline < 0) {
        return;
      }
      const request = JSON.parse(source.slice(0, newline)) as Record<string, unknown>;
      socket.end(`${JSON.stringify(respond(request))}\n`);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert(address !== null && typeof address === "object");
  const directory = await mkdtemp(path.join(tmpdir(), "agent-speak-control-"));
  directories.push(directory);
  const descriptorPath = path.join(directory, "control.json");
  await writeFile(
    descriptorPath,
    JSON.stringify({
      schema_version: 1,
      session_id: sessionId,
      host: "127.0.0.1",
      port: address.port,
      token
    }),
    { mode: 0o600 }
  );
  if (process.platform !== "win32") {
    await chmod(descriptorPath, 0o600);
  }
  return {
    descriptorPath,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  };
}

describe("playback control client", () => {
  it("reads sanitized snapshots without exposing the token", async () => {
    const playbackId = "123e4567-e89b-42d3-a456-426614174000";
    const control = await fixture((request) => {
      assert.equal(request.token, token);
      assert.equal(request.method, "snapshot");
      return {
        ok: true,
        snapshot: {
          session_id: sessionId,
          items: [
            {
              playback_id: playbackId,
              status: "playing",
              terminal: false,
              error_code: null
            }
          ]
        }
      };
    });
    try {
      assert.deepEqual(await readPlaybackSnapshot(control.descriptorPath), {
        sessionId,
        items: [{ playbackId, status: "playing", terminal: false }]
      });
    } finally {
      await control.close();
    }
  });

  it("routes targeted cancellation and emergency stop", async () => {
    const playbackId = "123e4567-e89b-42d3-a456-426614174000";
    const control = await fixture((request) => {
      if (request.method === "cancel") {
        assert.equal(request.playback_id, playbackId);
        return {
          ok: true,
          cancellation: {
            playback_id: playbackId,
            status: "interrupted",
            terminal: true,
            cancelled: true
          }
        };
      }
      return {
        ok: true,
        emergency_stop: { interrupted_items: 3 }
      };
    });
    try {
      assert.deepEqual(await cancelPlayback(control.descriptorPath, playbackId), {
        playbackId,
        status: "interrupted",
        terminal: true,
        cancelled: true
      });
      assert.equal(await emergencyStop(control.descriptorPath), 3);
    } finally {
      await control.close();
    }
  });

  it("rejects non-loopback descriptors and sanitizes connection errors", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "agent-speak-control-"));
    directories.push(directory);
    const descriptorPath = path.join(directory, "control.json");
    await writeFile(
      descriptorPath,
      JSON.stringify({
        schema_version: 1,
        session_id: sessionId,
        host: "192.0.2.1",
        port: 80,
        token
      }),
      { mode: 0o600 }
    );
    await assert.rejects(
      readPlaybackSnapshot(descriptorPath),
      (error: unknown) =>
        error instanceof PlaybackControlError &&
        error.code === "control_unavailable"
    );
  });

  it("does not expose malformed descriptor contents in errors", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "agent-speak-control-"));
    directories.push(directory);
    const descriptorPath = path.join(directory, "control.json");
    const secret = "should-not-escape-descriptor";
    await writeFile(descriptorPath, `{\"token\":\"${secret}`, { mode: 0o600 });
    await assert.rejects(
      readPlaybackSnapshot(descriptorPath),
      (error: unknown) =>
        error instanceof PlaybackControlError &&
        error.code === "control_unavailable" &&
        !error.message.includes(secret) &&
        !error.message.includes(descriptorPath)
    );
  });

  it("surfaces only structured server errors", async () => {
    const control = await fixture(() => ({
      ok: false,
      error: {
        code: "playback_unavailable",
        message: "playback backend is unavailable",
        retryable: true
      }
    }));
    try {
      await assert.rejects(
        emergencyStop(control.descriptorPath),
        (error: unknown) =>
          error instanceof PlaybackControlError &&
          error.code === "playback_unavailable" &&
          error.retryable
      );
    } finally {
      await control.close();
    }
  });
});
