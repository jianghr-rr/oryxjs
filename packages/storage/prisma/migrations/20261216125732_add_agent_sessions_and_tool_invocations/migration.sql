-- CreateTable
CREATE TABLE "agent_sessions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "agent_name" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "messages" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_active_at" TIMESTAMP(3) NOT NULL,
    "archived_at" TIMESTAMP(3),

    CONSTRAINT "agent_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tool_invocations" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "trace_id" TEXT,
    "agent_name" TEXT NOT NULL,
    "tool_call_id" TEXT NOT NULL,
    "tool_name" TEXT NOT NULL,
    "args_redacted" JSONB NOT NULL,
    "result_redacted" TEXT,
    "success" BOOLEAN NOT NULL,
    "error_message" TEXT,
    "duration_ms" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tool_invocations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_sessions_workspace_id_channel_user_id_agent_name_idx" ON "agent_sessions"("workspace_id", "channel", "user_id", "agent_name");

-- CreateIndex
CREATE INDEX "agent_sessions_workspace_id_status_last_active_at_idx" ON "agent_sessions"("workspace_id", "status", "last_active_at");

-- CreateIndex
CREATE INDEX "tool_invocations_session_id_created_at_idx" ON "tool_invocations"("session_id", "created_at");

-- CreateIndex
CREATE INDEX "tool_invocations_trace_id_idx" ON "tool_invocations"("trace_id");

-- CreateIndex
CREATE INDEX "tool_invocations_agent_name_tool_name_created_at_idx" ON "tool_invocations"("agent_name", "tool_name", "created_at");
