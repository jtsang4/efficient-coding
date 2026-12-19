# Exa Web Search Examples

Replace `$EXA` below with `node "$SKILL_DIR/scripts/exa.mjs"` (or `bun "$SKILL_DIR/scripts/exa.mjs"`).

## General & Code Search (`search`)

Describe the page you want rather than short keyword fragments, and use `--objective` to guide ranking and highlight selection:

```bash
# Current events / product announcements
$EXA search "Anthropic Claude Code release notes and features" \
  --objective "Summarize recent capabilities and platform availability" -n 5

# Code & SDK documentation
$EXA search "Next.js App Router middleware authentication example" \
  --objective "Official docs or code showing request auth checks in middleware" -n 5

# Company or people focus via category prefix
$EXA search "category:company Stripe developer platform updates" -n 5
$EXA search "category:people Yann LeCun AI research" -n 5
```

## Reading Full Pages (`fetch`)

Use `fetch` after `search` when highlights omit details, or whenever you already have URLs:

```bash
# Batch multiple URLs in one call
$EXA fetch https://docs.example.com/guide https://docs.example.com/api --max-chars 12000

# Continue reading a truncated page from the offset noted in the previous response
$EXA fetch https://docs.example.com/long-spec --offset 20000 --max-chars 20000
```

## Filtered Search (`advanced`)

```bash
# Restrict by domain and date range
$EXA advanced "agent evaluation benchmarks" \
  --include-domain arxiv.org,github.com --since 2026-01-01 -n 5

# Research papers or GitHub repositories by category
$EXA advanced "speculative decoding inference" --category publication --since 2026-01-01 -n 5
$EXA advanced "MCP TypeScript SDK streamable HTTP" --category github -n 5

# Company news with summaries and live crawl
$EXA advanced "NVIDIA earnings guidance" \
  --category news --max-age-hours 0 --summary --summary-query "Key revenue and guidance numbers" -n 5

# Low-latency cached search
$EXA advanced "PostgreSQL JSONB indexing guide" --type lite -n 5

# Raw JSON output for downstream parsing
$EXA advanced "Rust async runtime comparison" --highlights-max-chars 800 --json -n 3
```

## Direct Tool Calls (`tools` / `call`)

Inspect live schemas or invoke auth-gated tools (requires `EXA_API_KEY`):

```bash
# Inspect default or custom tool schemas
$EXA tools
$EXA tools --tools web_search_exa,web_fetch_exa,web_search_advanced_exa

# Call an auth-gated multi-step research tool
EXA_API_KEY="$EXA_API_KEY" $EXA call agent_run --tools agent_run \
  '{"instructions":"Compare top open-source vector databases on filtering and memory footprint."}'
```

## Optional: Native MCP Configuration

If you prefer exposing Exa directly as a native MCP server instead of calling the script:

- **Claude Code**:
  ```bash
  claude mcp add --transport http exa https://mcp.exa.ai/mcp
  ```
- **Codex** (`~/.codex/config.toml`):
  ```toml
  [mcp_servers.exa]
  url = "https://mcp.exa.ai/mcp"
  ```

Append `?tools=web_search_exa,web_fetch_exa,web_search_advanced_exa` to enable filtered search on the free tier.
