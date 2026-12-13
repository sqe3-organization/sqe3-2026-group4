import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import { LabelListSchema, LabelSchema } from '@/domains/labels/label.schema.ts';
import { expectError, expectJson } from '@tests/support/labels/labels-api-double.ts';
import { LabelsContractContext } from '@tests/support/labels/labels-contract-context.ts';

describe(
  'GitLab REST API v4 - Project labels (read)',
  { tags: ['labels', 'regression'] },
  () => {
    let context: LabelsContractContext;
    let titleLookupContext: LabelsContractContext;
    let titleLookupLabel: Awaited<
      ReturnType<LabelsContractContext['createLabel']>
    >;

    beforeEach(() => {
      context = new LabelsContractContext();
    });

    afterEach(async () => {
      await context.cleanup();
    });

    describe('encoded label title lookup', () => {
      beforeAll(async () => {
        titleLookupContext = new LabelsContractContext();
        titleLookupLabel = await titleLookupContext.createLabel();
      });

      afterAll(async () => {
        await titleLookupContext.cleanup();
      });

      it('TC_LABEL_GET_002: retrieves a label by its encoded title', async () => {
        const response = await titleLookupContext.api.get(
          encodeURIComponent(titleLookupLabel.name),
        );

        expectJson(response, 200);
        expect(LabelSchema.parse(response.body).id).toBe(titleLookupLabel.id);
      });
    });

    it(
      'TC_LABEL_GET_000: lists labels without a preconditioned resource',
      { tags: ['smoke', 'boundary'] },
      async () => {
        const response = await context.api.list();
        expectJson(response, 200);
        const labels = LabelListSchema.parse(response.body);
        if (!context.isLive) expect(labels).toEqual([]);
      },
    );

    it('TC_LABEL_GET_001: applies search and one-item pagination', async () => {
      await context.createLabel();
      const response = await context.api.list({
        search: context.labelName,
        perPage: 1,
      });

      expectJson(response, 200);
      expect(LabelListSchema.parse(response.body)).toHaveLength(1);
      expect(response.headers['x-per-page']).toBe('1');
    });

    it('TC_LABEL_GET_003: returns 404 for a nonexistent label', async () => {
      const response = await context.api.get(
        encodeURIComponent(`ausente-${context.runId}`),
      );

      expectError(response, 404);
    });

    it('TC_LABEL_GET_004: filters only archived labels', async () => {
      await context.createLabel({
        name: `${context.labelName}-archived`,
        archived: true,
      });
      await context.createLabel({
        name: `${context.labelName}-active`,
        archived: false,
      });
      const response = await context.api.list({
        search: context.labelName,
        archived: true,
      });

      expectJson(response, 200);
      for (const label of LabelListSchema.parse(response.body))
        expect(label.archived).toBe(true);
    });
  },
);
