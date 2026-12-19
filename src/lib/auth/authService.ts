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
}

const ACCOUNTS_STORAGE_KEY = 'crisis-manager-accounts-v1';
const SESSION_STORAGE_KEY = 'crisis-manager-session-v1';
const MIN_NAME_LENGTH = 2;
const MAX_NAME_LENGTH = 80;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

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
});

const EmailSchema = z.string().trim().email().max(160);

function readAccounts(): StoredAccount[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(ACCOUNTS_STORAGE_KEY);
    if (!raw) return [];
    const parsedJson = JSON.parse(raw) as unknown;
    const validated = AccountsListSchema.safeParse(parsedJson);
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

function writeSession(session: UserSession): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Restricted storage prevents persistence; session remains valid in memory.
  }
}

export function getActiveSession(): UserSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsedJson = JSON.parse(raw) as unknown;
    const validated = UserSessionSchema.safeParse(parsedJson);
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

export async function signUp(input: {
  name: string;
  email: string;
  password: string;
}): Promise<UserSession> {
  const cleanName = sanitizeText(input.name, MAX_NAME_LENGTH);
  if (cleanName.length < MIN_NAME_LENGTH) {
    throw new AuthError('INVALID_INPUT', 'Full name must be at least 2 characters');
  }
  const normalizedEmail = input.email.trim().toLowerCase();
  if (!EmailSchema.safeParse(normalizedEmail).success) {
    throw new AuthError('INVALID_INPUT', 'Please enter a valid email address');
  }
  if (input.password.length < MIN_PASSWORD_LENGTH || input.password.length > MAX_PASSWORD_LENGTH) {
    throw new AuthError('INVALID_INPUT', 'Password must be between 8 and 128 characters');
  }

  const accounts = readAccounts();
  if (accounts.some((a) => a.email === normalizedEmail)) {
    throw new AuthError('EMAIL_IN_USE', 'An account with this email already exists');
  }

  const passwordHash = await hashPassword(input.password);
  const userId = generateSecureId('USR');
  const nextAccounts: StoredAccount[] = [
    ...accounts,
    { userId, name: cleanName, email: normalizedEmail, passwordHash },
  ];
  writeAccounts(nextAccounts);

  const session: UserSession = { userId, name: cleanName, email: normalizedEmail, isDemo: false };
  writeSession(session);
  return session;
}

export async function signIn(input: { email: string; password: string }): Promise<UserSession> {
  const normalizedEmail = input.email.trim().toLowerCase();
  if (!EmailSchema.safeParse(normalizedEmail).success || input.password.length === 0) {
    throw new AuthError('INVALID_CREDENTIALS', 'Invalid email or password');
  }
  const accounts = readAccounts();
  const account = accounts.find((a) => a.email === normalizedEmail);
  if (!account) {
    throw new AuthError('INVALID_CREDENTIALS', 'Invalid email or password');
  }
  const valid = await verifyPassword(input.password, account.passwordHash);
  if (!valid) {
    throw new AuthError('INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const session: UserSession = {
    userId: account.userId,
    name: account.name,
    email: account.email,
    isDemo: false,
  };
  writeSession(session);
  return session;
}

export function signInDemoWorkspace(): UserSession {
  const session: UserSession = {
    userId: 'demo-workspace',
    name: 'Demo Organizer',
    email: 'demo@crisismanager.local',
    isDemo: true,
  };
  writeSession(session);
  return session;
}
