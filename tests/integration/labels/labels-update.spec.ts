import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LabelSchema } from '@/domains/labels/label.schema.ts';
import { RequestManager, requestManager } from '@/core/request-manager.ts';
import {
  assertSoftly,
  throwSoftAssertionFailures,
} from '@/core/soft-assertions.ts';
import { expectError, expectJson } from '@tests/support/labels/labels-api-double.ts';
import {
  expectColorMatches,
  LabelsContractContext,
} from '@tests/support/labels/labels-contract-context.ts';
import { labelsDatasets } from '@tests/support/labels/labels-datasets.ts';

describe(
  'GitLab REST API v4 - Project labels (update)',
  { tags: ['labels', 'regression'] },
  () => {
    let context: LabelsContractContext;

    beforeEach(() => {
      context = new LabelsContractContext();
    });

    afterEach(async () => {
      await context.cleanup();
    });

    it('TC_LABEL_PUT_001: updates color and description', async () => {
      const label = await context.createLabel();
      const response = await context.api.update(
        label.id,
        {
          color: context.updatedColor,
          description: context.updatedDescription,
        },
        'manager',
      );

      expectJson(response, 200);
      const updated = LabelSchema.parse(response.body);
      expect(updated).toMatchObject({
        id: label.id,
        name: label.name,
        description: context.updatedDescription,
      });
      expectColorMatches(updated.color, context.updatedColor);
    });

    it('TC_LABEL_PUT_002: renames a label and retrieves the new title', async () => {
      const label = await context.createLabel();
      const response = await context.api.update(
        label.id,
        { new_name: context.updatedName },
        'manager',
      );

      expectJson(response, 200);
      expect(LabelSchema.parse(response.body).name).toBe(context.updatedName);
      expect(
        (await context.api.get(encodeURIComponent(context.updatedName)))
          .statusCode,
      ).toBe(200);
      expect(
        (await context.api.get(encodeURIComponent(context.labelName)))
          .statusCode,
      ).toBe(404);
    });

    it('TC_LABEL_PUT_003: rejects an empty update and preserves the label', async () => {
      const label = await context.createLabel();
      const response = await context.api.update(label.id, {}, 'manager');

      expectError(response, 400);
      expect(
        LabelSchema.parse((await context.api.get(label.id)).body),
      ).toMatchObject(label);
    });

    it('TC_LABEL_PUT_004: rejects a negative priority without partial mutation', async () => {
      const label = await context.createLabel({ priority: 0 });
      const response = await context.api.update(
        label.id,
        { priority: -1 },
        'manager',
      );

      // GitLab rejects this boundary with 400 or, on some deployments, 500.
      expectError(response, context.isLive ? [400, 500] : 400);
      const current = LabelSchema.parse(
        (await context.api.get(label.id)).body,
      );
      expect(current).toMatchObject(label);
      expectColorMatches(current.color, label.color);
    });

    it('TC_LABEL_PUT_005: protects mutation from a reader token', async () => {
      const label = await context.createLabel();
      const useReaderToken = !context.isLive || context.hasDistinctReaderToken;
      const token = useReaderToken ? 'reader' : 'invalid';
      const response = await context.api.update(
        label.id,
        { color: context.updatedColor },
        token,
      );

      expectError(response, useReaderToken ? 403 : 401);
      expect(
        LabelSchema.parse((await context.api.get(label.id)).body),
      ).toMatchObject(label);
    });

    it('TC_LABEL_L4_001: uses the shared Singleton request manager', () => {
      expect(RequestManager.getInstance()).toBe(requestManager);
      expect(RequestManager.getInstance()).toBe(RequestManager.getInstance());
    });

    it('TC_LABEL_L4_003: exercises validated dynamic update datasets', async () => {
      for (const variant of labelsDatasets.update) {
        const label = await context.createLabel({
          name: `${context.labelName}-${variant.name}`,
        });
        const response = await context.api.update(
          label.id,
          { color: variant.color, description: variant.description },
          'manager',
        );

        expectJson(response, 200);
        const updated = LabelSchema.parse(response.body);
        expect(updated).toMatchObject({
          id: label.id,
          description: variant.description,
        });
        expectColorMatches(updated.color, variant.color);
      }
    });

    it('TC_LABEL_L6_001: collects soft assertions across the response contract', async () => {
      const label = await context.createLabel();
      const response = await context.api.get(label.id);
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
