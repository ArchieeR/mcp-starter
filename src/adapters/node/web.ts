import type { IncomingMessage, ServerResponse } from 'node:http';

/** Turns a Node request into a web Request and writes a web Response back. Used by the Node and Firebase adapters. */
export async function toWebRequest(req: IncomingMessage & { rawBody?: Buffer }, origin: string): Promise<Request> {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  let body: Buffer | undefined = req.rawBody;
  if (!body && req.method !== 'GET' && req.method !== 'HEAD') {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    body = Buffer.concat(chunks);
  }
  return new Request(new URL(req.url ?? '/', origin), { method: req.method, headers, body: body?.length ? new Uint8Array(body) : undefined });
}

export async function sendWebResponse(res: ServerResponse, r: Response): Promise<void> {
  res.statusCode = r.status;
  r.headers.forEach((v, k) => res.setHeader(k, v));
  if (r.body) for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) res.write(chunk);
  res.end();
}
