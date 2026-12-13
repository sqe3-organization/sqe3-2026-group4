import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import { DEFAULT_BASE_URL, environment } from '@/core/env.ts';
import { repositoryEndpoints } from '@/domains/repositories/repository.endpoints.ts';
import {
  runRepositoryLoad,
  type LoadRunReport,
  type RepositoryLoadProfile,
} from '@scripts/performance/repositories-load.ts';
import { LOOPBACK_BASE_URL, LOOPBACK_HOST } from '@tests/support/loopback.ts';

const VALID_PROFILES: readonly RepositoryLoadProfile[] = [
  'baseline',
  'comparison',
  'local',
  'rate-limit-429',
];

function startLocalServer(mode: 'local' | 'rate-limit-429'): Promise<{
  server: Server;
  baseUrl: string;
}> {
  const projectId = environment.gitlabProjectId || '86160682';
  const ref =
    environment.gitlabRepositoryRef ||
    'bee3de554beadc2569fc232da1b807d2f0d47d72';
  const readmeSha =
    environment.gitlabReadmeBlobSha ||
    '38475efa6b4cd07666eacc81bafcb9d9c5b4664a';
  const readmeContent =
    '# Laboratorio Semana 1\n\nLocal loopback fixture payload for Repositories load comparison.\n';
  const shallowTree = [
    {
      id: readmeSha,
      name: 'README.md',
      type: 'blob',
      path: 'README.md',
      mode: '100644',
    },
    {
      id: '1'.repeat(40),
      name: 'docs',
      type: 'tree',
      path: 'docs',
      mode: '040000',
    },
  ];
  const recursiveTree = [
    ...shallowTree,
    {
      id: '2'.repeat(40),
      name: 'activity-1.md',
      type: 'blob',
      path: 'docs/activity-1.md',
      mode: '100644',
    },
    {
      id: '3'.repeat(40),
      name: 'images',
      type: 'tree',
      path: 'docs/images',
      mode: '040000',
    },
    {
      id: '4'.repeat(40),
      name: 'diagram.png',
      type: 'blob',
      path: 'docs/images/diagram.png',
      mode: '100644',
    },
  ];
  const blobPayload = {
    sha: readmeSha,
    size: Buffer.byteLength(readmeContent, 'utf8'),
    encoding: 'base64',
    content: Buffer.from(readmeContent, 'utf8').toString('base64'),
  };

  const routes = new Map<string, { contentType: string; body: string }>([
    [
      `${repositoryEndpoints.tree(projectId)}?ref=${ref}&recursive=false`,
      {
        contentType: 'application/json',
        body: JSON.stringify(shallowTree),
      },
    ],
    [
      `${repositoryEndpoints.tree(projectId)}?ref=${ref}&recursive=true`,
      {
        contentType: 'application/json',
        body: JSON.stringify(recursiveTree),
      },
    ],
    [
      repositoryEndpoints.blob(projectId, readmeSha),
      {
        contentType: 'application/json',
        body: JSON.stringify(blobPayload),
      },
    ],
    [
      repositoryEndpoints.rawBlob(projectId, readmeSha),
      {
        contentType: 'text/plain; charset=utf-8',
        body: readmeContent,
      },
    ],
  ]);

  const server = createServer((req, res) => {
    if (mode === 'rate-limit-429') {
      res.writeHead(429, {
        'content-type': 'application/json',
        'retry-after': '30',
        'ratelimit-remaining': '0',
        'ratelimit-resettime': new Date(Date.now() + 30_000).toUTCString(),
        'x-request-id': 'local-429-probe',
      });
      res.end(JSON.stringify({ message: '429 Too Many Requests' }));
      return;
    }

    const key = req.url?.replace(/^\/api\/v4\//, '') ?? '';
    const match = routes.get(key);
    if (!match) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ message: '404 Not Found' }));
      return;
    }
    res.writeHead(200, { 'content-type': match.contentType });
    res.end(match.body);
  });

  return new Promise((resolveServer, rejectServer) => {
    server.once('error', rejectServer);
    server.listen(0, LOOPBACK_HOST, () => {
      const { port } = server.address() as AddressInfo;
      resolveServer({
        server,
        baseUrl: `${LOOPBACK_BASE_URL}:${port}/api/v4`,
      });
    });
  });
}

function formatReport(report: LoadRunReport): string {
  const lines = [
    `Repositories performance profile: ${report.profile}`,
    `Target: ${report.target}`,
    `Rate: ${report.ratePerSec} req/s | Duration: ${report.durationSec}s | Total requests: ${report.totalRequests}`,
    `Failed: ${report.failedRequests} | HTTP 429: ${report.rateLimitedCount} | Thresholds passed: ${report.thresholdsPassed}`,
  ];
  if (report.rateLimitDetails) {
    const d = report.rateLimitDetails;
    lines.push(
      `Aborted on HTTP 429 (${d.variant}): Retry-After=${d.retryAfter}, RateLimit-Remaining=${d.rateLimitRemaining}, RateLimit-ResetTime=${d.rateLimitResetTime}, X-Request-Id=${d.requestId}`,
    );
  }
  lines.push(
    '',
    'Variant          Reqs  Failed  Bytes   Min(ms)  Med(ms)  Avg(ms)  p95(ms)  Max(ms)',
    '---------------  ----  ------  ------  -------  -------  -------  -------  -------',
  );
  for (const v of report.variants) {
    lines.push(
      `${v.variant.padEnd(15)}  ${String(v.requests).padStart(4)}  ${String(v.failed).padStart(6)}  ${String(v.payloadBytes).padStart(6)}  ${v.minMs.toFixed(2).padStart(7)}  ${v.medianMs.toFixed(2).padStart(7)}  ${v.avgMs.toFixed(2).padStart(7)}  ${v.p95Ms.toFixed(2).padStart(7)}  ${v.maxMs.toFixed(2).padStart(7)}`,
    );
  }
  return `${lines.join('\n')}\n`;
}

if (import.meta.main) {
  const arg = (process.argv[2] ?? 'baseline') as RepositoryLoadProfile;
  if (!VALID_PROFILES.includes(arg)) {
    throw new Error(
      `Choose one of: ${VALID_PROFILES.join(', ')}. Received "${arg}".`,
    );
  }

  const projectId = environment.gitlabProjectId || '86160682';
  const ref =
    environment.gitlabRepositoryRef ||
    'bee3de554beadc2569fc232da1b807d2f0d47d72';
  const readmeBlobSha =
    environment.gitlabReadmeBlobSha ||
    '38475efa6b4cd07666eacc81bafcb9d9c5b4664a';
  const token = environment.gitlabRepositoriesToken?.trim() ?? '';

  const isLocal = arg === 'local' || arg === 'rate-limit-429';
  if (!isLocal && !token) {
    throw new Error(
      'Set GITLAB_REPOSITORIES_TOKEN in .env before running live Repositories load profiles.',
    );
  }

  const localHandle = isLocal ? await startLocalServer(arg) : undefined;
  const baseUrl =
    localHandle?.baseUrl ?? (environment.gitlabBaseUrl || DEFAULT_BASE_URL);
  const ratePerSec = arg === 'baseline' ? 5 : arg === 'rate-limit-429' ? 2 : 20;
  const durationSec = arg === 'rate-limit-429' ? 4 : 16;

  try {
    const report = await runRepositoryLoad({
      profile: arg,
      baseUrl,
      projectId,
      ref,
      readmeBlobSha,
      token: isLocal ? '' : token,
      ratePerSec,
      durationSec,
    });

    const root = resolve('reports/performance/repositories');
    mkdirSync(root, { recursive: true });
    const runDir = mkdtempSync(join(root, `${arg}-`));
    const summaryPath = join(runDir, 'summary.json');
    const logPath = join(runDir, 'performance.log');
    const output = formatReport(report);

    writeFileSync(summaryPath, `${JSON.stringify(report, null, 2)}\n`);
    writeFileSync(logPath, output);

    console.log(`Repositories performance summary: ${summaryPath}`);
    console.log(`Repositories performance log: ${logPath}\n`);
    console.log(output);

    if (!report.thresholdsPassed) {
      process.exitCode = 1;
    }
  } finally {
    if (localHandle) {
      await new Promise<void>((resolveClose, rejectClose) =>
        localHandle.server.close((error) =>
          error ? rejectClose(error) : resolveClose(),
        ),
      );
    }
  }
}
