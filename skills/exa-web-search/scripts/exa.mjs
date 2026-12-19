#!/usr/bin/env node

/**
 * Zero-dependency CLI client for Exa's hosted Streamable HTTP MCP endpoint.
 * Works with Node 18+ or Bun; no API key required for free-tier tools.
 */

const DEFAULT_BASE_URL = process.env.EXA_MCP_URL || "https://mcp.exa.ai/mcp";
const DEFAULT_TIMEOUT_MS = Number(process.env.EXA_TIMEOUT_MS) || 30_000;
const PROTOCOL_VERSION = "2025-03-26";
const CLIENT_INFO = { name: "exa-web-search-skill", version: "2.0.0" };

const ADVANCED_CATEGORIES = new Set([
  "company",
  "publication",
  "news",
  "pdf",
  "github",
  "personal site",
  "people",
  "financial report",
]);

function usage() {
  return `Usage: exa.mjs <command> [options]

Commands:
  search <query>              Web, code/docs, news, or category:company/people search (web_search_exa)
    -o, --objective <text>    Search goal to steer ranking/extraction (defaults to query)
    -n, --num <n>             Number of results (default: 10)
    --json                    Print raw MCP tool result as JSON

  fetch <url...>              Fetch one or more URLs as clean Markdown (web_fetch_exa)
    --max-chars <n>           Max characters per page (default: 20000; 40000 bytes cap/call)
    --offset <n>              Character offset to continue a truncated page (default: 0)
    --json                    Print raw MCP tool result as JSON

  advanced <query>            Filtered search (web_search_advanced_exa, free)
    -n, --num <n>             Number of results (1-100, default: 10)
    --type <auto|lite>        Search mode (default: auto; lite is faster/cached)
    --category <cat>          company|publication|news|pdf|github|personal site|people|financial report
    --include-domain <d>      Restrict to domain(s), repeatable or comma-separated
    --exclude-domain <d>      Exclude domain(s), repeatable or comma-separated
    --since <YYYY-MM-DD>      Published on or after date
    --until <YYYY-MM-DD>      Published on or before date
    --location <ISO>          Two-letter country code (e.g. US, GB, DE)
    --max-age-hours <n>       Cache max age in hours (0 = live fetch)
    --highlights              Return relevant highlights (default when no content flag is set)
    --highlights-query <q>    Focus query for highlights
    --highlights-max-chars <n> Max highlight characters per URL
    --summary                 Include generated summaries
    --summary-query <q>       Focus query for summaries
    --text-max-chars <n>      Include page text up to N characters per result
    --full-text               Request full page text instead of default highlights
    --json                    Print raw JSON response

  tools [--tools <a,b>]       List available tools and parameters from Exa MCP
    --json                    Print full JSON schemas

  call <tool> [json]          Call any Exa MCP tool directly (reads stdin if json is "-")
    --tools <a,b>             Enable specific tool(s) via ?tools=
    --json                    Print raw MCP tool result as JSON

Global options:
  --timeout <ms>              Request timeout in ms (default: ${DEFAULT_TIMEOUT_MS})
  -h, --help                  Show this help

Environment:
  EXA_API_KEY                 Optional; raises rate limits and unlocks auth-gated tools (e.g. agent_run)
  EXA_MCP_URL                 Override MCP endpoint (default: https://mcp.exa.ai/mcp)
`;
}

function fail(message, code = 1) {
  process.stderr.write(`Error: ${message}\n`);
  process.exit(code);
}

function parseIntArg(flag, raw, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (raw === undefined || raw === "") fail(`${flag} requires a number`);
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    fail(`${flag} must be an integer between ${min} and ${max} (got "${raw}")`);
  }
  return n;
}

function splitDomains(raw) {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseArgs(argv) {
  const positionals = [];
  const flags = new Map();
  let endOfOpts = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (endOfOpts || !arg.startsWith("-") || arg === "-") {
      positionals.push(arg);
      continue;
    }
    if (arg === "--") {
      endOfOpts = true;
      continue;
    }
    if (arg === "-h" || arg === "--help") {
      flags.set("help", true);
      continue;
    }

    const eq = arg.indexOf("=");
    let key, val;
    if (eq !== -1) {
      key = arg.slice(0, eq);
      val = arg.slice(eq + 1);
    } else {
      key = arg;
      val = undefined;
    }

    const boolFlags = new Set([
      "--json",
      "--highlights",
      "--summary",
      "--full-text",
    ]);
    if (boolFlags.has(key)) {
      if (val !== undefined) fail(`${key} does not take a value`);
      flags.set(key, true);
      continue;
    }

    if (val === undefined) {
      if (i + 1 >= argv.length) fail(`${key} requires a value`);
      val = argv[++i];
    }

    const repeatable = new Set(["--include-domain", "--exclude-domain"]);
    if (repeatable.has(key)) {
      const prev = flags.get(key) || [];
      prev.push(...splitDomains(val));
      flags.set(key, prev);
    } else {
      flags.set(key, val);
    }
  }

  return { positionals, flags };
}

function buildUrl(toolsParam) {
  const url = new URL(DEFAULT_BASE_URL);
  if (toolsParam) {
    url.searchParams.set("tools", toolsParam);
  }
  return url.toString();
}

function parseMcpResponse(contentType, bodyText, expectedId) {
  if (!bodyText.trim()) return null;

  if (contentType.includes("text/event-stream")) {
    const messages = [];
    let dataLines = [];
    for (const rawLine of bodyText.split(/\r?\n/)) {
      const line = rawLine.trimEnd();
      if (line === "") {
        if (dataLines.length > 0) {
          const payload = dataLines.join("\n").trim();
          dataLines = [];
          if (payload) {
            try {
              messages.push(JSON.parse(payload));
            } catch {
              // ignore non-JSON SSE keepalives
            }
          }
        }
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length > 0) {
      const payload = dataLines.join("\n").trim();
      if (payload) {
        try {
          messages.push(JSON.parse(payload));
        } catch {
          // ignore
        }
      }
    }
    if (expectedId !== undefined) {
      const match = messages.find((m) => m && m.id === expectedId);
      if (match) return match;
    }
    return messages[messages.length - 1] || null;
  }

  try {
    return JSON.parse(bodyText);
  } catch {
    fail(`Unexpected non-JSON response: ${bodyText.slice(0, 300)}`);
  }
}

async function mcpPost(url, payload, { sessionId, timeoutMs }) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (sessionId) headers["Mcp-Session-Id"] = sessionId;
  if (process.env.EXA_API_KEY) {
    headers["x-api-key"] = process.env.EXA_API_KEY;
  }

  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      fail(`Request timed out after ${timeoutMs}ms`);
    }
    fail(`Network error contacting Exa MCP: ${err?.message || err}`);
  }

  const contentType = res.headers.get("content-type") || "";
  const text = await res.text();
  const nextSessionId = res.headers.get("mcp-session-id") || sessionId;

  if (!res.ok) {
    let detail = text.slice(0, 400);
    try {
      const parsed = JSON.parse(text);
      detail = parsed?.error?.message || parsed?.detail || detail;
    } catch {
      // keep raw snippet
    }
    if (res.status === 401) {
      fail(
        `HTTP 401 from Exa MCP: ${detail} (set EXA_API_KEY to use auth-gated tools)`
      );
    }
    if (res.status === 429) {
      fail(
        `HTTP 429 rate-limited by Exa MCP: ${detail} (retry later or set EXA_API_KEY)`
      );
    }
    fail(`HTTP ${res.status} from Exa MCP: ${detail}`);
  }

  const msg = parseMcpResponse(contentType, text, payload.id);
  if (msg?.error) {
    const errMsg = msg.error.message || JSON.stringify(msg.error);
    const extra = msg.error.data?.availableTools
      ? ` (available: ${msg.error.data.availableTools.join(", ")})`
      : "";
    fail(`MCP error: ${errMsg}${extra}`);
  }
  return { msg, sessionId: nextSessionId };
}

async function openSession(toolsParam, timeoutMs) {
  const url = buildUrl(toolsParam);
  const { sessionId } = await mcpPost(
    url,
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: CLIENT_INFO,
      },
    },
    { timeoutMs }
  );
  if (!sessionId) {
    fail("Exa MCP did not return an Mcp-Session-Id header");
  }
  await mcpPost(
    url,
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { sessionId, timeoutMs }
  );
  return { url, sessionId };
}

async function callTool(toolName, args, { toolsParam, timeoutMs }) {
  const { url, sessionId } = await openSession(toolsParam, timeoutMs);
  const { msg } = await mcpPost(
    url,
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: toolName, arguments: args },
    },
    { sessionId, timeoutMs }
  );
  const result = msg?.result;
  if (!result) fail(`Empty MCP response for tool ${toolName}`);
  if (result.isError) {
    const errText = extractText(result) || JSON.stringify(result);
    fail(errText);
  }
  return result;
}

function extractText(result) {
  if (!Array.isArray(result?.content)) return "";
  return result.content
    .filter((item) => item?.type === "text" && typeof item.text === "string")
    .map((item) => item.text)
    .join("\n\n");
}

function formatAdvancedJson(rawText) {
  let data;
  try {
    data = JSON.parse(rawText);
  } catch {
    return rawText;
  }

  const lines = [];
  if (data.decisions?.answers) {
    lines.push("## Decisions", "");
    lines.push(JSON.stringify(data.decisions.answers, null, 2), "");
  }

  const results = Array.isArray(data.results) ? data.results : [];
  if (results.length === 0) {
    return lines.length ? lines.join("\n") : "No results returned.";
  }

  results.forEach((r, idx) => {
    lines.push(`### ${idx + 1}. ${r.title || "(untitled)"}`);
    if (r.url) lines.push(`URL: ${r.url}`);
    const meta = [];
    if (r.publishedDate) meta.push(`Published: ${r.publishedDate}`);
    if (r.author) meta.push(`Author: ${r.author}`);
    if (meta.length) lines.push(meta.join(" | "));
    if (r.summary) {
      lines.push("", `**Summary:** ${r.summary}`);
    }
    if (Array.isArray(r.highlights) && r.highlights.length > 0) {
      lines.push("", ...r.highlights.map((h) => h.trim()));
    }
    if (r.text) {
      lines.push("", r.text.trim());
    }
    lines.push("");
  });

  return lines.join("\n").trimEnd();
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const COMMAND_FLAGS = {
  search: new Set(["help", "--timeout", "--json", "-o", "--objective", "-n", "--num"]),
  fetch: new Set(["help", "--timeout", "--json", "--max-chars", "--offset"]),
  advanced: new Set([
    "help",
    "--timeout",
    "--json",
    "-n",
    "--num",
    "--type",
    "--category",
    "--include-domain",
    "--exclude-domain",
    "--since",
    "--until",
    "--location",
    "--max-age-hours",
    "--highlights",
    "--highlights-query",
    "--highlights-max-chars",
    "--summary",
    "--summary-query",
    "--text-max-chars",
    "--full-text",
  ]),
  tools: new Set(["help", "--timeout", "--json", "--tools"]),
  call: new Set(["help", "--timeout", "--json", "--tools"]),
};

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help") {
    process.stdout.write(usage());
    return;
  }

  const cmd = argv[0];
  if (!Object.hasOwn(COMMAND_FLAGS, cmd)) {
    fail(`Unknown command "${cmd}". Run with --help for usage.`);
  }
  const { positionals, flags } = parseArgs(argv.slice(1));

  if (flags.get("help")) {
    process.stdout.write(usage());
    return;
  }

  const allowed = COMMAND_FLAGS[cmd];
  for (const key of flags.keys()) {
    if (!allowed.has(key)) {
      fail(`Unknown option "${key}" for "${cmd}". Run with --help for usage.`);
    }
  }

  const timeoutMs = flags.has("--timeout")
    ? parseIntArg("--timeout", flags.get("--timeout"), { min: 1000, max: 300_000 })
    : DEFAULT_TIMEOUT_MS;
  const asJson = Boolean(flags.get("--json"));

  if (cmd === "search") {
    const query = positionals.join(" ").trim();
    if (!query) fail("search requires a <query>");
    const objective = (
      flags.get("--objective") ||
      flags.get("-o") ||
      query
    ).trim();
    const args = { query, objective };
    const numRaw = flags.get("--num") ?? flags.get("-n");
    if (numRaw !== undefined) {
      args.numResults = parseIntArg("--num", numRaw, { min: 1, max: 100 });
    }
    const result = await callTool("web_search_exa", args, { timeoutMs });
    process.stdout.write(
      (asJson ? JSON.stringify(result, null, 2) : extractText(result)) + "\n"
    );
    return;
  }

  if (cmd === "fetch") {
    if (positionals.length === 0) fail("fetch requires at least one <url>");
    const args = { urls: positionals };
    if (flags.has("--max-chars")) {
      args.maxCharacters = parseIntArg("--max-chars", flags.get("--max-chars"), {
        min: 1,
      });
    }
    if (flags.has("--offset")) {
      args.offset = parseIntArg("--offset", flags.get("--offset"), { min: 0 });
    }
    const result = await callTool("web_fetch_exa", args, { timeoutMs });
    process.stdout.write(
      (asJson ? JSON.stringify(result, null, 2) : extractText(result)) + "\n"
    );
    return;
  }

  if (cmd === "advanced") {
    const query = positionals.join(" ").trim();
    if (!query) fail("advanced requires a <query>");
    const args = { query };

    const numRaw = flags.get("--num") ?? flags.get("-n");
    if (numRaw !== undefined) {
      args.numResults = parseIntArg("--num", numRaw, { min: 1, max: 100 });
    }
    if (flags.has("--type")) {
      const type = flags.get("--type");
      if (!["auto", "lite", "fast", "instant"].includes(type)) {
        fail(`--type must be auto or lite (got "${type}")`);
      }
      args.type = type;
    }
    if (flags.has("--category")) {
      const cat = flags.get("--category");
      if (!ADVANCED_CATEGORIES.has(cat)) {
        fail(
          `--category must be one of: ${[...ADVANCED_CATEGORIES].join(", ")}`
        );
      }
      args.category = cat;
    }
    if (flags.has("--include-domain")) {
      args.includeDomains = flags.get("--include-domain");
    }
    if (flags.has("--exclude-domain")) {
      args.excludeDomains = flags.get("--exclude-domain");
    }
    if (flags.has("--since")) args.startPublishedDate = flags.get("--since");
    if (flags.has("--until")) args.endPublishedDate = flags.get("--until");
    if (flags.has("--location")) args.userLocation = flags.get("--location");
    if (flags.has("--max-age-hours")) {
      args.maxAgeHours = parseIntArg(
        "--max-age-hours",
        flags.get("--max-age-hours"),
        { min: 0 }
      );
    }

    const hasExplicitContentMode =
      flags.get("--highlights") ||
      flags.has("--highlights-query") ||
      flags.has("--highlights-max-chars") ||
      flags.get("--summary") ||
      flags.has("--summary-query") ||
      flags.has("--text-max-chars") ||
      flags.get("--full-text");

    if (!hasExplicitContentMode || flags.get("--highlights")) {
      args.enableHighlights = true;
    }
    if (flags.has("--highlights-query")) {
      args.enableHighlights = true;
      args.highlightsQuery = flags.get("--highlights-query");
    }
    if (flags.has("--highlights-max-chars")) {
      args.enableHighlights = true;
      args.highlightsMaxCharacters = parseIntArg(
        "--highlights-max-chars",
        flags.get("--highlights-max-chars"),
        { min: 1 }
      );
    }
    if (flags.get("--summary") || flags.has("--summary-query")) {
      args.enableSummary = true;
      if (flags.has("--summary-query")) {
        args.summaryQuery = flags.get("--summary-query");
      }
    }
    if (flags.has("--text-max-chars")) {
      args.textMaxCharacters = parseIntArg(
        "--text-max-chars",
        flags.get("--text-max-chars"),
        { min: 1 }
      );
    }

    const result = await callTool("web_search_advanced_exa", args, {
      toolsParam: "web_search_advanced_exa",
      timeoutMs,
    });
    const text = extractText(result);
    if (asJson) {
      try {
        process.stdout.write(JSON.stringify(JSON.parse(text), null, 2) + "\n");
      } catch {
        process.stdout.write(text + "\n");
      }
    } else {
      process.stdout.write(formatAdvancedJson(text) + "\n");
    }
    return;
  }

  if (cmd === "tools") {
    const toolsParam = flags.get("--tools");
    const { url, sessionId } = await openSession(toolsParam, timeoutMs);
    const { msg } = await mcpPost(
      url,
      { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
      { sessionId, timeoutMs }
    );
    const tools = msg?.result?.tools || [];
    if (asJson) {
      process.stdout.write(JSON.stringify(tools, null, 2) + "\n");
      return;
    }
    for (const t of tools) {
      const req = new Set(t.inputSchema?.required || []);
      const props = Object.keys(t.inputSchema?.properties || {}).map((k) =>
        req.has(k) ? `${k}*` : k
      );
      const summary = (t.description || "").split("\n")[0].trim();
      process.stdout.write(`${t.name}(${props.join(", ")})\n  ${summary}\n`);
    }
    return;
  }

  if (cmd === "call") {
    const toolName = positionals[0];
    if (!toolName) fail("call requires <toolName> [jsonArgs]");
    let rawJson = positionals[1] || "{}";
    if (rawJson === "-") rawJson = await readStdin();
    let args;
    try {
      args = JSON.parse(rawJson);
    } catch (err) {
      fail(`Invalid JSON arguments: ${err.message}`);
    }
    const toolsParam = flags.get("--tools");
    const result = await callTool(toolName, args, { toolsParam, timeoutMs });
    process.stdout.write(
      (asJson ? JSON.stringify(result, null, 2) : extractText(result)) + "\n"
    );
    return;
  }
}

main();
