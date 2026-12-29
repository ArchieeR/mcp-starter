# mcp-starter

An agent-first MCP server template. Build the agent's interface first and the UI second.

It is the pattern from the Rheos MCP and the aldr.md MCP, as a repo you copy. The rules are in the `agent-first-mcp` skill and in [docs/SHAPE.md](docs/SHAPE.md), each with a status (Proven, Trial or Open).

## What you get

- **A runtime-agnostic core** (`src/core`) on MCP SDK 2 (`@modelcontextprotocol/server` 2.5.0, spec 2026-07-28, stateless):
  - one tool registry, tools by role (public, member, admin; people or agents)
  - typed outputs for code mode, one refusal shape, an audit log
  - the person's yes: an elicitation form where the client has one, else a `confirm_token` round trip, with the proof held by the server
  - guides served as skills over MCP (`skill://<prefix>/<name>/SKILL.md`), plus a `<prefix>_guide_read` fallback
  - built-in `<prefix>_capabilities_read` and `<prefix>_feedback_send` (stores every report, files to Linear, comments instead of duplicating within 7 days)
  - safe retries with idempotency keys
  - generative UI: MCP Apps widgets built with `defineWidget` (host bridge, theme, safe defaults), see [docs/GENERATIVE-UI.md](docs/GENERATIVE-UI.md)
- **Adapters** (`src/adapters`):
  - Cloudflare Workers with D1 (our default)
  - Node (any host; in-memory stores to start)
  - Firebase Functions with Firestore (optional)
- **An example app** (`src/app`): notes, showing orient-first reads, capped all-or-nothing batches, stale writes refused, a yes before overwriting, and third-party text labelled as data.
- **Testing and QA for agents** ([docs/TESTING.md](docs/TESTING.md)):
  - a conformance suite every app gets for free, which fails on broken rules (names, descriptions, guides, roles, unsafe widgets)
  - MCP round trips for 2025 and 2026 clients over the real transport
  - agent evals: a real model drives the server through its guides on cases you write (`npm run evals`)
  - a smoke test for deployed servers (`npm run smoke`)
  - CI on every push

## Start a new app

1. Copy this repo. In `src/app/app.ts`, set `prefix`, `name` and `about`.
2. Rename `starter` to your prefix in tools, guides and the widget uri.
3. Spec it with the person first (skill step 0): roles, jobs in their words, which writes need a yes, where it runs.
4. Replace the notes store and tools with yours. One guide per job.
5. `npm run check` (types, tests, no long dashes).

## Run it

```sh
npm install
npm test
npm run dev:node        # Node, prints a dev agent key
npm run dev             # Cloudflare (wrangler dev)
npm run evals           # agent evals, needs Claude API access (ant auth login or ANTHROPIC_API_KEY)
npm run smoke -- <url> [key]
```

Cloudflare: create a D1 database, put its id in `wrangler.jsonc`, run `npx wrangler d1 migrations apply starter-mcp --remote`, then `npm run deploy`. Optional secrets: `LINEAR_API_KEY`, `LINEAR_TEAM_ID`.

Agent keys: `newApiKey(prefix)` makes one. Store only its SHA-256 hash in `agent_keys`.

## Endpoints

- `/mcp`: signed in. The template accepts agent keys. For people, wrap the Worker with `@cloudflare/workers-oauth-provider` (CIMD on, DCR as fallback) the way the aldr.md MCP does in `apps/aldr-mcp/src/index.ts`.
- `/public`: open, public tools only.

## Don't build on

Sampling, Roots, Logging and the old HTTP+SSE transport are deprecated in spec 2026-07-28. Run model calls server-side (for example the Vercel AI SDK, provider swappable).

## License

MIT
