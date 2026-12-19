---
name: exa-web-search
description: Search the web, code/docs, or company info, or fetch webpages via Exa MCP.
compatibility: Requires Node 18+ or Bun and network access.
---

# Exa Web Search

Search the web, technical docs/code, companies, and people—or fetch clean webpage Markdown—via Exa's hosted MCP (`https://mcp.exa.ai/mcp`). No API key or installation step is required for standard search and fetch; set `EXA_API_KEY` optionally for higher rate limits or auth-gated tools (such as `agent_run`).

`SKILL_DIR` is this skill's directory. Run `scripts/exa.mjs` with `node` (18+) or `bun`:

```bash
node "$SKILL_DIR/scripts/exa.mjs" <command> ...
```

## Choose a Command

- **`search`** (`web_search_exa`) — Default for web info, code/API docs, news, and quick company/people lookups.
- **`fetch`** (`web_fetch_exa`) — Read full clean Markdown of one or more known URLs (follow up after `search` when highlights are not enough).
- **`advanced`** (`web_search_advanced_exa`) — Use when you need domain, date, or category filters, live crawl (`--max-age-hours 0`), or summaries.
- **`tools` / `call`** — Inspect live Exa MCP tool schemas or invoke any tool directly (including auth-gated tools when `EXA_API_KEY` is set).

## Core Usage

### Web, Code, Company, or People Search

Describe the ideal page rather than bare keywords, and pass `--objective` when specific facts or ranking criteria matter. Prefix `category:company` or `category:people` in the query to narrow to company or LinkedIn/profile pages.

```bash
node "$SKILL_DIR/scripts/exa.mjs" search "official React useEffect cleanup guide" \
  --objective "Find official docs explaining cleanup timing and common pitfalls" -n 5

node "$SKILL_DIR/scripts/exa.mjs" search "category:company Anthropic recent releases" -n 5
```

### Fetch Webpage Content

Batch multiple URLs in one call. If a long page is truncated, Exa prints the continuation offset—pass it back with `--offset`.

```bash
node "$SKILL_DIR/scripts/exa.mjs" fetch https://example.com/a https://example.com/b --max-chars 15000
```

### Filtered Search (`advanced`)

Returns concise highlights by default (pass `--summary`, `--text-max-chars N`, or `--full-text` to change content mode; `--json` for raw JSON).

```bash
node "$SKILL_DIR/scripts/exa.mjs" advanced "MCP streamable HTTP transport" \
  --category github --include-domain github.com --since 2026-01-01 -n 5
```

Available `--category` values: `company`, `publication`, `news`, `pdf`, `github`, `personal site`, `people`, `financial report`. Use `--type lite` for lower-latency cached lookups and `--max-age-hours 0` when live content is required.

### Schema Inspection & Direct Calls

```bash
node "$SKILL_DIR/scripts/exa.mjs" tools
node "$SKILL_DIR/scripts/exa.mjs" tools --tools web_search_advanced_exa
node "$SKILL_DIR/scripts/exa.mjs" call web_search_exa '{"query":"...","objective":"...","numResults":3}'
```

## Notes

- Free keyless access is rate-limited (`HTTP 429`). If throttled—or when calling auth-gated tools (`HTTP 401`)—export `EXA_API_KEY` and retry.
- See [references/examples.md](references/examples.md) for filter recipes, pagination, authenticated calls, and optional native MCP configuration.
