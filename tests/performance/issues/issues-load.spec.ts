import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import type { Response } from 'got';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runWithConcurrency } from '@/core/concurrency.ts';
import { environment } from '@/core/env.ts';
import {
  retryAfterSeconds,
  runAtFixedRate,
  serverTimeMs,
  summarize,
  type LoadSample,
  type LoadSummary,
} from '@/core/load.ts';
import { logTestStep } from '@/core/logger.ts';
import { IssueContext, liveIssues } from '@tests/support/issues/issues.ts';
import {
  ISSUE_LOAD_PROFILES,
  ISSUE_LOAD_VARIANTS as VARIANTS,
  P95_LIMIT_MS,
  SEED_ISSUES,
  pageSize,
  selectProfiles,
  variantFor,
} from '@tests/support/issues/load-profiles.ts';

// Lab 7: load test of the Issues API written with the framework's own tools
// (Vitest, Got and the RequestManager) instead of a separate load tool.
// Run it on demand: bun run test:performance:issues [baseline|step|peak|all]
const PROFILES = ISSUE_LOAD_PROFILES;
const selected = selectProfiles(environment.issuesLoadProfile);

describe.skipIf(!liveIssues.ready || selected.length === 0)(
  'Issues API load profiles',
  { tags: ['issues', 'performance'], timeout: 300_000 },
  () => {
    const ctx = new IssueContext('l7-load');
    const seeded: number[] = [];
    const results: Record<string, { run: unknown; summaries: LoadSummary[] }> = {};
    let seedMs = 0;

    beforeAll(async () => {
      await ctx.init();
      // Long enough that a page of 100 issues is clearly bigger than a page of 1.
      const description = 'Load test fixture for Lab 7. '.repeat(20);
      const start = performance.now();
      const created = await runWithConcurrency(
        Array.from({ length: SEED_ISSUES }, (_, index) => index + 1),
        3,
        (index) => ctx.create({ title: `Lab 7 load fixture ${index}`, description }, 'TC_ISSUE_L7_SEED'),
      );
      seedMs = Math.round(performance.now() - start);
      for (const result of created) {
        if (result.status === 'fulfilled' && result.value.statusCode === 201) {
          seeded.push((result.value.body as { iid: number }).iid);
        }
      }
      logTestStep('TC_ISSUE_L7_SEED', `Created ${seeded.length}/${SEED_ISSUES} issues in ${seedMs} ms`);
      expect(seeded.length).toBe(SEED_ISSUES);
    }, 300_000);

    afterAll(async () => {
      await ctx.sweep();
      const directory = resolve('reports/performance/issues');
      mkdirSync(directory, { recursive: true });
      const file = join(directory, `issues-load-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
      writeFileSync(
        file,
        JSON.stringify(
          { date: new Date().toISOString(), seededIssues: seeded.length, seedMs, p95LimitMs: P95_LIMIT_MS, profiles: results },
          null,
          2,
        ),
      );
      logTestStep('TC_ISSUE_L7_REPORT', `Summary saved in ${file}`);
    }, 300_000);

    for (const name of selected) {
      it(`TC_ISSUE_L7_LOAD_${name.toUpperCase()}: ${PROFILES[name].ratePerSecond} request(s)/s`, async () => {
        const profile = PROFILES[name];
        const samples: LoadSample[] = [];
        let throttle: Record<string, string | undefined> | undefined;
        let reportedGap = false;

        const send = async (iteration: number) => {
          const variant = variantFor(iteration);
          const testCase = `TC_ISSUE_L7_${name.toUpperCase()}_${variant}`;
          const start = performance.now();
          let response: Response<unknown>;
          try {
            if (variant === 'DETAIL') {
              const iid = seeded[iteration % seeded.length] as number;
              response = await ctx.get(iid, testCase);
            } else {
              const perPage = pageSize(variant);
              response = await ctx.list({ labels: ctx.runLabel, per_page: perPage, state: 'opened' }, testCase);
            }
          } catch {
            // Timeout or connection error: no HTTP status to record.
            samples.push({ variant, statusCode: 0, latencyMs: performance.now() - start, bytes: 0 });
            return;
          }
          const latencyMs = performance.now() - start;
          samples.push({
            variant,
            statusCode: response.statusCode,
            latencyMs,
            bytes: response.rawBody?.length ?? 0,
            items: Array.isArray(response.body) ? response.body.length : 1,
            serverMs: serverTimeMs(response.headers['x-runtime']),
            firstByteMs: response.timings?.phases.firstByte,
          });
          // A list must return every seeded issue up to per_page. When one is
          // missing, log which iid so the gap can be looked up in GitLab.
          if (variant === 'LIST_100' && Array.isArray(response.body) && !reportedGap) {
            const listed = new Set((response.body as { iid: number }[]).map((issue) => issue.iid));
            const missing = seeded.filter((iid) => !listed.has(iid));
            if (missing.length > 0) {
              reportedGap = true;
              logTestStep(testCase, `List by label is missing seeded issue(s): ${missing.join(', ')}`);
            }
          }
          if (response.statusCode === 429 && !throttle) {
            const headers = response.headers;
            throttle = {
              retryAfterSeconds: String(retryAfterSeconds(headers['retry-after']) ?? ''),
              rateLimitName: headers['ratelimit-name'] as string | undefined,
              rateLimitLimit: headers['ratelimit-limit'] as string | undefined,
              rateLimitResetTime: headers['ratelimit-resettime'] as string | undefined,
            };
            logTestStep(testCase, `GitLab answered 429, stopping the profile: ${JSON.stringify(throttle)}`);
          }
        };

        const run = await runAtFixedRate({ ...profile, task: send, shouldStop: () => throttle !== undefined });
        const summaries = VARIANTS.map((variant) => summarize(variant, samples));
        results[name] = { run: { ...profile, ...run, throttle }, summaries };

        logTestStep(
          `TC_ISSUE_L7_LOAD_${name.toUpperCase()}`,
          `${run.started} requests in ${Math.round(run.elapsedMs)} ms, dropped ${run.dropped}`,
        );

        expect.soft(throttle, 'GitLab rate-limited the profile').toBeUndefined();
        expect.soft(run.dropped, 'iterations dropped because maxInFlight was reached').toBe(0);
        for (const summary of summaries) {
          expect.soft(summary.errorRate, `${summary.variant} error rate`).toBe(0);
          expect.soft(summary.p95Ms, `${summary.variant} p95`).toBeLessThan(P95_LIMIT_MS);
          const perPage = pageSize(summary.variant as (typeof VARIANTS)[number]);
          expect.soft(summary.avgItems, `${summary.variant} items per response`).toBe(Math.min(perPage, seeded.length));
        }
      });
    }
  },
);
