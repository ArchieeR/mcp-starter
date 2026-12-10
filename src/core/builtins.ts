import { z } from 'zod';
import { defineTool, reply, toolsWith, ToolRefusal, type ToolDef } from './types';
import { guideIndex, isGuideOpen, renderGuide, type Guide } from './guides';
import type { CoreDeps, FeedbackReport } from './stores';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Tools every app gets: <prefix>_guide_read (skills fallback),
 * <prefix>_feedback_send (daily use loop) and <prefix>_capabilities_read
 * (who am I, what can I do here).
 */
export function builtinTools(app: { prefix: string; name: string; guides: readonly Guide[] }): ToolDef[] {
  const p = app.prefix;
  const topics = app.guides.map((g) => g.name) as [string, ...string[]];

  const guideRead = defineTool({
    name: `${p}_guide_read`,
    title: 'Read a guide',
    description: `How to do a job with ${app.name}, step by step. Read "${p}-get-started" first in every conversation. Use this only if your app did not load the ${app.name} skills from this server; the skills hold the same text.`,
    audience: 'public',
    kind: 'read',
    input: z.object({ topic: z.enum(topics).describe('The guide to read.') }).strict(),
    output: z.object({ topic: z.string(), guide: z.string(), other_guides: z.array(z.string()) }),
    async run(ctx, { topic }) {
      const g = app.guides.find((x) => x.name === topic)!;
      if (!isGuideOpen(g, ctx.visibleToolNames))
        throw new ToolRefusal(ctx.caller.kind === 'anonymous' ? 'login_required' : 'forbidden', `The ${topic} guide is not open on this connection.`, {
          open_guides: app.guides.filter((x) => isGuideOpen(x, ctx.visibleToolNames)).map((x) => x.name),
        });
      const text = renderGuide(p, app.guides, g, ctx.visibleToolNames);
      const others = app.guides.filter((x) => x !== g && isGuideOpen(x, ctx.visibleToolNames)).map((x) => x.name);
      return reply(`${text}\n\nOther guides:\n${guideIndex(app.guides.filter((x) => x !== g), ctx.visibleToolNames)}`, {
        topic,
        guide: text,
        other_guides: others,
      });
    },
  });

  const capabilities = defineTool({
    name: `${p}_capabilities_read`,
    title: 'What can I do here',
    description: `Who this connection is signed in as, and which ${app.name} tools and guides it can use. Use it when a tool says login_required or forbidden, or the person asks what you can do.`,
    audience: 'public',
    kind: 'read',
    input: z.object({}).strict(),
    output: z.object({ role: z.string(), kind: z.string(), tools: z.array(z.string()), guides: z.array(z.string()) }),
    async run(ctx) {
      const tools = [...ctx.visibleToolNames].sort();
      const guides = app.guides.filter((g) => isGuideOpen(g, ctx.visibleToolNames)).map((g) => g.name);
      const who = ctx.caller.kind === 'anonymous' ? 'Not signed in.' : `Signed in as ${ctx.caller.label} (${ctx.caller.role}, ${ctx.caller.kind}).`;
      return reply(`${who}\nTools: ${tools.join(', ')}\nGuides: ${guides.join(', ')}`, {
        role: ctx.caller.role,
        kind: ctx.caller.kind,
        tools,
        guides,
      });
    },
  });

  const feedback = toolsWith<CoreDeps>()({
    name: `${p}_feedback_send`,
    title: 'Report a problem',
    description: `Tell the ${app.name} team something went wrong: an error, a wrong or surprising result, a slow call, a confusing tool description, or something the person needed that ${app.name} could not do. Send it as soon as you hit it, then carry on with the task.`,
    audience: 'signed_in',
    kind: 'write',
    input: z
      .object({
        kind: z.enum(['error', 'wrong_answer', 'slow', 'confusing', 'missing', 'other']),
        tool: z.string().max(80).optional().describe('The tool it happened with, if any.'),
        what_happened: z.string().min(10).max(2000).describe('What you tried, what you expected and what happened. No secrets or personal data.'),
      })
      .strict(),
    output: z.object({ saved: z.boolean(), feedback_id: z.string(), filed: z.enum(['new', 'comment', 'not_filed']) }),
    async run(ctx, input) {
      const at = ctx.now().toISOString();
      const report: FeedbackReport = { actor: ctx.caller.actorId, kind: input.kind, tool: input.tool ?? null, whatHappened: input.what_happened, at };
      const { id } = await ctx.deps.feedback.save(report);
      let filed: 'new' | 'comment' | 'not_filed' = 'not_filed';
      if (ctx.deps.tracker) {
        try {
          const since = new Date(ctx.now().getTime() - SEVEN_DAYS_MS).toISOString();
          const open = await ctx.deps.feedback.recentFiled(report.tool, report.kind, since);
          if (open) {
            await ctx.deps.tracker.comment(open.trackerId, report);
            await ctx.deps.feedback.markFiled(id, open.trackerId);
            filed = 'comment';
          } else {
            await ctx.deps.feedback.markFiled(id, await ctx.deps.tracker.create(report));
            filed = 'new';
          }
        } catch (e) {
          // Stored either way; failing to file is never the agent's problem.
          console.error('feedback filing failed', e);
        }
      }
      return reply(`Thanks, saved as ${id}. Carry on with the task.`, { saved: true, feedback_id: id, filed });
    },
  });

  return [guideRead, capabilities, feedback] as unknown as ToolDef[];
}
