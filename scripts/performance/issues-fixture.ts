import { createGitLabClient } from '@/core/client.ts';
import { runWithConcurrency } from '@/core/concurrency.ts';
import { environment } from '@/core/env.ts';
import { requestManager } from '@/core/request-manager.ts';
import { issueEndpoints } from '@/domains/issues/issue.endpoints.ts';

// Fixture for the Postman load runs of Lab 7. Postman only reads, so the issues
// it lists have to exist before the run and be removed after it.
// Usage: bun run perf:issues:fixture seed [count]   |   bun run perf:issues:fixture clean
export const LOAD_LABEL = 'sqe3-l7-load';

const [action = '', countArg = '100'] = process.argv.slice(2);
const projectId = environment.gitlabIssuesProjectId ?? '';
const token = environment.gitlabIssuesToken ?? '';
if (!projectId || !token) {
  throw new Error('Set GITLAB_ISSUES_PROJECT_ID and GITLAB_ISSUES_TOKEN in .env');
}
const project = encodeURIComponent(projectId);
const client = createGitLabClient({ token, timeoutMs: 30_000 });

async function seed(count: number) {
  const description = 'Load test fixture for Lab 7. '.repeat(20);
  const results = await runWithConcurrency(
    Array.from({ length: count }, (_, index) => index + 1),
    3,
    (index) =>
      requestManager.request('POST', issueEndpoints.issues(project), {
        client,
        json: { title: `Lab 7 Postman fixture ${index}`, description, labels: LOAD_LABEL },
        testCase: 'TC_ISSUE_L7_FIXTURE_SEED',
      }),
  );
  const created = results.filter((r) => r.status === 'fulfilled' && r.value.statusCode === 201).length;
  console.log(`Created ${created}/${count} issues with label ${LOAD_LABEL}`);
  if (created !== count) process.exitCode = 1;
}

async function clean() {
  let removed = 0;
  for (;;) {
    const page = await requestManager.request<{ iid: number }[]>('GET', issueEndpoints.issues(project), {
      client,
      searchParams: { labels: LOAD_LABEL, state: 'all', per_page: 100 },
      testCase: 'TC_ISSUE_L7_FIXTURE_CLEAN',
    });
    const iids = Array.isArray(page.body) ? page.body.map((issue) => issue.iid) : [];
    if (iids.length === 0) break;
    const results = await runWithConcurrency(iids, 5, (iid) =>
      requestManager.request('DELETE', issueEndpoints.issue(project, iid), {
        client,
        testCase: 'TC_ISSUE_L7_FIXTURE_CLEAN',
      }),
    );
    const deleted = results.filter((r) => r.status === 'fulfilled' && r.value.statusCode === 204).length;
    removed += deleted;
    if (deleted === 0) {
      process.exitCode = 1;
      break;
    }
  }
  await requestManager.request('DELETE', `projects/${project}/labels/${LOAD_LABEL}`, {
    client,
    testCase: 'TC_ISSUE_L7_FIXTURE_CLEAN',
  });
  console.log(`Removed ${removed} issues and the label ${LOAD_LABEL}`);
}

if (action === 'seed') await seed(Number(countArg));
else if (action === 'clean') await clean();
else throw new Error('Use: seed [count] or clean');
