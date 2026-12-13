import { readFileSync } from 'node:fs';
import Ajv, { type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';

// A reduced copy of GitLab's OpenAPI 3 document: only the paths we test and
// the component schemas they reference. scripts/contracts/issues-openapi.ts writes it.

export type JsonObject = Record<string, unknown>;

export interface OpenApiContract {
  'x-source'?: { url: string; fetchedAt: string; sha256: string };
  openapi?: string;
  paths: Record<string, Record<string, JsonObject>>;
  components: { schemas: Record<string, JsonObject> };
}

export const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function collectRefs(node: unknown, found: Set<string>): void {
  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, found);
    return;
  }
  if (!isObject(node)) return;
  for (const [key, value] of Object.entries(node)) {
    if (key === '$ref' && typeof value === 'string') {
      found.add(value.replace('#/components/schemas/', ''));
    } else {
      collectRefs(value, found);
    }
  }
}

// Keeps the given paths (only the HTTP operations) and every schema they
// reach through $ref, directly or through other schemas.
export function extractContract(spec: unknown, pathKeys: string[]): OpenApiContract {
  if (!isObject(spec) || !isObject(spec.paths) || !isObject(spec.components)) {
    throw new Error('The document does not look like an OpenAPI 3 file');
  }
  const allSchemas = (spec.components as JsonObject).schemas as Record<string, JsonObject>;
  const paths: OpenApiContract['paths'] = {};

  for (const key of pathKeys) {
    const item = (spec.paths as JsonObject)[key];
    if (!isObject(item)) throw new Error(`Path not found in the document: ${key}`);
    paths[key] = {};
    for (const method of HTTP_METHODS) {
      if (isObject(item[method])) paths[key][method] = item[method] as JsonObject;
    }
  }

  const pending = new Set<string>();
  collectRefs(paths, pending);
  const schemas: Record<string, JsonObject> = {};
  while (pending.size > 0) {
    const [name] = pending;
    pending.delete(name as string);
    if (!name || schemas[name]) continue;
    const schema = allSchemas[name];
    if (!schema) throw new Error(`Schema referenced but not defined: ${name}`);
    schemas[name] = schema;
    const inner = new Set<string>();
    collectRefs(schema, inner);
    for (const ref of inner) if (!schemas[ref]) pending.add(ref);
  }

  return { openapi: spec.openapi as string, paths, components: { schemas } };
}

export function loadContract(path: string): OpenApiContract {
  return JSON.parse(readFileSync(path, 'utf-8')) as OpenApiContract;
}

// GitLab's document never says which fields can be null and has no
// "required" lists, but the real API returns null for things like
// closed_at or milestone. Without this every live response fails.
// Each property becomes "its type or null", except the core fields we pass
// in `required`, which must be present and keep their real type.
export function relaxSchemas(
  schemas: Record<string, JsonObject>,
  required: Record<string, string[]> = {},
): Record<string, JsonObject> {
  const copy = structuredClone(schemas);
  for (const [name, schema] of Object.entries(copy)) {
    relaxObject(schema, new Set(required[name] ?? []));
  }
  return copy;
}

// Also goes into objects declared inline, like _links inside an issue
// (the first live run failed on _links.closed_as_duplicate_of = null).
function relaxObject(schema: JsonObject, strict: Set<string>): void {
  if (!isObject(schema.properties)) return;
  const properties = schema.properties as Record<string, JsonObject>;
  for (const [prop, definition] of Object.entries(properties)) {
    relaxObject(definition, new Set());
    if (isObject(definition.items)) relaxObject(definition.items as JsonObject, new Set());
    if (strict.has(prop)) continue;
    properties[prop] = { anyOf: [definition, { type: 'null' }] };
  }
  if (strict.size > 0) schema.required = [...strict];
}

export interface ContractResult {
  valid: boolean;
  errors: string[];
}

export class ContractValidator {
  private readonly ajv: Ajv;
  private readonly cache = new Map<string, ValidateFunction>();

  constructor(contract: OpenApiContract, required: Record<string, string[]> = {}) {
    this.ajv = new Ajv({ strict: false, allErrors: true });
    addFormats(this.ajv);
    this.ajv.addSchema({
      $id: 'contract',
      components: { schemas: relaxSchemas(contract.components.schemas, required) },
    });
  }

  validate(schemaName: string, body: unknown, options: { list?: boolean } = {}): ContractResult {
    const key = `${schemaName}:${options.list ? 'list' : 'item'}`;
    let check = this.cache.get(key);
    if (!check) {
      const ref = { $ref: `contract#/components/schemas/${schemaName}` };
      check = this.ajv.compile(options.list ? { type: 'array', items: ref } : ref);
      this.cache.set(key, check);
    }
    const valid = check(body) as boolean;
    const errors = (check.errors ?? []).map(
      (error) => `${error.instancePath || '(root)'} ${error.message ?? 'is invalid'}`,
    );
    return { valid, errors };
  }
}
