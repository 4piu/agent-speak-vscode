import { execFile } from "node:child_process";

const DEFAULT_TIMEOUT_MILLISECONDS = 15_000;
const MAX_OUTPUT_BYTES = 1024 * 1024;

export interface CommandResult {
  readonly stdout: string;
  readonly stderr: string;
}

export interface CommandOptions {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly timeoutMilliseconds?: number;
}

interface ExecFileFailure extends Error {
  readonly code?: number | string;
  readonly signal?: NodeJS.Signals;
  readonly stderr?: string;
  readonly stdout?: string;
}

export class CommandError extends Error {
  public readonly stderr: string;
  public readonly stdout: string;

  public constructor(message: string, stdout = "", stderr = "") {
    super(message);
    this.name = "CommandError";
    this.stdout = stdout;
    this.stderr = stderr;
  }
}

export function runCommand(
  executable: string,
  arguments_: readonly string[],
  options: CommandOptions
): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    execFile(
      executable,
      [...arguments_],
      {
        cwd: options.cwd,
        encoding: "utf8",
        env: options.env,
        maxBuffer: MAX_OUTPUT_BYTES,
        shell: false,
        timeout: options.timeoutMilliseconds ?? DEFAULT_TIMEOUT_MILLISECONDS,
        windowsHide: true
      },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({ stdout, stderr });
          return;
        }

        const failure = error as ExecFileFailure;
        const reason =
          failure.signal !== undefined
            ? `terminated by ${failure.signal}`
            : `exited with ${String(failure.code ?? "an unknown error")}`;
        reject(
          new CommandError(
            `Agent Speak ${reason}`,
            failure.stdout ?? stdout,
            failure.stderr ?? stderr
          )
        );
      }
    );
  });
}
