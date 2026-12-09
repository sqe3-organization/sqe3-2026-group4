import { mkdirSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createGitLabClient } from '@/core/client.ts';
import { environment, resolveGitLabToken } from '@/core/env.ts';
import { labelEndpoints } from '@/domains/labels/label.endpoints.ts';
import { requestManager } from '@/core/request-manager.ts';
import { runWithConcurrency } from '@/core/concurrency.ts';
import {
  formatLoadTable,
  startLabelsMockServer,
  summarizeLoad,
  type LoadSample,
} from '@tests/support/labels-load.ts';

// Lab 7 · Alexis — Labels load probe.
//
// Sends the Project labels read over real HTTP at increasing concurrency and
// records latency percentiles, throughput and HTTP 429 answers. Two targets:
//
//   mock   a local HTTP server (labels-shaped responses). Proves the harness
//          and gives the "local application" baseline.
//   gitlab the configured GitLab project (cloud). Read-only, small by default.
//
// Run: bun run test:labels:perf -- --target mock --concurrency 1,5,10
// Docs: wiki/labs/l7/l7_alexis.md

const { values } = parseArgs({
  options: {
    target: { type: 'string', default: 'mock' },
    requests: { type: 'string', default: '30' },
    concurrency: { type: 'string', default: '1,5,10' },
    shape: {
      type: 'string',
      default: 'list',
      description: 'list | filtered | page1',
    },
    latency: { type: 'string', default: '0' },
    'rate-limit': {
      type: 'string',
      default: '0',
      description: 'mock only: answer 429 on every Nth request',
    },
    project: {
      type: 'string',
      description: 'gitlab only: override the project id',
    },
    'token-var': {
      type: 'string',
      default: 'editor',
      description: 'gitlab only: editor | reader',
    },
    'stop-on-429': { type: 'boolean', default: true },
  },
  allowPositionals: false,
});

const target = values.target;
const requestsPerLevel = Number(values.requests);
const levels = String(values.concurrency)
  .split(',')
  .map((level) => Number(level.trim()))
  .filter((level) => Number.isInteger(level) && level > 0);
const shape = String(values.shape);
const stopOn429 = values['stop-on-429'];

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

if (!['mock', 'gitlab'].includes(target ?? '')) {
  fail('--target must be "mock" or "gitlab".');
}
if (!Number.isInteger(requestsPerLevel) || requestsPerLevel < 1) {
  fail('--requests must be a positive integer.');
}
if (levels.length === 0) {
  fail('--concurrency must be a comma-separated list of positive integers.');
}
if (!['list', 'filtered', 'page1'].includes(shape)) {
  fail('--shape must be "list", "filtered" or "page1".');
}

const query = new URLSearchParams();
if (shape === 'filtered') query.set('search', 'sqe3-load-probe-with-no-match');
if (shape === 'page1') query.set('per_page', '1');
const endpoint = `${labelEndpoints.labels('{project}')}${
  query.toString() ? `?${query.toString()}` : ''
}`;

async function runLevel(
  concurrency: number,
  request: (index: number) => Promise<LoadSample>,
): Promise<{ summary: ReturnType<typeof summarizeLoad>; samples: LoadSample[] }> {
  const indexes = Array.from({ length: requestsPerLevel }, (_, index) => index);
  const samples: LoadSample[] = [];
  const start = performance.now();
  const results = await runWithConcurrency(indexes, concurrency, request);
  const elapsedMs = performance.now() - start;

  for (const result of results) {
    if (result.status === 'fulfilled') {
      samples.push(result.value);
    } else {
      samples.push({ statusCode: 0, durationMs: 0 });
    }
  }

  return { summary: summarizeLoad(samples, elapsedMs), samples };
}

async function main(): Promise<void> {
  let baseUrl = '';
  let project = 'load';
  let client;
  let closeMock: (() => Promise<void>) | undefined;

  if (target === 'mock') {
    const mock = await startLabelsMockServer({
      latencyMs: Number(values.latency),
      rateLimitEvery: Number(values['rate-limit']),
    });
    baseUrl = mock.baseUrl;
    closeMock = mock.close;
    client = createGitLabClient({ baseUrl, token: 'labels-load-probe' });
  } else {
    project =
      values.project ||
      environment.gitlabLabelsProjectId ||
      environment.gitlabProjectId ||
      fail(
        'Set GITLAB_LABELS_PROJECT_ID (or GITLAB_PROJECT_ID) or pass --project to run against GitLab.',
      );
    const token =
      values['token-var'] === 'reader'
        ? (environment.gitlabLabelsTokenReader ??
          environment.gitlabTokenReader ??
          '')
        : (environment.gitlabLabelsTokenEditor ?? resolveGitLabToken());
    if (!token) {
      fail(
        'No GitLab token found. Set GITLAB_LABELS_TOKEN_EDITOR or GITLAB_TOKEN_EDITOR, or use --token-var reader with a reader token.',
      );
    }
    baseUrl = environment.gitlabBaseUrl || 'https://gitlab.com/api/v4';
    client = createGitLabClient({ baseUrl, token });
  }

  const resolvedEndpoint = endpoint.replace('{project}', String(project));
  const rows: {
    shape: string;
    concurrency: number;
    summary: ReturnType<typeof summarizeLoad>;
  }[] = [];
  let rateLimitSignal: { retryAfter?: string; remaining?: string } | undefined;
  let stoppedEarly = false;

  console.log(
    `Labels load probe: target=${target} shape=${shape} requests/level=${requestsPerLevel} levels=${levels.join(',')}`,
  );

  for (const level of levels) {
    const { summary, samples } = await runLevel(level, async () => {
      const start = performance.now();
      try {
        const response = await requestManager.request<unknown>('GET', resolvedEndpoint, {
          client,
          testCase: 'LABELS_LOAD',
        });
        return {
          statusCode: response.statusCode,
          durationMs: Math.round(performance.now() - start),
          retryAfter: response.headers['retry-after'] as string | undefined,
          rateLimitRemaining: response.headers['ratelimit-remaining'] as
            | string
            | undefined,
        };
      } catch {
        return {
          statusCode: 0,
          durationMs: Math.round(performance.now() - start),
        };
      }
    });

    rows.push({ shape, concurrency: level, summary });
    const throttled = samples.find((sample) => sample.statusCode === 429);
    if (throttled && !rateLimitSignal) {
      rateLimitSignal = {
        retryAfter: throttled.retryAfter,
        remaining: throttled.rateLimitRemaining,
      };
    }
    console.log(
      `  concurrency ${level}: ${summary.throughputPerSecond} req/s, p50 ${summary.p50Ms} ms, p95 ${summary.p95Ms} ms, 429 ${summary.rateLimited}`,
    );

    if (summary.rateLimited > 0 && stopOn429) {
      stoppedEarly = true;
      console.warn(
        '  HTTP 429 received. Remaining levels were not run (--stop-on-429 default).',
      );
      break;
    }
  }

  const table = formatLoadTable(rows);
  const generatedAt = new Date().toISOString();
  const reportRoot = resolve('reports/perf');
  mkdirSync(reportRoot, { recursive: true });
  const stamp = generatedAt.replace(/[:.]/g, '-');
  const jsonPath = join(reportRoot, `labels-load-${stamp}.json`);
  const markdownPath = join(reportRoot, `labels-load-${stamp}.md`);
  const host = (() => {
    try {
      return new URL(baseUrl).host;
    } catch {
      return baseUrl;
    }
  })();

  const notes = [
    `# Labels load probe — ${generatedAt}`,
    '',
    `- Target: **${target}** (${host})`,
    `- Project id: \`${project}\``,
    `- Request shape: \`${shape}\` — \`GET /projects/{id}/labels${query.toString() ? `?${query.toString()}` : ''}\``,
    `- Requests per level: ${requestsPerLevel}`,
    `- Concurrency levels: ${levels.join(', ')}`,
    target === 'mock' ? `- Simulated application delay: ${values.latency} ms` : '',
    `- Node.js: ${process.version} on ${process.platform}`,
    stoppedEarly ? '- A 429 stopped the run before all levels completed.' : '',
    rateLimitSignal
      ? `- Observed 429 headers: Retry-After=\`${rateLimitSignal.retryAfter ?? 'absent'}\`, RateLimit-Remaining=\`${rateLimitSignal.remaining ?? 'absent'}\``
      : '',
    '',
    table,
    '',
  ].filter(Boolean);

  writeFileSync(markdownPath, `${notes.join('\n')}\n`);
  writeFileSync(
    jsonPath,
    `${JSON.stringify(
      {
        generatedAt,
        target,
        host,
        project: String(project),
        shape,
        endpoint: resolvedEndpoint,
        requestsPerLevel,
        levels,
        latencyMs: Number(values.latency),
        stoppedEarly,
        rateLimitSignal,
        rows: rows.map(({ shape: rowShape, concurrency, summary }) => ({
          shape: rowShape,
          concurrency,
          summary,
        })),
      },
      null,
      2,
    )}\n`,
  );

  console.log(`\n${table}\n`);
  console.log(`Reports: ${markdownPath}`);
  if (closeMock) await closeMock();
}

await main();
