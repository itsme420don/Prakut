// Standard API envelope and error helpers (06_API_Specification.md).

export function jsonSuccess(
  data: unknown,
  requestId: string,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(
    JSON.stringify({
      data,
      meta: { request_id: requestId },
    }),
    {
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Correlation-Id': requestId,
        ...headers,
      },
    },
  );
}

export function jsonError(
  code: string,
  message: string,
  requestId: string,
  status = 400,
  fields?: Record<string, string>,
  headers: Record<string, string> = {},
): Response {
  const errorBody: Record<string, unknown> = {
    code,
    message,
    request_id: requestId,
  };
  if (fields && Object.keys(fields).length > 0) {
    errorBody.fields = fields;
  }

  return new Response(
    JSON.stringify({ error: errorBody }),
    {
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Correlation-Id': requestId,
        ...headers,
      },
    },
  );
}
