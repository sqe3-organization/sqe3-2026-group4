import { expect } from 'vitest';
import { ContractValidator } from '@/core/openapi-contract.ts';
import contract from '@tests/contracts/wiki/gitlab-wiki.openapi.json';

const summaryFields = ['title', 'slug', 'format'];
const validator = new ContractValidator(contract, {
  APIEntitiesWikiPageBasic: summaryFields,
  APIEntitiesWikiPage: [...summaryFields, 'content'],
  APIEntitiesWikiAttachment: ['file_name', 'file_path', 'branch', 'link'],
});

export function expectWikiContract(
  body: unknown,
  options: { list?: boolean; withContent?: boolean } = {},
): void {
  const { list = false, withContent = true } = options;
  const schema = withContent
    ? 'APIEntitiesWikiPage'
    : 'APIEntitiesWikiPageBasic';
  const result = validator.validate(schema, body, { list });
  expect(result.valid, result.errors.join('\n')).toBe(true);
}

export function expectWikiAttachmentContract(body: unknown): void {
  const result = validator.validate('APIEntitiesWikiAttachment', body);
  expect(result.valid, result.errors.join('\n')).toBe(true);
}
