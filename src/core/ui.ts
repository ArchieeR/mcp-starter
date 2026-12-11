import type { Widget } from './server';

/**
 * Generative UI with MCP Apps (io.modelcontextprotocol/ui, stable since Jan 2026).
 *
 * A widget is one self-contained HTML page served as a ui:// resource and
 * linked from a tool with _meta.ui.resourceUri. The host renders it in a
 * sandboxed iframe and talks to it over postMessage JSON-RPC:
 *   view -> host  ui/initialize, then ui/notifications/initialized
 *   host -> view  ui/notifications/tool-input, ui/notifications/tool-result,
 *                 ui/notifications/host-context-changed (theme, size)
 *   view -> host  tools/call (to act from the widget), ui/message (say something in chat)
 *
 * defineWidget wraps your render code with that bridge, theme handling and
 * safe defaults, so a widget is only: some CSS and a render(data) function.
 * Rules (checked by the conformance suite):
 * - The tool's text answer must stand alone; the widget is extra.
 * - No external scripts, styles, fonts or fetches: inline everything.
 * - Follow the host's light or dark theme.
 * - Render from structuredContent only, never from the text.
 * - Actions from a widget go through tools/call, so the same rules (yes step,
 *   refusals, audit) apply as when the agent calls the tool.
 */
export interface WidgetSpec {
  /** kebab-case; served at ui://<prefix>/<name>.html */
  name: string;
  title: string;
  /** Extra CSS. Use the --bg, --fg, --muted, --line and --accent variables. */
  css?: string;
  /**
   * Browser code: the body of `function render(data, root, app)`. `data` is the
   * tool's structuredContent, `root` an empty element, and `app.callTool(name, args)`
   * returns a promise of the tool result. Build DOM with textContent, never innerHTML
   * on data (it may hold third-party text).
   */
  render: string;
  /** Accent colour for both themes. */
  accent?: string;
}

const BASE_CSS = (accent: string) => `
:root{color-scheme:light dark;--accent:${accent};--bg:#fff;--fg:#1a1a1a;--muted:#666;--line:#e5e5e5}
[data-theme=dark]{--bg:#161616;--fg:#f2f2f2;--muted:#9a9a9a;--line:#2a2a2a}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#161616;--fg:#f2f2f2;--muted:#9a9a9a;--line:#2a2a2a}}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--fg)}
.card{border:1px solid var(--line);border-radius:6px;padding:16px}
button{font:inherit;border:1px solid var(--line);background:var(--bg);color:var(--fg);border-radius:4px;padding:6px 12px;cursor:pointer}
button.primary{background:var(--accent);border-color:var(--accent);color:#fff}
.muted{color:var(--muted);font-size:13px}`;

const BRIDGE = `
(function(){
  var root = document.getElementById('root');
  var pending = {}, nextId = 1;
  function send(msg){ window.parent.postMessage(Object.assign({jsonrpc:'2.0'}, msg), '*'); }
  function request(method, params){
    var id = nextId++;
    return new Promise(function(resolve, reject){ pending[id] = {resolve:resolve, reject:reject}; send({id:id, method:method, params:params}); });
  }
  function theme(ctx){ if (ctx && ctx.theme) document.documentElement.dataset.theme = ctx.theme; }
  var app = {
    callTool: function(name, args){ return request('tools/call', {name:name, arguments:args || {}}); },
    say: function(text){ return request('ui/message', {role:'user', content:[{type:'text', text:text}]}); }
  };
  function show(data){ root.textContent = ''; try { render(data || {}, root, app); } catch (e) { root.textContent = 'This view could not render. The answer in chat has everything.'; } }
  window.addEventListener('message', function(e){
    var m = e.data || {};
    if (m.id && pending[m.id] && !m.method){ var p = pending[m.id]; delete pending[m.id]; m.error ? p.reject(m.error) : p.resolve(m.result); return; }
    if (m.method === 'ui/notifications/tool-result') show(m.params && m.params.structuredContent);
    if (m.method === 'ui/notifications/host-context-changed') theme(m.params);
  });
  request('ui/initialize', {protocolVersion:'2026-01-26', appInfo:{name:document.title, version:'1'}, appCapabilities:{}})
    .then(function(r){ theme(r && r.hostContext); send({method:'ui/notifications/initialized', params:{}}); })
    .catch(function(){});
})();`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function defineWidget(prefix: string, spec: WidgetSpec): Widget {
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(spec.title)}</title>
<style>${BASE_CSS(spec.accent ?? '#d9541e')}${spec.css ?? ''}</style></head>
<body><div id="root" class="card"><span class="muted">Loading</span></div>
<script>
function render(data, root, app){
${spec.render}
}
${BRIDGE}
</script></body></html>`;
  return { uri: `ui://${prefix}/${spec.name}.html`, name: spec.name, html };
}

/** Problems that break a widget in a sandboxed host. Empty when it's fine. */
export function widgetProblems(prefix: string, w: Widget): string[] {
  const out: string[] = [];
  if (!w.uri.startsWith(`ui://${prefix}/`)) out.push(`${w.name}: uri must start with ui://${prefix}/`);
  if (/<script[^>]+src=/i.test(w.html)) out.push(`${w.name}: external <script src>; inline it`);
  if (/<link[^>]+href=["']?https?:/i.test(w.html)) out.push(`${w.name}: external stylesheet or font; inline it`);
  if (/(fetch|XMLHttpRequest)\s*\(\s*['"]https?:/i.test(w.html)) out.push(`${w.name}: fetches the network; use app.callTool instead`);
  if (/\.innerHTML\s*=/.test(w.html)) out.push(`${w.name}: innerHTML; use textContent so data can't inject markup`);
  if (!/data-theme|prefers-color-scheme/.test(w.html)) out.push(`${w.name}: no theme handling`);
  return out;
}
