import { expect } from 'vitest';
import { ContractValidator } from '@/core/openapi-contract.ts';
import contract from '@tests/contracts/repositories/gitlab-repositories.openapi.json';

const validator = new ContractValidator(contract, {
  APIEntitiesTreeObject: ['id', 'name', 'type', 'path', 'mode'],
});

export function expectRepositoryTreeContract(body: unknown): void {
  const result = validator.validate('APIEntitiesTreeObject', body, {
    list: true,
  });
  expect(result.valid, result.errors.join('\n')).toBe(true);
}
