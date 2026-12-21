# CI failure diagnostic log filter (fail-closed, compatible with jq 1.6).
# Usage: docker logs --tail=200 <container> 2>&1 | jq -Rc -s -f .github/scripts/filter-ci-logs.jq

# Mirror the Web boundary in packages/core/src/logger/http-trace.ts.
def safe_trace_id:
  type == "string" and test("^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
  and (test("^(sk-|gh[pousr]_|bearer|basic)"; "i") | not);

def safe_path:
  . as $path
  | ["/", "/login", "/console", "/health", "/info", "/metrics", "/api/v1/ping", "/api/v1/me",
     "/favicon.ico", "/robots.txt", "/api/auth/*", "/assets/*", "<unmatched>"]
  | any(. == $path);

def safe_err:
  if type == "object" then
    (
      {}
      + (if (.type | type) == "string" and (.type | test("^[A-Za-z0-9_.-]{1,64}$")) then { type: .type } else {} end)
      + (if (.code | type) == "string" and (.code | test("^[A-Za-z0-9_.-]{1,64}$")) then { code: .code } else {} end)
    ) as $e
    | if ($e | has("type")) or ($e | has("code")) then $e else empty end
  else
    empty
  end;

def project_record:
  {}
  + (if has("time") and (.time | type == "number" and isfinite) then { time: .time } else {} end)
  + (if has("level") and (.level | type == "number" and isfinite) then { level: .level } else {} end)
  + (if has("name") and (.name | type == "string" and test("^[A-Za-z0-9._-]{1,64}$")) then { name: .name } else {} end)
  + (if has("module") and (.module | type == "string" and test("^[a-z][a-z0-9_]{0,63}$")) then { module: .module } else {} end)
  + (if has("event") and (.event | type == "string" and test("^[a-z][a-z0-9_]{0,63}$")) then { event: .event } else {} end)
  + (if has("release") and (.release | type == "string" and test("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")) then { release: .release } else {} end)
  + (if (.traceId | safe_trace_id) then { traceId: .traceId } else {} end)
  + (if has("method") and (.method | type == "string" and test("^[A-Z]{1,16}$")) then { method: .method } else {} end)
  + (if (.path | safe_path) then { path: .path } else {} end)
  + (if has("status") and (.status | type == "number" and isfinite and floor == . and . >= 100 and . <= 599) then { status: .status } else {} end)
  + (if has("durationMs") and (.durationMs | type == "number" and isfinite and . >= 0) then { durationMs: .durationMs } else {} end)
  + (if has("code") and (.code | type == "string" and test("^[A-Za-z0-9_.-]{1,64}$")) then { code: .code } else {} end)
  + (if has("signal") and (.signal | type == "string" and test("^[A-Z0-9]{1,16}$")) then { signal: .signal } else {} end)
  + (if has("timeoutMs") and (.timeoutMs | type == "number" and isfinite and . >= 0) then { timeoutMs: .timeoutMs } else {} end)
  + (if has("host") and (.host | type == "string" and test("^[A-Za-z0-9.:-]{1,64}$")) then { host: .host } else {} end)
  + (if has("port") and (.port | type == "number" and isfinite and floor == . and . >= 1 and . <= 65535) then { port: .port } else {} end)
  + (if has("nodeEnv") and (.nodeEnv | type == "string" and test("^[a-z_]{1,32}$")) then { nodeEnv: .nodeEnv } else {} end)
  + (if has("reason") and (.reason | type == "string" and test("^[a-z][a-z0-9_]{0,63}$")) then { reason: .reason } else {} end)
  + (if has("err") then ((.err | safe_err) as $e | { err: $e }) // {} else {} end)
  + (if has("msg") and (.msg | type == "string" and test("^[a-z][a-z0-9_]{0,63}$")) then { msg: .msg } else {} end);

split("\n")
| map(gsub("\r$"; ""))
| map(select(length > 0))
| reduce .[] as $line (
    { total: 0, emitted: [], omitted: 0 };
    .total += 1
    | (try ($line | fromjson) catch null) as $parsed
    | if ($parsed | type) == "object" then
        ($parsed | project_record) as $projected
        | if ($projected | length) > 0 then
            .emitted += [$projected]
          else
            .omitted += 1
          end
      else
        .omitted += 1
      end
  )
| (
    .emitted[],
    {
      diagnostic: "ci_log_filter_summary",
      totalLines: .total,
      emittedLines: (.emitted | length),
      omittedLines: .omitted,
      reason: (if .omitted > 0 then "non_json_or_unparseable" else "none" end)
    }
  )
