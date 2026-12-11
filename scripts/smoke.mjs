// Smoke test a deployed server from the outside, the way a client sees it.
//   node scripts/smoke.mjs https://mcp.example.com [agent_key]
// Checks: / answers, /public lists only public tools, the fallback guide reads,
// and with a key, /mcp lists more tools and capabilities_read answers.
const [base, key] = process.argv.slice(2);
if (!base) {
  console.error('usage: node scripts/smoke.mjs <base-url> [agent-key]');
  process.exit(2);
}
const prefix = process.env.MCP_PREFIX ?? 'starter';
let failed = 0;
const ok = (name, cond, detail = '') => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${detail ? `  ${detail}` : ''}`);
  if (!cond) failed++;
};
async function rpc(path, method, params = {}, auth) {
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' };
  if (auth) headers.authorization = `Bearer ${auth}`;
  const res = await fetch(new URL(path, base), { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const text = await res.text();
  const line = text.startsWith('{') ? text : text.split('\n').find((l) => l.startsWith('data: '))?.slice(6);
  return { status: res.status, json: line ? JSON.parse(line) : null };
}
const home = await fetch(base);
ok('home page answers', home.ok, String(home.status));
const pub = await rpc('/public', 'tools/list');
const pubNames = pub.json?.result?.tools?.map((t) => t.name) ?? [];
ok('/public lists tools', pubNames.length > 0, pubNames.join(', '));
ok('/public hides signed in tools', !pubNames.includes(`${prefix}_feedback_send`));
const guide = await rpc('/public', 'tools/call', { name: `${prefix}_guide_read`, arguments: { topic: `${prefix}-get-started` } });
ok('get-started guide reads', !!guide.json?.result?.structuredContent?.guide);
const noKey = await rpc('/mcp', 'tools/list');
ok('/mcp refuses without a key', noKey.status === 401, String(noKey.status));
if (key) {
  const signed = await rpc('/mcp', 'tools/list', {}, key);
  const names = signed.json?.result?.tools?.map((t) => t.name) ?? [];
  ok('/mcp lists more tools with a key', names.length > pubNames.length, `${names.length} tools`);
  const caps = await rpc('/mcp', 'tools/call', { name: `${prefix}_capabilities_read`, arguments: {} }, key);
  ok('capabilities_read answers', !!caps.json?.result?.structuredContent?.role, caps.json?.result?.structuredContent?.role);
}
process.exit(failed ? 1 : 0);
