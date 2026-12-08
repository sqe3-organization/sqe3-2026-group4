import { afterAll, beforeAll } from 'vitest';
import { RepositoryContext } from '@tests/support/repositories/repositories.ts';

export function useRepositoryContext(): RepositoryContext {
  const context = new RepositoryContext();
  beforeAll(() => context.init());
  afterAll(() => context.cleanupAll('GLOBAL_TEARDOWN'), 60_000);
  return context;
}
