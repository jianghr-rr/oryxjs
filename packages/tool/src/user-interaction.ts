import { stripVTControlCharacters } from "node:util";
import { redactAuditText } from "@oryxjs/core";
import { z } from "zod";
import { defineTool, failure, success } from "./define-tool.js";

interface Options {
  readonly signal?: AbortSignal;
}
export interface UserInteraction {
  ask(question: string, options?: Options): Promise<string>;
}

export class UnsupportedUserInteraction implements UserInteraction {
  async ask(_question: string, _options?: Options): Promise<string> {
    throw new Error("User interaction is not supported in this environment");
  }
}

export class CliUserInteraction implements UserInteraction {
  private pending?: Promise<IteratorResult<string>>;
  constructor(
    private readonly lines: AsyncIterator<string>,
    private readonly output: { write(text: string): void },
  ) {}

  // Chat and ask_user take turns on one iterator. A cancelled read belongs to the next turn.
  async readLine(signal?: AbortSignal) {
    signal?.throwIfAborted();
    this.pending ??= this.lines.next();
    const pending = this.pending;
    let line: IteratorResult<string>;
    if (signal) {
      let abort: (() => void) | undefined;
      const cancelled = new Promise<never>((_, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener("abort", abort, { once: true });
      });
      try {
        line = await Promise.race([pending, cancelled]);
      } finally {
        if (abort) signal.removeEventListener("abort", abort);
      }
    } else {
      line = await pending;
    }
    this.pending = undefined;
    return line.done ? undefined : line.value;
  }

  async ask(question: string, options?: Options) {
    options?.signal?.throwIfAborted();
    this.output.write(`${redactAuditText(stripVTControlCharacters(question))} `);
    const answer = await this.readLine(options?.signal);
    if (answer === undefined) throw new Error("EOF while waiting for an answer");
    if (!answer.trim()) throw new Error("Empty answer");
    return answer.trim();
  }
}

export function createAskUserTool(interaction: UserInteraction) {
  return defineTool({
    name: "ask_user",
    description: "Ask the user a question and wait for one line of input in interactive chat.",
    parameters: z.strictObject({ question: z.string().trim().min(1) }),
    async execute({ question }, options) {
      try {
        const answer = await interaction.ask(question, options);
        return answer.trim() ? success(answer) : failure("Empty answer");
      } catch (error) {
        options?.signal?.throwIfAborted();
        return failure(error instanceof Error ? error.message : "User interaction failed");
      }
    },
  });
}
