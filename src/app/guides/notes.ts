import type { Guide } from '../../core';

export const notes: Guide = {
  name: 'starter-notes',
  description: 'Read before listing, reading, creating or editing the person\'s notes.',
  requires: ['starter_notes_list', 'starter_note_read', 'starter_notes_save'],
  body: `## MUST
- Read a note with starter_note_read before you edit it, and pass its version as expected_version.
- Batch related changes into one starter_notes_save call.

## Steps
1. starter_notes_list to orient.
2. starter_note_read for each note you will change.
3. starter_notes_save with all the changes and a fresh idempotency_key.
4. If it returns needs_confirmation, ask the person the question in your own words. Only after their yes, call again with the confirm_token.
5. If it is refused as stale, read the note again and redo the change on the new text.

## Check before you finish
- The answer lists every note id you saved.

## Never
- Never retry a stale save with the old version.`,
};
