import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LabelListSchema, LabelSchema } from '@/domains/labels/label.schema.ts';
import { expectError, expectJson } from '@tests/support/labels-api-double.ts';
import { LabelsContractContext } from '@tests/support/labels-contract-context.ts';

describe(
  'GitLab REST API v4 - Project labels (read)',
  { tags: ['labels', 'regression'] },
  () => {
    let context: LabelsContractContext;

    beforeEach(() => {
      context = new LabelsContractContext();
    });

    afterEach(() => {
      context.cleanup();
    });

    it(
      'TC_LABEL_GET_000: lists labels without a preconditioned resource',
      { tags: ['smoke', 'boundary'] },
      () => {
        const response = context.api.list();
        expectJson(response, 200);
        expect(LabelListSchema.parse(response.body)).toEqual([]);
      },
    );

    it('TC_LABEL_GET_001: applies search and one-item pagination', () => {
      context.createLabel();
      const response = context.api.list({
        search: context.labelName,
        perPage: 1,
      });

      expectJson(response, 200);
      expect(LabelListSchema.parse(response.body)).toHaveLength(1);
      expect(response.headers['x-per-page']).toBe('1');
    });

    it('TC_LABEL_GET_002: retrieves a label by its encoded title', () => {
      const label = context.createLabel();
      const response = context.api.get(encodeURIComponent(label.name));

      expectJson(response, 200);
      expect(LabelSchema.parse(response.body).id).toBe(label.id);
    });

    it('TC_LABEL_GET_003: returns 404 for a nonexistent label', () => {
      const response = context.api.get(
        encodeURIComponent(`ausente-${context.runId}`),
      );

      expectError(response, 404);
    });

    it('TC_LABEL_GET_004: filters only archived labels', () => {
      context.createLabel({
        name: `${context.labelName}-archived`,
        archived: true,
      });
      context.createLabel({
        name: `${context.labelName}-active`,
        archived: false,
      });
      const response = context.api.list({
        search: context.labelName,
        archived: true,
      });

      expectJson(response, 200);
      for (const label of LabelListSchema.parse(response.body))
        expect(label.archived).toBe(true);
    });
  },
);
