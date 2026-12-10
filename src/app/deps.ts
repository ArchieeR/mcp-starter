import { memoryCoreDeps, type CoreDeps } from '../core';
import { MemoryNotesStore, type NotesStore } from './notes-store';

/** Core stores plus this app's own. */
export interface AppDeps extends CoreDeps {
  notes: NotesStore;
}

export function memoryAppDeps(): AppDeps {
  return { ...memoryCoreDeps(), notes: new MemoryNotesStore() };
}
