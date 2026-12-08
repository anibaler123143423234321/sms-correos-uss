export type ThemeMode = 'light' | 'dark';
export type FilterMode = 'all' | 'pending' | 'sent' | 'replied' | 'error' | 'noemail';
export type AssetPlacement = 'inline' | 'attachment' | 'disabled';
export type ImageAlign = 'left' | 'center' | 'right';
export type WorkspaceView = 'studio' | 'scripts';

export interface Student {
  SOURCE_ROW: number;
  SHEET_ROW: number | null;
  NOMBRE: string;
  CODIGO: string;
  ESCUELA: string;
  CORREO_INSTITUCIONAL: string;
  /** Todas las columnas de un Excel subido, por título: permite filtrar como en Excel. */
  EXTRA?: Record<string, string>;
}

export type SendChannel = 'gmail_api' | 'apps_script';

export interface StudentStatus {
  type: 'ok' | 'wait' | 'error';
  message?: string;
  attachmentsVerified?: boolean;
  channel?: SendChannel;
  /** Devueltos por Gmail API al enviar: permiten revisar si el estudiante respondió. */
  gmailMessageId?: string;
  gmailThreadId?: string;
  /** id del registro en /api/correos/log, para marcar la respuesta. */
  logId?: number;
  replied?: boolean;
  hasReplyAttachment?: boolean;
  repliedAt?: string;
  /** El correo rebotó: la dirección no existe o no acepta correo. */
  bounced?: boolean;
  /** Correo ya enviado por alguien en las últimas horas (control anti-cruce). */
  recentBy?: string;
}

export interface BatchSettings {
  /** Correos por bloque antes de la pausa larga. */
  batchSize: number;
  /** Pausa aleatoria entre correos, en segundos. */
  delayMinSec: number;
  delayMaxSec: number;
  /** Pausa entre bloques, en minutos. */
  batchPauseMin: number;
  /** Tope propio de correos por día y cuenta; se detiene al alcanzarlo. */
  dailyLimit: number;
  /** Consultar al Panel si a un alumno ya se le escribió hace poco. */
  checkRecentHours: number;
}

export type SendPhase = 'idle' | 'sending' | 'between-emails' | 'between-batches' | 'paused';

export interface SendRunState {
  phase: SendPhase;
  /** Segundos que faltan de la pausa en curso. */
  countdownSec: number;
  batchIndex: number;
  batchCount: number;
}

export interface SheetTab {
  name: string;
  gid: string;
}

export interface ExamVariable {
  key: string;
  label: string;
  value: string;
  builtIn?: boolean;
}

export interface SocialLinkItem {
  id: string;
  label: string;
  url: string;
  iconUrl: string;
  enabled: boolean;
}

export interface SignatureConfig {
  name: string;
  role: string;
  department: string;
  phoneLabel: string;
  phone: string;
  email: string;
  institution: string;
  website: string;
  extraLine: string;
  logoUrl: string;
  logoDataUrl?: string;
  logoSize: number; // px: 64..160
  accentColor: string;
  nameColor: string;
  nameFont: 'serif' | 'sans';
  nameSize: number; // px: 18..32
  showDivider: boolean;
  showLogo: boolean;
  showWebsiteLine: boolean;
  showSocials: boolean;
  socials: SocialLinkItem[];
  showLegalNotice: boolean;
  legalTextEs: string;
  legalTextEn: string;
}

export interface ConnectionConfig {
  webAppUrl: string;
  sendKey: string;
  senderName: string;
  /** Client ID OAuth editable para pruebas; si está vacío se usa PUBLIC_GOOGLE_CLIENT_ID. */
  googleClientId: string;
}

export interface EmailAsset {
  id: string;
  cid: string;
  name: string;
  title: string;
  placement: AssetPlacement;
  sourceUrl: string;
  editedDataUrl?: string;
  mimeType: string;
  alt: string;
  plainTextLabel: string;
  widthPercent: number;
  maxWidthPx: number;
  align: ImageAlign;
  rounded: boolean;
  border: boolean;
  isBuiltIn?: boolean;
  sizeBytes?: number;
}

export interface MediaPreset {
  id: string;
  cid: string;
  title: string;
  category: 'guia' | 'afiche' | 'temario';
  name: string;
  sourceUrl: string;
  defaultPlacement: AssetPlacement;
  alt: string;
  plainTextLabel: string;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
  activeInlineAssets: EmailAsset[];
  activeAttachmentAssets: EmailAsset[];
  unplacedInlineCids: string[];
}

export interface SerializedImagePayload {
  name: string;
  mimeType: string;
  data: string;
  cid?: string;
  decodedBytes: number;
}

export interface AppsScriptValidationResult {
  ok: boolean;
  apiVersion: string;
  message: string;
  supportsDynamicAssets: boolean;
}

export interface CallScriptItem {
  id: string;
  title: string;
  audience: string;
  body: string;
}

export interface ToastItem {
  id: string;
  message: string;
  type: 'info' | 'success' | 'error';
}

export type CanvasTool = 'select' | 'text' | 'rect' | 'arrow' | 'cover' | 'crop';

export interface CanvasAnnotation {
  id: string;
  type: 'text' | 'rect' | 'arrow' | 'cover';
  x: number;
  y: number;
  w?: number;
  h?: number;
  x2?: number;
  y2?: number;
  text?: string;
  color: string;
  bgColor?: string;
  fontSize?: number;
  strokeWidth?: number;
}

export interface ImageAdjustments {
  brightness: number;
  contrast: number;
  saturation: number;
  rotation: number;
  flipH: boolean;
  flipV: boolean;
  maxExportWidth: number;
  exportFormat: 'image/png' | 'image/jpeg';
  jpegQuality: number;
}
