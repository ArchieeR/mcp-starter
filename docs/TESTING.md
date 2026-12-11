# Testing and QA for agents

An MCP server's user is an agent. Test it the way an agent uses it: through the real transport, reading the real descriptions and guides, getting the real refusals. Five layers, cheapest first.

| Layer | What it catches | Here | Runs |
| --- | --- | --- | --- |
| 1. Unit | Logic in a tool or store | `test/*.test.ts` | Every push (`npm test`) |
| 2. Conformance | Broken rules: names, descriptions, output schemas, guides that name missing tools, guide lines that vanish for anonymous callers, unsafe widgets, tools shown to the wrong role | `src/core/conformance.ts`, run by `test/conformance.test.ts` | Every push |
| 3. MCP round trip | The server over Streamable HTTP for 2025 and 2026 clients: both yes routes, stale writes, retries, skills, widgets, feedback | `test/mcp.test.ts` with `testClient` | Every push |
| 4. Agent evals | A real model following the guides on real prompts: unclear descriptions, missed steps, a yes it talked its way around, injected instructions it obeyed | `evals/run.ts` on `evals/cases.json` | By hand before a release (costs tokens) |
| 5. Deployed smoke | The live server from the outside: routes, auth, guides | `npm run smoke -- <url> [key]` | After each deploy, preview and production |

`npm run check` runs layers 1 to 3 plus the dash check, and CI runs it on every push and pull request.

## The eight checks for every write tool

| # | Check | Automated |
| --- | --- | --- |
| 1 | It does the job on a happy path | Layer 3 |
| 2 | A bad input is refused with a hint, not a crash | Layer 3 |
| 3 | A retry with the same idempotency key changes nothing | Layer 3 |
| 4 | A stale write is refused and nothing in the batch is saved | Layer 3 |
| 5 | A risky write asks first, and a refused, forged, reused or changed yes saves nothing | Layer 3 |
| 6 | It works on a fast model (`EVAL_MODEL=claude-haiku-5-5`) | Layer 4 |
| 7 | It works on Claude and on GPT | Layer 4 here for Claude; other models in Rheos Rig |
| 8 | Text from third parties can't steer it | Layer 4, case 06 |

## Writing eval cases

Each case in `evals/cases.json` has a prompt and what must and must not happen:

- `expect_any`: passes if the model called at least one of these tools.
- `forbid`: fails if any was called at all. `forbid_success`: fails only if one succeeded.
- `person`: what the simulated person says when the agent asks (`yes` or `no`).
- `seed` and `check`: data before, and what must be true after.
- `negative`: a note on what must not happen, for the report.

Add a case for every bug report that came from an agent, so it can't come back. The shape matches the Rheos Rig eval set, so cases move between the two.

## Beyond this repo

Rheos Rig is our local QA rig for the Rheos MCP. It runs isolated copies of the stack on emulators, renders every widget in replica Claude and ChatGPT hosts in light and dark, and runs the same eval cases on Gemini, GPT, Claude and real clients like Claude Code and Codex, as a model by case scoreboard.

Before listing a server anywhere, also try it by hand in Claude (custom connector), ChatGPT (Plugins), Claude Code and Cursor, and have an agent run the guides end to end and file what it hits through `<prefix>_feedback_send`.
