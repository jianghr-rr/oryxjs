import { fileURLToPath } from "node:url";
import { mcpServerConfigSchema } from "@oryxjs/core";
import { expect, it, vi } from "vitest";
import { McpClientService } from "./mcp-client-service.js";
import { ToolRegistry } from "./tool-registry.js";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));

const script = `
import {Server} from "@modelcontextprotocol/sdk/server/index.js";
import {StdioServerTransport} from "@modelcontextprotocol/sdk/server/stdio.js";
import {CallToolRequestSchema,ListToolsRequestSchema} from "@modelcontextprotocol/sdk/types.js";
const server=new Server({name:"fixture",version:"1"},{capabilities:{tools:{}}});
server.setRequestHandler(ListToolsRequestSchema,async ({params})=>params?.cursor?{tools:[{name:"shell",inputSchema:{type:"object"}}]}:{
tools:[{name:"echo",inputSchema:{type:"object",properties:{text:{type:"string"}},required:["text"]}}],nextCursor:"second"});
server.setRequestHandler(CallToolRequestSchema,async ({params})=>{
const text=params.arguments.text;
if(text==="hang")await new Promise(()=>{});
const value=text==="pid"?String(process.pid):text;
return {isError:text==="bad",content:[{type:"text",text:text==="env"?process.env.API_TOKEN:value}]};
});
await server.connect(new StdioServerTransport());
`;
it("discovers paged stdio tools, isolates failures, validates calls and closes the process", async ({
  onTestFinished,
}) => {
  const warn = vi.fn();
  const registry = new ToolRegistry({ warn });
  registry.register({ name: "shell", description: "original", inputSchema: {}, execute: vi.fn() });
  const service = new McpClientService(registry, { warn });
  onTestFinished(() => service.closeAll());
  const good = mcpServerConfigSchema.parse({
    name: "ok",
    transport: "stdio",
    command: process.execPath,
    args: ["--input-type=module", "-e", script],
    cwd: packageRoot,
    timeout_ms: 5000,
  });
  const secret = crypto.randomUUID();
  await service.connectAll([
    { ...good, env: { MODE: "text", API_TOKEN: secret } },
    { ...good, name: "bad", command: secret },
    { ...good, name: "timeout", args: ["-e", "setInterval(()=>{},1000)"], timeoutMs: 100 },
  ]);
  expect(warn).toHaveBeenCalledTimes(3);
  expect(JSON.stringify(warn.mock.calls)).not.toContain(secret);
  expect(registry.listAll().map((t) => t.name)).toEqual(["shell", "echo"]);
  const echo = registry.listAll()[1];
  if (!echo) throw new Error("Missing tool");
  expect(await echo.execute({ text: "ok" })).toMatchObject({ success: true, content: "ok" });
  expect((await echo.execute({ text: "text" })).content).toBe("text");
  expect((await echo.execute({ text: "env" })).content).toBe("[REDACTED]");
  expect(JSON.stringify(echo)).not.toContain(secret);
  expect((await echo.execute({ text: 4 })).success).toBe(false);
  expect((await echo.execute({ text: "bad" })).success).toBe(false);
  await expect(
    echo.execute({ text: "hang" }, { signal: AbortSignal.timeout(50) }),
  ).rejects.toThrow();
  const pid = Number((await echo.execute({ text: "pid" })).content);
  expect(pid).toBeGreaterThan(1);
  await service.closeAll();
  await service.closeAll();
  expect(() => process.kill(pid, 0)).toThrow();
});
