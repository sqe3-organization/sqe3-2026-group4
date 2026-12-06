// GitLab answers errors in two shapes:
//   { "message": "404 Issue Not Found" }
//   { "message": { "title": ["can't be blank"] } }
//   { "error": "title is missing" }
// readGitLabError turns any of them into one object so the specs can assert
// on the text without caring which shape came back.

export interface GitLabError {
  status: number;
  message: string;
  fields: string[];
}

type FieldErrors = Record<string, unknown>;

function isFieldErrors(value: unknown): value is FieldErrors {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fieldMessages(errors: FieldErrors): string[] {
  return Object.entries(errors).map(([field, detail]) => {
    const text = Array.isArray(detail) ? detail.join(', ') : String(detail);
    return `${field} ${text}`;
  });
}

export function readGitLabError(
  status: number,
  body: unknown,
): GitLabError | undefined {
  if (status < 400) return undefined;

  if (typeof body === 'string') {
    return { status, message: body.trim() || `HTTP ${status}`, fields: [] };
  }
  if (!isFieldErrors(body)) {
    return { status, message: `HTTP ${status}`, fields: [] };
  }

  const { message, error } = body as { message?: unknown; error?: unknown };

  if (typeof message === 'string') {
    return { status, message, fields: [] };
  }
  if (isFieldErrors(message)) {
    return {
      status,
      message: fieldMessages(message).join('; '),
      fields: Object.keys(message),
    };
  }
  if (typeof error === 'string') {
    // "title is missing" / "state does not have a valid value"
    const field = error.split(/[\s,]/)[0] ?? '';
    return { status, message: error, fields: field ? [field] : [] };
  }

  return { status, message: `HTTP ${status}`, fields: [] };
}
