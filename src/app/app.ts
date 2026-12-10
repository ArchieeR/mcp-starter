import type { AppDef } from '../core';
import type { AppDeps } from './deps';
import { NOTE_TOOLS } from './tools/notes';
import { getStarted } from './guides/get-started';
import { notes } from './guides/notes';
import { noteCard } from './widgets/note-card';

/**
 * The one file to change first for a new app: prefix, name, tools, guides,
 * widgets. Rename "starter" everywhere (tools, guides, widget uri) to your prefix.
 */
export const APP: AppDef<AppDeps> = {
  prefix: 'starter',
  name: 'Starter',
  version: '0.1.0',
  about: 'Starter is an example agent-first MCP server that keeps the person\'s notes.',
  tools: NOTE_TOOLS,
  guides: [getStarted, notes],
  widgets: [noteCard],
};
