import type { JsonObject, OpenApiContract } from '@/core/openapi-contract.ts';

// API coverage with the ten criteria of Martin-Lopez, Segura and Ruiz-Cortes
// (2019): what the tests sent and received, compared with what the OpenAPI
// document says the API offers. The input is the HTTP_REQUEST lines of a run log.

export interface TrafficEntry {
  method: string;
  statusCode: number;
  endpoint?: string;
  testCase?: string;
  query?: Record<string, string>;
  bodyFields?: Record<string, string>;
  contentType?: string;
  responseProps?: string[];
}

export interface Criterion {
  id: string;
  name: string;
  covered: number;
  total: number;
  missing: string[];
}

export interface FlowDefinition {
  name: string;
  steps: string[]; // operation keys such as "POST /api/v4/projects/{id}/issues"
}

export interface CoverageResult {
  criteria: Criterion[];
  tcl: number;
  matched: number;
  unmatched: number;
  undocumentedStatus: string[];
}

interface Operation {
  key: string;
  path: string;
  method: string;
  pattern: RegExp;
  parameters: { name: string; values?: string[] }[];
  requestContentTypes: string[];
  statuses: string[];
  responseContentTypes: string[];
  responseProps: string[];
}

// Criteria needed for each Test Coverage Level, in order (TCL1..TCL7).
const TCL_LEVELS = [
  ['paths'],
  ['operations'],
  ['request-content', 'response-content'],
  ['parameters', 'status-classes'],
  ['parameter-values', 'status-codes'],
  ['response-props'],
  ['flows'],
];

function resolveRef(contract: OpenApiContract, node: unknown): JsonObject | undefined {
  if (!node || typeof node !== 'object') return undefined;
  const ref = (node as JsonObject).$ref;
  if (typeof ref === 'string') {
    return contract.components.schemas[ref.replace('#/components/schemas/', '')];
  }
  return node as JsonObject;
}

function enumValues(schema: JsonObject | undefined): string[] | undefined {
  if (!schema) return undefined;
  if (Array.isArray(schema.enum)) {
    return (schema.enum as unknown[]).map(String).filter((v) => v !== '');
  }
  if (schema.type === 'boolean') return ['true', 'false'];
  return undefined;
}

export function buildOperations(contract: OpenApiContract): Operation[] {
  const operations: Operation[] = [];
  for (const [path, item] of Object.entries(contract.paths)) {
    const pattern = new RegExp(
      `^${path.replace(/\{[^}]+\}/g, '[^/]+').replace(/^\/api\/v4\//, '')}$`,
    );
    for (const [method, op] of Object.entries(item)) {
      const parameters = ((op.parameters as JsonObject[] | undefined) ?? []).map((p) => ({
        name: String(p.name),
        values: enumValues(p.schema as JsonObject | undefined),
      }));
      const requestBody = (op.requestBody as JsonObject | undefined)?.content as
        | Record<string, JsonObject>
        | undefined;
      for (const media of Object.values(requestBody ?? {})) {
        const schema = resolveRef(contract, media.schema);
        const props = (schema?.properties ?? {}) as Record<string, JsonObject>;
        for (const [name, definition] of Object.entries(props)) {
          parameters.push({ name, values: enumValues(definition) });
        }
      }

      const responses = (op.responses ?? {}) as Record<string, JsonObject>;
      const responseContentTypes = new Set<string>();
      const responseProps = new Set<string>();
      for (const [code, response] of Object.entries(responses)) {
        const content = (response.content ?? {}) as Record<string, JsonObject>;
        for (const [type, media] of Object.entries(content)) {
          responseContentTypes.add(type);
          if (!code.startsWith('2')) continue;
          let schema = resolveRef(contract, media.schema);
          if (schema?.type === 'array') schema = resolveRef(contract, schema.items);
          for (const prop of Object.keys((schema?.properties ?? {}) as object)) {
            responseProps.add(prop);
          }
        }
      }

      operations.push({
        key: `${method.toUpperCase()} ${path}`,
        path,
        method: method.toUpperCase(),
        pattern,
        parameters,
        requestContentTypes: Object.keys(requestBody ?? {}),
        statuses: Object.keys(responses),
        responseContentTypes: [...responseContentTypes],
        responseProps: [...responseProps],
      });
    }
  }
  return operations;
}

export function matchOperation(operations: Operation[], entry: TrafficEntry): Operation | undefined {
  if (!entry.endpoint) return undefined;
  const endpoint = entry.endpoint.replace(/^\/+/, '').replace(/\?.*$/, '');
  return operations.find(
    (op) => op.method === entry.method.toUpperCase() && op.pattern.test(endpoint),
  );
}

function criterion(id: string, name: string, expected: string[], seen: Set<string>): Criterion {
  const missing = expected.filter((item) => !seen.has(item));
  return { id, name, covered: expected.length - missing.length, total: expected.length, missing };
}

// A flow counts when one test case sent its operations in that order
// (other requests in between are allowed).
function containsInOrder(sequence: string[], steps: string[]): boolean {
  let index = 0;
  for (const key of sequence) {
    if (key === steps[index]) index++;
    if (index === steps.length) return true;
  }
  return false;
}

export function computeCoverage(
  contract: OpenApiContract,
  entries: TrafficEntry[],
  flows: FlowDefinition[] = [],
): CoverageResult {
  const operations = buildOperations(contract);
  const seen = {
    paths: new Set<string>(),
    operations: new Set<string>(),
    parameters: new Set<string>(),
    values: new Set<string>(),
    requestContent: new Set<string>(),
    responseContent: new Set<string>(),
    classes: new Set<string>(),
    codes: new Set<string>(),
    props: new Set<string>(),
    flows: new Set<string>(),
  };
  const undocumented = new Set<string>();
  const byTestCase = new Map<string, string[]>();
  let matched = 0;
  let unmatched = 0;

  for (const entry of entries) {
    const op = matchOperation(operations, entry);
    if (!op) {
      unmatched++;
      continue;
    }
    matched++;
    seen.paths.add(op.path);
    seen.operations.add(op.key);

    const sent: Record<string, string> = { ...entry.query, ...entry.bodyFields };
    for (const parameter of op.parameters) {
      const inPath = op.path.includes(`{${parameter.name}}`);
      const raw = Object.keys(sent).find((name) => name.replace(/\[\]$/, '') === parameter.name);
      if (inPath || raw !== undefined) seen.parameters.add(`${op.key} ${parameter.name}`);
      if (raw !== undefined && parameter.values) {
        for (const value of String(sent[raw]).split(',')) {
          if (parameter.values.includes(value)) {
            seen.values.add(`${op.key} ${parameter.name}=${value}`);
          }
        }
      }
    }

    if (entry.bodyFields && op.requestContentTypes.includes('application/json')) {
      seen.requestContent.add(`${op.key} application/json`);
    }
    const type = entry.contentType?.split(';')[0]?.trim();
    if (type && op.responseContentTypes.includes(type)) {
      seen.responseContent.add(`${op.key} ${type}`);
    }

    const code = String(entry.statusCode);
    if (op.statuses.includes(code)) seen.codes.add(`${op.key} ${code}`);
    else undocumented.add(`${op.key} ${code}`);
    seen.classes.add(`${op.key} ${code[0]}XX`);

    if (code.startsWith('2')) {
      for (const prop of entry.responseProps ?? []) seen.props.add(`${op.key} ${prop}`);
    }

    if (entry.testCase) {
      const list = byTestCase.get(entry.testCase) ?? [];
      list.push(op.key);
      byTestCase.set(entry.testCase, list);
    }
  }

  for (const flow of flows) {
    for (const sequence of byTestCase.values()) {
      if (containsInOrder(sequence, flow.steps)) {
        seen.flows.add(flow.name);
        break;
      }
    }
  }

  const unique = (items: string[]) => [...new Set(items)];
  const criteria: Criterion[] = [
    criterion('paths', 'Paths', unique(operations.map((op) => op.path)), seen.paths),
    criterion('operations', 'Operations', operations.map((op) => op.key), seen.operations),
    criterion(
      'parameters',
      'Parameters',
      operations.flatMap((op) => op.parameters.map((p) => `${op.key} ${p.name}`)),
      seen.parameters,
    ),
    criterion(
      'parameter-values',
      'Parameter values (enum and boolean)',
      operations.flatMap((op) =>
        op.parameters.flatMap((p) => (p.values ?? []).map((v) => `${op.key} ${p.name}=${v}`)),
      ),
      seen.values,
    ),
    criterion(
      'request-content',
      'Request content-type',
      operations.flatMap((op) => op.requestContentTypes.map((t) => `${op.key} ${t}`)),
      seen.requestContent,
    ),
    criterion(
      'status-classes',
      'Status code classes',
      operations.flatMap((op) => unique(op.statuses.map((s) => `${op.key} ${s[0]}XX`))),
      seen.classes,
    ),
    criterion(
      'status-codes',
      'Status codes',
      operations.flatMap((op) => op.statuses.map((s) => `${op.key} ${s}`)),
      seen.codes,
    ),
    criterion(
      'response-props',
      'Response body properties',
      operations.flatMap((op) => op.responseProps.map((p) => `${op.key} ${p}`)),
      seen.props,
    ),
    criterion(
      'response-content',
      'Response content-type',
      operations.flatMap((op) => op.responseContentTypes.map((t) => `${op.key} ${t}`)),
      seen.responseContent,
    ),
    criterion('flows', 'Operation flows', flows.map((f) => f.name), seen.flows),
  ];

  const complete = (id: string) => {
    const found = criteria.find((c) => c.id === id);
    return !!found && found.total > 0 && found.covered === found.total;
  };
  let tcl = 0;
  for (const level of TCL_LEVELS) {
    if (!level.every(complete)) break;
    tcl++;
  }

  return { criteria, tcl, matched, unmatched, undocumentedStatus: [...undocumented].sort() };
}

export function parseTrafficLog(text: string): TrafficEntry[] {
  const entries: TrafficEntry[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const data = JSON.parse(line) as TrafficEntry & { category?: string };
      if (data.category === 'HTTP_REQUEST' && data.endpoint) entries.push(data);
    } catch {
      // a broken line should not stop the report
    }
  }
  return entries;
}
