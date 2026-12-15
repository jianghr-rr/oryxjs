import { Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "~/lib/cn";
import { Badge, type BadgeVariant } from "./badge";

export interface AuditLogBlockProps {
  readonly title: string;
  readonly content: string;
  readonly status?: string;
  readonly statusVariant?: BadgeVariant;
  readonly filterable?: boolean;
  readonly filterPlaceholder?: string;
  readonly className?: string;
}

/** Line-numbered monospace log and JSON payload inspector with optional keyword filter. */
export function AuditLogBlock({
  title,
  content,
  status,
  statusVariant = "neutral",
  filterable = false,
  filterPlaceholder = "按关键词过滤...",
  className,
}: AuditLogBlockProps) {
  const [query, setQuery] = useState("");

  const allLines = useMemo(() => content.split("\n"), [content]);
  const normalizedQuery = query.trim().toLowerCase();

  const visibleLines = useMemo(() => {
    const indexed = allLines.map((text, index) => ({
      lineNumber: index + 1,
      text,
    }));
    if (!normalizedQuery) {
      return indexed;
    }
    return indexed.filter((entry) => entry.text.toLowerCase().includes(normalizedQuery));
  }, [allLines, normalizedQuery]);

  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-border-primary bg-bg-panel",
        className,
      )}
    >
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-b border-border-translucent px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="truncate font-mono text-[12px] font-[510] text-text-primary">
            {title}
          </span>
          {status ? <Badge variant={statusVariant}>{status}</Badge> : null}
          <span className="font-mono text-[11px] text-text-quaternary tabular-nums">
            {visibleLines.length}/{allLines.length} 行
          </span>
        </div>

        {filterable ? (
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-2.5 size-3.5 text-text-quaternary"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={filterPlaceholder}
              aria-label="过滤日志内容"
              className="h-7 w-48 rounded-md border border-border-primary bg-bg-level-2 pr-7 pl-8 text-[12px] text-text-primary placeholder:text-text-quaternary focus:border-accent focus:outline-none sm:w-56"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="清空过滤关键词"
                className="absolute right-1.5 inline-flex size-5 items-center justify-center rounded text-text-quaternary hover:text-text-primary"
              >
                <X className="size-3" strokeWidth={1.5} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {visibleLines.length === 0 ? (
        <div className="px-4 py-6 text-center text-[12px] text-text-tertiary">
          没有匹配「{query}」的日志行
        </div>
      ) : (
        <div className="max-h-96 overflow-auto p-3 font-mono text-[12px] leading-[1.6] text-text-secondary">
          <table className="w-full border-collapse">
            <tbody>
              {visibleLines.map((line) => (
                <tr key={line.lineNumber} className="hover:bg-bg-translucent">
                  <td className="w-10 select-none pr-3 text-right align-top text-text-quaternary tabular-nums">
                    {line.lineNumber}
                  </td>
                  <td className="whitespace-pre text-text-secondary">{line.text || " "}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
