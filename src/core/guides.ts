/**
 * A guide teaches the agent one job, shaped like a SKILL.md (name, a
 * description that says when to read it, a markdown body with MUST, Steps,
 * Check before you finish, Never). Served as skills over MCP and through the
 * <prefix>_guide_read fallback tool.
 *
 * Lines naming a tool this connection can't call are dropped when served.
 * A line that only makes sense where its tool is open starts with `~ `; every
 * other line must survive on an anonymous connection (a test checks this).
 */
export interface Guide {
  /** kebab-case, starts with the app prefix: <prefix>-get-started. */
  name: string;
  description: string;
  body: string;
  /** Tools the whole guide is about. Served only where every one is visible. */
  requires?: readonly string[];
}

export function toolNamePattern(prefix: string): RegExp {
  return new RegExp(`\\b${prefix}_[a-z_]+\\b`, 'g');
}

export function isGuideOpen(g: Guide, visible: Set<string>): boolean {
  return !g.requires || g.requires.every((t) => visible.has(t));
}

export function guideIndex(guides: readonly Guide[], visible: Set<string>): string {
  return guides
    .filter((g) => isGuideOpen(g, visible))
    .map((g) => `- ${g.name}: ${g.description}`)
    .join('\n');
}

export function renderGuide(prefix: string, guides: readonly Guide[], g: Guide, visible: Set<string>): string {
  const closed = guides.filter((x) => !isGuideOpen(x, visible)).map((x) => x.name);
  const pattern = toolNamePattern(prefix);
  const lines = g.body.split('\n').filter((line) => {
    const tools = line.match(pattern) ?? [];
    if (!tools.every((t) => visible.has(t))) return false;
    return !closed.some((name) => line.includes(name));
  });
  return `# ${g.name}\n${g.description}\n\n${lines.map((l) => l.replace(/^~ /, '- ')).join('\n')}`;
}
