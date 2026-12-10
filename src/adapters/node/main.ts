import { createServer } from 'node:http';
import { MemoryKeyStore, mcpFetch, newApiKey } from '../../core';
import { APP } from '../../app/app';
import { memoryAppDeps } from '../../app/deps';
import { sendWebResponse, toWebRequest } from './web';

/**
 * Node adapter: any host that runs Node (Express, Hono, Fly, Render, a laptop).
 * In-memory stores so it runs with no setup; implement the store interfaces
 * over your own database for real use. Prints a dev agent key on start.
 */
const port = Number(process.env.PORT ?? 8787);
const keys = new MemoryKeyStore();
const devKey = process.env.STARTER_DEV_KEY ?? newApiKey(APP.prefix);
await keys.add(devKey, { id: 'dev', label: 'Local dev agent', role: 'admin' });
const handle = mcpFetch(APP, memoryAppDeps(), keys);

createServer(async (req, res) => {
  try {
    await sendWebResponse(res, await handle(await toWebRequest(req, `http://localhost:${port}`)));
  } catch (e) {
    console.error(e);
    res.statusCode = 500;
    res.end('internal error');
  }
}).listen(port, () => {
  console.log(`${APP.name} MCP on http://localhost:${port}/mcp (Bearer ${devKey}) and http://localhost:${port}/public`);
});
