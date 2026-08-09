import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  configuredOutputViews,
  parseAudioDeviceInventory,
  parseSystemVoiceInventory
} from "../src/inventory";

describe("runtime inventory", () => {
  it("parses versioned device and voice inventories", () => {
    assert.deepEqual(
      parseAudioDeviceInventory(
        JSON.stringify({
          schema_version: 1,
          devices: [
            {
              device_id: "coreaudio:speakers",
              display_name: "Speakers",
              is_default: true
            }
          ]
        })
      ),
      [
        {
          deviceId: "coreaudio:speakers",
          displayName: "Speakers",
          isDefault: true
        }
      ]
    );
    assert.deepEqual(
      parseSystemVoiceInventory(
        JSON.stringify({
          schema_version: 1,
          voices: [
            {
              id: "voice-id",
              display_name: "Ava",
              language: "en-US",
              description: "Local system voice",
              gender: "female",
              is_default: true
            }
          ]
        })
      ),
      [
        {
          id: "voice-id",
          displayName: "Ava",
          language: "en-US",
          description: "Local system voice",
          gender: "female",
          isDefault: true
        }
      ]
    );
  });

  it("maps configured aliases without exposing raw device IDs", () => {
    const views = configuredOutputViews(
      [
        {
          allow: ["audio", "speech"],
          description: "Follow the current default",
          deviceId: null,
          id: "system",
          kind: "system_default"
        },
        {
          allow: ["speech"],
          description: "Desk output",
          deviceId: "coreaudio:desk",
          id: "desk",
          kind: "device"
        },
        {
          allow: ["audio"],
          description: "Disconnected output",
          deviceId: "coreaudio:missing",
          id: "missing",
          kind: "device"
        }
      ],
      [
        {
          deviceId: "coreaudio:desk",
          displayName: "Desk Speakers",
          isDefault: true
        }
      ]
    );
    assert.deepEqual(views, [
      {
        allow: ["audio", "speech"],
        availability: "available",
        description: "Follow the current default",
        displayName: "Desk Speakers",
        id: "system",
        kind: "system_default"
      },
      {
        allow: ["speech"],
        availability: "available",
        description: "Desk output",
        displayName: "Desk Speakers",
        id: "desk",
        kind: "device"
      },
      {
        allow: ["audio"],
        availability: "unavailable",
        description: "Disconnected output",
        displayName: null,
        id: "missing",
        kind: "device"
      }
    ]);
    assert.doesNotMatch(JSON.stringify(views), /coreaudio:/);
  });

  it("rejects incompatible, duplicate, and over-shaped inventory", () => {
    assert.throws(
      () =>
        parseAudioDeviceInventory(
          JSON.stringify({ schema_version: 2, devices: [] })
        ),
      /incompatible/
    );
    assert.throws(
      () =>
        parseSystemVoiceInventory(
          JSON.stringify({
            schema_version: 1,
            voices: [
              {
                id: "same",
                display_name: "One",
                language: "en-US",
                description: "",
                gender: "female",
                is_default: false
              },
              {
                id: "same",
                display_name: "Two",
                language: "en-US",
                description: "",
                gender: "female",
                is_default: false
              }
            ]
          })
        ),
      /duplicate/
    );
    assert.throws(
      () =>
        parseAudioDeviceInventory(
          JSON.stringify({ schema_version: 1, devices: [], secret: "no" })
        ),
      /unexpected fields/
    );
  });
});
