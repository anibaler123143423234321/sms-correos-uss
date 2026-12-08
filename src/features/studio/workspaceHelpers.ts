import {
  DEFAULT_BATCH_SETTINGS,
  DEFAULT_SIGNATURE,
  SAMPLE_PREVIEW_STUDENT,
} from '../../lib/defaults';
import type { AuthUser } from '../../lib/authService';
import type { GmailToken } from '../../lib/gmailApi';
import type {
  BatchSettings,
  EmailAsset,
  ExamVariable,
  SendChannel,
  SendRunState,
  SignatureConfig,
  Student,
} from '../../lib/types';

export const SIGNATURE_LOGO_DB_KEY = '__signature_logo__';

export const IDLE_RUN: SendRunState = {
  phase: 'idle',
  countdownSec: 0,
  batchIndex: 0,
  batchCount: 0,
};

export const DEMO_STUDENTS: Student[] = [
  SAMPLE_PREVIEW_STUDENT,
  {
    SOURCE_ROW: 3,
    SHEET_ROW: null,
    NOMBRE: 'Carlos Eduardo Mendoza Díaz',
    CODIGO: '0020208741',
    ESCUELA: 'Arquitectura',
    CORREO_INSTITUCIONAL: 'mendozadiaz@uss.edu.pe',
  },
  {
    SOURCE_ROW: 4,
    SHEET_ROW: null,
    NOMBRE: 'Lucía Alejandra Torres Ríos',
    CODIGO: '0020221930',
    ESCUELA: 'Ingeniería Civil',
    CORREO_INSTITUCIONAL: 'torresrios@uss.edu.pe',
  },
  {
    SOURCE_ROW: 5,
    SHEET_ROW: null,
    NOMBRE: 'Diego Armando Paredes León',
    CODIGO: '0020196402',
    ESCUELA: 'Ingeniería Mecánica Eléctrica',
    CORREO_INSTITUCIONAL: '',
  },
];

export const sleep = (ms: number): Promise<void> =>
  new Promise<void>((resolve) => window.setTimeout(resolve, ms));

export const clampInt = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function sanitizeBatchSettings(raw: Partial<BatchSettings>): BatchSettings {
  const d = DEFAULT_BATCH_SETTINGS;
  const delayMinSec = clampInt(raw.delayMinSec, 0, 120, d.delayMinSec);
  return {
    batchSize: clampInt(raw.batchSize, 1, 500, d.batchSize),
    delayMinSec,
    delayMaxSec: Math.max(delayMinSec, clampInt(raw.delayMaxSec, 0, 300, d.delayMaxSec)),
    batchPauseMin: clampInt(raw.batchPauseMin, 0, 120, d.batchPauseMin),
    dailyLimit: clampInt(raw.dailyLimit, 1, 2000, d.dailyLimit),
    checkRecentHours: clampInt(raw.checkRecentHours, 0, 720, d.checkRecentHours),
  };
}

/** Firma de los correos masivos: siempre la del Centro, no la de quien inició sesión. */
export const INSTITUTIONAL_SIGNATURE_KEY = 'signature_cinf';

export function buildInstitutionalSignature(
  savedPartial?: Partial<SignatureConfig>,
  logoDataUrl?: string
): SignatureConfig {
  return {
    ...DEFAULT_SIGNATURE,
    ...savedPartial,
    socials:
      Array.isArray(savedPartial?.socials) && savedPartial.socials.length > 0
        ? savedPartial.socials
        : DEFAULT_SIGNATURE.socials,
    logoDataUrl: logoDataUrl || undefined,
  };
}

export function buildSignatureFromUser(
  user: AuthUser,
  savedPartial?: Partial<SignatureConfig>,
  logoDataUrl?: string
): SignatureConfig {
  return {
    ...DEFAULT_SIGNATURE,
    ...savedPartial,
    name: savedPartial?.name || user.name || DEFAULT_SIGNATURE.name,
    role: savedPartial?.role || user.role || DEFAULT_SIGNATURE.role,
    department: savedPartial?.department || user.department || DEFAULT_SIGNATURE.department,
    email: savedPartial?.email || user.email || DEFAULT_SIGNATURE.email,
    phone: savedPartial?.phone || user.phone || DEFAULT_SIGNATURE.phone,
    socials:
      Array.isArray(savedPartial?.socials) && savedPartial.socials.length > 0
        ? savedPartial.socials
        : DEFAULT_SIGNATURE.socials,
    logoDataUrl: logoDataUrl || undefined,
  };
}

export function computeContentSignature(params: {
  channel: SendChannel;
  subject: string;
  bodyHtml: string;
  customPlainText: string | null;
  examVariables: ExamVariable[];
  assets: EmailAsset[];
  signature: SignatureConfig;
}): string {
  const raw = JSON.stringify([
    params.channel,
    params.subject,
    params.bodyHtml,
    params.customPlainText,
    params.examVariables.map((v) => [v.key, v.value]),
    params.assets.map((a) => [a.id, a.cid, a.name, a.placement, a.sizeBytes, a.editedDataUrl?.length ?? 0]),
    { ...params.signature, logoDataUrl: params.signature.logoDataUrl?.length ?? 0 },
  ]);
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = (Math.imul(31, hash) + raw.charCodeAt(i)) | 0;
  }
  return `${raw.length}:${hash}`;
}

export function estimateBatchRunMinutes(count: number, batchSettings: BatchSettings): number {
  if (count <= 0) return 0;
  const perEmailSec = (batchSettings.delayMinSec + batchSettings.delayMaxSec) / 2 + 1.5;
  const pauses = Math.max(0, Math.ceil(count / batchSettings.batchSize) - 1) * batchSettings.batchPauseMin;
  return Math.ceil((count * perEmailSec) / 60 + pauses);
}

export interface SendChecklistItem {
  id: string;
  state: 'ok' | 'warn' | 'error';
  label: string;
  detail?: string;
}

export function buildSendChecklist(params: {
  channel: SendChannel;
  gmailToken: GmailToken | null;
  channelProblem: string | null;
  tokenMinutesLeft: number | null;
  pendingCount: number;
  estimatedRunMin: number;
  assetsVerified: boolean;
  testOk: boolean;
  testedSignature: string | null;
  campaign: string;
  remainingToday: number;
  dailyLimit: number;
  hasContent: boolean;
}): SendChecklistItem[] {
  const items: SendChecklistItem[] = [];

  if (params.channel === 'gmail_api') {
    items.push(
      !params.gmailToken
        ? {
            id: 'cuenta',
            state: 'error',
            label: 'Conecta tu cuenta de Google',
            detail: 'Cuenta de Gmail y firma → Conectar.',
          }
        : params.channelProblem
          ? {
              id: 'cuenta',
              state: 'error',
              label: 'La cuenta de Google no es la de tu sesión',
              detail: params.channelProblem,
            }
          : { id: 'cuenta', state: 'ok', label: `Sale desde ${params.gmailToken.email}` }
    );

    if (params.gmailToken && params.tokenMinutesLeft !== null) {
      const corto =
        params.tokenMinutesLeft <= 10 ||
        (params.pendingCount > 0 && params.estimatedRunMin > params.tokenMinutesLeft);
      items.push({
        id: 'token',
        state: params.tokenMinutesLeft <= 3 ? 'error' : corto ? 'warn' : 'ok',
        label: `Token válido ~${params.tokenMinutesLeft} min`,
        detail: corto
          ? params.pendingCount > 0 && params.estimatedRunMin > params.tokenMinutesLeft
            ? `El envío tomará ~${params.estimatedRunMin} min: se pausará para que renueves el token.`
            : 'Renuévalo en «Cuenta de Gmail y firma» antes de un envío largo.'
          : undefined,
      });
    }
  }

  if (!params.hasContent) {
    items.push({
      id: 'contenido',
      state: 'error',
      label: 'Escribe el asunto y el mensaje',
      detail: 'Pestaña «Redactar mensaje».',
    });
  }

  items.push(
    params.assetsVerified
      ? { id: 'imagenes', state: 'ok', label: 'Imágenes verificadas' }
      : { id: 'imagenes', state: 'error', label: 'Verifica las imágenes', detail: 'Paso 1, sin enviar nada.' }
  );

  items.push(
    params.testOk
      ? {
          id: 'prueba',
          state: 'ok',
          label: 'Prueba enviada con esta versión',
          detail: '¿La abriste y revisaste en tu bandeja?',
        }
      : {
          id: 'prueba',
          state: 'warn',
          label: 'Envía una prueba a tu correo',
          detail: params.testedSignature
            ? 'Cambiaste el correo desde la última prueba.'
            : 'Revisa imágenes, enlaces, datos y firma.',
        }
  );

  items.push(
    params.pendingCount > 0
      ? {
          id: 'destinatarios',
          state: 'ok',
          label: `${params.pendingCount} destinatario(s) seleccionado(s)`,
          detail: 'Confirma que sean la pestaña y el grupo correctos.',
        }
      : { id: 'destinatarios', state: 'warn', label: 'No hay destinatarios seleccionados' }
  );

  if (!params.campaign.trim()) {
    items.push({
      id: 'campania',
      state: 'warn',
      label: 'Ponle nombre a la campaña',
      detail: 'Así se agrupa en la auditoría.',
    });
  }

  if (params.pendingCount > params.remainingToday) {
    items.push({
      id: 'tope',
      state: params.remainingToday === 0 ? 'error' : 'warn',
      label: `Hoy te quedan ${params.remainingToday} envío(s)`,
      detail: `Tope diario: ${params.dailyLimit}.`,
    });
  }

  return items;
}
