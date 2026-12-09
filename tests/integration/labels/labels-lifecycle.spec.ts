import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  LabelListSchema,
  LabelSchema,
} from '@/domains/labels/label.schema.ts';
import { expectError, expectJson } from '@tests/support/labels/labels-api-double.ts';
import {
  expectColorMatches,
  LabelsContractContext,
} from '@tests/support/labels/labels-contract-context.ts';

describe(
  'GitLab REST API v4 - Project labels (lifecycle)',
  { tags: ['labels', 'regression'] },
  () => {
    let context: LabelsContractContext;

    beforeEach(() => {
      context = new LabelsContractContext();
    });

    afterEach(async () => {
      await context.cleanup();
    });

    it('TC_LABEL_DELETE_001: deletes a label and confirms absence', async () => {
      const label = await context.createLabel();
      const response = await context.api.delete(label.id, 'manager');

      expect(response.statusCode).toBe(204);
      expect(response.body).toBe('');
      expect((await context.api.get(label.id)).statusCode).toBe(404);
      context.forgetCreatedLabel(label.id);
    });

    it('TC_LABEL_DELETE_002: rejects deletion of a nonexistent label', async () => {
      const response = await context.api.delete(999999, 'manager');
      if (context.isLive) {
        // GitLab returns an empty body with a JSON content type for this 404.
        expect(response.statusCode).toBe(404);
        expect(response.headers['content-type']).toContain('application/json');
      } else {
        expectError(response, 404);
      }
    });

    it(
      'TC_LABEL_E2E_001: completes create, read, update, filter and delete',
      { tags: ['e2e'] },
      async () => {
        const created = await context.createLabel({
          name: `${context.labelName}-e2e`,
        });
        expect(
          (await context.api.get(encodeURIComponent(created.name))).statusCode,
        ).toBe(200);

        const updated = await context.api.update(
          created.id,
          {
            new_name: `${context.updatedName}-e2e`,
            color: context.updatedColor,
            description: context.updatedDescription,
            priority: 0,
          },
          'manager',
        );
        expectJson(updated, 200);
        const updatedLabel = LabelSchema.parse(updated.body);
        expectColorMatches(updatedLabel.color, context.updatedColor);

        const filtered = await context.api.list({
          search: `${context.updatedName}-e2e`,
        });
        expectJson(filtered, 200);
        expect(LabelListSchema.parse(filtered.body)).toHaveLength(1);

        expect(
          (await context.api.delete(created.id, 'manager')).statusCode,
        ).toBe(204);
        expect((await context.api.get(created.id)).statusCode).toBe(404);
        context.forgetCreatedLabel(created.id);
      },
    );
  },
);
