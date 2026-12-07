/**
 * Reporte de auditoría al Panel Administrativo (ecosistema-cinf, /api/correos).
 * Nunca debe frenar un envío: si el backend no responde, se registra en consola
 * y se sigue.
 */
import { authService, resolveApiBase } from './authService';
import type { SendChannel } from './types';

export interface AuditEntry {
  channel: SendChannel;
  campaign: string;
  senderEmail: string;
  recipientEmail: string;
  recipientName: string;
  studentCode: string;
  school: string;
  subject: string;
  status: 'sent' | 'error' | 'test';
  errorMessage?: string;
  gmailMessageId?: string;
  gmailThreadId?: string;
}

export interface RecentSend {
  email: string;
  count: number;
  lastSentAt: string;
  userId: string;
  userName: string;
  campaign: string;
}

const TIMEOUT_MS = 8000;

async function callPanel<T>(path: string, init: RequestInit = {}): Promise<T | null> {
  const session = authService.getSession();
  if (!session) return null;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${resolveApiBase()}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${session.token}`,
        ...(init.headers || {}),
      },
    });
    if (!response.ok) {
      console.warn(`[auditoría] ${path} respondió ${response.status}`);
      return null;
    }
    const body = (await response.json()) as { data?: T };
    return (body.data ?? null) as T | null;
  } catch (error) {
    console.warn(`[auditoría] ${path} sin respuesta:`, error instanceof Error ? error.message : error);
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/** Registra un envío. Devuelve el id del registro, o null si el Panel no respondió. */
export async function logEmailSend(entry: AuditEntry): Promise<number | null> {
  const data = await callPanel<{ id: number }[]>('/correos/log', {
    method: 'POST',
    body: JSON.stringify(entry),
  });
  return Array.isArray(data) && data[0]?.id ? Number(data[0].id) : null;
}

export async function reportReply(
  logId: number,
  info: { replied: boolean; hasReplyAttachment: boolean; repliedAt?: string }
): Promise<void> {
  await callPanel(`/correos/log/${logId}/reply`, { method: 'PATCH', body: JSON.stringify(info) });
}

/**
 * Control anti-cruce: a cuáles de estos correos ya les escribió alguien del
 * equipo en las últimas `hours` horas. Si el Panel no responde, devuelve [].
 */
export async function checkRecentSends(emails: string[], hours: number): Promise<RecentSend[]> {
  const unique = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const found: RecentSend[] = [];
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    const query = `?emails=${encodeURIComponent(chunk.join(','))}&hours=${hours}`;
    const data = await callPanel<RecentSend[]>(`/correos/check-recent${query}`);
    if (data === null) return found;
    found.push(...data);
  }
  return found;
}

// ---------------------------------------------------------------------------
// Contador diario por cuenta (local): Workspace limita ~2000 correos al día.
// ---------------------------------------------------------------------------

const DAILY_KEY = 'uss_correos_daily_count_v1';

const todayLima = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date()
  );

type DailyStore = Record<string, Record<string, number>>;

function readDaily(): DailyStore {
  try {
    return JSON.parse(window.localStorage.getItem(DAILY_KEY) || '{}') as DailyStore;
  } catch {
    return {};
  }
}

export function getSentToday(account: string): number {
  if (typeof window === 'undefined' || !account) return 0;
  return readDaily()[todayLima()]?.[account.toLowerCase()] ?? 0;
}

export function incrementSentToday(account: string): number {
  if (!account) return 0;
  const today = todayLima();
  const store = readDaily();
  // Solo se conserva el día de hoy
  const day = { ...(store[today] || {}) };
  const key = account.toLowerCase();
  day[key] = (day[key] ?? 0) + 1;
  try {
    window.localStorage.setItem(DAILY_KEY, JSON.stringify({ [today]: day }));
  } catch {
    // Ignore quota errors
  }
  return day[key];
}
