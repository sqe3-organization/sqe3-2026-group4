// Small summaries of a request and its response that go into the run log.
// The API coverage script (scripts/api-coverage/issues-api-coverage.ts) reads them back to
// know which parameters, values, status codes and response fields were used.

type QueryInput =
  | string
  | URLSearchParams
  | Record<string, string | number | boolean | null | undefined>
  | undefined;

export function describeQuery(searchParams: unknown): Record<string, string> | undefined {
  const input = searchParams as QueryInput;
  if (input === undefined || input === null) return undefined;

  const params =
    input instanceof URLSearchParams
      ? input
      : typeof input === 'string'
        ? new URLSearchParams(input)
        : new URLSearchParams(
            Object.entries(input)
              .filter(([, value]) => value !== undefined && value !== null)
              .map(([key, value]): [string, string] => [key, String(value)]),
          );

  const query = Object.fromEntries(params.entries());
  return Object.keys(query).length > 0 ? query : undefined;
}

// Body fields with their values cut to 40 characters: enough to know that
// state_event was "close" or confidential was true, without copying long text.
export function describeBodyFields(json: unknown): Record<string, string> | undefined {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    return undefined;
  }
  const entries = Object.entries(json)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]): [string, string] => {
      const text = Array.isArray(value) ? value.join(',') : String(value);
      return [key, text.length > 40 ? `${text.slice(0, 40)}...` : text];
    })
    .sort(([a], [b]) => a.localeCompare(b));
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

// For a list we only look at the first item: all items share the same entity.
export function describeResponseProps(body: unknown): string[] | undefined {
  const sample = Array.isArray(body) ? body[0] : body;
  if (sample === null || typeof sample !== 'object' || Array.isArray(sample)) {
    return undefined;
  }
  return Object.keys(sample).sort();
}
