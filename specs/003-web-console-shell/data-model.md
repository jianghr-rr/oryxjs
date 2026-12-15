# Data Model & Contracts: Web Linear Console Shell (Phase 2)

**Feature**: `003-web-console-shell` | **Date**: 2026-12-15

> **Persistence Scope**: Phase 2 introduces **zero SQLite tables**, **zero SQL migrations**, and **zero `.oryxjs/` workspace file mutations**. All telemetry is fetched live from existing `@oryxjs/web` endpoints and cached transiently in browser TanStack Query memory.

---

## 1. API Response Zod Schemas (`apps/web/src/lib/console-api.ts`)

```typescript
export const HealthSnapshotSchema = z.object({
  status: z.string().min(1),
  uptimeSeconds: z.number().nonnegative(),
  timestamp: z.string().min(1),
});
export type HealthSnapshot = z.infer<typeof HealthSnapshotSchema>;

export const AppInfoSnapshotSchema = z.object({
  name: z.string().min(1),
  version: z.string().min(1),
});
export type AppInfoSnapshot = z.infer<typeof AppInfoSnapshotSchema>;

export const PingDataSchema = z.object({
  pong: z.boolean(),
  echo: z.string().optional(),
});

export const PingApiResponseSchema = z.object({
  code: z.string(),
  message: z.string(),
  data: PingDataSchema,
  timestamp: z.string(),
});
export type PingApiResponse = z.infer<typeof PingApiResponseSchema>;
```

---

## 2. Derived Client View Models

| Entity                   | Fields                                                                                                | Source / Rule                                                                                                                         |
| ------------------------ | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `PingProbeRecord`        | `id`, `echo`, `ok`, `httpStatus`, `latencyMs`, `traceId`, `timestamp`, `payloadText`, `errorMessage?` | Populated from real `fetch("/api/v1/ping?...")` execution; `traceId` read from `response.headers.get("x-trace-id")`; never fabricated |
| `PrometheusSample`       | `rawName`, `labels`, `value`, `rawLine`                                                               | Parsed from non-comment lines in `GET /metrics` response                                                                              |
| `PrometheusMetricFamily` | `name`, `type`, `help`, `samples`                                                                     | Grouped from `# HELP` / `# TYPE` comments + sample lines                                                                              |
| `ConsoleSectionId`       | `"overview" \| "probe" \| "metrics"`                                                                  | Active console section switched via sidebar or tabs                                                                                   |

---

## 3. Phase 2 UI Primitive Contracts (`apps/web/src/components/ui/`)

| Component                  | Key Props                                                                                                                     | Accessibility & Token Invariants                                                                                         |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `DataList` / `DataListRow` | `DataList`: `title?`, `actions?`, `empty?`; `DataListRow`: `title`, `subtitle?`, `leading?`, `trailing?`, `onClick?`, `href?` | `divide-y divide-border-translucent`, compact `min-h-10` row, `tabular-nums` trailing metrics                            |
| `KeyValueList`             | `items: ReadonlyArray<{ label: string; value: ReactNode; mono?: boolean }>`                                                   | Hairline row separators, truncating long values safely                                                                   |
| `Tabs`                     | `items`, `value`, `onValueChange`, `ariaLabel`                                                                                | `role="tablist"`, `role="tab"`, `aria-selected`, left/right arrow keyboard switching                                     |
| `AuditLogBlock`            | `title`, `status?`, `statusVariant?`, `lines` or `content`, `filterable?`                                                     | `JetBrains Mono Variable`, optional line numbers, client keyword filter, horizontal scroll inside container              |
| `Dialog` / `Drawer`        | `open`, `onOpenChange`, `title`, `description?`, `children`, `footer?`                                                        | Native `<dialog>`, `aria-labelledby`, `Escape` (`onCancel`) close, backdrop click close, explicit close button           |
| `ConsoleShell`             | `activeSection`, `onSelectSection`, `title`, `actions?`, `children`                                                           | `240px` desktop sidebar (`bg-bg-panel`), `56px` hairline topbar, mobile `Drawer` trigger, honest "敬请期待" placeholders |
