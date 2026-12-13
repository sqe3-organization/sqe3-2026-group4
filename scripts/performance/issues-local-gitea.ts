import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import got, { type Response } from 'got';
import { runWithConcurrency } from '@/core/concurrency.ts';
import { environment } from '@/core/env.ts';
import { runAtFixedRate, summarize, type LoadSample, type LoadSummary } from '@/core/load.ts';
import { requestManager } from '@/core/request-manager.ts';
import {
  ISSUE_LOAD_PROFILES,
  ISSUE_LOAD_VARIANTS,
  SEED_ISSUES,
  pageSize,
  selectProfiles,
  variantFor,
} from '@tests/support/issues/load-profiles.ts';

// Lab 7: the same Issues load profiles against a local Gitea, to compare a
// local application with GitLab.com. Gitea has an Issues API close to GitLab's
// (list with a page size, read one issue by number), so the four request types
// map one to one. Every request goes through the Request Manager, as in the
// GitLab spec, so both runs are measured the same way.
// Usage: bun run test:performance:issues:local [baseline|step|peak|all]
const baseUrl = environment.giteaBaseUrl ?? '';
const token = environment.giteaToken ?? '';
const repository = environment.giteaRepository ?? '';
if (!baseUrl || !token || !repository.includes('/')) {
  throw new Error('Set GITEA_BASE_URL, GITEA_TOKEN and GITEA_REPOSITORY (owner/name) in .env');
}
const profiles = selectProfiles(process.argv[2] ?? 'all');
if (profiles.length === 0) throw new Error('Choose baseline, step, peak or all');

const client = got.extend({
  prefixUrl: baseUrl,
  responseType: 'json',
  throwHttpErrors: false,
  timeout: { request: 30_000 },
  retry: { limit: 0 },
  headers: { Accept: 'application/json', Authorization: `token ${token}` },
});
const issuesPath = `repos/${repository}/issues`;
const send = (method: 'GET' | 'POST' | 'DELETE', endpoint: string, testCase: string, extra = {}) =>
  requestManager.request(method, endpoint, { client, testCase, ...extra });

// Fixture: the repository is used only for this run, so the lists return
// exactly the seeded issues.
const description = 'Load test fixture for Lab 7. '.repeat(20);
const seedStart = performance.now();
const created = await runWithConcurrency(
  Array.from({ length: SEED_ISSUES }, (_, index) => index + 1),
  3,
  (index) =>
    send('POST', issuesPath, 'TC_ISSUE_L7_LOCAL_SEED', {
      json: { title: `Lab 7 load fixture ${index}`, body: description },
    }),
);
const seedMs = Math.round(performance.now() - seedStart);
const seeded = created.flatMap((result) =>
  result.status === 'fulfilled' && result.value.statusCode === 201
    ? [(result.value.body as { number: number }).number]
    : [],
);
console.log(`Fixture: ${seeded.length} issues created in ${(seedMs / 1000).toFixed(1)} s`);

const results: Record<string, { run: object; summaries: LoadSummary[] }> = {};
try {
  if (seeded.length !== SEED_ISSUES) throw new Error('The fixture is incomplete, the run would not be comparable');
  for (const name of profiles) {
    const profile = ISSUE_LOAD_PROFILES[name];
    const samples: LoadSample[] = [];
    const run = await runAtFixedRate({
      ...profile,
      task: async (iteration) => {
        const variant = variantFor(iteration);
        const testCase = `TC_ISSUE_L7_LOCAL_${name.toUpperCase()}_${variant}`;
        const start = performance.now();
        let response: Response<unknown>;
        try {
          response =
            variant === 'DETAIL'
              ? await send('GET', `${issuesPath}/${seeded[iteration % seeded.length]}`, testCase)
              : await send('GET', issuesPath, testCase, {
                  searchParams: { type: 'issues', state: 'open', limit: pageSize(variant) },
                });
        } catch {
          samples.push({ variant, statusCode: 0, latencyMs: performance.now() - start, bytes: 0 });
          return;
        }
        samples.push({
          variant,
          statusCode: response.statusCode,
          latencyMs: performance.now() - start,
          bytes: response.rawBody?.length ?? 0,
          items: Array.isArray(response.body) ? response.body.length : 1,
          firstByteMs: response.timings?.phases.firstByte,
        });
      },
    });
    const summaries = ISSUE_LOAD_VARIANTS.map((variant) => summarize(variant, samples));
    results[name] = { run: { ...profile, ...run }, summaries };

    console.log(
      `\n${name}: ${profile.ratePerSecond} request(s)/s, ${run.started} requests in ` +
        `${(run.elapsedMs / 1000).toFixed(1)} s, dropped ${run.dropped}`,
    );
    console.table(
      Object.fromEntries(
        summaries.map((s) => [
          s.variant,
          {
            requests: s.requests,
            items: s.avgItems,
            KB: Number((s.avgBytes / 1024).toFixed(1)),
            'median ms': Number(s.medianMs.toFixed(1)),
            'p95 ms': Number(s.p95Ms.toFixed(1)),
            'errors %': s.errorRate,
          },
        ]),
      ),
    );
  }
} finally {
  const removed = await runWithConcurrency(seeded, 5, (number) =>
    send('DELETE', `${issuesPath}/${number}`, 'TC_ISSUE_L7_LOCAL_CLEAN'),
  );
  const deleted = removed.filter((r) => r.status === 'fulfilled' && r.value.statusCode === 204).length;
  console.log(`\nTeardown: ${deleted}/${seeded.length} issues deleted`);
}

const directory = resolve('reports/performance/issues');
mkdirSync(directory, { recursive: true });
const file = join(directory, `issues-load-local-gitea-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(
  file,
  JSON.stringify({ date: new Date().toISOString(), target: baseUrl, seededIssues: seeded.length, seedMs, profiles: results }, null, 2),
);
console.log(`Summary: ${file.replace(`${process.cwd()}/`, '')}`);
