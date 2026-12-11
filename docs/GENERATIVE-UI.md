# Generative UI

Agents answer in text. Some answers read better as something you can see and press: a card, a picker, a small chart, a form. MCP Apps (`ui://` resources, stable since January 2026) puts that UI inside Claude, ChatGPT, VS Code and Cursor, rendered from your server.

## How it works here

- `defineWidget(prefix, { name, title, css, render })` in `src/core/ui.ts` builds one self-contained HTML page with the host bridge, theme handling and safe defaults. You write CSS and a `render(data, root, app)` function.
- A tool links its widget with `widget: '<name>'`. The server adds `_meta.ui.resourceUri` to the tool and serves the page as `text/html;profile=mcp-app`.
- The host sends the tool result to the page. `render` draws it from `structuredContent`.
- A button in the widget calls a tool with `app.callTool(name, args)`. It goes through the same server path as the agent's own calls, so the yes step, refusals and audit all still apply.

See `src/app/widgets/note-card.ts` for a working example.

## Rules

| Rule | Why | Checked by |
| --- | --- | --- |
| The tool's text answer stands alone | Many clients still have no MCP Apps, and agents read the text, not the widget | Review, plus the text answer in every tool result |
| Render only from `structuredContent` | The text is for people and models and can change wording any time | Review |
| No external scripts, styles, fonts or fetches | Hosts render in a sandbox with a strict CSP; anything remote breaks or gets blocked | Conformance suite |
| Use `textContent`, never `innerHTML`, on data | Data can hold third-party text, and markup in it must not run | Conformance suite |
| Follow the host's light or dark theme | A white card in a dark chat looks broken | Conformance suite |
| Actions go through `app.callTool` | One path for every write, so nothing skips the yes step | Review |
| At most two primary actions per card | OpenAI's inline card guidance, and it keeps cards scannable | Review |
| Build once, reuse | The same widget code can render on your web app and in artifacts | Your choice of build |

## Testing widgets

- The conformance suite checks every widget is linked, served with the right MIME type, has no remote resources and handles the theme.
- For what a person actually sees, render each widget in replica Claude and ChatGPT hosts, in light and dark, press its buttons and keep screenshots. Rheos Rig's widget bench does this for the Rheos MCP, and compares each card with the same card in the app.
- Then try it for real: add the server as a custom connector in Claude and as a plugin in ChatGPT.
