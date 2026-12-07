/**
 * Recibe un flyer del generador de flyers (uss-flyer-generator) y lo deja
 * como imagen dentro del mensaje de «Envío de correos a estudiantes».
 *
 * El generador abre esta página con ?desde=flyers y espera el aviso
 * «uss-correos-listo»; luego envía la imagen por postMessage. Aquí solo se
 * guarda en el almacenamiento del módulo de estudiantes (claves est_), para
 * que el módulo la cargue al montarse, incluso después de iniciar sesión.
 */
import { estimateDataUrlBytes, sanitizeCid, sanitizeFilename } from './imageUtils';
import { readJsonStorage, saveAssetBinary, writeJsonStorage } from './storage';
import type { EmailAsset } from './types';

export interface FlyerMessage {
  type: 'uss-flyer';
  dataUrl: string;
  fileName?: string;
  tipo?: string;
}

/** 20 MB: un flyer en HD pesa entre 2 y 8 MB. */
const MAX_DATA_URL_LENGTH = 20 * 1024 * 1024 * 1.37;

const ORIGENES_PRODUCCION = new Set([
  'https://informatica-uss.vercel.app',
  'https://ecosistema-uss.vercel.app',
  'https://uss-flyer-generator.vercel.app',
]);

/** Solo se acepta la imagen del generador de flyers propio (o de local). */
export function isAllowedFlyerOrigin(origin: string): boolean {
  if (ORIGENES_PRODUCCION.has(origin)) return true;
  try {
    const { protocol, hostname } = new URL(origin);
    return protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

export function isFlyerMessage(data: unknown): data is FlyerMessage {
  const d = data as Partial<FlyerMessage> | null;
  return (
    !!d &&
    d.type === 'uss-flyer' &&
    typeof d.dataUrl === 'string' &&
    /^data:image\/(png|jpeg|webp);base64,/.test(d.dataUrl) &&
    d.dataUrl.length < MAX_DATA_URL_LENGTH
  );
}

/** Guarda el flyer en el módulo de estudiantes. Devuelve el título de la imagen. */
export async function importFlyerToEstudiantes(msg: FlyerMessage): Promise<string> {
  const assets = readJsonStorage<EmailAsset[]>('est_assetsMeta', []);
  const tipo = (msg.tipo || 'Flyer').trim().slice(0, 60);
  const baseName = (msg.fileName || `Flyer ${tipo}`).replace(/\.[^.]+$/, '');
  const cid = sanitizeCid(`flyer_${tipo}`, new Set(assets.map((a) => a.cid)));
  const id = `asset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const mimeType = msg.dataUrl.slice(5, msg.dataUrl.indexOf(';'));

  await saveAssetBinary(id, msg.dataUrl);
  const asset: EmailAsset = {
    id,
    cid,
    name: sanitizeFilename(msg.fileName || `${baseName}.png`, 'png'),
    title: `Flyer · ${tipo}`,
    placement: 'inline',
    sourceUrl: '',
    mimeType,
    alt: `Flyer: ${tipo}`,
    plainTextLabel: `[Imagen incluida: flyer ${tipo}]`,
    widthPercent: 100,
    maxWidthPx: 640,
    align: 'center',
    rounded: false,
    border: false,
    sizeBytes: estimateDataUrlBytes(msg.dataUrl),
  };
  writeJsonStorage('est_assetsMeta', [...assets, asset]);

  const body = readJsonStorage<string>('est_bodyHtml', '');
  writeJsonStorage('est_bodyHtml', `${body}<p>[[IMG:${cid}]]</p>`);

  if (!readJsonStorage<string>('est_campaign', '').trim()) {
    writeJsonStorage('est_campaign', `Flyer ${tipo}`);
  }
  return asset.title;
}
