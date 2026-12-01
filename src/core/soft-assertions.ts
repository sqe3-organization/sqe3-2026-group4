export type SoftAssertion = () => void;

export function assertSoftly(assertions: SoftAssertion[]): Error[] {
  const failures: Error[] = [];

  for (const assertion of assertions) {
    try {
      assertion();
    } catch (error) {
      failures.push(error instanceof Error ? error : new Error(String(error)));
    }
  }

  return failures;
}

export function throwSoftAssertionFailures(failures: Error[]): void {
  if (failures.length === 0) return;

  const details = failures
    .map((failure, index) => `${index + 1}. ${failure.message}`)
    .join('\n');
  throw new Error(`Soft assertions failed (${failures.length}):\n${details}`);
}
