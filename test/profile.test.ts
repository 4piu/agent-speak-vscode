import * as assert from "node:assert/strict";
import {
  access,
  link,
  lstat,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  writeFile
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { describe, it } from "node:test";

import { TomlDocument } from "@decimalturn/toml-patch";

import {
  type CoreProfileSettings,
  patchProfileSource,
  profileRevision,
  readProfileDocument,
  savePatchedProfile,
  settingsFromToml,
  validateCoreProfileSettings
} from "../src/profile";

const PROFILE_SOURCE = `# Prototype profile. Keep this opening comment byte-for-byte.
schema_version = 2
profile_name = "prototype-local"

[permissions]
arbitrary_text = true
arbitrary_local_audio = false

[playback]
minimum_gain = 0.1
maximum_gain = 0.8
default_gain = 0.4
default_concurrency = "enqueue"
allowed_concurrency = [ "enqueue", "interrupt" ] # deliberate spacing
maximum_queue_items = 16
maximum_mix_streams = 2
maximum_audio_seconds = 0

# output-block-start
[[outputs.devices]]
name = "studio"
kind = "system_default"
tags = ["default"]
# output-block-end

[tts]
enabled = true
provider = "opaque-provider"
maximum_characters = 300

# provider-block-start
[tts.provider_options]
voice_id = "voice-not-managed-by-the-form"
api_key   = "provider-secret-sentinel" # preserve spacing and comment
endpoint = "https://provider.invalid/v1"
opaque = { region = "test", retries = 3 }
# provider-block-end

[logging]
level = "warning"
history_enabled = false
history_include_spoken_text = false

# cue-block-start
[[audio_cues]]
id = "needs-attention"
kind = "speech"
text = "Your agent needs your attention."
description = "Use when work cannot continue."
default_gain = 0.4

[[audio_cues]]
id = "finished"
kind = "speech"
text = "Finished."
description = "Use after long work."
default_gain = 0.4
# cue-block-end
`;

const BASE_SETTINGS: CoreProfileSettings = {
  audioCues: [
    {
      defaultGain: 0.4,
      description: "Use when work cannot continue.",
      id: "needs-attention",
      kind: "speech",
      text: "Your agent needs your attention."
    },
    {
      defaultGain: 0.4,
      description: "Use after long work.",
      id: "finished",
      kind: "speech",
      text: "Finished."
    }
  ],
  permissions: {
    arbitraryLocalAudio: false,
    arbitraryText: true
  },
  outputs: {
    defaultDevices: ["studio"]
  },
  playback: {
    allowedConcurrency: ["enqueue", "interrupt"],
    defaultConcurrency: "enqueue",
    defaultGain: 0.4,
    maximumAudioSeconds: "0",
    maximumGain: 0.8,
    maximumMixStreams: 2,
    maximumQueueItems: 16,
    minimumGain: 0.1
  },
  tts: {
    enabled: true,
    maximumCharacters: 300,
    systemVoiceId: null
  },
  logging: {
    level: "warning"
  }
};

type Mutable<T> = T extends readonly (infer Entry)[]
  ? Mutable<Entry>[]
  : T extends object
    ? { -readonly [Key in keyof T]: Mutable<T[Key]> }
    : T;

function mutableSettings(): Mutable<CoreProfileSettings> {
  return structuredClone(BASE_SETTINGS) as Mutable<CoreProfileSettings>;
}

function settingsWith(
  mutate: (settings: Mutable<CoreProfileSettings>) => void
): Mutable<CoreProfileSettings> {
  const settings = mutableSettings();
  mutate(settings);
  return settings;
}

function record(value: object): Record<string, unknown> {
  return value as Record<string, unknown>;
}

function parseOutputDevices(source: string): unknown {
  const root = new TomlDocument(source).toJsObject as {
    outputs: { devices: unknown };
  };
  return JSON.parse(JSON.stringify(root.outputs.devices));
}

function markedBlock(source: string, start: string, end: string): string {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end);
  assert.notEqual(startIndex, -1);
  assert.notEqual(endIndex, -1);
  return source.slice(startIndex, endIndex + end.length);
}

async function withProfile(
  run: (fixture: { directory: string; profilePath: string }) => Promise<void>
): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), "agent-speak-profile-test-"));
  const profilePath = join(directory, "config.toml");
  try {
    await writeFile(profilePath, PROFILE_SOURCE, { encoding: "utf8", mode: 0o644 });
    await run({ directory, profilePath });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function assertNoSaveArtifacts(
  directory: string,
  expectedNames: readonly string[] = ["config.toml"]
): Promise<void> {
  assert.deepEqual((await readdir(directory)).sort(), [...expectedNames].sort());
}

describe("profile projection and patching", () => {
  it("projects only the stable form fields and a read-only summary", async () => {
    await withProfile(async ({ profilePath }) => {
      const document = await readProfileDocument(profilePath);

      assert.deepEqual(document.settings, BASE_SETTINGS);
      assert.deepEqual(document.outputDevices, [
        {
          deviceId: null,
          kind: "system_default",
          name: "studio",
          tags: ["default"]
        }
      ]);
      assert.deepEqual(document.summary, {
        audioCueCount: 2,
        defaultDevices: ["studio"],
        historyEnabled: false,
        schemaVersion: 2,
        ttsProvider: "opaque-provider"
      });
      assert.equal(document.source, PROFILE_SOURCE);
      assert.equal(
        document.revision,
        profileRevision(Buffer.from(PROFILE_SOURCE, "utf8"))
      );
    });
  });

  it("patches form-owned values while preserving opaque sections byte-for-byte", () => {
    const settings = settingsWith((next) => {
      next.permissions.arbitraryLocalAudio = true;
      next.permissions.arbitraryText = false;
      next.playback.allowedConcurrency = ["interrupt", "mix"];
      next.playback.defaultConcurrency = "mix";
      next.playback.defaultGain = 0.6;
      next.playback.maximumAudioSeconds = "18446744073709551615";
      next.playback.maximumGain = 0.9;
      next.playback.maximumMixStreams = 3;
      next.playback.maximumQueueItems = 24;
      next.playback.minimumGain = 0.2;
      next.tts.maximumCharacters = 640;
      next.logging.level = "debug";
    });

    const patched = patchProfileSource(PROFILE_SOURCE, settings);
    const projected = settingsFromToml(patched);

    assert.deepEqual(projected, settings);
    assert.match(patched, /^profile_name = "prototype-local"$/m);
    assert.match(
      patched,
      /^maximum_audio_seconds = 18446744073709551615$/m
    );
    for (const [start, end] of [
      ["# output-block-start", "# output-block-end"],
      ["# provider-block-start", "# provider-block-end"],
      ["# cue-block-start", "# cue-block-end"]
    ] as const) {
      assert.equal(markedBlock(patched, start, end), markedBlock(PROFILE_SOURCE, start, end));
    }
    assert.match(patched, /voice_id = "voice-not-managed-by-the-form"/);
    assert.match(patched, /history_include_spoken_text = false/);
    assert.match(patched, /^# Prototype profile\./);
  });

  it("defaults the mixed-stream limit for profiles created before the field existed", () => {
    const legacy = PROFILE_SOURCE.replace("maximum_mix_streams = 2\n", "");
    assert.equal(settingsFromToml(legacy).playback.maximumMixStreams, 2);

    const settings = structuredClone(
      settingsFromToml(legacy)
    ) as Mutable<CoreProfileSettings>;
    settings.playback.maximumMixStreams = 3;
    const patched = patchProfileSource(legacy, settings);
    assert.match(patched, /^maximum_mix_streams = 3$/m);
    assert.equal(settingsFromToml(patched).playback.maximumMixStreams, 3);
  });

  it("moves the default tag between configured outputs and patches the built-in system voice", () => {
    const source = PROFILE_SOURCE
      .replace('provider = "opaque-provider"', 'provider = "system"')
      .replace(
        /\n# provider-block-start[\s\S]*?# provider-block-end\n/,
        '\n[tts.provider_options]\nvoice_id = ""\n'
      )
      .replace(
        "# output-block-end",
        `[[outputs.devices]]
name = "headphones"
kind = "device"
device_id = "coreaudio:headphones"
tags = ["private", "late-night"] # keep this comment

[[outputs.devices]]
name = "desk"
kind = "device"
device_id = "coreaudio:desk"
# output-block-end`
      );
    const settings = structuredClone(
      settingsFromToml(source)
    ) as Mutable<CoreProfileSettings>;
    assert.deepEqual(settings.outputs.defaultDevices, ["studio"]);
    settings.outputs.defaultDevices = ["headphones", "desk"];
    assert.equal(settings.tts.systemVoiceId, "");
    settings.tts.systemVoiceId = "com.example.voice.new";

    const patched = patchProfileSource(source, settings);
    const document = parseOutputDevices(patched);

    assert.deepEqual(
      settingsFromToml(patched).outputs.defaultDevices,
      ["headphones", "desk"]
    );
    assert.deepEqual(document, [
      { name: "studio", kind: "system_default", tags: [] },
      {
        name: "headphones",
        kind: "device",
        device_id: "coreaudio:headphones",
        tags: ["private", "late-night", "default"]
      },
      {
        name: "desk",
        kind: "device",
        device_id: "coreaudio:desk",
        tags: ["default"]
      }
    ]);
    assert.equal(
      settingsFromToml(patched).tts.systemVoiceId,
      "com.example.voice.new"
    );
    assert.match(patched, /^device_id = "coreaudio:headphones"$/m);
    assert.equal(
      markedBlock(patched, "# cue-block-start", "# cue-block-end"),
      markedBlock(source, "# cue-block-start", "# cue-block-end")
    );
  });

  it("clears the default tag, accepts an empty output list, and rejects unknown defaults", () => {
    const cleared = patchProfileSource(
      PROFILE_SOURCE,
      settingsWith((next) => {
        next.outputs.defaultDevices = [];
      })
    );
    assert.deepEqual(settingsFromToml(cleared).outputs.defaultDevices, []);
    assert.deepEqual(parseOutputDevices(cleared), [
      { name: "studio", kind: "system_default", tags: [] }
    ]);

    assert.throws(
      () =>
        patchProfileSource(
          PROFILE_SOURCE,
          settingsWith((next) => {
            next.outputs.defaultDevices = ["studio", "missing"];
          })
        ),
      /Default output “missing” must identify a configured output/
    );

    const empty = PROFILE_SOURCE.replace(
      /# output-block-start[\s\S]*?# output-block-end/,
      "[outputs]\ndevices = []"
    );
    const settings = settingsWith((next) => {
      next.outputs.defaultDevices = [];
    });
    assert.deepEqual(settingsFromToml(empty), settings);
    assert.equal(patchProfileSource(empty, settings), empty);
  });

  it("tags outputs that have no tags list, in table and inline layouts", () => {
    const tables = PROFILE_SOURCE.replace(
      /# output-block-start[\s\S]*?# output-block-end/,
      '[[outputs.devices]]\nname = "studio"\nkind = "system_default"\n\n' +
        '[[outputs.devices]] # desk\nname = "desk"\nkind = "device"\ndevice_id = "coreaudio:desk"'
    );
    const settings = settingsWith((next) => {
      next.outputs.defaultDevices = ["desk"];
    });
    const patchedTables = patchProfileSource(tables, settings);
    assert.match(
      patchedTables,
      /\[\[outputs\.devices\]\] # desk\ntags = \["default"\]\nname = "desk"\n/
    );
    assert.deepEqual(settingsFromToml(patchedTables).outputs.defaultDevices, ["desk"]);
    assert.equal(patchProfileSource(patchedTables, settings), patchedTables);

    const inline = PROFILE_SOURCE.replace(
      /# output-block-start[\s\S]*?# output-block-end/,
      '[outputs]\ndevices = [{ name = "studio", kind = "system_default" }, { name = "desk", kind = "device", device_id = "coreaudio:desk" }]'
    );
    const patchedInline = patchProfileSource(inline, settings);
    assert.match(patchedInline, /name = "desk", kind = "device", device_id = "coreaudio:desk", tags = \[ ?"default" ?\] \}/);
    assert.deepEqual(settingsFromToml(patchedInline).outputs.defaultDevices, ["desk"]);
  });

  it("rejects schema 1 outputs and malformed output devices", () => {
    const outputBlock = /# output-block-start[\s\S]*?# output-block-end/;
    const cases: Array<[string, RegExp]> = [
      [
        '[outputs]\ndefault_target = "system"\n\n[[outputs.targets]]\nid = "system"\ndescription = "System"\nkind = "system_default"\nallow = ["audio", "speech"]',
        /outputs\.devices must be a list/
      ],
      [
        '[[outputs.devices]]\nname = "a"\nkind = "system_default"\n\n[[outputs.devices]]\nname = "a"\nkind = "system_default"',
        /outputs\.devices\[1\]\.name must be unique/
      ],
      [
        '[[outputs.devices]]\nname = "bad name"\nkind = "system_default"',
        /outputs\.devices\[0\]\.name must match/
      ],
      [
        '[[outputs.devices]]\nname = "a"\nkind = "speaker"',
        /outputs\.devices\[0\]\.kind is invalid/
      ],
      [
        '[[outputs.devices]]\nname = "a"\nkind = "device"\ndevice_id = "  "',
        /outputs\.devices\[0\]\.device_id must not be empty/
      ],
      [
        '[[outputs.devices]]\nname = "a"\nkind = "device"',
        /outputs\.devices\[0\]\.device_id must be text/
      ],
      [
        '[[outputs.devices]]\nname = "a"\nkind = "system_default"\ndevice_id = "x"',
        /device_id is not allowed for a system_default output/
      ],
      [
        '[[outputs.devices]]\nname = "a"\nkind = "system_default"\ntags = ["default", "default"]',
        /outputs\.devices\[0\]\.tags must not repeat an entry/
      ],
      [
        '[[outputs.devices]]\nname = "a"\nkind = "system_default"\ntags = ["no spaces"]',
        /outputs\.devices\[0\]\.tags must match/
      ]
    ];
    for (const [block, expected] of cases) {
      assert.throws(
        () => settingsFromToml(PROFILE_SOURCE.replace(outputBlock, block)),
        expected,
        block
      );
    }
  });

  it("reports form conflicts with opaque audio cues without exposing cue text", () => {
    for (const settings of [
      settingsWith((next) => {
        next.playback.maximumGain = 0.3;
        next.playback.defaultGain = 0.3;
      }),
      settingsWith((next) => {
        next.tts.enabled = false;
      }),
      settingsWith((next) => {
        next.tts.maximumCharacters = 4;
      })
    ]) {
      assert.throws(
        () => patchProfileSource(PROFILE_SOURCE, settings),
        (error) => {
          assert.ok(error instanceof Error);
          assert.match(error.message, /Audio cue/);
          assert.match(error.message, /“needs-attention”/);
          assert.doesNotMatch(
            error.message,
            /Your agent needs your attention/
          );
          return true;
        }
      );
    }
  });

  it("rewrites the cue collection while preserving unrelated blocks", () => {
    const settings = settingsWith((next) => {
      next.audioCues = [
        {
          defaultGain: 0.35,
          description: "Use after everything finishes.",
          id: "finished",
          kind: "speech",
          text: "All work is complete."
        },
        {
          defaultGain: 0.25,
          description: "A local completion sound.",
          id: "finished-chime",
          kind: "audio_file",
          source: "/tmp/finished.wav"
        }
      ];
    });

    const patched = patchProfileSource(PROFILE_SOURCE, settings);
    assert.deepEqual(settingsFromToml(patched).audioCues, settings.audioCues);
    assert.doesNotMatch(patched, /Your agent needs your attention/);
    assert.match(patched, /^\[\[audio_cues\]\]$/m);
    for (const [start, end] of [
      ["# output-block-start", "# output-block-end"],
      ["# provider-block-start", "# provider-block-end"]
    ] as const) {
      assert.equal(markedBlock(patched, start, end), markedBlock(PROFILE_SOURCE, start, end));
    }
  });

  it("adds the first cue when the profile has no audio_cues node", () => {
    const source = PROFILE_SOURCE.slice(
      0,
      PROFILE_SOURCE.indexOf("# cue-block-start")
    ).trimEnd() + "\n";
    const settings = structuredClone(
      settingsFromToml(source)
    ) as Mutable<CoreProfileSettings>;
    settings.audioCues.push({
      defaultGain: 0.35,
      description: "Use after everything finishes.",
      id: "finished",
      kind: "speech",
      text: "All work is complete."
    });

    const patched = patchProfileSource(source, settings);
    assert.deepEqual(settingsFromToml(patched).audioCues, settings.audioCues);
    assert.match(patched, /^\[\[audio_cues\]\]$/m);
    assert.equal(
      markedBlock(patched, "# provider-block-start", "# provider-block-end"),
      markedBlock(source, "# provider-block-start", "# provider-block-end")
    );
  });

  it("replaces an empty audio_cues array when adding the first cue", () => {
    const source = PROFILE_SOURCE.slice(
      0,
      PROFILE_SOURCE.indexOf("# cue-block-start")
    )
      .replace(
        'profile_name = "prototype-local"\n',
        'profile_name = "prototype-local"\naudio_cues = []\n'
      )
      .trimEnd() + "\n";
    const settings = structuredClone(
      settingsFromToml(source)
    ) as Mutable<CoreProfileSettings>;
    settings.audioCues.push({
      defaultGain: 0.25,
      description: "A local completion sound.",
      id: "finished-chime",
      kind: "audio_file",
      source: "/tmp/finished.wav"
    });

    const patched = patchProfileSource(source, settings);
    assert.deepEqual(settingsFromToml(patched).audioCues, settings.audioCues);
    assert.doesNotMatch(patched, /^audio_cues = \[\]$/m);
    assert.match(patched, /^\[\[audio_cues\]\]$/m);
  });

  it("removes the complete cue block when the last cues are deleted", () => {
    const settings = settingsWith((next) => {
      next.audioCues = [];
    });

    const patched = patchProfileSource(PROFILE_SOURCE, settings);
    assert.deepEqual(settingsFromToml(patched).audioCues, []);
    assert.doesNotMatch(patched, /^\[\[audio_cues\]\]$/m);
    assert.doesNotMatch(patched, /Your agent needs your attention/);
    assert.equal(
      markedBlock(patched, "# provider-block-start", "# provider-block-end"),
      markedBlock(PROFILE_SOURCE, "# provider-block-start", "# provider-block-end")
    );
    assert.equal(patchProfileSource(patched, settings), patched);
  });

  it("preserves dotted keys, CRLF line endings, and a missing final newline", () => {
    const source = [
      "# uncommon but valid layout",
      "schema_version = 2",
      'profile_name = "dotted"',
      "permissions.arbitrary_text = true",
      "permissions.arbitrary_local_audio = false",
      "playback.minimum_gain = 0.0",
      "playback.maximum_gain = 0.7",
      "playback.default_gain = 0.4",
      'playback.default_concurrency = "enqueue"',
      'playback.allowed_concurrency = ["enqueue", "interrupt"]',
      "playback.maximum_queue_items = 16",
      "playback.maximum_audio_seconds = 0",
      'outputs.devices = [{ name = "this-computer", kind = "system_default", tags = ["default"] }]',
      "tts.enabled = true",
      'tts.provider = "system"',
      'tts.provider_options.voice_id = ""',
      "tts.maximum_characters = 300",
      'logging.level = "warning"',
      "logging.history_enabled = false",
      "logging.history_include_spoken_text = false"
    ].join("\r\n");
    const settings = settingsFromToml(source);
    const patched = patchProfileSource(
      source,
      settingsWith((next) => {
        Object.assign(next, settings);
        next.playback.defaultGain = 0.5;
        next.playback.maximumMixStreams = 3;
      })
    );

    assert.equal(patched.endsWith("\n"), false);
    assert.equal(patched.split("\r\n").length, source.split("\r\n").length + 1);
    assert.match(patched, /^# uncommon but valid layout\r$/m);
    assert.match(patched, /^profile_name = "dotted"\r$/m);
    assert.match(patched, /^playback\.default_gain = 0\.5\r$/m);
    assert.ok(patched.endsWith("playback.maximum_mix_streams = 3"));
    assert.match(patched, /^outputs\.devices = \[/m);
  });
});

describe("profile settings validation", () => {
  it("normalizes the supported unsigned-integer representations through u64", () => {
    const fromNumber = settingsWith((settings) => {
      record(settings.playback).maximumAudioSeconds = 42;
    });
    assert.equal(
      validateCoreProfileSettings(fromNumber).playback.maximumAudioSeconds,
      "42"
    );

    const fromBigInt = settingsWith((settings) => {
      record(settings.playback).maximumAudioSeconds =
        18_446_744_073_709_551_615n;
    });
    assert.equal(
      validateCoreProfileSettings(fromBigInt).playback.maximumAudioSeconds,
      "18446744073709551615"
    );
  });

  it("rejects unexpected, missing, malformed, and cross-field-invalid data", () => {
    const invalidCases: Array<{
      expected: RegExp;
      mutate: (settings: Mutable<CoreProfileSettings>) => void;
      name: string;
    }> = [
      {
        name: "unexpected root field",
        mutate: (settings) => {
          record(settings).providerSecret = "must not enter the form message";
        },
        expected: /unexpected field: providerSecret/
      },
      {
        name: "unexpected nested field",
        mutate: (settings) => {
          record(settings.playback).extraGain = 0.5;
        },
        expected: /unexpected field: extraGain/
      },
      {
        name: "missing field",
        mutate: (settings) => {
          delete record(settings.tts).enabled;
        },
        expected: /TTS enabled must be true or false/
      },
      {
        name: "invalid default output name",
        mutate: (settings) => {
          settings.outputs.defaultDevices = ["not a valid name"];
        },
        expected: /Default outputs must match/
      },
      {
        name: "repeated default output",
        mutate: (settings) => {
          settings.outputs.defaultDevices = ["studio", "studio"];
        },
        expected: /Default outputs must not repeat an entry/
      },
      {
        name: "default outputs not a list",
        mutate: (settings) => {
          record(settings.outputs).defaultDevices = "studio";
        },
        expected: /Default outputs must be a list/
      },
      {
        name: "schema 1 default target",
        mutate: (settings) => {
          record(settings.outputs).defaultTarget = "studio";
        },
        expected: /unexpected field: defaultTarget/
      },
      {
        name: "invalid system voice type",
        mutate: (settings) => {
          record(settings.tts).systemVoiceId = false;
        },
        expected: /System voice ID must be text/
      },
      {
        name: "non-finite gain",
        mutate: (settings) => {
          settings.playback.defaultGain = Number.NaN;
        },
        expected: /Default gain must be a finite number/
      },
      {
        name: "out-of-range gain",
        mutate: (settings) => {
          settings.playback.maximumGain = 1.01;
        },
        expected: /Maximum gain must be between 0 and 1/
      },
      {
        name: "minimum greater than maximum",
        mutate: (settings) => {
          settings.playback.minimumGain = 0.9;
        },
        expected: /Minimum gain must not exceed maximum gain/
      },
      {
        name: "default outside gain range",
        mutate: (settings) => {
          settings.playback.defaultGain = 0.05;
        },
        expected: /Default gain must be between minimum and maximum gain/
      },
      {
        name: "empty concurrency list",
        mutate: (settings) => {
          settings.playback.allowedConcurrency = [];
        },
        expected: /must contain unique modes/
      },
      {
        name: "duplicate concurrency mode",
        mutate: (settings) => {
          settings.playback.allowedConcurrency = ["enqueue", "enqueue"];
        },
        expected: /must contain unique modes/
      },
      {
        name: "default concurrency not allowed",
        mutate: (settings) => {
          settings.playback.allowedConcurrency = ["interrupt"];
        },
        expected: /Default concurrency must also be allowed/
      },
      {
        name: "unknown concurrency mode",
        mutate: (settings) => {
          record(settings.playback).defaultConcurrency = "parallel";
        },
        expected: /must be enqueue, interrupt, or mix/
      },
      {
        name: "mixed-stream limit below one",
        mutate: (settings) => {
          settings.playback.maximumMixStreams = 0;
        },
        expected: /integer between 1 and 32/
      },
      {
        name: "mixed-stream limit above maximum",
        mutate: (settings) => {
          settings.playback.maximumMixStreams = 33;
        },
        expected: /integer between 1 and 32/
      },
      {
        name: "queue limit below one",
        mutate: (settings) => {
          settings.playback.maximumQueueItems = 0;
        },
        expected: /integer between 1 and 1024/
      },
      {
        name: "fractional queue limit",
        mutate: (settings) => {
          settings.playback.maximumQueueItems = 1.5;
        },
        expected: /integer between 1 and 1024/
      },
      {
        name: "TTS limit above maximum",
        mutate: (settings) => {
          settings.tts.maximumCharacters = 10_001;
        },
        expected: /integer between 1 and 10000/
      },
      {
        name: "invalid logging level",
        mutate: (settings) => {
          record(settings.logging).level = "verbose";
        },
        expected: /Logging level is invalid/
      },
      {
        name: "u64 overflow",
        mutate: (settings) => {
          settings.playback.maximumAudioSeconds = "18446744073709551616";
        },
        expected: /exceeds Agent Speak's supported range/
      },
      {
        name: "negative maximum audio seconds",
        mutate: (settings) => {
          settings.playback.maximumAudioSeconds = "-1";
        },
        expected: /must be a non-negative integer/
      },
      {
        name: "non-canonical maximum audio seconds",
        mutate: (settings) => {
          settings.playback.maximumAudioSeconds = "01";
        },
        expected: /must be a non-negative integer/
      },
      {
        name: "unsafe numeric maximum audio seconds",
        mutate: (settings) => {
          record(settings.playback).maximumAudioSeconds = Number.MAX_SAFE_INTEGER + 1;
        },
        expected: /must be a non-negative integer/
      }
    ];

    for (const invalidCase of invalidCases) {
      assert.throws(
        () => validateCoreProfileSettings(settingsWith(invalidCase.mutate)),
        invalidCase.expected,
        invalidCase.name
      );
    }
    assert.throws(() => validateCoreProfileSettings(null), /must be a table/);
    assert.throws(() => validateCoreProfileSettings([]), /must be a table/);
    assert.throws(
      () =>
        validateCoreProfileSettings(
          Object.assign(Object.create({ injected: true }), BASE_SETTINGS)
        ),
      /plain table/
    );
  });

  it("rejects malformed, duplicate, and kind-incompatible audio cues", () => {
    const cases: Array<{ mutate: (settings: Mutable<CoreProfileSettings>) => void; expected: RegExp }> = [
      {
        mutate: (settings) => {
          settings.audioCues[1].id = settings.audioCues[0].id;
        },
        expected: /must be unique/
      },
      {
        mutate: (settings) => {
          settings.audioCues[0].id = "not valid";
        },
        expected: /ID must match/
      },
      {
        mutate: (settings) => {
          record(settings.audioCues[0]).source = "/tmp/not-allowed.wav";
        },
        expected: /unexpected field: source/
      },
      {
        mutate: (settings) => {
          const cue = settings.audioCues[0];
          if (cue.kind === "speech") {
            cue.text = "   ";
          }
        },
        expected: /speech text must not be empty/
      },
      {
        mutate: (settings) => {
          settings.audioCues[0].description = "x".repeat(1_001);
        },
        expected: /no more than 1000 characters/
      }
    ];

    for (const testCase of cases) {
      assert.throws(
        () => validateCoreProfileSettings(settingsWith(testCase.mutate)),
        testCase.expected
      );
    }
  });
});

describe("atomic profile saves", () => {
  it("validates a private sibling candidate and atomically installs it", async () => {
    await withProfile(async ({ directory, profilePath }) => {
      const before = await readProfileDocument(profilePath);
      const settings = settingsWith((next) => {
        next.playback.defaultGain = 0.5;
        next.logging.level = "info";
      });
      const resolvedProfilePath = await realpath(profilePath);
      let candidatePath: string | undefined;

      const saved = await savePatchedProfile({
        expectedRevision: before.revision,
        profilePath,
        settings,
        validate: async (temporaryPath) => {
          candidatePath = temporaryPath;
          assert.equal(dirname(temporaryPath), dirname(resolvedProfilePath));
          assert.match(
            basename(temporaryPath),
            /^config\.toml\.agent-speak-[0-9a-f-]+\.tmp$/
          );
          assert.deepEqual(settingsFromToml(await readFile(temporaryPath, "utf8")), settings);
          if (process.platform !== "win32") {
            assert.equal((await stat(temporaryPath)).mode & 0o777, 0o600);
          }
        }
      });

      assert.equal(saved.changed, true);
      assert.deepEqual(saved.document.settings, settings);
      assert.notEqual(saved.document.revision, before.revision);
      assert.equal(
        markedBlock(saved.document.source, "# provider-block-start", "# provider-block-end"),
        markedBlock(PROFILE_SOURCE, "# provider-block-start", "# provider-block-end")
      );
      assert.ok(candidatePath);
      await assert.rejects(access(candidatePath), { code: "ENOENT" });
      if (process.platform !== "win32") {
        assert.equal((await stat(profilePath)).mode & 0o777, 0o600);
      }
      await assertNoSaveArtifacts(directory);
    });
  });

  it("does not validate, rewrite, or leave artifacts for a no-op", async () => {
    await withProfile(async ({ directory, profilePath }) => {
      const before = await readProfileDocument(profilePath);
      let validateCalls = 0;

      const saved = await savePatchedProfile({
        expectedRevision: before.revision,
        profilePath,
        settings: before.settings,
        validate: async () => {
          validateCalls += 1;
        }
      });

      assert.equal(saved.changed, false);
      assert.equal(validateCalls, 0);
      assert.equal(await readFile(profilePath, "utf8"), PROFILE_SOURCE);
      assert.equal(saved.document.revision, before.revision);
      await assertNoSaveArtifacts(directory);
    });
  });

  it("keeps the original byte-identical when runtime validation rejects", async () => {
    await withProfile(async ({ directory, profilePath }) => {
      const before = await readProfileDocument(profilePath);
      const settings = settingsWith((next) => {
        next.permissions.arbitraryText = false;
      });
      let sawCandidate = false;

      await assert.rejects(
        savePatchedProfile({
          expectedRevision: before.revision,
          profilePath,
          settings,
          validate: async (temporaryPath) => {
            sawCandidate = true;
            assert.equal(
              settingsFromToml(await readFile(temporaryPath, "utf8"))
                .permissions.arbitraryText,
              false
            );
            throw new Error("semantic validation rejected the candidate");
          }
        }),
        /semantic validation rejected the candidate/
      );

      assert.equal(sawCandidate, true);
      assert.equal(await readFile(profilePath, "utf8"), PROFILE_SOURCE);
      await assertNoSaveArtifacts(directory);
    });
  });

  it("rejects an already-stale revision before invoking validation", async () => {
    await withProfile(async ({ directory, profilePath }) => {
      let validateCalls = 0;

      await assert.rejects(
        savePatchedProfile({
          expectedRevision: "0".repeat(64),
          profilePath,
          settings: settingsWith((next) => {
            next.permissions.arbitraryLocalAudio = true;
          }),
          validate: async () => {
            validateCalls += 1;
          }
        }),
        /changed on disk; reload Settings/
      );

      assert.equal(validateCalls, 0);
      assert.equal(await readFile(profilePath, "utf8"), PROFILE_SOURCE);
      await assertNoSaveArtifacts(directory);
    });
  });

  it("preserves an external edit detected after candidate validation", async () => {
    await withProfile(async ({ directory, profilePath }) => {
      const before = await readProfileDocument(profilePath);
      const externallyEdited = `${PROFILE_SOURCE}\n# external writer won\n`;

      await assert.rejects(
        savePatchedProfile({
          expectedRevision: before.revision,
          profilePath,
          settings: settingsWith((next) => {
            next.logging.level = "debug";
          }),
          validate: async () => {
            await writeFile(profilePath, externallyEdited, "utf8");
          }
        }),
        /changed during validation; reload Settings/
      );

      assert.equal(await readFile(profilePath, "utf8"), externallyEdited);
      assert.doesNotMatch(externallyEdited, /^level = "debug"$/m);
      await assertNoSaveArtifacts(directory);
    });
  });

  it("serializes settings saves across extension windows", async () => {
    await withProfile(async ({ directory, profilePath }) => {
      const before = await readProfileDocument(profilePath);
      let enterValidation: (() => void) | undefined;
      let releaseValidation: (() => void) | undefined;
      const validationEntered = new Promise<void>((resolve) => {
        enterValidation = resolve;
      });
      const validationRelease = new Promise<void>((resolve) => {
        releaseValidation = resolve;
      });

      const firstSave = savePatchedProfile({
        expectedRevision: before.revision,
        profilePath,
        settings: settingsWith((next) => {
          next.playback.maximumQueueItems = 17;
        }),
        validate: async () => {
          enterValidation?.();
          await validationRelease;
        }
      });

      await validationEntered;
      try {
        await assert.rejects(
          savePatchedProfile({
            expectedRevision: before.revision,
            profilePath,
            settings: settingsWith((next) => {
              next.playback.maximumQueueItems = 18;
            }),
            validate: async () => undefined
          }),
          /Another VS Code window is applying Agent Speak settings/
        );
      } finally {
        releaseValidation?.();
      }

      const saved = await firstSave;
      assert.equal(saved.changed, true);
      assert.equal(saved.document.settings.playback.maximumQueueItems, 17);
      await assertNoSaveArtifacts(directory);
    });
  });

  it("recovers a lock left behind by an expired extension host", async () => {
    await withProfile(async ({ directory, profilePath }) => {
      const before = await readProfileDocument(profilePath);
      const lockPath = `${await realpath(profilePath)}.agent-speak-settings.lock`;
      await writeFile(
        lockPath,
        `${process.pid}\n${Date.now() - 6 * 60_000}\n`,
        "utf8"
      );

      const saved = await savePatchedProfile({
        expectedRevision: before.revision,
        profilePath,
        settings: settingsWith((next) => {
          next.playback.maximumQueueItems = 17;
        }),
        validate: async () => undefined
      });

      assert.equal(saved.changed, true);
      assert.equal(saved.document.settings.playback.maximumQueueItems, 17);
      await assertNoSaveArtifacts(directory);
    });
  });

  it("refuses a symlink in place of the managed profile", async (context) => {
    await withProfile(async ({ directory, profilePath }) => {
      const aliasPath = join(directory, "config-link.toml");
      try {
        await symlink(profilePath, aliasPath);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "EPERM" || code === "EACCES" || code === "ENOTSUP") {
          context.skip(`symbolic links unavailable on this filesystem: ${code}`);
          return;
        }
        throw error;
      }

      const before = await readProfileDocument(profilePath);
      await assert.rejects(
        savePatchedProfile({
          expectedRevision: before.revision,
          profilePath: aliasPath,
          settings: settingsWith((next) => {
            next.permissions.arbitraryLocalAudio = true;
          }),
          validate: async () => undefined
        }),
        /regular config\.toml/
      );
      assert.equal(await readFile(profilePath, "utf8"), PROFILE_SOURCE);
      await assertNoSaveArtifacts(directory, ["config.toml", "config-link.toml"]);
    });
  });

  it("refuses an extension-managed profile with another hard link", async (context) => {
    await withProfile(async ({ directory, profilePath }) => {
      const aliasPath = join(directory, "config-alias.toml");
      try {
        await link(profilePath, aliasPath);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === "EPERM" || code === "EACCES" || code === "ENOTSUP") {
          context.skip(`hard links unavailable on this test filesystem: ${code}`);
          return;
        }
        throw error;
      }

      const before = await readProfileDocument(profilePath);
      let validateCalls = 0;
      await assert.rejects(
        savePatchedProfile({
          expectedRevision: before.revision,
          profilePath,
          settings: settingsWith((next) => {
            next.permissions.arbitraryLocalAudio = true;
          }),
          validate: async () => {
            validateCalls += 1;
          }
        }),
        /regular config\.toml/
      );
      assert.equal(validateCalls, 0);
      assert.equal((await lstat(profilePath)).nlink >= 2, true);
      assert.equal(await readFile(profilePath, "utf8"), PROFILE_SOURCE);
      await assertNoSaveArtifacts(directory, ["config.toml", "config-alias.toml"]);
    });
  });
});
