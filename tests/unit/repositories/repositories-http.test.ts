import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { createGitLabClient } from '@/core/client.ts';
import { requestManager } from '@/core/request-manager.ts';
import { repositoryEndpoints } from '@/domains/repositories/repository.endpoints.ts';
import {
  BlobSchema,
  GitLabErrorSchema,
  RepositoryProjectSchema,
  RepositoryTreeSchema,
} from '@/domains/repositories/repository.schema.ts';
import { LOOPBACK_BASE_URL, LOOPBACK_HOST } from '@tests/support/loopback.ts';
import { gitBlobSha } from '@tests/support/repositories/repositories.ts';

it('TC_REPO_HTTP_001: follows a repository tree entry to its blob over HTTP', async () => {
  const projectId = '42';
  const content = Buffer.from('# Repositories HTTP fixture\n');
  const sha = gitBlobSha(content);
  const responses = new Map<string, unknown>([
    [repositoryEndpoints.project(projectId), { default_branch: 'main', empty_repo: false }],
    [
      `${repositoryEndpoints.tree(projectId)}?ref=main`,
      [
        {
          id: sha,
          name: 'README.md',
          type: 'blob',
          path: 'README.md',
          mode: '100644',
        },
      ],
    ],
    [
      repositoryEndpoints.blob(projectId, sha),
      {
        sha,
        size: content.length,
        encoding: 'base64',
        content: content.toString('base64'),
      },
    ],
  ]);
  const server = createServer((request, response) => {
    const body =
      request.method === 'GET'
        ? responses.get(request.url?.replace(/^\/api\/v4\//, '') ?? '')
        : undefined;
    response.writeHead(body === undefined ? 404 : 200, {
      'content-type': 'application/json',
    });
    response.end(JSON.stringify(body ?? { message: '404 Not Found' }));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, LOOPBACK_HOST, resolve);
  });
  try {
    const { port } = server.address() as AddressInfo;
    const client = createGitLabClient({
      baseUrl: `${LOOPBACK_BASE_URL}:${port}/api/v4`,
      token: '',
    });
    const options = { client, testCase: 'TC_REPO_HTTP_001' };

    const project = await requestManager.request(
      'GET',
      repositoryEndpoints.project(projectId),
      options,
    );
    expect(project.statusCode).toBe(200);
    const { default_branch: ref } = RepositoryProjectSchema.parse(project.body);
    const tree = await requestManager.request(
      'GET',
      repositoryEndpoints.tree(projectId),
      {
        ...options,
        searchParams: { ref },
      },
    );
    expect(tree.statusCode).toBe(200);
    const [entry] = RepositoryTreeSchema.parse(tree.body);
    assert.ok(entry);
    expect(entry.path).toBe('README.md');

    const response = await requestManager.request(
      'GET',
      repositoryEndpoints.blob(projectId, entry.id),
      options,
    );
    expect(response.statusCode).toBe(200);
    const blob = BlobSchema.parse(response.body);
    const decoded = Buffer.from(blob.content, 'base64');
    expect(decoded).toEqual(content);
    expect(blob.sha).toBe(gitBlobSha(decoded));
    expect(blob.size).toBe(decoded.length);

    const missing = await requestManager.request(
      'GET',
      repositoryEndpoints.blob(projectId, '0'.repeat(40)),
      options,
    );
    expect(missing.statusCode).toBe(404);
    expect(GitLabErrorSchema.parse(missing.body).message).toBe('404 Not Found');
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

it('retries a repository file update after a transient 502 response', async () => {
  let attempts = 0;
  const server = createServer((request, response) => {
    attempts += 1;
    if (attempts === 1) {
      response.writeHead(502, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ message: 'Bad Gateway' }));
      return;
    }

    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ file_path: 'update.md' }));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, LOOPBACK_HOST, resolve);
  });

  try {
    const { port } = server.address() as AddressInfo;
    const client = createGitLabClient({
      baseUrl: `${LOOPBACK_BASE_URL}:${port}/api/v4`,
      token: '',
    }).extend({ retry: { limit: 2 } });
    const response = await requestManager.request(
      'PUT',
      'projects/42/repository/files/update.md',
      {
        client,
        json: { content: 'updated' },
        testCase: 'TC_REPO_CRUD_003',
      },
    );

    expect(response.statusCode).toBe(200);
    expect(attempts).toBe(2);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
