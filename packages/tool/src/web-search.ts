import { SandboxViolationError } from "@oryxjs/core";
import { z } from "zod";
import { defineTool, failure, success } from "./define-tool.js";
import { request } from "./http-tools.js";
import type { WhitelistSandbox } from "./whitelist-sandbox.js";

export interface WebSearchResultItem {
  readonly title: string;
  readonly url: string;
  readonly snippet: string;
}
interface SearchOptions {
  readonly maxResults?: number;
  readonly signal?: AbortSignal;
}
export interface SearchProvider {
  search(query: string, options?: SearchOptions): Promise<ReadonlyArray<WebSearchResultItem>>;
}
export interface SearchSource {
  readonly provider: SearchProvider;
  readonly endpoint: (query: string) => string;
}

class SearchRequestError extends Error {}

const defaultCount = 5;
const topic = z.object({ FirstURL: z.string(), Text: z.string() });
const instantAnswer = z
  .object({
    Heading: z.string().optional(),
    AbstractURL: z.string().optional(),
    AbstractText: z.string().optional(),
    Results: z.array(topic).optional(),
    RelatedTopics: z.array(z.union([topic, z.object({ Topics: z.array(topic) })])).optional(),
  })
  .refine(
    (data) =>
      data.Results !== undefined ||
      data.RelatedTopics !== undefined ||
      data.AbstractText !== undefined,
  );

export class DuckDuckGoSearchProvider implements SearchProvider {
  constructor(
    private readonly sandbox: WhitelistSandbox,
    private readonly baseUrl = "https://api.duckduckgo.com/",
  ) {}

  readonly endpoint = (query: string) => {
    const url = new URL(this.baseUrl);
    url.search = new URLSearchParams({
      q: query,
      format: "json",
      no_html: "1",
      no_redirect: "1",
    }).toString();
    return url.href;
  };

  async search(query: string, options?: SearchOptions) {
    const response = await request(this.sandbox, { url: this.endpoint(query) }, options?.signal);
    if (!response.success) throw new SearchRequestError(response.error);
    const data = instantAnswer.parse(JSON.parse(response.content));
    const results: WebSearchResultItem[] = [];
    const add = (url: string, text: string, title?: string) => {
      const link = URL.parse(url);
      if (!link || !["http:", "https:"].includes(link.protocol) || !text.trim()) return;
      results.push({
        title: title?.trim() || text.split(" - ", 1)[0]?.trim() || link.hostname,
        url,
        snippet: text,
      });
    };
    if (data.AbstractURL && data.AbstractText)
      add(data.AbstractURL, data.AbstractText, data.Heading);
    for (const entry of [...(data.Results ?? []), ...(data.RelatedTopics ?? [])]) {
      for (const item of "Topics" in entry ? entry.Topics : [entry]) add(item.FirstURL, item.Text);
    }
    return results.slice(0, options?.maxResults ?? defaultCount);
  }
}

export function createWebSearchTool(sandbox: WhitelistSandbox, source?: SearchSource) {
  const fallback = new DuckDuckGoSearchProvider(sandbox);
  const { provider, endpoint } = source ?? { provider: fallback, endpoint: fallback.endpoint };
  return defineTool({
    name: "web_search",
    description: "Search the web for titles, links and summaries. Defaults to 5 results.",
    parameters: z.strictObject({
      query: z.string().trim().min(1),
      maxResults: z.int().positive().optional(),
    }),
    async execute({ query, maxResults = defaultCount }, options) {
      sandbox.enforce({ type: "HTTP_REQUEST", target: endpoint(query) });
      try {
        const results = await provider.search(query, { maxResults, signal: options?.signal });
        if (!results.length) return success("No results found");
        return success(
          results
            .slice(0, maxResults)
            .map(({ title, url, snippet }) => `${title}\n${url}\n${snippet}`)
            .join("\n\n"),
        );
      } catch (error) {
        options?.signal?.throwIfAborted();
        if (error instanceof SandboxViolationError) throw error;
        return failure(error instanceof SearchRequestError ? error.message : "Web search failed");
      }
    },
  });
}
