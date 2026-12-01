import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LabelListSchema } from '@/domains/labels/label.schema.ts';
import { expectError, expectJson } from '@tests/support/labels-api-double.ts';
import { LabelsContractContext } from '@tests/support/labels-contract-context.ts';

describe(
  'GitLab REST API v4 - Project labels (lifecycle)',
  { tags: ['labels', 'regression'] },
  () => {
    let context: LabelsContractContext;

    beforeEach(() => {
      context = new LabelsContractContext();
    });

    afterEach(() => {
      context.cleanup();
    });

    it('TC_LABEL_DELETE_001: deletes a label and confirms absence', () => {
      const label = context.createLabel();
      const response = context.api.delete(label.id, 'manager');

      expect(response.statusCode).toBe(204);
      expect(response.body).toBe('');
      expect(context.api.get(label.id).statusCode).toBe(404);
      context.forgetCreatedLabel(label.id);
    });

    it('TC_LABEL_DELETE_002: rejects deletion of a nonexistent label', () => {
      expectError(context.api.delete(999999, 'manager'), 404);
    });

    it(
      'TC_LABEL_E2E_001: completes create, read, update, filter and delete',
      { tags: ['e2e'] },
      () => {
        const created = context.createLabel({
          name: `${context.labelName}-e2e`,
        });
        expect(
          context.api.get(encodeURIComponent(created.name)).statusCode,
        ).toBe(200);

        const updated = context.api.update(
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

        const filtered = context.api.list({
          search: `${context.updatedName}-e2e`,
        });
        expectJson(filtered, 200);
        expect(LabelListSchema.parse(filtered.body)).toHaveLength(1);

        expect(context.api.delete(created.id, 'manager').statusCode).toBe(204);
        expect(context.api.get(created.id).statusCode).toBe(404);
        context.forgetCreatedLabel(created.id);
      },
    );
  },
);
