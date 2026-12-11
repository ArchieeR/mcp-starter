# Shape rules

Every rule has a status. A rule moves up only after a real Claude and a real ChatGPT client have used it.

- **Proven**: in daily use on the Rheos MCP or the aldr.md MCP.
- **Trial**: built here and tested, not yet proven with real clients.
- **Open**: we know we need it, not built yet.

| Rule | Where | Status |
| --- | --- | --- |
| One tool registry, mounted on every surface | `src/core/server.ts` | Proven |
| Cross-cutting rules run once after registration (annotations, strict inputs, gate, refusals, audit) | `buildServer` | Proven |
| Tools by role; the credential decides the role | `visibleTools` | Proven |
| Names `<prefix>_<noun>_<verb>` | `test/shape.test.ts` | Proven |
| Every tool has an outputSchema; structuredContent plus a full text answer | `ToolDef.output` | Proven |
| Refusals are results: `{ error, hint }` with shared codes | `ToolRefusal` | Proven |
| The person's yes: elicitation form, else confirm_token; server holds the proof | `src/core/confirm.ts` | Proven |
| Guides served as skills over MCP, plus `<prefix>_guide_read` fallback | `src/core/skills.ts`, `builtins.ts` | Proven |
| Guide lines naming closed tools are dropped; `~ ` marks signed in only lines | `renderGuide`, shape test | Proven |
| Feedback tool always stores; files to Linear, comments within 7 days instead of duplicating | `builtins.ts`, `linear.ts` | Proven |
| Audit every signed in call (caller, tool, ok or refusal, ms) | `buildServer` | Proven |
| Third-party text labelled as data | `starter_note_read` | Proven |
| Stale writes refused, never merged; batches all or nothing with a cap | example notes tools | Proven |
| Safe retries with an idempotency key; reused key with new args refused | `src/core/idempotency.ts` | Trial |
| MCP Apps widget as a `ui://` resource linked by `_meta.ui.resourceUri` | `src/app/widgets` | Proven |
| Widgets built with `defineWidget`: inline only, `textContent`, theme-aware, actions through `app.callTool` | `src/core/ui.ts`, [GENERATIVE-UI.md](GENERATIVE-UI.md) | Trial |
| Every app runs the conformance suite | `src/core/conformance.ts` | Trial |
| Five test layers and eight checks per write tool | [TESTING.md](TESTING.md) | Proven |
| Agent evals on a real model before each release, a case for every agent bug | `evals/` | Trial |
| Smoke test every deploy from the outside | `scripts/smoke.mjs` | Proven |
| Runtime-agnostic core with Workers, Node and Firebase adapters | `src/adapters` | Trial |
| Spending says what it spent | add to any tool that spends | Open |
| Unknown tool or argument gets a hint naming the closest real one | needs an SDK hook | Open |
| Long jobs through Tasks (SEP-2663) | | Open |
| Events (SEP-3415) instead of polling | | Open |
| OAuth sign-in for people in the template itself | see README | Open |
