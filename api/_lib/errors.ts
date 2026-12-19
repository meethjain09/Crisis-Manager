import type { ServerResponse } from 'node:http';

export type ApiErrorCode =
  | 'BAD_REQUEST'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'CONFLICT'
  | 'METHOD_NOT_ALLOWED'
  | 'PAYLOAD_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

const MAX_ERROR_MESSAGE_LENGTH = 240;
const FALLBACK_ERROR_MESSAGE = 'Unexpected server error';

const SECRET_PATTERNS: readonly RegExp[] = [
  /AIza[0-9A-Za-z\-_]{8,}/g,
  /nvapi-[0-9A-Za-z\-_]{8,}/g,
  /sk-[0-9A-Za-z\-_]{8,}/g,
  /ghp_[0-9A-Za-z]{8,}/g,
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /\b(?:GEMINI_API_KEY|NVIDIA_NIM_API_KEY|API_BEARER_TOKEN|SUPABASE_SERVICE_ROLE_KEY|SESSION_SIGNING_SECRET|SECRET|PASSWORD)\s*=\s*[^\s,;]+/gi,
];

function stripTrailingStackFrame(line: string): string {
  const idx = line.indexOf(' at ');
  if (idx !== -1 && line.indexOf('(', idx) !== -1) {
    return line.slice(0, idx);
  }
  return line;
}

export function sanitizeErrorMessage(input: unknown): string {
  let raw = FALLBACK_ERROR_MESSAGE;
  if (input instanceof Error) {
    raw = input.message;
  } else if (typeof input === 'string') {
    raw = input;
  }

  const firstLf = raw.split('\n').at(0) ?? '';
  const firstLine = firstLf.split('\r').at(0) ?? '';
  let cleaned = stripTrailingStackFrame(firstLine);

  for (const pattern of SECRET_PATTERNS) {
    cleaned = cleaned.replace(pattern, '[REDACTED]');
  }

  cleaned = cleaned.trim().slice(0, MAX_ERROR_MESSAGE_LENGTH);
  return cleaned.length > 0 ? cleaned : FALLBACK_ERROR_MESSAGE;
}

export function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export function sendError(
  res: ServerResponse,
  status: number,
  code: ApiErrorCode,
  message: unknown,
  requestId: string,
): void {
  sendJson(res, status, {
    ok: false,
    error: {
      code,
      message: sanitizeErrorMessage(message),
    },
    requestId,
  });
}
