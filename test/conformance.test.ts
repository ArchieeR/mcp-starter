import { describe, expect, it } from 'vitest';
import { conformance } from '../src/core';
import { APP } from '../src/app/app';
import { memoryAppDeps } from '../src/app/deps';

/** The agent-first rules, run against this app. Keep this file in every app made from the starter. */
describe('conformance', () => {
  for (const c of conformance(APP, memoryAppDeps)) it(c.name, c.run);
});

describe('conformance catches broken apps', () => {
  const failing = async (app: typeof APP) => {
    const names: string[] = [];
    for (const c of conformance(app, memoryAppDeps)) await c.run().catch(() => names.push(c.name));
    return names;
  };
  it('a badly named, untaught tool and an unsafe widget fail', async () => {
    const bad = {
      ...APP,
      tools: [...APP.tools, { ...APP.tools[0]!, name: 'starter_getStuff', description: 'Gets stuff.' }],
      widgets: [{ uri: 'ui://other/x.html', name: 'x', html: '<script src="https://cdn.example/x.js"></script>' }],
    };
    const failed = await failing(bad as typeof APP);
    expect(failed.some((n) => n.startsWith('tool names'))).toBe(true);
    expect(failed.some((n) => n.startsWith('descriptions'))).toBe(true);
    expect(failed.some((n) => n.startsWith('guides'))).toBe(true);
    expect(failed.some((n) => n.startsWith('widgets'))).toBe(true);
  });
});
