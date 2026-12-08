import { expect } from 'vitest';
import {
  LabelErrorSchema,
  LabelListSchema,
  LabelSchema,
  type Label,
} from '@/domains/labels/label.schema.ts';
import type {
  LabelApi,
  LabelInput,
  LabelListOptions,
  LabelResponse,
  LabelToken,
} from '@tests/support/labels/labels-api.ts';

export type {
  LabelInput,
  LabelListOptions,
  LabelResponse,
  LabelToken,
} from '@tests/support/labels/labels-api.ts';

const jsonHeaders = { 'content-type': 'application/json' };

function json<T>(statusCode: number, body: T): LabelResponse<T> {
  return { statusCode, headers: jsonHeaders, body };
}

function noContent(statusCode: number): LabelResponse<string> {
  return { statusCode, headers: {}, body: '' };
}

function error(statusCode: number, message: string): LabelResponse<unknown> {
  return json(statusCode, { message });
}

export class LabelApiDouble implements LabelApi {
  private readonly labels = new Map<number, Label>();
  private nextId = 1;

  async create(
    input: LabelInput,
    token: LabelToken = 'manager',
  ): Promise<LabelResponse<unknown>> {
    const auth = this.authorizeMutation(token);
    if (auth) return auth;

    if (!input.name) return error(400, 'name is required');
    if (!input.color) return error(400, 'color is required');
    if (!this.validColor(input.color)) return error(400, 'color is invalid');
    if (input.priority !== undefined && input.priority < 0)
      return error(400, 'priority must be greater than or equal to zero');

    const label: Label = {
      id: this.nextId++,
      name: input.name,
      color: input.color,
      description: input.description ?? null,
      priority: input.priority ?? 0,
      archived: input.archived ?? false,
    };
    this.labels.set(label.id, label);
    return json(201, LabelSchema.parse(label));
  }

  async list(
    options: LabelListOptions = {},
    token: LabelToken = 'manager',
  ): Promise<LabelResponse<unknown>> {
    if (token === 'invalid') return error(401, 'Unauthorized');

    let rows = [...this.labels.values()];
    if (options.search)
      rows = rows.filter((label) => label.name.includes(options.search!));
    if (options.archived !== undefined)
      rows = rows.filter((label) => label.archived === options.archived);

    const perPage = (options.perPage ?? rows.length) || 1;
    return {
      ...json(200, LabelListSchema.parse(rows.slice(0, perPage))),
      headers: { ...jsonHeaders, 'x-per-page': String(perPage) },
    };
  }

  async get(
    identifier: number | string,
    token: LabelToken = 'manager',
  ): Promise<LabelResponse<unknown>> {
    if (token === 'invalid') return error(401, 'Unauthorized');
    const label = this.find(identifier);
    return label
      ? json(200, LabelSchema.parse(label))
      : error(404, 'Not Found');
  }

  async update(
    id: number,
    input: LabelInput & { new_name?: string },
    token: LabelToken = 'manager',
  ): Promise<LabelResponse<unknown>> {
    if (token === 'invalid') return error(401, 'Unauthorized');
    if (token === 'reader') return error(403, 'Forbidden');

    const current = this.labels.get(id);
    if (!current) return error(404, 'Not Found');
    const hasUpdate =
      input.new_name !== undefined ||
      input.color !== undefined ||
      input.description !== undefined ||
      input.priority !== undefined ||
      input.archived !== undefined;
    if (!hasUpdate)
      return error(
        400,
        'new_name, color, description, priority or archived is required',
      );
    if (input.color && !this.validColor(input.color))
      return error(400, 'color is invalid');
    if (input.priority !== undefined && input.priority < 0)
      return error(400, 'priority must be greater than or equal to zero');

    const updated: Label = {
      ...current,
      ...(input.new_name ? { name: input.new_name } : {}),
      ...(input.color ? { color: input.color } : {}),
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
      ...(input.archived !== undefined ? { archived: input.archived } : {}),
    };
    this.labels.set(id, updated);
    return json(200, LabelSchema.parse(updated));
  }

  async delete(
    id: number,
    token: LabelToken = 'manager',
  ): Promise<LabelResponse<string | unknown>> {
    const auth = this.authorizeMutation(token);
    if (auth) return auth;
    if (!this.labels.delete(id)) return error(404, 'Not Found');
    return noContent(204);
  }

  private find(identifier: number | string): Label | undefined {
    if (typeof identifier === 'number') return this.labels.get(identifier);
    return [...this.labels.values()].find(
      (label) => label.name === decodeURIComponent(identifier),
    );
  }

  private authorizeMutation(
    token: LabelToken,
  ): LabelResponse<unknown> | undefined {
    if (token === 'invalid') return error(401, 'Unauthorized');
    if (token === 'reader') return error(403, 'Forbidden');
    return undefined;
  }

  private validColor(value: string): boolean {
    return /^#[0-9a-f]{6}$/i.test(value) || /^[a-z]+$/i.test(value);
  }
}

export function expectJson<T>(
  response: LabelResponse<T>,
  status: number,
): void {
  expect(response.statusCode).toBe(status);
  if (status !== 204)
    expect(response.headers['content-type']).toContain('application/json');
}

export function expectError(
  response: LabelResponse<unknown>,
  status: number | number[],
): void {
  const expected = Array.isArray(status) ? status : [status];
  expect(expected).toContain(response.statusCode);
  expect(response.headers['content-type']).toContain('application/json');
  expect(LabelErrorSchema.safeParse(response.body).success).toBe(true);
}
