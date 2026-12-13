import type { Got, Response } from 'got';
import { createGitLabClient } from '@/core/client.ts';
import { requestManager } from '@/core/request-manager.ts';
import { labelEndpoints } from '@/domains/labels/label.endpoints.ts';

export type LabelToken = 'manager' | 'reader' | 'invalid';

export type LabelInput = {
  name?: string;
  color?: string;
  description?: string;
  priority?: number;
  archived?: boolean;
};

export type LabelResponse<T> = {
  statusCode: number;
  headers: Record<string, string>;
  body: T;
};

export type LabelListOptions = {
  search?: string;
  archived?: boolean;
  perPage?: number;
};

/**
 * Common async surface used by the Labels integration suite. The live
 * implementation talks to GitLab through the shared RequestManager; the
 * in-memory double keeps the same shape for offline contract runs.
 */
export interface LabelApi {
  create(
    input: LabelInput,
    token?: LabelToken,
  ): Promise<LabelResponse<unknown>>;
  list(
    options?: LabelListOptions,
    token?: LabelToken,
  ): Promise<LabelResponse<unknown>>;
  get(
    identifier: number | string,
    token?: LabelToken,
  ): Promise<LabelResponse<unknown>>;
  update(
    id: number,
    input: LabelInput & { new_name?: string },
    token?: LabelToken,
  ): Promise<LabelResponse<unknown>>;
  delete(
    id: number,
    token?: LabelToken,
  ): Promise<LabelResponse<string | unknown>>;
}

export class LiveLabelApi implements LabelApi {
  private readonly projectId: string;
  private readonly clients: Record<LabelToken, Got>;

  constructor(projectId: string, editorToken: string, readerToken?: string) {
    this.projectId = projectId;
    this.clients = {
      manager: createGitLabClient({ token: editorToken }),
      reader: createGitLabClient({ token: readerToken || editorToken }),
      invalid: createGitLabClient({ token: 'invalid_token_xyz' }),
    };
  }

  async create(
    input: LabelInput,
    token: LabelToken = 'manager',
  ): Promise<LabelResponse<unknown>> {
    return this.toResponse(
      await requestManager.request(
        'POST',
        labelEndpoints.labels(this.projectId),
        {
          client: this.clients[token],
          json: input,
          testCase: 'LABEL_LIVE_CREATE',
        },
      ),
    );
  }

  async list(
    options: LabelListOptions = {},
    token: LabelToken = 'manager',
  ): Promise<LabelResponse<unknown>> {
    const params = new URLSearchParams();
    if (options.search) params.set('search', options.search);
    if (options.archived !== undefined)
      params.set('archived', String(options.archived));
    if (options.perPage !== undefined)
      params.set('per_page', String(options.perPage));
    const query = params.toString();

    return this.toResponse(
      await requestManager.request(
        'GET',
        `${labelEndpoints.labels(this.projectId)}${query ? `?${query}` : ''}`,
        {
          client: this.clients[token],
          testCase: 'LABEL_LIVE_LIST',
        },
      ),
    );
  }

  async get(
    identifier: number | string,
    token: LabelToken = 'manager',
  ): Promise<LabelResponse<unknown>> {
    return this.toResponse(
      await requestManager.request(
        'GET',
        labelEndpoints.label(this.projectId, identifier),
        {
          client: this.clients[token],
          testCase: 'LABEL_LIVE_GET',
        },
      ),
    );
  }

  async update(
    id: number,
    input: LabelInput & { new_name?: string },
    token: LabelToken = 'manager',
  ): Promise<LabelResponse<unknown>> {
    return this.toResponse(
      await requestManager.request(
        'PUT',
        labelEndpoints.label(this.projectId, id),
        {
          client: this.clients[token],
          json: input,
          testCase: 'LABEL_LIVE_UPDATE',
        },
      ),
    );
  }

  async delete(
    id: number,
    token: LabelToken = 'manager',
  ): Promise<LabelResponse<string | unknown>> {
    return this.toResponse(
      await requestManager.request(
        'DELETE',
        labelEndpoints.label(this.projectId, id),
        {
          client: this.clients[token],
          responseType: 'text',
          testCase: 'LABEL_LIVE_DELETE',
        },
      ),
    );
  }

  private toResponse<T>(response: Response<T | string>): LabelResponse<T> {
    return {
      statusCode: response.statusCode,
      headers: Object.fromEntries(
        Object.entries(response.headers).map(([key, value]) => [
          key,
          Array.isArray(value) ? value.join(', ') : String(value ?? ''),
        ]),
      ),
      body: response.body as T,
    };
  }
}
