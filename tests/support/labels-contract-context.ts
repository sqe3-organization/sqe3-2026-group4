import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { environment } from '@/core/env.ts';
import { logTestStep } from '@/core/logger.ts';
import { LabelSchema, type Label } from '@/domains/labels/label.schema.ts';
import type { LabelApi, LabelInput } from '@tests/support/labels-api.ts';
import { LiveLabelApi } from '@tests/support/labels-api.ts';
import {
  expectJson,
  LabelApiDouble,
} from '@tests/support/labels-api-double.ts';

const PLACEHOLDER_TOKEN_PREFIX = 'glpat-test-';

export function hasLiveLabelsCredentials(): boolean {
  const projectId = environment.gitlabLabelsProjectId;
  const token = environment.gitlabLabelsTokenEditor;
  return Boolean(
    projectId && token && !token.startsWith(PLACEHOLDER_TOKEN_PREFIX),
  );
}

export function expectColorMatches(actual: string, requested: string): void {
  if (requested.startsWith('#')) {
    expect(actual.toUpperCase()).toBe(requested.toUpperCase());
  } else {
    // The double echoes CSS names; GitLab normalizes "blue" to "#0000FF".
    expect(
      actual.toUpperCase() === requested.toUpperCase() ||
        /^#[0-9a-f]{6}$/i.test(actual),
    ).toBe(true);
  }
}

export class LabelsContractContext {
  readonly api: LabelApi;
  readonly isLive: boolean;
  readonly hasDistinctReaderToken: boolean;
  readonly runId = randomUUID();
  readonly labelName = `sqe3-label-${this.runId}`;
  readonly updatedName = `sqe3-label-updated-${this.runId}`;
  readonly color = '#FFAA00';
  readonly updatedColor = '#00AAFF';
  readonly description = 'API label test';
  readonly updatedDescription = 'Updated API label test';
  private readonly createdIds: number[] = [];

  constructor() {
    this.isLive = hasLiveLabelsCredentials();
    this.hasDistinctReaderToken = Boolean(
      environment.gitlabLabelsTokenReader &&
      environment.gitlabLabelsTokenReader !==
        environment.gitlabLabelsTokenEditor &&
      !environment.gitlabLabelsTokenReader.startsWith(PLACEHOLDER_TOKEN_PREFIX),
    );
    this.api = this.isLive
      ? new LiveLabelApi(
          environment.gitlabLabelsProjectId!,
          environment.gitlabLabelsTokenEditor!,
          environment.gitlabLabelsTokenReader,
        )
      : new LabelApiDouble();
    logTestStep(
      'LABEL_SETUP',
      this.isLive
        ? `Initialized live Project labels context for project ${environment.gitlabLabelsProjectId}`
        : 'Initialized isolated in-memory Project labels context (no writable labels project configured)',
    );
  }

  async createLabel(input: LabelInput = {}): Promise<Label> {
    logTestStep('LABEL_FIXTURE', 'Creating a generated label fixture');
    const response = await this.api.create(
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

  async cleanup(): Promise<void> {
    for (const id of this.createdIds) {
      const response = await this.api.delete(id, 'manager');
      expect([204, 404]).toContain(response.statusCode);
    }
    logTestStep('LABEL_TEARDOWN', 'Completed owned-label cleanup');
  }
}
