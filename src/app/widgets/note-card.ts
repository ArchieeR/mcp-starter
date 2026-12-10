import type { Widget } from '../../core';

/**
 * MCP Apps widget for starter_note_read. Self-contained HTML; the host passes
 * the tool result over postMessage (ui/notifications/tool-result). Theme-aware:
 * follows the host's light or dark mode. The text answer still stands alone
 * for hosts without MCP Apps. Swap in your own React build output here.
 */
const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#1a1a1a;--muted:#666;--line:#e5e5e5}
@media (prefers-color-scheme:dark){:root{--bg:#161616;--fg:#f2f2f2;--muted:#9a9a9a;--line:#2a2a2a}}
[data-theme=dark]{--bg:#161616;--fg:#f2f2f2;--muted:#9a9a9a;--line:#2a2a2a}
[data-theme=light]{--bg:#fff;--fg:#1a1a1a;--muted:#666;--line:#e5e5e5}
body{margin:0;font:15px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--fg)}
.card{border:1px solid var(--line);border-radius:6px;padding:16px}
h1{font-size:18px;margin:0 0 4px}.v{color:var(--muted);font-size:13px}
pre{white-space:pre-wrap;font:inherit;margin:12px 0 0}
</style></head>
<body><div class="card"><h1 id="t">Loading</h1><div class="v" id="v"></div><pre id="b"></pre></div>
<script>
addEventListener('message', (e) => {
  const m = e.data || {};
  if (m.method === 'ui/notifications/host-context-changed' && m.params && m.params.theme) document.documentElement.dataset.theme = m.params.theme;
  if (m.method !== 'ui/notifications/tool-result') return;
  const d = (m.params && m.params.structuredContent) || {};
  document.getElementById('t').textContent = d.title || 'Note';
  document.getElementById('v').textContent = d.version ? 'Version ' + d.version : '';
  document.getElementById('b').textContent = d.body || '';
});
</script></body></html>`;

export const noteCard: Widget = { uri: 'ui://starter/note-card.html', name: 'note-card', html };
