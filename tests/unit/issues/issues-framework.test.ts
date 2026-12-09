import { describe, expect, it } from 'vitest';
import { runWithConcurrency } from '@/core/concurrency.ts';
import { readGitLabError } from '@/core/gitlab-error.ts';
import {
  describeBodyFields,
  describeQuery,
  describeResponseProps,
} from '@/core/traffic.ts';
import { splitCsvLine } from '@tests/support/issues/issues.ts';

// Utilities added in Lab 6 for the Issues suite. No network here: these run in CI.

describe('readGitLabError', () => {
  it('reads a plain message', () => {
    expect(readGitLabError(404, { message: '404 Issue Not Found' })).toEqual({
      status: 404,
      message: '404 Issue Not Found',
      fields: [],
    });
  });

  it('flattens field errors and keeps the field names', () => {
    const error = readGitLabError(400, {
      message: { title: ["can't be blank"], labels: ['is invalid', 'is too long'] },
    });
    expect(error?.message).toBe("title can't be blank; labels is invalid, is too long");
    expect(error?.fields).toEqual(['title', 'labels']);
  });

  it('reads the { error } shape used for missing or invalid parameters', () => {
    expect(readGitLabError(400, { error: 'state does not have a valid value' })).toEqual({
      status: 400,
      message: 'state does not have a valid value',
      fields: ['state'],
    });
  });

  it('returns nothing for a successful status', () => {
    expect(readGitLabError(201, { iid: 3 })).toBeUndefined();
  });

  it('copes with text bodies and unknown objects', () => {
    expect(readGitLabError(502, '  Bad Gateway ')?.message).toBe('Bad Gateway');
    expect(readGitLabError(500, '')?.message).toBe('HTTP 500');
    expect(readGitLabError(500, { detail: 'x' })?.message).toBe('HTTP 500');
    expect(readGitLabError(500, null)?.message).toBe('HTTP 500');
  });
});

describe('runWithConcurrency', () => {
  it('never runs more tasks at once than the limit and keeps the order', async () => {
    let running = 0;
    let peak = 0;
    const results = await runWithConcurrency([30, 10, 20, 5, 15, 25], 2, async (ms) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, ms));
      running--;
      return ms * 2;
    });
    expect(peak).toBe(2);
    expect(results.map((r) => (r.status === 'fulfilled' ? r.value : null))).toEqual([
      60, 20, 40, 10, 30, 50,
    ]);
  });

  it('records a failure without stopping the other tasks', async () => {
    const results = await runWithConcurrency([1, 2, 3], 3, async (n) => {
      if (n === 2) throw new Error('boom');
      return n;
    });
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
  });

  it('handles an empty list and rejects a bad limit', async () => {
    await expect(runWithConcurrency([], 5, async () => 1)).resolves.toEqual([]);
    await expect(runWithConcurrency([1], 0, async () => 1)).rejects.toThrow('positive integer');
  });
});

describe('traffic summaries for the run log', () => {
  it('describes the query from an object, a string or URLSearchParams', () => {
    expect(describeQuery({ state: 'opened', per_page: 1, confidential: false, skip: undefined })).toEqual({
      state: 'opened',
      per_page: '1',
      confidential: 'false',
    });
    expect(describeQuery('labels=a,b&page=2')).toEqual({ labels: 'a,b', page: '2' });
    expect(describeQuery(new URLSearchParams({ sort: 'asc' }))).toEqual({ sort: 'asc' });
    expect(describeQuery({})).toBeUndefined();
    expect(describeQuery(undefined)).toBeUndefined();
  });

  it('keeps body values short and ignores non-object bodies', () => {
    const fields = describeBodyFields({
      title: 'x'.repeat(50),
      confidential: true,
      labels: ['a', 'b'],
      empty: undefined,
    });
    expect(fields).toEqual({ confidential: 'true', labels: 'a,b', title: `${'x'.repeat(40)}...` });
    expect(describeBodyFields(['a'])).toBeUndefined();
    expect(describeBodyFields(null)).toBeUndefined();
    expect(describeBodyFields({})).toBeUndefined();
  });

  it('lists the response properties of an object or of the first list item', () => {
    expect(describeResponseProps({ iid: 1, title: 'a' })).toEqual(['iid', 'title']);
    expect(describeResponseProps([{ b: 1, a: 2 }])).toEqual(['a', 'b']);
    expect(describeResponseProps([])).toBeUndefined();
    expect(describeResponseProps('')).toBeUndefined();
  });
});

describe('splitCsvLine', () => {
  it('unescapes doubled quotes and keeps commas inside quotes', () => {
    expect(splitCsvLine('CSV_TC_002,"Special chars: & < > "" \' / \\","Escaping","security,encoding",false,201,x')).toEqual([
      'CSV_TC_002',
      'Special chars: & < > " \' / \\',
      'Escaping',
      'security,encoding',
      'false',
      '201',
      'x',
    ]);
  });

  it('keeps empty values', () => {
    expect(splitCsvLine('A,"",,400')).toEqual(['A', '', '', '400']);
  });
});
