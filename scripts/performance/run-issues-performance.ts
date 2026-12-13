import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { LoadSummary } from '@/core/load.ts';

// Runs the Issues load profiles with Vitest and prints the summary it saves.
// The profiles are skipped in the normal test run; this script turns them on
// through ISSUES_LOAD_PROFILE.
// Usage: bun run test:performance:issues [baseline|step|peak|all]
const profiles = ['baseline', 'step', 'peak', 'all'];
const profile = process.argv[2] ?? 'baseline';
if (!profiles.includes(profile)) {
  throw new Error(`Choose one of: ${profiles.join(', ')}`);
}

const directory = resolve('reports/performance/issues');
const before = existsSync(directory) ? new Set(readdirSync(directory)) : new Set<string>();

const child = Bun.spawn(
  ['bunx', 'vitest', 'run', 'tests/performance/issues/issues-load.spec.ts'],
  {
    env: { ...Bun.env, ISSUES_LOAD_PROFILE: profile },
    stdout: 'inherit',
    stderr: 'inherit',
  },
);
process.exitCode = await child.exited;

const file = existsSync(directory)
  ? readdirSync(directory).filter((name) => name.endsWith('.json') && !before.has(name)).sort().pop()
  : undefined;
if (!file) {
  console.log('No summary was saved. Check GITLAB_ISSUES_PROJECT_ID and GITLAB_ISSUES_TOKEN.');
} else {
  const report = JSON.parse(readFileSync(join(directory, file), 'utf8')) as {
    seededIssues: number;
    seedMs: number;
    profiles: Record<
      string,
      {
        run: { ratePerSecond: number; started: number; dropped: number; elapsedMs: number; throttle?: unknown };
        summaries: LoadSummary[];
      }
    >;
  };
  console.log(`Fixture: ${report.seededIssues} issues created in ${(report.seedMs / 1000).toFixed(1)} s`);
  for (const [name, { run, summaries }] of Object.entries(report.profiles)) {
    console.log(
      `\n${name}: ${run.ratePerSecond} request(s)/s, ${run.started} requests in ` +
        `${(run.elapsedMs / 1000).toFixed(1)} s, dropped ${run.dropped}` +
        (run.throttle ? `, stopped by HTTP 429 ${JSON.stringify(run.throttle)}` : ''),
    );
    console.table(
      Object.fromEntries(
        summaries.map((s) => [
          s.variant,
          {
            requests: s.requests,
            items: s.avgItems,
            KB: Number((s.avgBytes / 1024).toFixed(1)),
            'median ms': Math.round(s.medianMs),
            'p95 ms': Math.round(s.p95Ms),
            'server ms': Math.round(s.avgServerMs ?? Number.NaN),
            'errors %': s.errorRate,
          },
        ]),
      ),
    );
  }
  console.log(`\nSummary: reports/performance/issues/${file}`);
}
