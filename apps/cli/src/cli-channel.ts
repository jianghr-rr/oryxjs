import type { AgentProfile, AgentService } from "@oryxjs/core";
import type { CliUserInteraction } from "@oryxjs/tool";
import type { CliIo } from "./cli-io.js";
export class CliChannel {
  constructor(
    private readonly io: CliIo,
    private readonly service: AgentService,
    private readonly terminal: CliUserInteraction,
  ) {}
  async run(workspaceRoot: string, profile: AgentProfile, userId: string) {
    const { stdout } = this.io;
    while (true) {
      stdout.write("> ");
      const line = await this.terminal.readLine();
      if (line === undefined) break;
      const message = line.trim();
      if (message === "/quit" || message === "/exit") break;
      if (message) {
        const { reply } = await this.service.process({
          workspaceRoot,
          profile,
          userId,
          channel: "cli",
          message,
        });
        stdout.write(`${reply}\n`);
      }
    }
  }
}
