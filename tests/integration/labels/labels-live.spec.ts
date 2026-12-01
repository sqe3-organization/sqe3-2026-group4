import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createGitLabClient } from '@/core/client.ts';
import { logTestStep } from '@/core/logger.ts';
import { requestManager } from '@/core/request-manager.ts';
import { environment } from '@/core/env.ts';
import { labelEndpoints } from '@/domains/labels/label.endpoints.ts';
import { LabelListSchema, LabelSchema } from '@/domains/labels/label.schema.ts';

const hasLiveCredentials =
  Boolean(environment.gitlabProjectId) &&
  Boolean(environment.gitlabTokenEditor) &&
  !environment.gitlabTokenEditor?.startsWith('glpat-test-');

describe(
  'GitLab REST API v4 - Project labels (live)',
  { tags: ['labels', 'regression'] },
  () => {
    it.skipIf(!hasLiveCredentials)(
      'TC_LABEL_L6_LIVE_001: validates live Labels access and write permissions',
      async ({ skip }) => {
        const projectId = environment.gitlabProjectId!;
        const client = createGitLabClient({
          baseUrl: environment.gitlabBaseUrl,
          token: environment.gitlabTokenEditor,
        });
        const name = `sqe3-live-label-${randomUUID()}`;
        const updatedName = `${name}-updated`;
        let labelId: number | undefined;

        try {
          const listed = await requestManager.request<unknown[]>(
            'GET',
            labelEndpoints.labels(projectId),
            { client, testCase: 'TC_LABEL_L6_LIVE_001_LIST' },
          );
          expect(listed.statusCode).toBe(200);
          LabelListSchema.parse(listed.body);

          const created = await requestManager.request<unknown>(
            'POST',
            labelEndpoints.labels(projectId),
            {
              client,
              testCase: 'TC_LABEL_L6_LIVE_001_CREATE',
              json: {
                name,
                color: '#FFAA00',
                description: 'Live Lab 6 label',
              },
            },
          );
          expect([201, 403]).toContain(created.statusCode);
          if (created.statusCode === 403) {
            logTestStep(
              'TC_LABEL_L6_LIVE_001',
              'Live read passed; write permission is absent (GitLab 403)',
            );
            skip('The live token can read labels but cannot create them');
          }

          labelId = LabelSchema.pick({ id: true }).parse(created.body).id;
          LabelSchema.parse(created.body);

          const read = await requestManager.request<unknown>(
            'GET',
            labelEndpoints.label(projectId, labelId),
            { client, testCase: 'TC_LABEL_L6_LIVE_001_READ' },
          );
          expect(read.statusCode).toBe(200);
          expect(LabelSchema.parse(read.body).name).toBe(name);

          const updated = await requestManager.request<unknown>(
            'PUT',
            labelEndpoints.label(projectId, labelId),
            {
              client,
              testCase: 'TC_LABEL_L6_LIVE_001_UPDATE',
              json: {
                new_name: updatedName,
                description: 'Updated Live Lab 6 label',
              },
            },
          );
          expect(updated.statusCode).toBe(200);
          expect(LabelSchema.parse(updated.body).name).toBe(updatedName);
        } finally {
          if (labelId !== undefined) {
            await requestManager.request(
              'DELETE',
              labelEndpoints.label(projectId, labelId),
              {
                client,
                responseType: 'text',
                testCase: 'TC_LABEL_L6_LIVE_001_DELETE',
              },
            );
          }
        }
      },
    );
  },
);
