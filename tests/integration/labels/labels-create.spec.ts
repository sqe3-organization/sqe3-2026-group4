import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LabelSchema } from '@/domains/labels/label.schema.ts';
import { expectError, expectJson } from '@tests/support/labels-api-double.ts';
import { LabelsContractContext } from '@tests/support/labels-contract-context.ts';
import { labelsDatasets } from '@tests/support/labels-datasets.ts';

describe(
  'GitLab REST API v4 - Project labels (create)',
  { tags: ['labels', 'regression'] },
  () => {
    let context: LabelsContractContext;

    beforeEach(() => {
      context = new LabelsContractContext();
    });

    afterEach(() => {
      context.cleanup();
    });

    it('TC_LABEL_POST_001: creates and retrieves a project label', () => {
      const label = context.createLabel();
      expect(label.name).toBe(context.labelName);
      expect(label.color).toBe(context.color);
      expect(label.description).toBe(context.description);
      expect(label.priority).toBe(0);

      const response = context.api.get(encodeURIComponent(context.labelName));
      expectJson(response, 200);
      expect(LabelSchema.parse(response.body)).toMatchObject(label);
    });

    it('TC_LABEL_POST_002: rejects creation without a name', () => {
      expectError(context.api.create({ color: context.color }, 'manager'), 400);
    });

    it('TC_LABEL_POST_003: rejects creation without a color', () => {
      expectError(
        context.api.create({ name: context.labelName }, 'manager'),
        400,
      );
    });

    it('TC_LABEL_POST_004: rejects creation with an invalid token', () => {
      const response = context.api.create(
        { name: context.labelName, color: context.color },
        'invalid',
      );

      expectError(response, 401);
      expect(context.api.list({ search: context.labelName }).body).toEqual([]);
    });

    it('TC_LABEL_POST_005: accepts priority zero and archived true', () => {
      const label = context.createLabel({ priority: 0, archived: true });

      expect(label.priority).toBe(0);
      expect(label.archived).toBe(true);
    });

    it('TC_LABEL_L4_002: exercises validated dynamic creation datasets', () => {
      for (const variant of labelsDatasets.create) {
        const label = context.createLabel({
          name: `${context.labelName}-${variant.name}`,
          color: variant.color,
          description: variant.description,
        });

        expect(label.color).toBe(variant.color);
        expect(label.description).toBe(variant.description);
      }
    });
  },
);
