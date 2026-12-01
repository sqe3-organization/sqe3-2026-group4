import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { logTestStep } from '@/core/logger.ts';
import { LabelSchema, type Label } from '@/domains/labels/label.schema.ts';
import {
  expectJson,
  LabelApiDouble,
  type LabelInput,
} from '@tests/support/labels-api-double.ts';

export class LabelsContractContext {
  readonly api = new LabelApiDouble();
  readonly runId = randomUUID();
  readonly labelName = `sqe3-label-${this.runId}`;
  readonly updatedName = `sqe3-label-updated-${this.runId}`;
  readonly color = '#FFAA00';
  readonly updatedColor = '#00AAFF';
  readonly description = 'API label test';
  readonly updatedDescription = 'Updated API label test';
  private readonly createdIds: number[] = [];

  constructor() {
    logTestStep('LABEL_SETUP', 'Initialized isolated Project labels context');
  }

  createLabel(input: LabelInput = {}): Label {
    logTestStep('LABEL_FIXTURE', 'Creating a generated label fixture');
    const response = this.api.create(
      {
        name: input.name ?? this.labelName,
        color: input.color ?? this.color,
        description: input.description ?? this.description,
        priority: input.priority ?? 0,
        archived: input.archived ?? false,
      },
      'manager',
    );
    expectJson(response, 201);
    const label = LabelSchema.parse(response.body);
    this.createdIds.push(label.id);
    return label;
  }

  forgetCreatedLabel(id: number): void {
    const index = this.createdIds.indexOf(id);
    if (index >= 0) this.createdIds.splice(index, 1);
  }

  cleanup(): void {
    for (const id of this.createdIds) {
      const response = this.api.delete(id, 'manager');
      expect([204, 404]).toContain(response.statusCode);
    }
    logTestStep('LABEL_TEARDOWN', 'Completed owned-label cleanup');
  }
}
