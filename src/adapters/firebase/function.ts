import { mcpFetch, type KeyStore } from '../../core';
import { APP } from '../../app/app';
import type { AppDeps } from '../../app/deps';
import { sendWebResponse, toWebRequest } from '../node/web';

/**
 * Firebase adapter (optional). Wire it in your functions entry:
 *
 *   import { onRequest } from 'firebase-functions/v2/https';
 *   import { getFirestore } from 'firebase-admin/firestore';
 *   import { firebaseMcp } from './adapters/firebase/function';
 *   import { firestoreDeps, firestoreKeys } from './adapters/firebase/firestore';
 *   const db = getFirestore();
 *   export const mcp = onRequest({ region: 'europe-west2' }, firebaseMcp(firestoreDeps(db), firestoreKeys(db)));
 *
 * Firebase Functions hand you Node req/res with rawBody already read.
 */
export function firebaseMcp(deps: AppDeps, keys: KeyStore) {
  const handle = mcpFetch(APP, deps, keys);
  return async (req: Parameters<typeof toWebRequest>[0], res: Parameters<typeof sendWebResponse>[0]) => {
    const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost');
    await sendWebResponse(res, await handle(await toWebRequest(req, `https://${host}`)));
  };
}
