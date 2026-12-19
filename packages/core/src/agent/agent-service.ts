import { z } from "zod";
import { runWithRequestContext } from "../context/request-context.js";
import type { AgentProcessResult, InboundChannelType } from "../contracts/agent-runtime.js";
import type { AgentProfile } from "../workspace/agent-loader.js";
import type { ReActLoop } from "./react-loop.js";
import type { SessionManager } from "./session-manager.js";

interface ProcessInput {
  workspaceRoot: string;
  profile: AgentProfile;
  channel: InboundChannelType;
  userId: string;
  message: string;
  signal?: AbortSignal;
  traceId?: string;
}
export class AgentService {
  constructor(
    private readonly sessions: SessionManager,
    private readonly loop: ReActLoop,
  ) {}
  async process({
    workspaceRoot,
    profile,
    channel,
    userId,
    message,
    signal,
    traceId,
  }: ProcessInput): Promise<AgentProcessResult> {
    signal?.throwIfAborted();
    z.string().trim().min(1).parse(message);
    const session = await this.sessions.getOrCreate({
      workspaceRoot,
      channel,
      userId,
      agentName: profile.name,
    });
    return runWithRequestContext(
      {
        traceId,
        userId: session.userId,
        profile: { profileId: profile.name, workspaceDir: workspaceRoot, agentProfile: profile },
      },
      async () => {
        const { messages, ...result } = await this.loop.run({
          profile,
          message,
          sessionId: session.id,
          messages: session.messages,
          signal,
        });
        signal?.throwIfAborted();
        await this.sessions.save(session, messages);
        return result;
      },
    );
  }
}
