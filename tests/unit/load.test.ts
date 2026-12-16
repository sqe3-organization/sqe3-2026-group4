import { describe, expect, it } from 'vitest';
import {
  percentile,
  retryAfterSeconds,
  runAtFixedRate,
  serverTimeMs,
  summarize,
  type LoadSample,
} from '@/core/load.ts';

const sample = (variant: string, latencyMs: number, statusCode = 200, extra: Partial<LoadSample> = {}): LoadSample => ({
  variant,
  statusCode,
  latencyMs,
  bytes: 100,
  ...extra,
});

describe('load helpers', { tags: ['functional'] }, () => {
  it('percentile uses the nearest rank', () => {
    const sorted = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
    expect(percentile(sorted, 50)).toBe(50);
    expect(percentile(sorted, 95)).toBe(100);
    expect(percentile(sorted, 90)).toBe(90);
    expect(percentile([7], 95)).toBe(7);
    expect(percentile([], 95)).toBeNaN();
  });

  it('summarize counts failures, 429 and status codes per variant', () => {
    const samples = [
      sample('LIST', 100, 200, { items: 20, serverMs: 40 }),
      sample('LIST', 300, 200, { items: 20, serverMs: 60 }),
      sample('LIST', 50, 429),
      sample('LIST', 900, 0),
      sample('DETAIL', 80),
    ];
    const summary = summarize('LIST', samples);
    expect(summary).toMatchObject({
      requests: 4,
      failed: 2,
      throttled: 1,
      errorRate: 50,
      minMs: 50,
      medianMs: 100,
      maxMs: 900,
      avgItems: 20,
      avgServerMs: 50,
      statusCodes: { '200': 2, '429': 1, '0': 1 },
    });
    expect(summarize('NONE', samples).requests).toBe(0);
  });

  it('reads X-Runtime and Retry-After headers', () => {
    expect(serverTimeMs('0.146430')).toBe(146.43);
    expect(serverTimeMs(undefined)).toBeUndefined();
    expect(serverTimeMs('abc')).toBeUndefined();
    expect(retryAfterSeconds('30')).toBe(30);
    const now = Date.parse('Tue, 05 Jan 2021 10:59:30 GMT');
    expect(retryAfterSeconds('Tue, 05 Jan 2021 11:00:00 GMT', now)).toBe(30);
    expect(retryAfterSeconds(undefined)).toBeUndefined();
  });

  it('runAtFixedRate keeps the rate and drops iterations when all slots are busy', async () => {
    const started: number[] = [];
    // 20 requests/s for half a second: one every 50 ms. Each takes 120 ms, so
    // with two slots some iterations find both busy and are dropped.
    const result = await runAtFixedRate({
      ratePerSecond: 20,
      durationSeconds: 0.5,
      maxInFlight: 2,
      task: async (iteration) => {
        started.push(iteration);
        await new Promise((resolve) => setTimeout(resolve, 120));
      },
    });

    expect(result.scheduled).toBe(10);
    expect(result.started + result.dropped).toBe(10);
    expect(result.dropped).toBeGreaterThan(0);
    expect(started).toHaveLength(result.started);
    expect(result.elapsedMs).toBeGreaterThanOrEqual(450);
  });

  it('runAtFixedRate stops when asked and rejects invalid options', async () => {
    let calls = 0;
    const result = await runAtFixedRate({
      ratePerSecond: 50,
      durationSeconds: 1,
      maxInFlight: 5,
      task: async () => {
        calls++;
      },
      shouldStop: () => calls >= 3,
    });
    expect(result.stoppedEarly).toBe(true);
    expect(result.started).toBe(3);
    await expect(
      runAtFixedRate({ ratePerSecond: 0, durationSeconds: 1, maxInFlight: 1, task: async () => {} }),
    ).rejects.toThrow('positive');
  });
});
