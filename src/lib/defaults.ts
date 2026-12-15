import type {
  BatchSettings,
  CallScriptItem,
  ConnectionConfig,
  EmailAsset,
  ExamVariable,
  MediaPreset,
  SignatureConfig,
  SocialLinkItem,
} from './types';

export const STORAGE_PREFIX = 'uss_suficiencia_astro_v4_';
export const LEGACY_STORAGE_PREFIX = 'uss_suficiencia_v3_';
export const BATCH_DELAY_MS = 1500;

export const DEFAULT_CONNECTION: ConnectionConfig = {
  // URL /exec de Apps Script: sale de .env (PUBLIC_WEB_APP_URL); si falta, usa la anterior
  webAppUrl:
    import.meta.env.PUBLIC_WEB_APP_URL?.trim() ||
    'https://script.google.com/macros/s/AKfycbxUL1Z_xGTwTz2ha2UKyrvfxT6gYgw7Ia_JP1px2_UiNtIOAUKTwUTnzPsBpDnGo9mkNQ/exec',
  // La clave no va en el código: sale de .env (PUBLIC_SEND_KEY) o de Configuración
  sendKey: import.meta.env.PUBLIC_SEND_KEY?.trim() || '',
  senderName: 'Centro de Informática USS',
  googleClientId: '',
};

/** Valores prudentes para una cuenta de Google Workspace (límite oficial: 2000 al día). */
export const DEFAULT_BATCH_SETTINGS: BatchSettings = {
  batchSize: 50,
  delayMinSec: 2,
  delayMaxSec: 5,
  batchPauseMin: 10,
  dailyLimit: 400,
  checkRecentHours: 48,
};

export const DEFAULT_LEGAL_ES =
  'Este correo electrónico (incluidos los archivos adjuntos) puede contener información confidencial, privada y privilegiada, por lo que queda prohibida su divulgación o uso no autorizados. Si ha recibido este correo electrónico por error, notifíquelo al remitente y elimínelo de su sistema.';

export const DEFAULT_LEGAL_EN =
  'This email (including any attachments) may contain confidential, proprietary and privileged information, and unauthorized disclosure or use is prohibited. If you received this email in error, please notify the sender and delete this email from your system.';

export const DEFAULT_SOCIALS: SocialLinkItem[] = [
  {
    id: 'fb',
    label: 'Facebook',
    url: 'https://www.facebook.com/ussipan',
    iconUrl: 'https://transformatumundo.pe/firmauss/fb.jpg',
    enabled: true,
  },
  {
    id: 'ig',
    label: 'Instagram',
    url: 'https://www.instagram.com/ussipan/',
    iconUrl: 'https://transformatumundo.pe/firmauss/ig.jpg',
    enabled: true,
  },
  {
    id: 'x',
    label: 'X / Twitter',
    url: 'https://x.com/ussipan',
    iconUrl: 'https://transformatumundo.pe/firmauss/x.jpg',
    enabled: true,
  },
  {
    id: 'in',
    label: 'LinkedIn',
    url: 'https://www.linkedin.com/school/ussipan',
    iconUrl: 'https://transformatumundo.pe/firmauss/in.jpg',
    enabled: true,
  },
];

export const DEFAULT_SIGNATURE: SignatureConfig = {
  name: 'Centro de Informática',
  role: '',
  department: '',
  phoneLabel: 'Cel:',
  phone: '',
  email: 'centro.informatica@uss.edu.pe',
  institution: 'Universidad Señor de Sipán',
  website: 'https://www.uss.edu.pe/',
  extraLine: '',
  logoUrl: 'https://transformatumundo.pe/firmauss/logo-firma.png',
  logoSize: 112,
  accentColor: '#1d5b45',
  nameColor: '#14201b',
  nameFont: 'serif',
  nameSize: 24,
  showDivider: true,
  showLogo: true,
  showWebsiteLine: false,
  showSocials: true,
  socials: DEFAULT_SOCIALS,
  showLegalNotice: true,
  legalTextEs: DEFAULT_LEGAL_ES,
  legalTextEn: DEFAULT_LEGAL_EN,
};

export const DEFAULT_SUBJECT = 'Examen de suficiencia – {CURSO}';

export const DEFAULT_BODY_HTML = `<p>Hola, <strong>{NOMBRE}</strong>:</p>
<p style="text-align: justify;">Somos del Centro de Informática de la Universidad Señor de Sipán. Le recordamos que los cursos regulares de <strong>{CURSO}</strong> ya no volverán a abrirse, por lo que esta es su oportunidad para completar su acreditación mediante el <strong>examen de suficiencia de {CURSO}</strong> sin perder su avance ni llevar el curso completo.</p>
<p><strong>Información del examen</strong></p>
<ul>
  <li><strong>Costo:</strong> {COSTO}</li>
  <li><strong>Fecha máxima para realizar el pago:</strong> {FECHA_PAGO}</li>
  <li><strong>Fechas del examen:</strong> {FECHAS_EXAMEN}</li>
  <li><strong>Turno mañana:</strong> {HORARIO_MANANA}</li>
  <li><strong>Turno tarde:</strong> {HORARIO_TARDE}</li>
</ul>
<p><strong>Procedimiento de inscripción y pago</strong></p>
<ol>
  <li style="text-align: justify;">Ingrese a Campus USS y vaya a <strong>Procesos en línea → Trámites</strong>.</li>
  <li style="text-align: justify;">Seleccione <strong>Examen de Suficiencia CIS</strong> en Servicios y pulse <strong>Programar</strong>. El monto es {COSTO}.</li>
  <li style="text-align: justify;">Realice el pago programado dentro de las <strong>48 horas</strong>. Puede pagar por BCP, Yape, BBVA o en Tesorería del Campus. Si vence el plazo, el pago se anula y deberá programar el trámite nuevamente.</li>
  <li style="text-align: justify;">Responda a este correo con el comprobante e indique la fecha y el turno elegidos.</li>
</ol>
<p style="text-align: justify;">Luego de validar el pago, recibirá los contenidos del examen, el enlace de Zoom y las indicaciones para rendirlo. Se adjunta el afiche informativo. La guía visual de programación y pago está incluida en este mensaje para que puedas consultarla directamente.</p>
<p>[[IMG:guide]]</p>
<p>Saludos,</p>`;

export const GEX_SUBJECT = 'COMPUTACIÓN PARA GENTE CON EXPERIENCIA';

export const GEX_BODY_HTML = `<p>Hola, <strong>{NOMBRE}</strong>:</p>
<p style="text-align: justify;">Somos del Centro de Informática de la Universidad Señor de Sipán. Le compartimos la información sobre las opciones de acreditación en <strong>Computación para Gente con Experiencia (GEX)</strong> correspondientes a su escuela profesional (<strong>{ESCUELA}</strong>).</p>
<p style="text-align: justify;">Puede revisar los requisitos, modalidades disponibles y registrar su solicitud directamente en el portal oficial del Centro de Informática.</p>
<p>Saludos,</p>`;

export interface EmailTemplatePreset {
  id: 'suficiencia' | 'gex';
  label: string;
  subject: string;
  bodyHtml: string;
}

export const EMAIL_TEMPLATES: EmailTemplatePreset[] = [
  {
    id: 'suficiencia',
    label: 'Examen de suficiencia',
    subject: DEFAULT_SUBJECT,
    bodyHtml: DEFAULT_BODY_HTML,
  },
  {
    id: 'gex',
    label: 'Gente con experiencia (GEX)',
    subject: GEX_SUBJECT,
    bodyHtml: GEX_BODY_HTML,
  },
];

export const DEFAULT_EXAM_VARIABLES: ExamVariable[] = [
  { key: 'COSTO', label: 'Costo del examen', value: 'S/ 120.00', builtIn: true },
  { key: 'FECHA_PAGO', label: 'Fecha máxima de pago', value: '4 de enero de 2027', builtIn: true },
  { key: 'MODALIDAD', label: 'Modalidad', value: 'Virtual mediante Zoom', builtIn: true },
  { key: 'FECHAS_EXAMEN', label: 'Fechas del examen', value: '13 o 14 de enero de 2027', builtIn: true },
  { key: 'HORARIO_MANANA', label: 'Turno mañana', value: '10:00 a. m. a 12:00 p. m.', builtIn: true },
  { key: 'HORARIO_TARDE', label: 'Turno tarde', value: '3:00 p. m. a 5:00 p. m.', builtIn: true },
];

export const STUDENT_VARIABLE_KEYS = [
  'NOMBRE',
  'CODIGO',
  'ESCUELA',
  'CORREO_INSTITUCIONAL',
  'CURSO',
] as const;

export const DEFAULT_ASSETS: EmailAsset[] = [
  {
    id: 'asset-guide',
    cid: 'guide',
    name: 'guia-programacion-pago-2027.png',
    title: 'Guía visual de programación y pago',
    placement: 'inline',
    sourceUrl: '/media/guia-programacion-pago.png',
    mimeType: 'image/png',
    alt: 'Guía visual de programación y pago del examen de suficiencia',
    plainTextLabel: '[Guía visual de programación y pago incluida como imagen en este mensaje]',
    widthPercent: 96,
    maxWidthPx: 960,
    align: 'left',
    rounded: false,
    border: false,
    isBuiltIn: true,
  },
  {
    id: 'asset-poster',
    cid: 'afiche',
    name: 'afiche-examen-suficiencia-2027.png',
    title: 'Afiche informativo del examen',
    placement: 'attachment',
    sourceUrl: '/media/afiche-examen-suficiencia.png',
    mimeType: 'image/png',
    alt: 'Afiche informativo del examen de suficiencia de Computación III',
    plainTextLabel: '[Afiche informativo del examen de suficiencia adjunto]',
    widthPercent: 86,
    maxWidthPx: 720,
    align: 'center',
    rounded: true,
    border: true,
    isBuiltIn: true,
  },
];

export const MEDIA_PRESETS: MediaPreset[] = [
  {
    id: 'preset-guide',
    cid: 'guide',
    title: 'Guía visual de pago (Campus USS)',
    category: 'guia',
    name: 'guia-programacion-pago-2027.png',
    sourceUrl: '/media/guia-programacion-pago.png',
    defaultPlacement: 'inline',
    alt: 'Guía visual de programación y pago del examen de suficiencia',
    plainTextLabel: '[Guía visual de programación y pago incluida como imagen en este mensaje]',
  },
  {
    id: 'preset-poster',
    cid: 'afiche',
    title: 'Afiche Examen de Suficiencia',
    category: 'afiche',
    name: 'afiche-examen-suficiencia-2027.png',
    sourceUrl: '/media/afiche-examen-suficiencia.png',
    defaultPlacement: 'attachment',
    alt: 'Afiche informativo del examen de suficiencia',
    plainTextLabel: '[Afiche informativo del examen de suficiencia]',
  },
  {
    id: 'preset-sistemas',
    cid: 'temario_sistemas',
    title: 'Temario Computación III · Sistemas (Linux)',
    category: 'temario',
    name: 'temario-sistemas-comp3.png',
    sourceUrl: '/media/temarios/computacion-iii/sistemas.png',
    defaultPlacement: 'inline',
    alt: 'Temario de Computación III para Ingeniería de Sistemas: Linux y terminal',
    plainTextLabel: '[Temario Computación III · Sistemas (17 temas de Linux y requerimientos)]',
  },
  {
    id: 'preset-arquitectura',
    cid: 'temario_arquitectura',
    title: 'Temario Computación III · Arquitectura (SketchUp & V-Ray)',
    category: 'temario',
    name: 'temario-arquitectura-comp3.png',
    sourceUrl: '/media/temarios/computacion-iii/arquitectura.png',
    defaultPlacement: 'inline',
    alt: 'Temario de Computación III para Arquitectura: SketchUp y V-Ray',
    plainTextLabel: '[Temario Computación III · Arquitectura (8 unidades de SketchUp y V-Ray)]',
  },
  {
    id: 'preset-mecanica',
    cid: 'temario_mecanica',
    title: 'Temario Computación III · Civil / Mecánica (S10 & Project)',
    category: 'temario',
    name: 'temario-mecanica-comp3.png',
    sourceUrl: '/media/temarios/computacion-iii/mecanica.png',
    defaultPlacement: 'inline',
    alt: 'Temario de Computación III: Presupuestos con S10 y Cronogramas con Project',
    plainTextLabel: '[Temario Computación III · Presupuestos con S10 y Cronogramas con Project]',
  },
];

export const EMOJI_CATEGORIES: { id: string; label: string; emojis: string[] }[] = [
  {
    id: 'frecuentes',
    label: 'Frecuentes',
    emojis: ['👋', '📩', '✅', '📅', '⏰', '💻', '🎓', '📌', '📎', '⚠️', '💡', '🙌', '👉', '✔️', '🔔', '✨'],
  },
  {
    id: 'academico',
    label: 'Académico',
    emojis: ['🏫', '📚', '📝', '🖥️', '🖱️', '📊', '📋', '🗂️', '🎯', '🏆', '📖', '📐', '🧑‍💻', '👨‍🏫', '👩‍🎓', '🧑‍🎓'],
  },
  {
    id: 'pagos',
    label: 'Pagos y tiempo',
    emojis: ['💳', '💵', '🧾', '🏦', '⏳', '🗓️', '🕒', '📍', '📲', '📞', '☎️', '🔗', '🌐', '📤', '📥', '🔒'],
  },
  {
    id: 'simbolos',
    label: 'Símbolos',
    emojis: ['➡️', '🔹', '🔸', '▪️', '⭐', '❗', '❓', '🟢', '🟡', '🔴', '📢', '🎉', '👏', '🤝', '🙏', '💬'],
  },
];

export const DEFAULT_CALL_SCRIPTS: CallScriptItem[] = [
  {
    id: 'alumno',
    title: 'Guion para estudiante',
    audience: 'Llamada directa al alumno',
    body: `**Saludo**
Hola, {NOMBRE}, buenas tardes. Soy Dagner Chumán Lluen, especialista del Centro de Informática de la USS. Te llamo para comentarte una propuesta para terminar tu acreditación de {CURSO}: puedes rendir el examen de suficiencia como alternativa a llevar el curso completo, sujeto a los requisitos y a la programación del trámite. ¿Tienes un minuto?

**Información**
El examen se basa en los contenidos correspondientes a tu carrera ({ESCUELA}). Por ejemplo, para Arquitectura incluye SketchUp y V-Ray, para Sistemas incluye Linux y terminal, y para Ingeniería incluye S10 y MS Project.

**Cómo programarlo**
Se programa desde Campus USS, en Procesos en línea → Trámites → Examen de Suficiencia CIS. Al programarlo, realiza el pago dentro de las 48 horas y envía el comprobante respondiendo al correo que te enviamos a {CORREO_INSTITUCIONAL}. Después de validar el pago, te enviaremos las indicaciones y el enlace de Zoom.

Según la información vigente, el costo es {COSTO}, la fecha máxima de pago es {FECHA_PAGO} y las fechas disponibles son {FECHAS_EXAMEN} (mañana {HORARIO_MANANA} o tarde {HORARIO_TARDE}). ¿Quieres que te ayude con algún paso?

**Despedida**
Si te interesa esta alternativa, puedes programarla en Campus USS. Si tienes dudas, con gusto te oriento. Gracias por atenderme. Que tengas buenas tardes.`,
  },
  {
    id: 'apoderado',
    title: 'Guion para papá o apoderado',
    audience: 'Llamada a familiar responsable',
    body: `**Saludo**
Buenas tardes. Soy Dagner, del Centro de Informática de la USS. Llamo para comentarle una alternativa académica para {NOMBRE}: rendir el examen de suficiencia de {CURSO} en lugar de llevar el curso completo, sujeto a los requisitos y a la programación del trámite. ¿Se encuentra disponible para conversar un momento?

**Información**
El examen se basa en los contenidos correspondientes a la carrera ({ESCUELA}). Se programa en Campus USS, en Procesos en línea → Trámites → Examen de Suficiencia CIS. Luego se realiza el pago dentro de las 48 horas y se envía el comprobante por correo. Tras validarlo, se envían las indicaciones y el enlace de Zoom.

Según la información vigente, cuesta {COSTO}, la fecha máxima de pago es {FECHA_PAGO} y las fechas disponibles son {FECHAS_EXAMEN}. Para confirmar si el estudiante cumple los requisitos, tendría que revisarlo directamente con él o ella.

**Despedida**
Muchas gracias. Si el estudiante está interesado, puede programar el trámite en Campus USS. Quedo atento para orientarlo si tiene alguna duda. Buenas tardes.`,
  },
];

export const SAMPLE_PREVIEW_STUDENT = {
  SOURCE_ROW: 2,
  SHEET_ROW: null,
  NOMBRE: 'María Fernanda Quispe Salazar',
  CODIGO: '0020214589',
  ESCUELA: 'Ingeniería de Sistemas',
  CORREO_INSTITUCIONAL: 'quispesalazar@uss.edu.pe',
};
