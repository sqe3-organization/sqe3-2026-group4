import { describe, expect, it } from 'vitest';
import { buildOperations, computeCoverage, matchOperation, parseTrafficLog } from '@/core/api-coverage.ts';
import {
  ContractValidator,
  extractContract,
  loadContract,
  relaxSchemas,
  type OpenApiContract,
} from '@/core/openapi-contract.ts';
import { IssueSchema } from '@/domains/issues/issue.schema.ts';
import { describeDrift } from '@scripts/contracts/issues-openapi.ts';
import { CORE_ISSUE_FIELDS, ISSUES_CONTRACT_PATH } from '@tests/support/issues/issues.ts';

// A tiny OpenAPI document so the behaviour is easy to follow.
const spec = {
  openapi: '3.0.1',
  paths: {
    '/api/v4/things': {
      get: {
        parameters: [
          { name: 'state', in: 'query', schema: { type: 'string', enum: ['on', 'off'] } },
          { name: 'page', in: 'query', schema: { type: 'integer' } },
        ],
        responses: {
          '200': {
            content: {
              'application/json': {
                schema: { type: 'array', items: { $ref: '#/components/schemas/Thing' } },
              },
            },
          },
          '400': { description: 'Bad Request' },
        },
      },
      post: {
        requestBody: {
          content: { 'application/json': { schema: { $ref: '#/components/schemas/NewThing' } } },
        },
        responses: {
          '201': {
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Thing' } } },
          },
        },
      },
    },
    '/api/v4/things/{id}': {
      get: {
        parameters: [{ name: 'id', in: 'path', schema: { type: 'integer' } }],
        responses: { '200': { description: 'OK' }, '404': { description: 'Not Found' } },
      },
    },
    '/api/v4/other': { get: { responses: { '200': { description: 'OK' } } } },
  },
  components: {
    schemas: {
      Thing: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          name: { type: 'string' },
          owner: { $ref: '#/components/schemas/Owner' },
          links: { type: 'object', properties: { self: { type: 'string' } } },
        },
      },
      Owner: { type: 'object', properties: { login: { type: 'string' } } },
      NewThing: {
        type: 'object',
        properties: { name: { type: 'string' }, hidden: { type: 'boolean' } },
        required: ['name'],
      },
      Unused: { type: 'object' },
    },
  },
};

const propsOf = (schema: unknown) =>
  (schema as { properties: Record<string, object> }).properties;

describe('extractContract', () => {
  it('keeps the chosen paths and every schema they reach, nothing else', () => {
    const contract = extractContract(spec, ['/api/v4/things']);
    expect(Object.keys(contract.paths)).toEqual(['/api/v4/things']);
    expect(Object.keys(contract.components.schemas).sort()).toEqual(['NewThing', 'Owner', 'Thing']);
  });

  it('fails clearly for a missing path or a document that is not OpenAPI', () => {
    expect(() => extractContract(spec, ['/api/v4/nope'])).toThrow('Path not found');
    expect(() => extractContract({ swagger: '2.0' }, [])).toThrow('OpenAPI 3');
  });
});

describe('ContractValidator', () => {
  const contract = extractContract(spec, ['/api/v4/things']);

  it('accepts null in normal fields but not in the required ones', () => {
    const validator = new ContractValidator(contract, { Thing: ['id'] });
    expect(validator.validate('Thing', { id: 1, name: null, owner: null }).valid).toBe(true);
    // null inside an inline object too (GitLab's _links.closed_as_duplicate_of)
    expect(validator.validate('Thing', { id: 1, links: { self: null } }).valid).toBe(true);
    const result = validator.validate('Thing', { id: null, name: 'a' });
    expect(result.valid).toBe(false);
    expect(result.errors.join()).toContain('/id');
    expect(validator.validate('Thing', { name: 'a' }).errors).toEqual([
      "(root) must have required property 'id'",
    ]);
  });

  it('validates lists and reports the position of the bad item', () => {
    const validator = new ContractValidator(contract);
    const result = validator.validate('Thing', [{ id: 1 }, { id: 'two' }], { list: true });
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toMatch(/^\/1\/id/);
  });

  it('does not touch the original schemas when relaxing them', () => {
    const relaxed = relaxSchemas(contract.components.schemas, { Thing: ['id'] });
    expect(propsOf(relaxed.Thing).name).toEqual({
      anyOf: [{ type: 'string' }, { type: 'null' }],
    });
    expect(propsOf(contract.components.schemas.Thing).name).toEqual({
      type: 'string',
    });
  });
});

describe('describeDrift', () => {
  it('reports new operations, parameters, status codes and properties', () => {
    const before = extractContract(spec, ['/api/v4/things']);
    const after = structuredClone(extractContract(spec, ['/api/v4/things', '/api/v4/things/{id}']));
    const get = after.paths['/api/v4/things']!.get as {
      parameters: object[];
      responses: Record<string, object>;
    };
    get.parameters.push({ name: 'sort', in: 'query' });
    get.responses['401'] = {};
    propsOf(after.components.schemas.Thing).color = { type: 'string' };
    delete propsOf(after.components.schemas.Owner).login;

    expect(describeDrift(before, after)).toEqual([
      'new operation GET /api/v4/things/{id}',
      'GET /api/v4/things: new parameter sort',
      'GET /api/v4/things: new status 401',
      'Thing: new property color',
      'Owner: removed property login',
    ]);
    expect(describeDrift(before, before)).toEqual([]);
  });
});

describe('API coverage (Martin-Lopez et al. criteria)', () => {
  const contract = extractContract(spec, ['/api/v4/things', '/api/v4/things/{id}']) as OpenApiContract;
  const flows = [{ name: 'create then read', steps: ['POST /api/v4/things', 'GET /api/v4/things/{id}'] }];

  it('matches concrete endpoints to the path templates', () => {
    const operations = buildOperations(contract);
    expect(matchOperation(operations, { method: 'get', statusCode: 200, endpoint: 'things/7' })?.key).toBe(
      'GET /api/v4/things/{id}',
    );
    expect(matchOperation(operations, { method: 'GET', statusCode: 200, endpoint: 'things' })?.key).toBe(
      'GET /api/v4/things',
    );
    expect(matchOperation(operations, { method: 'DELETE', statusCode: 204, endpoint: 'things/7' })).toBeUndefined();
    expect(matchOperation(operations, { method: 'GET', statusCode: 200 })).toBeUndefined();
  });

  it('counts each criterion and the TCL level from logged traffic', () => {
    const log = [
      { category: 'HTTP_REQUEST', method: 'POST', statusCode: 201, endpoint: 'things', testCase: 'T1', bodyFields: { name: 'a' }, contentType: 'application/json; charset=utf-8', responseProps: ['id', 'name'] },
      { category: 'HTTP_REQUEST', method: 'GET', statusCode: 200, endpoint: 'things/1', testCase: 'T1' },
      { category: 'HTTP_REQUEST', method: 'GET', statusCode: 200, endpoint: 'things', query: { state: 'on' }, contentType: 'application/json', responseProps: ['id', 'name', 'owner'] },
      { category: 'HTTP_REQUEST', method: 'GET', statusCode: 401, endpoint: 'things/2' },
      { category: 'TEST_STEP', testCase: 'T1' },
      { category: 'HTTP_REQUEST', method: 'GET', statusCode: 200, endpoint: 'version' },
    ]
      .map((entry) => JSON.stringify(entry))
      .concat('{ not json')
      .join('\n');

    const result = computeCoverage(contract, parseTrafficLog(log), flows);
    const byId = Object.fromEntries(result.criteria.map((c) => [c.id, [c.covered, c.total]]));

    expect(result.matched).toBe(4);
    expect(result.unmatched).toBe(1);
    expect(byId).toEqual({
      paths: [2, 2],
      operations: [3, 3],
      parameters: [3, 5], // state, name, id of: state, page, name, hidden, id
      'parameter-values': [1, 4], // state=on of on, off, hidden=true, hidden=false
      'request-content': [1, 1],
      'status-classes': [4, 5], // 4XX of GET /things never seen
      'status-codes': [3, 5],
      'response-props': [5, 8], // owner of POST and links never seen
      'response-content': [2, 2],
      flows: [1, 1],
    });
    expect(result.undocumentedStatus).toEqual(['GET /api/v4/things/{id} 401']);
    // paths, operations and content types are complete; parameters are not
    expect(result.tcl).toBe(3);
  });
});

describe('Issues contract snapshot', () => {
  const contract = loadContract(ISSUES_CONTRACT_PATH);

  it('has the five Issues operations we test', () => {
    const operations = buildOperations(contract).map((op) => op.key);
    expect(operations).toEqual([
      'GET /api/v4/projects/{id}/issues',
      'POST /api/v4/projects/{id}/issues',
      'GET /api/v4/projects/{id}/issues/{issue_iid}',
      'PUT /api/v4/projects/{id}/issues/{issue_iid}',
      'DELETE /api/v4/projects/{id}/issues/{issue_iid}',
    ]);
  });

  // If GitLab renames or drops a field we rely on, our Zod schema and the
  // vendor document stop agreeing, and this test says which field.
  it('every field of our Zod IssueSchema exists in GitLab\'s APIEntitiesIssue', () => {
    const vendor = contract.components.schemas.APIEntitiesIssue?.properties as Record<string, { type?: string }>;
    const ours = Object.keys(IssueSchema.shape);
    expect(ours.filter((field) => !(field in vendor))).toEqual([]);
    expect(CORE_ISSUE_FIELDS.filter((field) => !(field in vendor))).toEqual([]);
    expect(vendor.iid?.type).toBe('integer');
    expect(vendor.title?.type).toBe('string');
    expect(vendor.labels?.type).toBe('array');
  });

  it('records where and when the snapshot was taken', () => {
    expect(contract['x-source']?.url).toMatch(/openapi_v3\.yaml$/);
    expect(contract['x-source']?.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});
