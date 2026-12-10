import { describe, expect, it } from 'vitest';
import { ANONYMOUS, allTools, isGuideOpen, renderGuide, toolNamePattern, visibleTools } from '../src/core';
import { APP } from '../src/app/app';
import { agent, member } from './helpers';

const ALL = allTools(APP);
const names = (c: typeof member) => new Set(visibleTools(ALL, c).map((t) => t.name));

describe('the shape rules', () => {
  it('names are <prefix>_<noun>_<verb>, descriptions are dash free and name only real tools', () => {
    const all = new Set(ALL.map((t) => t.name));
    for (const t of ALL) {
      expect(t.name).toMatch(new RegExp(`^${APP.prefix}_[a-z]+(_[a-z]+)*_(list|read|save|send|search|create|delete|open)$`));
      expect(/[\u2013\u2014]/.test(t.description + t.title)).toBe(false);
      for (const named of t.description.match(toolNamePattern(APP.prefix)) ?? []) expect(all.has(named)).toBe(true);
    }
  });

  it('every write tool has an output schema that allows the not-run-yet results when it asks first', () => {
    for (const t of ALL.filter((x) => x.confirm)) {
      expect(t.output.shape).toHaveProperty('status');
      expect(t.output.shape).toHaveProperty('saved');
    }
  });

  it('tools by role: public sees only public tools, agents get no member tools', () => {
    expect([...names(ANONYMOUS)].sort()).toEqual(['starter_capabilities_read', 'starter_guide_read']);
    expect(names(member).has('starter_notes_save')).toBe(true);
    expect(names(agent).has('starter_feedback_send')).toBe(true);
  });

  it('guides name only tools that exist, and start with the prefix', () => {
    const all = new Set(ALL.map((t) => t.name));
    for (const g of APP.guides) {
      expect(g.name.startsWith(`${APP.prefix}-`)).toBe(true);
      for (const named of g.body.match(toolNamePattern(APP.prefix)) ?? []) expect(all.has(named)).toBe(true);
      for (const r of g.requires ?? []) expect(all.has(r)).toBe(true);
    }
    expect(APP.guides.some((g) => g.name === `${APP.prefix}-get-started`)).toBe(true);
  });

  it('every unmarked line survives on an anonymous connection', () => {
    const visible = names(ANONYMOUS);
    for (const g of APP.guides.filter((x) => isGuideOpen(x, visible))) {
      const unmarked = g.body.split('\n').filter((l) => !l.startsWith('~ ') && l.trim());
      const served = renderGuide(APP.prefix, APP.guides, g, visible);
      for (const line of unmarked) expect(served).toContain(line);
    }
  });

  it('no long dashes anywhere in guides', () => {
    for (const g of APP.guides) expect(/[\u2013\u2014]/.test(g.body + g.description)).toBe(false);
  });
});
