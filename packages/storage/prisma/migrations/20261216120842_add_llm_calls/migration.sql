-- CreateTable
CREATE TABLE "llm_calls" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "trace_id" TEXT,
    "agent_name" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "total_tokens" INTEGER,
    "success" BOOLEAN NOT NULL,
    "error_message" TEXT,
    "duration_ms" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "llm_calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "llm_calls_session_id_created_at_idx" ON "llm_calls"("session_id", "created_at");

-- CreateIndex
CREATE INDEX "llm_calls_trace_id_idx" ON "llm_calls"("trace_id");

-- CreateIndex
CREATE INDEX "llm_calls_agent_name_created_at_idx" ON "llm_calls"("agent_name", "created_at");
