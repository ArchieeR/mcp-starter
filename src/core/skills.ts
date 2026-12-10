import { SkillsExtension, memorySkillFiles, type SkillCatalog } from '@modelcontextprotocol/server/ext/skills';
import { isGuideOpen, renderGuide, type Guide } from './guides';
import type { Caller } from './types';

/**
 * Skills over MCP (io.modelcontextprotocol/skills, SEP-2640), served at
 * skill://<prefix>/<name>/SKILL.md. One catalog per kind of caller, so a
 * public caller never sees member or admin guides. Clients without the
 * extension use the <prefix>_guide_read tool instead.
 */
const catalogs = new Map<string, Promise<SkillCatalog>>();

const yamlString = (s: string) => JSON.stringify(s);

export function skillFiles(prefix: string, guides: readonly Guide[], visible: Set<string>): Record<string, string> {
  const files: Record<string, string> = {};
  for (const g of guides) {
    if (!isGuideOpen(g, visible)) continue;
    files[`${g.name}/SKILL.md`] = `---\nname: ${g.name}\ndescription: ${yamlString(g.description)}\n---\n\n${renderGuide(prefix, guides, g, visible)}\n`;
  }
  return files;
}

export function skillsFor(prefix: string, guides: readonly Guide[], caller: Caller, visible: Set<string>): Promise<SkillCatalog> {
  const key = `${prefix}:${caller.role}:${caller.kind}:${[...visible].sort().join(',')}`;
  let c = catalogs.get(key);
  if (!c) {
    c = SkillsExtension.load(memorySkillFiles(skillFiles(prefix, guides, visible)), {
      prefix,
      strict: true,
      cacheHint: { ttlMs: 300_000, cacheScope: caller.role === 'public' ? 'public' : 'private' },
    });
    c.catch(() => catalogs.delete(key));
    catalogs.set(key, c);
  }
  return c;
}
