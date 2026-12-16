import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LabelSchema } from '@/domains/labels/label.schema.ts';
import { expectError, expectJson } from '@tests/support/labels/labels-api-double.ts';
import {
  expectColorMatches,
  LabelsContractContext,
} from '@tests/support/labels/labels-contract-context.ts';
import { labelsDatasets } from '@tests/support/labels/labels-datasets.ts';
import { skipIfGitLabRateLimited } from '@tests/support/gitlab-rate-limit.ts';

describe(
  'GitLab REST API v4 - Project labels (create)',
  { tags: ['labels', 'regression'] },
  () => {
    let context: LabelsContractContext;

    beforeEach(() => {
      context = new LabelsContractContext();
    });

    afterEach(async () => {
      await context.cleanup();
    });

    it('TC_LABEL_POST_001: creates and retrieves a project label', async () => {
      const label = await context.createLabel();
      expect(label.name).toBe(context.labelName);
      expectColorMatches(label.color, context.color);
      expect(label.description).toBe(context.description);
      expect(label.priority ?? 0).toBe(0);

      const response = await context.api.get(
        encodeURIComponent(context.labelName),
      );
      expectJson(response, 200);
      expect(LabelSchema.parse(response.body)).toMatchObject(label);
    });

    it('TC_LABEL_POST_002: rejects creation without a name', async () => {
      expectError(
        await context.api.create({ color: context.color }, 'manager'),
        400,
      );
    });

    it('TC_LABEL_POST_003: rejects creation without a color', async () => {
      expectError(
        await context.api.create({ name: context.labelName }, 'manager'),
        400,
      );
    });

    it('TC_LABEL_POST_004: rejects creation with an invalid token', async ({ skip }) => {
      const response = await context.api.create(
        { name: context.labelName, color: context.color },
        'invalid',
      );

      skipIfGitLabRateLimited(response.statusCode, skip);
      expectError(response, 401);
      const listed = await context.api.list({ search: context.labelName });
      expect(listed.body).toEqual([]);
    });

    it('TC_LABEL_POST_005: accepts priority zero and archived true', async () => {
      const label = await context.createLabel({ priority: 0, archived: true });

      expect(label.priority ?? 0).toBe(0);
      expect(label.archived).toBe(true);
    });

    it('TC_LABEL_L4_002: exercises validated dynamic creation datasets', async () => {
      for (const variant of labelsDatasets.create) {
        const label = await context.createLabel({
          name: `${context.labelName}-${variant.name}`,
          color: variant.color,
          description: variant.description,
        });

        expectColorMatches(label.color, variant.color);
        expect(label.description).toBe(variant.description);
      }
    });
  },
);
