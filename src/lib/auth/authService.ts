import { z } from 'zod';
import { generateSecureId, sanitizeText } from '../../engine';
import { hashPassword, verifyPassword } from './passwordHasher';

export type AuthErrorCode = 'INVALID_INPUT' | 'EMAIL_IN_USE' | 'INVALID_CREDENTIALS';

export class AuthError extends Error {
  public readonly code: AuthErrorCode;

  constructor(code: AuthErrorCode, message: string) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
  }
}

export interface UserSession {
  userId: string;
  name: string;
  email: string;
  isDemo: boolean;
  token?: string;
  authMode?: 'cloud' | 'local';
}

export interface AuthCallOptions {
  fetchImpl?: typeof fetch;
}

const ACCOUNTS_STORAGE_KEY = 'crisis-manager-accounts-v1';
const SESSION_STORAGE_KEY = 'crisis-manager-session-v1';
const DEMO_EMAIL = 'demo@crisismanager.local';
const MIN_NAME_LENGTH = 2;
const MAX_NAME_LENGTH = 80;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const REQUEST_TIMEOUT_MS = 8_000;

const StoredAccountSchema = z.object({
  userId: z.string().trim().min(1).max(64),
  name: z.string().trim().min(MIN_NAME_LENGTH).max(MAX_NAME_LENGTH),
  email: z.string().trim().email().max(160),
  passwordHash: z.string().min(32).max(512),
});

type StoredAccount = z.infer<typeof StoredAccountSchema>;

const AccountsListSchema = z.array(StoredAccountSchema);

const UserSessionSchema: z.ZodType<UserSession> = z.object({
  userId: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(MAX_NAME_LENGTH),
  email: z.string().trim().email().max(160),
  isDemo: z.boolean(),
  token: z.string().min(1).max(4096).optional(),
  authMode: z.enum(['cloud', 'local']).optional(),
});

const CloudAuthResponseSchema = z.object({
  ok: z.literal(true),
  session: z.object({
    userId: z.string().min(1).max(64),
    name: z.string().min(1).max(MAX_NAME_LENGTH),
    email: z.string().email().max(160),
    isDemo: z.literal(false),
  }),
  token: z.string().min(1).max(4096),
});

const EmailSchema = z.string().trim().email().max(160);

function readAccounts(): StoredAccount[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(ACCOUNTS_STORAGE_KEY);
    if (!raw) return [];
    const validated = AccountsListSchema.safeParse(JSON.parse(raw) as unknown);
    return validated.success ? validated.data : [];
  } catch {
    return [];
  }
}

function writeAccounts(accounts: readonly StoredAccount[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(accounts));
  } catch {
    throw new AuthError('INVALID_INPUT', 'Browser storage is unavailable to save account');
  }
}

function upsertLocalAccountMirror(account: StoredAccount): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = readAccounts().filter((a) => a.email !== account.email);
    window.localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify([...existing, account]));
  } catch {
    // Restricted storage should never break verified cloud login.
  }
}

function writeSession(session: UserSession): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Restricted storage prevents persistence; session remains valid in memory.
  }
}

function resolveFetch(options?: AuthCallOptions): typeof fetch | undefined {
  if (options?.fetchImpl) return options.fetchImpl;
  return typeof globalThis.fetch === 'function' ? globalThis.fetch : undefined;
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const raw = (await res.json()) as unknown;
    if (typeof raw === 'object' && raw !== null) {
      const errObj = Reflect.get(raw, 'error') as unknown;
      if (typeof errObj === 'object' && errObj !== null) {
        const msg = Reflect.get(errObj, 'message') as unknown;
        if (typeof msg === 'string' && msg.trim().length > 0) return sanitizeText(msg, 200);
      }
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export function getActiveSession(): UserSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const validated = UserSessionSchema.safeParse(JSON.parse(raw) as unknown);
    return validated.success ? validated.data : null;
  } catch {
    return null;
  }
}

export function signOut(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors in restricted contexts.
  }
}

export async function signUp(
  input: { name: string; email: string; password: string },
  options?: AuthCallOptions,
): Promise<UserSession> {
  const cleanName = sanitizeText(input.name, MAX_NAME_LENGTH);
  if (cleanName.length < MIN_NAME_LENGTH) {
    throw new AuthError('INVALID_INPUT', 'Full name must be at least 2 characters');
  }
  const normalizedEmail = input.email.trim().toLowerCase();
  if (!EmailSchema.safeParse(normalizedEmail).success) {
    throw new AuthError('INVALID_INPUT', 'Please enter a valid email address');
  }
  if (normalizedEmail === DEMO_EMAIL) {
    throw new AuthError('INVALID_INPUT', 'Demo email is reserved for Demo Workspace');
  }
  if (input.password.length < MIN_PASSWORD_LENGTH || input.password.length > MAX_PASSWORD_LENGTH) {
    throw new AuthError('INVALID_INPUT', 'Password must be between 8 and 128 characters');
  }

  const fetchFn = resolveFetch(options);
  if (fetchFn) {
    try {
      const res = await fetchFn('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cleanName, email: normalizedEmail, password: input.password }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.status === 201 || res.ok) {
        const parsed = CloudAuthResponseSchema.safeParse((await res.json()) as unknown);
        if (!parsed.success) throw new AuthError('INVALID_INPUT', 'Unexpected auth server response');
        const passwordHash = await hashPassword(input.password);
        upsertLocalAccountMirror({ ...parsed.data.session, passwordHash });
        const session: UserSession = { ...parsed.data.session, token: parsed.data.token, authMode: 'cloud' };
        writeSession(session);
        return session;
      }
      if (res.status === 409) throw new AuthError('EMAIL_IN_USE', 'An account with this email already exists');
      if (res.status === 400 || res.status === 403) {
        throw new AuthError('INVALID_INPUT', await readErrorMessage(res, 'Invalid signup details'));
      }
    } catch (err) {
      if (err instanceof AuthError) throw err;
      // Offline, 503, or server unreachable: fall through to local PBKDF2 signup.
    }
  }

  const accounts = readAccounts();
  if (accounts.some((a) => a.email === normalizedEmail)) {
    throw new AuthError('EMAIL_IN_USE', 'An account with this email already exists');
  }
  const passwordHash = await hashPassword(input.password);
  const userId = generateSecureId('USR');
  writeAccounts([...accounts, { userId, name: cleanName, email: normalizedEmail, passwordHash }]);
  const session: UserSession = { userId, name: cleanName, email: normalizedEmail, isDemo: false, authMode: 'local' };
  writeSession(session);
  return session;
}

export async function signIn(
  input: { email: string; password: string },
  options?: AuthCallOptions,
): Promise<UserSession> {
  const normalizedEmail = input.email.trim().toLowerCase();
  if (!EmailSchema.safeParse(normalizedEmail).success || input.password.length === 0) {
    throw new AuthError('INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const fetchFn = resolveFetch(options);
  if (fetchFn) {
    try {
      const res = await fetchFn('/api/auth/signin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedEmail, password: input.password }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.ok) {
        const parsed = CloudAuthResponseSchema.safeParse((await res.json()) as unknown);
        if (!parsed.success) throw new AuthError('INVALID_CREDENTIALS', 'Unexpected auth server response');
        const passwordHash = await hashPassword(input.password);
        upsertLocalAccountMirror({ ...parsed.data.session, passwordHash });
        const session: UserSession = { ...parsed.data.session, token: parsed.data.token, authMode: 'cloud' };
        writeSession(session);
        return session;
      }
      if (res.status === 401) throw new AuthError('INVALID_CREDENTIALS', 'Invalid email or password');
    } catch (err) {
      if (err instanceof AuthError) throw err;
      // Offline, 503, or server unreachable: fall through to local PBKDF2 verify.
    }
  }

  const account = readAccounts().find((a) => a.email === normalizedEmail);
  if (!account || !(await verifyPassword(input.password, account.passwordHash))) {
    throw new AuthError('INVALID_CREDENTIALS', 'Invalid email or password');
  }
  const session: UserSession = { userId: account.userId, name: account.name, email: account.email, isDemo: false, authMode: 'local' };
  writeSession(session);
  return session;
}

export function signInDemoWorkspace(): UserSession {
  const session: UserSession = {
    userId: 'demo-workspace',
    name: 'Demo Organizer',
    email: DEMO_EMAIL,
    isDemo: true,
    authMode: 'local',
  };
  writeSession(session);
  return session;
}
