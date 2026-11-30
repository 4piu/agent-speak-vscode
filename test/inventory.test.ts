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

  it("maps configured outputs without exposing raw device IDs", () => {
    const views = configuredOutputViews(
      [
        {
          deviceId: null,
          kind: "system_default",
          name: "this-computer",
          tags: ["default"]
        },
        {
          deviceId: "coreaudio:desk",
          kind: "device",
          name: "desk",
          tags: ["office"]
        },
        {
          deviceId: "coreaudio:missing",
          kind: "device",
          name: "missing",
          tags: []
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
        availability: "available",
        displayName: "Desk Speakers",
        kind: "system_default",
        name: "this-computer",
        tags: ["default"]
      },
      {
        availability: "available",
        displayName: "Desk Speakers",
        kind: "device",
        name: "desk",
        tags: ["office"]
      },
      {
        availability: "unavailable",
        displayName: null,
        kind: "device",
        name: "missing",
        tags: []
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
