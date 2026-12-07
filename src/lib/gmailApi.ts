/**
 * Envío directo desde la cuenta institucional con Gmail API (OAuth 2.0 en el
 * navegador, Google Identity Services). Convive con Apps Script: el canal se
 * elige en Configuración y este módulo no toca el flujo anterior.
 *
 * El token de acceso dura ~1 hora y vive solo en sessionStorage de esta pestaña:
 * no se manda a ningún servidor propio.
 */
import type { SerializedImagePayload } from './types';

export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
];

const GIS_SRC = 'https://accounts.google.com/gsi/client';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const UPLOAD_SEND = 'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media';
const TOKEN_KEY = 'uss_gmail_oauth_token_v1';
/** Por encima de esto el JSON { raw } se acerca al tope de 5 MB del endpoint simple. */
const MAX_RAW_JSON_BYTES = 4_500_000;
const INSTITUTIONAL_DOMAIN = 'uss.edu.pe';

export interface GmailToken {
  accessToken: string;
  expiresAt: number;
  email: string;
  scope: string;
}

export class GmailAuthError extends Error {
  constructor(message = 'La sesión de Google venció. Pulsa «Renovar token» en Configuración.') {
    super(message);
    this.name = 'GmailAuthError';
  }
}

// ---------------------------------------------------------------------------
// Google Identity Services
// ---------------------------------------------------------------------------

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrides?: { prompt?: string; hint?: string }) => void;
}

interface GisOauth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    hint?: string;
    hosted_domain?: string;
    prompt?: string;
    callback: (resp: GisTokenResponse) => void;
    error_callback?: (err: { type?: string; message?: string }) => void;
  }) => GisTokenClient;
  revoke: (token: string, done?: () => void) => void;
  hasGrantedAllScopes: (resp: GisTokenResponse, ...scopes: string[]) => boolean;
}

const gis = (): GisOauth2 | undefined =>
  (window as unknown as { google?: { accounts?: { oauth2?: GisOauth2 } } }).google?.accounts?.oauth2;

let gisLoading: Promise<GisOauth2> | null = null;

export function loadGoogleIdentity(): Promise<GisOauth2> {
  const ready = gis();
  if (ready) return Promise.resolve(ready);
  if (gisLoading) return gisLoading;
  gisLoading = new Promise<GisOauth2>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      const api = gis();
      if (api) resolve(api);
      else reject(new Error('Google Identity Services no se inicializó.'));
    };
    script.onerror = () => {
      gisLoading = null;
      reject(new Error('No se pudo cargar Google Identity Services (revisa la red o bloqueadores).'));
    };
    document.head.appendChild(script);
  });
  return gisLoading;
}

export function resolveGoogleClientId(override?: string): string {
  return (override || '').trim() || (import.meta.env.PUBLIC_GOOGLE_CLIENT_ID || '').trim();
}

export function readStoredToken(): GmailToken | null {
  try {
    const raw = window.sessionStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const token = JSON.parse(raw) as GmailToken;
    if (!token.accessToken || Date.now() >= token.expiresAt) return null;
    return token;
  } catch {
    return null;
  }
}

function storeToken(token: GmailToken | null): void {
  try {
    if (token) window.sessionStorage.setItem(TOKEN_KEY, JSON.stringify(token));
    else window.sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // sessionStorage bloqueado: el token vive solo en memoria
  }
}

/**
 * Abre el consentimiento de Google y devuelve el token con el correo de la cuenta
 * que se conectó. `forceConsent` vuelve a mostrar la pantalla de permisos.
 */
export async function connectGmail(params: {
  clientId: string;
  hintEmail?: string;
  forceConsent?: boolean;
}): Promise<GmailToken> {
  const clientId = params.clientId.trim();
  if (!clientId) {
    throw new Error('Falta el Client ID de Google. Configúralo en .env (PUBLIC_GOOGLE_CLIENT_ID) o en Configuración.');
  }
  const oauth2 = await loadGoogleIdentity();

  const response = await new Promise<GisTokenResponse>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: GMAIL_SCOPES.join(' '),
      hint: params.hintEmail,
      hosted_domain: INSTITUTIONAL_DOMAIN,
      callback: (resp) => {
        if (resp.error) reject(new Error(resp.error_description || resp.error));
        else resolve(resp);
      },
      error_callback: (err) => {
        reject(
          new Error(
            err?.type === 'popup_closed'
              ? 'Se cerró la ventana de Google antes de terminar.'
              : err?.type === 'popup_failed_to_open'
                ? 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes para este sitio.'
                : err?.message || 'No se pudo completar el acceso con Google.'
          )
        );
      },
    });
    client.requestAccessToken({ prompt: params.forceConsent ? 'consent' : '' });
  });

  if (!response.access_token) throw new Error('Google no devolvió un token de acceso.');
  if (!oauth2.hasGrantedAllScopes(response, ...GMAIL_SCOPES)) {
    throw new Error('Debes aceptar los dos permisos (enviar y leer correos) para usar Gmail API.');
  }

  const profile = await fetchGmailProfile(response.access_token);
  const token: GmailToken = {
    accessToken: response.access_token,
    // Un minuto de margen para no empezar un envío con el token a punto de vencer
    expiresAt: Date.now() + (Number(response.expires_in) || 3600) * 1000 - 60_000,
    email: profile.emailAddress.toLowerCase(),
    scope: response.scope || GMAIL_SCOPES.join(' '),
  };
  storeToken(token);
  return token;
}

export async function disconnectGmail(token: GmailToken | null): Promise<void> {
  storeToken(null);
  if (!token) return;
  try {
    const oauth2 = await loadGoogleIdentity();
    await new Promise<void>((resolve) => oauth2.revoke(token.accessToken, () => resolve()));
  } catch {
    // Sin red: el token igual vence solo en menos de una hora
  }
}

// ---------------------------------------------------------------------------
// Llamadas a Gmail API
// ---------------------------------------------------------------------------

async function gmailFetch(token: GmailToken, url: string, init: RequestInit = {}): Promise<Response> {
  if (Date.now() >= token.expiresAt) throw new GmailAuthError();
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token.accessToken}`, ...(init.headers || {}) },
  });
  if (response.status === 401) {
    storeToken(null);
    throw new GmailAuthError();
  }
  if (!response.ok) {
    let detail = '';
    try {
      const body = (await response.json()) as { error?: { message?: string; errors?: { reason?: string }[] } };
      const reason = body.error?.errors?.[0]?.reason || '';
      detail = body.error?.message || reason;
      if (response.status === 429 || /rateLimit|userRateLimit|dailyLimit/i.test(reason)) {
        throw new Error(`Gmail limitó el envío (${reason || response.status}). Espera unos minutos o baja el ritmo.`);
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Gmail limitó')) throw error;
    }
    throw new Error(`Gmail API respondió ${response.status}${detail ? `: ${detail}` : ''}.`);
  }
  return response;
}

export async function fetchGmailProfile(accessToken: string): Promise<{ emailAddress: string; messagesTotal?: number }> {
  const response = await fetch(`${API}/profile`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!response.ok) throw new Error(`No se pudo leer la cuenta de Gmail (HTTP ${response.status}).`);
  return (await response.json()) as { emailAddress: string; messagesTotal?: number };
}

export async function sendGmailMessage(token: GmailToken, mime: string): Promise<{ id: string; threadId: string }> {
  const raw = encodeBase64UrlAscii(mime);
  const response =
    raw.length <= MAX_RAW_JSON_BYTES
      ? await gmailFetch(token, `${API}/messages/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ raw }),
        })
      : // Mensajes grandes (muchas imágenes): mismo envío por el endpoint de subida, hasta 35 MB
        await gmailFetch(token, UPLOAD_SEND, {
          method: 'POST',
          headers: { 'Content-Type': 'message/rfc822' },
          body: mime,
        });
  const result = (await response.json()) as { id?: string; threadId?: string };
  if (!result.id || !result.threadId) throw new Error('Gmail no devolvió el id del mensaje enviado.');
  return { id: result.id, threadId: result.threadId };
}

interface GmailPart {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { attachmentId?: string; size?: number };
  parts?: GmailPart[];
}

interface GmailThreadMessage {
  id: string;
  labelIds?: string[];
  internalDate?: string;
  payload?: GmailPart;
}

const THREAD_FIELDS =
  'messages(id,labelIds,internalDate,payload(headers,mimeType,filename,body/attachmentId,' +
  'parts(mimeType,filename,headers,body/attachmentId,parts(mimeType,filename,headers,body/attachmentId,' +
  'parts(mimeType,filename,headers,body/attachmentId)))))';

function hasRealAttachment(part: GmailPart | undefined): boolean {
  if (!part) return false;
  if (part.filename && part.body?.attachmentId) {
    const disposition = part.headers?.find((h) => h.name.toLowerCase() === 'content-disposition')?.value || '';
    const isTinyInline = /^inline/i.test(disposition) && (part.body.size ?? 0) < 15_000;
    // Logos de firma pegados en línea no cuentan como comprobante
    if (!isTinyInline) return true;
  }
  return (part.parts || []).some(hasRealAttachment);
}

export interface ThreadReplyInfo {
  replied: boolean;
  hasReplyAttachment: boolean;
  repliedAt?: string;
  replyCount: number;
}

/** ¿El estudiante respondió en este hilo? ¿Adjuntó algo (comprobante)? */
export async function getThreadReplyInfo(token: GmailToken, threadId: string): Promise<ThreadReplyInfo> {
  const url = `${API}/threads/${encodeURIComponent(threadId)}?format=full&fields=${encodeURIComponent(THREAD_FIELDS)}`;
  const response = await gmailFetch(token, url);
  const thread = (await response.json()) as { messages?: GmailThreadMessage[] };
  const me = token.email.toLowerCase();

  const replies = (thread.messages || []).filter((m) => {
    if (m.labelIds?.includes('SENT')) return false;
    const from = m.payload?.headers?.find((h) => h.name.toLowerCase() === 'from')?.value.toLowerCase() || '';
    return !from.includes(me);
  });

  const last = replies[replies.length - 1];
  return {
    replied: replies.length > 0,
    hasReplyAttachment: replies.some((m) => hasRealAttachment(m.payload)),
    repliedAt: last?.internalDate ? new Date(Number(last.internalDate)).toISOString() : undefined,
    replyCount: replies.length,
  };
}

// ---------------------------------------------------------------------------
// MIME RFC 2822 / 2045
// ---------------------------------------------------------------------------

const CRLF = '\r\n';

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** Base64 en líneas de 76 caracteres, como exige RFC 2045. */
function wrap76(base64: string): string {
  return base64.replace(/[\r\n]/g, '').replace(/(.{76})/g, `$1${CRLF}`).replace(/\r\n$/, '');
}

/** Encabezado con tildes o emojis en palabras codificadas RFC 2047 (B), sin partir caracteres. */
export function encodeHeaderValue(value: string): string {
  const clean = value.replace(/[\r\n]+/g, ' ').trim();
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  const words: string[] = [];
  let current = '';
  const encoder = new TextEncoder();
  for (const char of Array.from(clean)) {
    // 45 bytes de UTF-8 dan 60 de base64: cada palabra queda bajo los 75 permitidos
    if (encoder.encode(current + char).length > 45) {
      words.push(current);
      current = '';
    }
    current += char;
  }
  if (current) words.push(current);
  return words.map((w) => `=?UTF-8?B?${utf8ToBase64(w)}?=`).join(`${CRLF} `);
}

function formatAddress(name: string, email: string): string {
  const cleanName = name.replace(/[\r\n"<>]+/g, ' ').trim();
  if (!cleanName) return email;
  const encoded = encodeHeaderValue(cleanName);
  return encoded === cleanName ? `"${cleanName}" <${email}>` : `${encoded} <${email}>`;
}

function quoteParam(value: string): string {
  return `"${value.replace(/[\r\n"\\]+/g, '_')}"`;
}

function boundary(tag: string): string {
  const rand = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  return `uss_${tag}_${rand}`;
}

export interface MimeMessageInput {
  fromName: string;
  fromEmail: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  inlineImages: SerializedImagePayload[];
  attachments: SerializedImagePayload[];
  replyTo?: string;
}

/**
 * multipart/mixed
 *   multipart/related
 *     multipart/alternative (text/plain + text/html)
 *     imágenes con Content-ID: <cid> que el HTML usa como src="cid:..."
 *   adjuntos
 * Todo el mensaje queda en ASCII (cuerpos en base64), listo para base64url.
 */
export function buildMimeMessage(input: MimeMessageInput): string {
  const mixed = boundary('mixed');
  const related = boundary('related');
  const alternative = boundary('alt');
  const lines: string[] = [];

  lines.push(`From: ${formatAddress(input.fromName, input.fromEmail)}`);
  lines.push(`To: ${input.to.replace(/[\r\n]+/g, '')}`);
  if (input.replyTo) lines.push(`Reply-To: ${input.replyTo.replace(/[\r\n]+/g, '')}`);
  lines.push(`Subject: ${encodeHeaderValue(input.subject)}`);
  lines.push(`Date: ${new Date().toUTCString().replace('GMT', '+0000')}`);
  lines.push('MIME-Version: 1.0');
  lines.push(`Content-Type: multipart/mixed; boundary="${mixed}"`);
  lines.push('');

  lines.push(`--${mixed}`);
  lines.push(`Content-Type: multipart/related; boundary="${related}"; type="multipart/alternative"`);
  lines.push('');

  lines.push(`--${related}`);
  lines.push(`Content-Type: multipart/alternative; boundary="${alternative}"`);
  lines.push('');

  lines.push(`--${alternative}`);
  lines.push('Content-Type: text/plain; charset="UTF-8"');
  lines.push('Content-Transfer-Encoding: base64');
  lines.push('');
  lines.push(wrap76(utf8ToBase64(input.text)));
  lines.push(`--${alternative}`);
  lines.push('Content-Type: text/html; charset="UTF-8"');
  lines.push('Content-Transfer-Encoding: base64');
  lines.push('');
  lines.push(wrap76(utf8ToBase64(input.html)));
  lines.push(`--${alternative}--`);

  for (const img of input.inlineImages) {
    if (!img.cid) continue;
    lines.push(`--${related}`);
    lines.push(`Content-Type: ${img.mimeType}; name=${quoteParam(img.name)}`);
    lines.push('Content-Transfer-Encoding: base64');
    lines.push(`Content-ID: <${img.cid}>`);
    lines.push(`X-Attachment-Id: ${img.cid}`);
    lines.push(`Content-Disposition: inline; filename=${quoteParam(img.name)}`);
    lines.push('');
    lines.push(wrap76(img.data));
  }
  lines.push(`--${related}--`);

  for (const file of input.attachments) {
    lines.push(`--${mixed}`);
    lines.push(`Content-Type: ${file.mimeType}; name=${quoteParam(file.name)}`);
    lines.push('Content-Transfer-Encoding: base64');
    lines.push(`Content-Disposition: attachment; filename=${quoteParam(file.name)}`);
    lines.push('');
    lines.push(wrap76(file.data));
  }
  lines.push(`--${mixed}--`);
  lines.push('');

  return lines.join(CRLF);
}

/** El MIME ya es ASCII: base64 directo y alfabeto URL-safe sin relleno. */
export function encodeBase64UrlAscii(ascii: string): string {
  return btoa(ascii).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
