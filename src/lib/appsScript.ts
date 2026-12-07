import type {
  AppsScriptValidationResult,
  ConnectionConfig,
  EmailAsset,
  RenderedEmail,
  SheetTab,
  Student,
  StudentStatus,
} from './types';
import { extractEmail } from './emailEngine';
import { prepareAllPayloads } from './imageUtils';

function requestAppsScriptJsonpScript(
  endpoint: URL,
  callback: string,
  timeoutMs: number
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const win = window as unknown as Record<string, unknown>;
    const script = document.createElement('script');
    let settled = false;

    const cleanup = () => {
      window.clearTimeout(timer);
      delete win[callback];
      script.remove();
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Se agotó el tiempo de espera al conectar con Apps Script.'));
    }, timeoutMs);

    win[callback] = (payload: Record<string, unknown>) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (!payload || !payload.ok) {
        reject(new Error(String(payload?.error || 'Apps Script no pudo completar la solicitud.')));
        return;
      }
      resolve(payload);
    };

    script.src = endpoint.toString();
    script.async = true;
    script.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('No se pudo conectar con Apps Script (revisa tu red o extensiones bloqueadoras).'));
    };

    document.head.appendChild(script);
  });
}

async function requestAppsScriptGet(
  config: ConnectionConfig,
  action: string,
  parameters: Record<string, string> = {}
): Promise<Record<string, unknown>> {
  const url = config.webAppUrl.trim();
  const key = config.sendKey.trim();
  if (!url || !key) {
    throw new Error('Completa la URL de Apps Script y la clave de envío.');
  }

  let endpoint: URL;
  try {
    endpoint = new URL(url);
  } catch {
    throw new Error('La URL de Apps Script no es válida.');
  }

  const callback = `ussSheet_${Date.now()}_${Math.floor(Math.random() * 1_000_000)}`;
  endpoint.searchParams.set('action', action);
  endpoint.searchParams.set('key', key);
  endpoint.searchParams.set('callback', callback);

  for (const [paramKey, paramValue] of Object.entries(parameters)) {
    if (paramValue) endpoint.searchParams.set(paramKey, paramValue);
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 45_000);

  try {
    const response = await fetch(endpoint.toString(), {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Apps Script respondió con HTTP ${response.status}.`);
    }
    const body = (await response.text()).trim();
    const prefix = `${callback}(`;
    if (!body.startsWith(prefix) || !body.endsWith(');')) {
      throw new Error('Respuesta inesperada de Apps Script. Publica la versión actualizada de Code.gs.');
    }
    const result = JSON.parse(body.slice(prefix.length, -2)) as Record<string, unknown>;
    if (!result.ok) {
      throw new Error(String(result.error || 'Apps Script no pudo completar la solicitud.'));
    }
    return result;
  } catch (error) {
    window.clearTimeout(timeout);
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Se agotó el tiempo de espera al conectar con Apps Script.');
    }
    // If fetch() failed due to CORS/redirect/ad-blocker (TypeError), fall back to native JSONP <script>
    if (error instanceof TypeError && typeof document !== 'undefined') {
      return requestAppsScriptJsonpScript(endpoint, callback, 45_000);
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function fetchSheetTabs(
  config: ConnectionConfig
): Promise<{ sheets: SheetTab[]; selectedSheetGid: string }> {
  const result = await requestAppsScriptGet(config, 'sheets');
  const rawSheets = result.sheets;
  if (!Array.isArray(rawSheets) || rawSheets.length === 0) {
    throw new Error('Apps Script no devolvió pestañas disponibles.');
  }
  const sheets: SheetTab[] = rawSheets.map((item) => {
    const entry = item as Record<string, unknown>;
    return {
      name: String(entry.name || 'Hoja'),
      gid: String(entry.gid ?? ''),
    };
  });
  return {
    sheets,
    selectedSheetGid: String(result.selectedSheetGid || sheets[0].gid),
  };
}

export async function fetchStudentsFromSheet(
  config: ConnectionConfig,
  sheetGid: string
): Promise<{ students: Student[]; sheetName: string; sheetGid: string; apiVersion: string }> {
  const result = await requestAppsScriptGet(config, 'students', { sheetGid });
  const rawStudents = Array.isArray(result.students) ? result.students : [];
  const students: Student[] = rawStudents
    .map((item, idx) => {
      const record = item as Record<string, unknown>;
      return {
        SOURCE_ROW: Number(record.SOURCE_ROW || record.SHEET_ROW) || idx + 1,
        SHEET_ROW: record.SHEET_ROW ? Number(record.SHEET_ROW) : null,
        NOMBRE: String(record.NOMBRE || '').trim(),
        CODIGO: String(record.CODIGO || '').trim(),
        ESCUELA: String(record.ESCUELA || '').trim(),
        CORREO_INSTITUCIONAL: extractEmail(record.CORREO_INSTITUCIONAL),
      };
    })
    .filter((s) => s.NOMBRE || s.CORREO_INSTITUCIONAL);

  return {
    students,
    sheetName: String(result.sheetName || ''),
    sheetGid: String(result.sheetGid || sheetGid || ''),
    apiVersion: String(result.apiVersion || ''),
  };
}

export async function validateEmailAssetsRemote(
  config: ConnectionConfig,
  assets: EmailAsset[],
  signatureLogo?: { dataUrl?: string; showLogo?: boolean }
): Promise<AppsScriptValidationResult> {
  const url = config.webAppUrl.trim();
  const key = config.sendKey.trim();
  if (!url || !key) {
    throw new Error('Falta la URL de Apps Script o la clave de envío.');
  }

  const { attachments, inlineImages } = await prepareAllPayloads(assets, signatureLogo);

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'validateAttachments',
      key,
      attachments: attachments.map(({ name, mimeType, data }) => ({ name, mimeType, data })),
      inlineImages: inlineImages.map(({ name, mimeType, data, cid }) => ({ name, mimeType, data, cid })),
    }),
  });

  const result = (await response.json()) as Record<string, unknown>;
  if (!result.ok) {
    const rawError = String(result.error || 'Apps Script rechazó la comprobación.');
    throw new Error(
      `${rawError} Si agregaste, renombraste o quitaste imágenes, pega el Code.gs actualizado en Apps Script y publica una nueva versión.`
    );
  }

  const apiVersion = String(result.apiVersion || '');
  const supportsDynamicAssets = apiVersion === 'email-assets-dynamic-3';
  const confirmedNames = Array.isArray(result.attachments)
    ? result.attachments.map((file) => String((file as Record<string, unknown>).name || file))
    : [];
  const confirmedCids = Array.isArray(result.inlineImages)
    ? result.inlineImages.map((file) => String((file as Record<string, unknown>).cid || file))
    : [];

  const allAttachmentsConfirmed = attachments.every((item) => confirmedNames.includes(item.name));
  const allInlineConfirmed = inlineImages.every((item) => item.cid && confirmedCids.includes(item.cid));

  if (!allAttachmentsConfirmed || !allInlineConfirmed) {
    throw new Error(
      'La implementación publicada de Apps Script no confirmó todas las imágenes configuradas. Publica la versión actualizada de Code.gs.'
    );
  }

  return {
    ok: true,
    apiVersion,
    supportsDynamicAssets,
    message: `Apps Script (${apiVersion || 'activo'}) confirmó ${inlineImages.length} imagen(es) en el cuerpo y ${attachments.length} archivo(s) adjunto(s), sin enviar ningún correo.`,
  };
}

export async function sendEmailViaAppsScript(params: {
  config: ConnectionConfig;
  student: Student;
  destination: string;
  rendered: RenderedEmail;
  assets: EmailAsset[];
  signatureLogo?: { dataUrl?: string; showLogo?: boolean };
  updateSheet: boolean;
  activeSheetGid: string;
}): Promise<StudentStatus> {
  const { config, student, destination, rendered, assets, signatureLogo, updateSheet, activeSheetGid } = params;
  const url = config.webAppUrl.trim();
  const key = config.sendKey.trim();

  if (!url || !key) {
    return { type: 'error', message: 'Falta la URL de Apps Script o la clave de envío.' };
  }

  try {
    const { attachments, inlineImages } = await prepareAllPayloads(assets, signatureLogo);
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        key,
        to: destination || student.CORREO_INSTITUCIONAL,
        sheetRow: updateSheet ? student.SHEET_ROW : null,
        sheetGid: updateSheet ? activeSheetGid : null,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
        attachments: attachments.map(({ name, mimeType, data }) => ({ name, mimeType, data })),
        inlineImages: inlineImages.map(({ name, mimeType, data, cid }) => ({ name, mimeType, data, cid })),
        senderName: config.senderName.trim(),
      }),
    });

    const result = (await response.json()) as Record<string, unknown>;
    if (!result.ok) {
      return { type: 'error', message: String(result.error || 'Error desconocido al enviar.') };
    }

    const confirmedNames = Array.isArray(result.attachments) ? result.attachments.map(String) : [];
    const confirmedCids = Array.isArray(result.inlineImages) ? result.inlineImages.map(String) : [];
    const apiVersion = String(result.apiVersion || '');
    const versionOk = apiVersion === 'email-assets-dynamic-3' || apiVersion === 'email-assets-inline-2';
    const attachmentsVerified =
      versionOk &&
      attachments.every((item) => confirmedNames.includes(item.name)) &&
      inlineImages.every((item) => Boolean(item.cid && confirmedCids.includes(item.cid)));

    return {
      type: 'ok',
      attachmentsVerified,
      message: attachmentsVerified
        ? `Enviado con ${inlineImages.length} imagen(es) en el cuerpo y ${attachments.length} adjunto(s).`
        : 'El correo fue enviado, pero Apps Script no confirmó todas las imágenes. Revisa la versión desplegada de Code.gs.',
    };
  } catch (error) {
    return {
      type: 'error',
      message: error instanceof Error ? error.message : 'No se pudo conectar con Apps Script.',
    };
  }
}
