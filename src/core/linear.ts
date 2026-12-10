import type { FeedbackReport, FeedbackTracker } from './stores';

/**
 * Files feedback in Linear over its GraphQL API with plain fetch, so it runs
 * on any runtime. Give it a team id and optional label and project ids.
 * Keep the API key in a secret, never in code.
 */
export function linearTracker(opts: { apiKey: string; teamId: string; labelIds?: string[]; projectId?: string; app: string }): FeedbackTracker {
  async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    const res = await fetch('https://api.linear.app/graphql', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: opts.apiKey },
      body: JSON.stringify({ query, variables }),
    });
    const json = (await res.json()) as { data?: T; errors?: unknown };
    if (!res.ok || json.errors || !json.data) throw new Error(`linear ${res.status} ${JSON.stringify(json.errors ?? '')}`);
    return json.data;
  }
  const body = (r: FeedbackReport) => `**${r.kind}**${r.tool ? ` on \`${r.tool}\`` : ''} from ${r.actor} at ${r.at}\n\n${r.whatHappened}`;
  return {
    async create(r) {
      const data = await gql<{ issueCreate: { issue: { id: string } } }>(
        'mutation($input: IssueCreateInput!) { issueCreate(input: $input) { issue { id } } }',
        {
          input: {
            teamId: opts.teamId,
            title: `[${opts.app} MCP] ${r.kind}${r.tool ? ` on ${r.tool}` : ''}`,
            description: body(r),
            labelIds: opts.labelIds,
            projectId: opts.projectId,
          },
        },
      );
      return data.issueCreate.issue.id;
    },
    async comment(issueId, r) {
      await gql('mutation($input: CommentCreateInput!) { commentCreate(input: $input) { success } }', { input: { issueId, body: body(r) } });
    },
  };
}
