import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LabelSchema } from '@/domains/labels/label.schema.ts';
import { RequestManager, requestManager } from '@/core/request-manager.ts';
import {
  assertSoftly,
  throwSoftAssertionFailures,
} from '@/core/soft-assertions.ts';
import { expectError, expectJson } from '@tests/support/labels-api-double.ts';
import { LabelsContractContext } from '@tests/support/labels-contract-context.ts';
import { labelsDatasets } from '@tests/support/labels-datasets.ts';

describe(
  'GitLab REST API v4 - Project labels (update)',
  { tags: ['labels', 'regression'] },
  () => {
    let context: LabelsContractContext;

    beforeEach(() => {
      context = new LabelsContractContext();
    });

    afterEach(() => {
      context.cleanup();
    });

    it('TC_LABEL_PUT_001: updates color and description', () => {
      const label = context.createLabel();
      const response = context.api.update(
        label.id,
        {
          color: context.updatedColor,
          description: context.updatedDescription,
        },
        'manager',
      );

      expectJson(response, 200);
      expect(LabelSchema.parse(response.body)).toMatchObject({
        id: label.id,
        name: label.name,
        color: context.updatedColor,
        description: context.updatedDescription,
      });
    });

    it('TC_LABEL_PUT_002: renames a label and retrieves the new title', () => {
      const label = context.createLabel();
      const response = context.api.update(
        label.id,
        { new_name: context.updatedName },
        'manager',
      );

      expectJson(response, 200);
      expect(LabelSchema.parse(response.body).name).toBe(context.updatedName);
      expect(
        context.api.get(encodeURIComponent(context.updatedName)).statusCode,
      ).toBe(200);
      expect(
        context.api.get(encodeURIComponent(context.labelName)).statusCode,
      ).toBe(404);
    });

    it('TC_LABEL_PUT_003: rejects an empty update and preserves the label', () => {
      const label = context.createLabel();
      const response = context.api.update(label.id, {}, 'manager');

      expectError(response, 400);
      expect(LabelSchema.parse(context.api.get(label.id).body)).toMatchObject(
        label,
      );
    });

    it('TC_LABEL_PUT_004: rejects a negative priority without partial mutation', () => {
      const label = context.createLabel({ priority: 0 });
      const response = context.api.update(
        label.id,
        { color: context.updatedColor, priority: -1 },
        'manager',
      );

      expectError(response, 400);
      expect(LabelSchema.parse(context.api.get(label.id).body)).toMatchObject(
        label,
      );
    });

    it('TC_LABEL_PUT_005: protects mutation from a reader token', () => {
      const label = context.createLabel();
      const response = context.api.update(
        label.id,
        { color: context.updatedColor },
        'reader',
      );

      expectError(response, 403);
      expect(LabelSchema.parse(context.api.get(label.id).body)).toMatchObject(
        label,
      );
    });

    it('TC_LABEL_L4_001: uses the shared Singleton request manager', () => {
      expect(RequestManager.getInstance()).toBe(requestManager);
      expect(RequestManager.getInstance()).toBe(RequestManager.getInstance());
    });

    it('TC_LABEL_L4_003: exercises validated dynamic update datasets', () => {
      for (const variant of labelsDatasets.update) {
        const label = context.createLabel({
          name: `${context.labelName}-${variant.name}`,
        });
        const response = context.api.update(
          label.id,
          { color: variant.color, description: variant.description },
          'manager',
        );

        expectJson(response, 200);
        expect(LabelSchema.parse(response.body)).toMatchObject({
          id: label.id,
          color: variant.color,
          description: variant.description,
        });
      }
    });

    it('TC_LABEL_L6_001: collects soft assertions across the response contract', () => {
      const label = context.createLabel();
      const response = context.api.get(label.id);
      const parsed = LabelSchema.parse(response.body);
      const failures = assertSoftly([
        () => expect(response.statusCode).toBe(200),
        () => expect(parsed.id).toBe(label.id),
        () => expect(parsed.name).toBe(label.name),
        () => expect(parsed.archived).toBe(false),
      ]);

      throwSoftAssertionFailures(failures);
    });
  },
);
