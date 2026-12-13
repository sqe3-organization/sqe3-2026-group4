import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { environment } from '@/core/env.ts';
import { logTestStep } from '@/core/logger.ts';
import { IssueContext, liveIssues } from '@tests/support/issues/issues.ts';

// In Lab 5 I wrote that deleting in batches would make the teardown faster
// but never measured it. This measures it on the real API: the same number
// of issues removed one by one and five at a time.
// Run it on demand: ISSUES_TEARDOWN_PERF=1 bun run test:issues:teardown-perf
const ROUNDS = 3;
const ISSUES_PER_ROUND = 5;

describe.skipIf(!liveIssues.ready || environment.issuesTeardownPerf !== '1')(
  'Issues teardown: one by one vs batches of 5',
  { tags: ['issues'], timeout: 120_000 },
  () => {
    const ctx = new IssueContext('perf');
    const timings: Record<string, number[]> = { serial: [], batched: [] };

    beforeAll(async () => {
      await ctx.init();
    });

    afterAll(async () => {
      await ctx.sweep();
      const avg = (list: number[]) => Math.round(list.reduce((a, b) => a + b, 0) / list.length);
      const lines = [
        `one by one: ${timings.serial?.join(', ')} ms (average ${avg(timings.serial ?? [])} ms)`,
        `batches of 5: ${timings.batched?.join(', ')} ms (average ${avg(timings.batched ?? [])} ms)`,
      ];
      for (const line of lines) {
        logTestStep('PERF_RESULT', line);
        console.log(line);
      }
    }, 120_000);

    async function createMany(round: number) {
      for (let i = 1; i <= ISSUES_PER_ROUND; i++) {
        const response = await ctx.create({ title: `Teardown timing ${round}.${i}` }, 'PERF_SETUP');
        expect(response.statusCode).toBe(201);
      }
    }

    for (let round = 1; round <= ROUNDS; round++) {
      it(`PERF_TEARDOWN round ${round}`, async () => {
        await createMany(round);
        const serial = await ctx.cleanupTracked('PERF_SERIAL', 1);
        expect(serial.failed).toEqual([]);
        timings.serial?.push(serial.durationMs);

        await createMany(round);
        const batched = await ctx.cleanupTracked('PERF_BATCHED', 5);
        expect(batched.failed).toEqual([]);
        timings.batched?.push(batched.durationMs);
      });
    }
  },
);
