import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { labelEndpoints } from '@/domains/labels/label.endpoints.ts';
import {
  LabelErrorSchema,
  LabelListSchema,
  LabelSchema,
} from '@/domains/labels/label.schema.ts';
import {
  assertSoftly,
  throwSoftAssertionFailures,
} from '@/core/soft-assertions.ts';
import { createGitLabClient } from '@/core/client.ts';
import { RequestManager } from '@/core/request-manager.ts';
import { LOOPBACK_BASE_URL, LOOPBACK_HOST } from '@tests/support/loopback.ts';

describe('Labels domain: routes and response schemas', () => {
  it('builds collection and resource endpoints', () => {
    expect(labelEndpoints.labels('42')).toBe('projects/42/labels');
    expect(labelEndpoints.label('42', 7)).toBe('projects/42/labels/7');
    expect(labelEndpoints.label('42', 'priority one')).toBe(
      'projects/42/labels/priority%20one',
    );
  });

  it('validates a complete label response', () => {
    const parsed = LabelSchema.parse({
      id: 1,
      name: 'priority',
      color: '#FFAA00',
      description: null,
      priority: 0,
      archived: false,
      text_color: '#FFFFFF',
    });
    expect(parsed.priority).toBe(0);
  });

  it('rejects invalid label payloads', () => {
    expect(LabelSchema.safeParse({ id: 1, name: '' }).success).toBe(false);
    expect(LabelListSchema.safeParse({ not: 'a list' }).success).toBe(false);
    expect(LabelErrorSchema.parse({ message: 'Forbidden' }).message).toBe(
      'Forbidden',
    );
  });
});

describe('Soft assertions', () => {
  it('reports every failure and lets the caller continue', () => {
    const failures = assertSoftly([
      () => expect(1).toBe(2),
      () => expect('a').toBe('b'),
      () => expect(true).toBe(true),
    ]);

    expect(failures).toHaveLength(2);
    expect(() => throwSoftAssertionFailures(failures)).toThrow(
      'Soft assertions failed (2)',
    );
  });

  it('does not throw when all assertions pass', () => {
    expect(() =>
      throwSoftAssertionFailures(
        assertSoftly([
          () => expect(1).toBe(1),
          () => expect('ok').toBe('ok'),
        ]),
      ),
    ).not.toThrow();
  });
});

describe('Labels API end-to-end loopback', () => {
  it('dispatches an HTTP GET and validates the response schema', async () => {
    const server = createServer((request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify([
          {
            id: 11,
            name: 'e2e-label',
            color: '#12AB34',
            description: 'Loopback API response',
            priority: 0,
            archived: false,
          },
        ]),
      );
    });

    await new Promise<void>((resolve) =>
      server.listen(0, LOOPBACK_HOST, resolve),
    );
    const address = server.address() as AddressInfo;

    try {
      const client = createGitLabClient({
        baseUrl: `${LOOPBACK_BASE_URL}:${address.port}/api/v4/`,
        token: 'loopback-placeholder',
      });
      const response = await RequestManager.getInstance().request<unknown[]>(
        'GET',
        labelEndpoints.labels('42'),
        { client, testCase: 'UNIT_LABEL_E2E_001' },
      );

      expect(response.statusCode).toBe(200);
      expect(LabelListSchema.parse(response.body)).toMatchObject([
        { id: 11, name: 'e2e-label', priority: 0 },
      ]);
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});
