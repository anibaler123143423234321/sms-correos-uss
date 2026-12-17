import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BufferJSON, downloadMediaMessage } from '@whiskeysockets/baileys';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const MEDIA_DIR = path.join(
  process.env.WSP_DATA_DIR ? path.resolve(process.env.WSP_DATA_DIR) : path.join(__dirname, 'data'),
  'media',
);
fs.mkdirSync(MEDIA_DIR, { recursive: true });

const noopLogger = {
  level: 'silent',
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {},
  child() {
    return noopLogger;
  },
};

const EXT_BY_MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'application/pdf': 'pdf',
};

const MIME_BY_EXT = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  ogg: 'audio/ogg',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  pdf: 'application/pdf',
};

export function safeMediaId(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
}

/** Quita envoltorios (temporales, ver una vez, documento con texto) para llegar al contenido real. */
export function unwrapMessage(message) {
  let m = message;
  for (let i = 0; i < 5 && m; i++) {
    const inner =
      m.ephemeralMessage?.message ||
      m.viewOnceMessage?.message ||
      m.viewOnceMessageV2?.message ||
      m.viewOnceMessageV2Extension?.message ||
      m.documentWithCaptionMessage?.message ||
      m.editedMessage?.message;
    if (!inner) break;
    m = inner;
  }
  return m || null;
}

export function getMediaInfo(message) {
  const m = unwrapMessage(message);
  if (!m) return null;
  if (m.imageMessage) {
    return { kind: 'image', mimetype: m.imageMessage.mimetype || 'image/jpeg', caption: m.imageMessage.caption || '' };
  }
  if (m.videoMessage) {
    return { kind: 'video', mimetype: m.videoMessage.mimetype || 'video/mp4', caption: m.videoMessage.caption || '' };
  }
  if (m.stickerMessage) {
    return { kind: 'sticker', mimetype: m.stickerMessage.mimetype || 'image/webp', caption: '' };
  }
  if (m.audioMessage) {
    return {
      kind: 'audio',
      mimetype: m.audioMessage.mimetype || 'audio/ogg',
      caption: '',
      ptt: Boolean(m.audioMessage.ptt),
    };
  }
  if (m.documentMessage) {
    return {
      kind: 'document',
      mimetype: m.documentMessage.mimetype || 'application/octet-stream',
      caption: m.documentMessage.caption || '',
      fileName: m.documentMessage.fileName || m.documentMessage.title || 'archivo',
    };
  }
  return null;
}

function metaPath(id) {
  return path.join(MEDIA_DIR, `${id}.json`);
}

function binPath(id) {
  return path.join(MEDIA_DIR, `${id}.bin`);
}

function readMeta(id) {
  try {
    const p = metaPath(id);
    if (!fs.existsSync(p)) return null;
    return JSON.parse(fs.readFileSync(p, 'utf8'), BufferJSON.reviver);
  } catch {
    return null;
  }
}

function writeMeta(id, meta) {
  fs.writeFileSync(metaPath(id), JSON.stringify(meta, BufferJSON.replacer), 'utf8');
}

function mediaFields(id, info) {
  return {
    mediaUrl: `/monitor/media/${id}`,
    mediaType: info.kind,
    mediaMime: info.mimetype,
    fileName: info.fileName || undefined,
  };
}

/**
 * Registra un mensaje con multimedia (entrante, saliente o del historial) guardando
 * los datos necesarios para descargarlo bajo demanda. No descarga nada aquí.
 */
export function registerMediaMessage(msg) {
  const info = getMediaInfo(msg?.message);
  const id = safeMediaId(msg?.key?.id);
  if (!info || !id) return null;
  try {
    const existing = readMeta(id);
    if (!existing || !existing.raw) {
      writeMeta(id, {
        kind: info.kind,
        mimetype: info.mimetype,
        fileName: info.fileName || existing?.fileName || '',
        raw: { key: msg.key, message: msg.message, messageTimestamp: msg.messageTimestamp },
      });
    }
  } catch {
    // si falla el registro igual mostramos el mensaje
  }
  return { ...mediaFields(id, info), caption: info.caption || '' };
}

/** Guarda un archivo que nosotros enviamos (ya tenemos el buffer). */
export function saveOutgoingMedia(rawId, buffer, { kind, mimetype, fileName }) {
  const id = safeMediaId(rawId) || `out_${Date.now()}`;
  try {
    fs.writeFileSync(binPath(id), buffer);
    const existing = readMeta(id);
    writeMeta(id, {
      ...(existing || {}),
      kind,
      mimetype,
      fileName: fileName || existing?.fileName || '',
    });
  } catch (err) {
    console.error('[Media] No se pudo guardar el archivo enviado:', err?.message || err);
  }
  return mediaFields(id, { kind, mimetype, fileName });
}

/**
 * Devuelve { filePath, mimetype, fileName } descargando el archivo de WhatsApp si aún no
 * está en disco. Soporta los archivos antiguos guardados como <id>.jpg / <id>.png.
 */
export async function resolveMediaFile(name, getSock) {
  const base = path.basename(String(name || ''));
  const legacyPath = path.join(MEDIA_DIR, base);
  const legacyExt = path.extname(base).slice(1).toLowerCase();
  if (legacyExt && legacyExt !== 'json' && legacyExt !== 'bin' && fs.existsSync(legacyPath)) {
    return { filePath: legacyPath, mimetype: MIME_BY_EXT[legacyExt] || 'application/octet-stream', fileName: base };
  }

  const id = safeMediaId(base.replace(/\.[a-z0-9]+$/i, ''));
  if (!id) return null;
  const meta = readMeta(id);

  // Compatibilidad: <id>.jpg / <id>.png descargados por la versión anterior
  for (const ext of ['jpg', 'png', 'webp']) {
    const p = path.join(MEDIA_DIR, `${id}.${ext}`);
    if (fs.existsSync(p)) {
      return { filePath: p, mimetype: MIME_BY_EXT[ext], fileName: meta?.fileName || `${id}.${ext}` };
    }
  }

  const bp = binPath(id);
  if (fs.existsSync(bp)) {
    return { filePath: bp, mimetype: meta?.mimetype || 'application/octet-stream', fileName: meta?.fileName || id };
  }

  if (!meta?.raw?.message) return null;
  const sock = getSock();
  try {
    const buffer = await downloadMediaMessage(
      meta.raw,
      'buffer',
      {},
      sock ? { logger: noopLogger, reuploadRequest: sock.updateMediaMessage } : undefined,
    );
    if (!buffer || !buffer.length) return null;
    fs.writeFileSync(bp, buffer);
    return { filePath: bp, mimetype: meta.mimetype || 'application/octet-stream', fileName: meta.fileName || id };
  } catch (err) {
    console.warn(`[Media] No se pudo descargar ${id}:`, err?.message || err);
    return null;
  }
}

export function extensionFor(mimetype, fileName) {
  const fromName = path.extname(String(fileName || '')).slice(1).toLowerCase();
  if (fromName) return fromName;
  return EXT_BY_MIME[String(mimetype || '').split(';')[0]] || 'bin';
}

export function kindForMime(mimetype) {
  const m = String(mimetype || '').toLowerCase();
  if (m.startsWith('image/') && m !== 'image/gif' && m !== 'image/svg+xml') return 'image';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'audio';
  return 'document';
}
