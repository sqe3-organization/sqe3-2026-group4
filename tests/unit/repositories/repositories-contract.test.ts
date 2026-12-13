import { describe, expect, it } from 'vitest';
import { expectRepositoryTreeContract } from '@tests/support/repositories/repositories-contract.ts';

const validTreeEntry = {
  id: '38475efa6b4cd07666eacc81bafcb9d9c5b4664a',
  name: 'README.md',
  type: 'blob',
  path: 'README.md',
  mode: '100644',
};

describe('Repositories OpenAPI response validation', () => {
  it('UNIT_REPO_CONTRACT_001: accepts a compliant repository tree array', () => {
    expectRepositoryTreeContract([validTreeEntry]);
  });

  it('UNIT_REPO_CONTRACT_002: rejects a tree entry missing a required property', () => {
    const { mode: _mode, ...withoutMode } = validTreeEntry;
    expect(() => expectRepositoryTreeContract([withoutMode])).toThrow('mode');
  });

  it('UNIT_REPO_CONTRACT_003: rejects an incorrect upstream field type', () => {
    expect(() =>
      expectRepositoryTreeContract([{ ...validTreeEntry, mode: 100644 }]),
    ).toThrow('mode');
  });
});
