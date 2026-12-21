import { OryxError } from "../errors/oryx-error.js";
import type { AgentProfile } from "../workspace/agent-loader.js";
import type { LlmPrompt, LlmResponse, ModelMessage, OryxTool } from "./llm.js";
export class SandboxViolationError extends OryxError {
  constructor(message: string) {
    super(message, { code: "FORBIDDEN" });
    this.name = "SandboxViolationError";
  }
}
export interface LlmChatPort {
  chat(input: {
    readonly sessionId: string;
    readonly profile: AgentProfile;
    readonly prompt: LlmPrompt;
    readonly signal?: AbortSignal;
  }): Promise<LlmResponse>;
}
export type SandboxActionType = "FILE_READ" | "FILE_WRITE" | "SHELL_COMMAND" | "HTTP_REQUEST";

export interface SandboxAction {
  readonly type: SandboxActionType;
  readonly target: string;
}

export interface Sandbox {
  enforce(action: SandboxAction): void; // 拒绝时同步抛出 SandboxViolationError（继承 OryxError, code: "FORBIDDEN"）
}

// 2. 工具查找与长期记忆只读扩展端口
export type ToolSource = "builtin" | "mcp";

export interface ToolLookup {
  listAll(): ReadonlyArray<OryxTool>;
  getForProfile(profile: AgentProfile): ReadonlyArray<OryxTool>;
  getAllowedTool(toolName: string, profile: AgentProfile): OryxTool | undefined;
  /** Optional metadata lookup for observability; omitted by legacy minimal mocks. */
  getToolSource?(toolName: string, profile: AgentProfile): ToolSource | undefined;
}

export interface LongTermMemoryReader {
  loadForPrompt(context: {
    readonly workspaceRoot: string;
    readonly agentName: string;
  }): Promise<string | null>;
}

// 3. AgentSession 会话模型与仓储端口
export type AgentSessionStatus = "active" | "archived";
export type InboundChannelType = "cli" | "web" | "scheduler";

export interface AgentSession {
  readonly id: string; // 仅由 SessionManager.buildSessionId 唯一生成：<workspaceId>:<channel>:<userId>:<agentName>
  readonly workspaceId: string;
  readonly agentName: string;
  readonly channel: InboundChannelType;
  readonly userId: string;
  readonly messages: ReadonlyArray<ModelMessage>; // 严格经 Zod modelMessageArraySchema 校验的结构化消息链
  readonly status: AgentSessionStatus;
  readonly createdAt: Date;
  readonly lastActiveAt: Date;
  readonly archivedAt: Date | null;
}

export interface AgentSessionStore {
  findById(id: string): Promise<AgentSession | null>;
  upsert(session: AgentSession): Promise<AgentSession>;
  list(filter?: {
    readonly workspaceId?: string;
    readonly agentName?: string;
    readonly status?: AgentSessionStatus;
    readonly limit?: number;
  }): Promise<ReadonlyArray<AgentSession>>;
}

// 4. 工具调用审计端口
export interface ToolInvocationAuditInput {
  readonly sessionId: string;
  readonly traceId?: string;
  readonly agentName: string;
  readonly toolCallId: string;
  readonly toolName: string;
  readonly argsRedacted: Readonly<Record<string, unknown>>;
  readonly resultRedacted: string | null;
  readonly success: boolean;
  readonly errorMessage: string | null;
  readonly durationMs: number;
}

export interface ToolInvocationAuditStore {
  record(entry: ToolInvocationAuditInput): Promise<void>;
}

// 5. ReAct 执行结果结构
export type ReActStopReason = "completed" | "max_iterations_reached";

export interface AgentProcessResult {
  readonly sessionId: string;
  readonly reply: string;
  readonly iterations: number;
  readonly stopReason: ReActStopReason;
}
