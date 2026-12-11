# Agent notes

This repo is the starter for an agent-first MCP server. Follow the `agent-first-mcp` skill and `docs/SHAPE.md`.

- Change `src/app/` for a new app. Change `src/core/` only for a rule every app should get.
- `src/core` must never import a runtime (no D1, Node or Firebase types). Runtimes live in `src/adapters/`.
- A new tool: `<prefix>_<noun>_<verb>`, flat strict zod input, an output schema, a text answer that stands alone, and the ids the next call needs in `data`.
- Risky, costly or score-changing writes get `confirm`. Never take a yes from an argument.
- Every new tool needs a guide line that names it, and tests over MCP in `test/mcp.test.ts`. The conformance suite fails otherwise.
- UI in chat: build widgets with `defineWidget` and follow `docs/GENERATIVE-UI.md`. The text answer must still stand alone.
- Testing: follow `docs/TESTING.md`. Add an eval case in `evals/cases.json` for every bug an agent hit.
- Don't build on Sampling, Roots, Logging or HTTP+SSE (deprecated in 2026-07-28).
- No en or em dashes in code or copy. `npm run check` before you push.
