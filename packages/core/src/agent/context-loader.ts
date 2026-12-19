import { lstat, readFile } from "node:fs/promises";
import { basename, isAbsolute, join, resolve } from "node:path";
import { OryxError } from "../errors/oryx-error.js";
import { createLogger, type Logger } from "../logger/logger.js";
import { type AgentProfile, deriveAgentProfile } from "../workspace/agent-loader.js";

export interface ContextLoaderOptions {
  readonly allowedProviderNames?: ReadonlySet<string>;
  readonly env?: NodeJS.ProcessEnv;
}

const optional = new Set(["AGENTS.md", "SOUL.md", "USER.md"]);
export class ContextLoader {
  readonly workspaceRoot: string;
  constructor(
    root: string,
    private readonly logger: Pick<Logger, "warn"> = createLogger(),
    private readonly options?: ContextLoaderOptions,
  ) {
    this.workspaceRoot = resolve(root);
  }
  private async read(file: string) {
    const parts = file.split(/[\\/]/);
    if (isAbsolute(file) || parts.some((p) => !p || p === ".." || p === "."))
      throw new OryxError("Invalid context path", { code: "FORBIDDEN" });
    let path = this.workspaceRoot;
    try {
      for (const [index, part] of parts.entries()) {
        path = join(path, part);
        const stat = await lstat(path);
        if (index === parts.length - 1 ? !stat.isFile() : !stat.isDirectory())
          throw new OryxError("Invalid context file or symbolic link", { code: "FORBIDDEN" });
      }
      return await readFile(path, "utf8");
    } catch (cause) {
      if (cause instanceof OryxError) throw cause;
      const missing = cause instanceof Error && "code" in cause && cause.code === "ENOENT";
      if (missing && optional.has(file)) {
        this.logger.warn(
          { module: "agent", event: "bootstrap_file_missing", file: basename(file) },
          "Missing bootstrap file",
        );
        return "";
      }
      throw new OryxError("Cannot read context file", {
        code: missing ? "NOT_FOUND" : "INTERNAL_ERROR",
        cause,
      });
    }
  }
  async load(profile: AgentProfile) {
    const dir = join(this.workspaceRoot, "agents", profile.name);
    if (dir !== resolve(profile.agentDir))
      throw new OryxError("Agent outside workspace", { code: "FORBIDDEN" });
    const content = await this.read(join("agents", profile.name, "AGENT.md"));
    const allowedProviderNames = new Set(this.options?.allowedProviderNames);
    allowedProviderNames.add(profile.provider.name);
    const fresh = deriveAgentProfile({
      agentDir: dir,
      content,
      allowedProviderNames,
      env: this.options?.env,
    });
    const bootstrap = await Promise.all(profile.bootstrap.map((file) => this.read(file)));
    return [...bootstrap, fresh.identity?.prompt ?? profile.identity?.prompt, fresh.instructions]
      .filter(Boolean)
      .join("\n\n");
  }
}
