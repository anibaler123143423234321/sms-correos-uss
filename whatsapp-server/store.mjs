import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.WSP_DATA_DIR
  ? path.resolve(process.env.WSP_DATA_DIR)
  : path.join(__dirname, 'data');
const AUTH_DIR = process.env.WSP_AUTH_DIR
  ? path.resolve(process.env.WSP_AUTH_DIR)
  : path.join(__dirname, 'auth');

const STORE_FILE = path.join(DATA_DIR, 'monitor-store.json');
const CONFIG_FILE = path.join(DATA_DIR, 'monitor-config.json');

export function resolveLidToPhone(jidOrLid) {
  const raw = String(jidOrLid || '');
  if (!raw.includes('@lid')) return '';
  const lid = raw.split('@')[0].split(':')[0].replace(/\D/g, '');
  if (!lid) return '';
  try {
    const filePath = path.join(AUTH_DIR, `lid-mapping-${lid}_reverse.json`);
    if (fs.existsSync(filePath)) {
      const val = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return normalizePhoneDigits(val);
    }
  } catch {
    // ignore
  }
  return '';
}

export const DEFAULT_CONFIG = {
  autoReplyEnabled: false,
  targetLabel: 'SUFICIENCIA',
  includeMatchedSuficiencia: true,
  replyDelaySec: 6,
  aiProvider: 'auto', // 'auto' | 'groq' | 'gemini' | 'openai' | 'local'
  aiBaseUrl: 'https://api.groq.com/openai/v1',
  aiApiKey: '',
  aiModel: 'qwen/qwen3.8-27b',
  geminiApiKey: '',
  openaiApiKey: '',
  customContext: '',
};

const DEFAULT_STORE = {
  labels: {}, // { [labelId]: { id, name, color } }
  chats: {},  // { [jid]: ChatRecord }
  studentDirectory: {}, // { [phoneDigits]: { name, curso, escuela, codigo } }
};

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function normalizePhoneDigits(raw) {
  const digits = String(raw || '').split('@')[0].split(':')[0].replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('51') && digits.length >= 11) return digits;
  if (digits.length === 9) return `51${digits}`;
  return digits;
}

export function loadConfig() {
  ensureDataDir();
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      return { ...DEFAULT_CONFIG, ...parsed };
    }
  } catch {
    // ignore corrupt config
  }
  return { ...DEFAULT_CONFIG };
}

export function saveConfig(nextConfig) {
  ensureDataDir();
  const merged = { ...loadConfig(), ...nextConfig };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}

export function normalizeTimestampMs(raw, fallback = 0) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  let num;
  if (typeof raw === 'object') {
    if (typeof raw.toNumber === 'function') num = raw.toNumber();
    else if ('low' in raw) num = Number(raw.low);
    else num = Number(raw);
  } else {
    num = Number(raw);
  }
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return num < 1e12 ? num * 1000 : num;
}

export function mediaPreviewText(m) {
  if (!m) return '';
  if (m.text) return m.text;
  switch (m.mediaType) {
    case 'image':
      return '📷 Imagen';
    case 'video':
      return '🎥 Video';
    case 'audio':
      return '🎤 Audio';
    case 'sticker':
      return 'Sticker';
    case 'document':
      return `📄 ${m.fileName || 'Documento'}`;
    default:
      return '';
  }
}

export function sortAndNormalizeChatMessages(chat, { reverseTies = false } = {}) {
  if (!chat) return chat;
  const rawList = Array.isArray(chat.messages) ? chat.messages : [];

  // Deduplicar por id conservando mediaUrl si una copia la tiene
  const byId = new Map();
  const deduped = [];
  for (let i = 0; i < rawList.length; i++) {
    const m = rawList[i];
    if (!m) continue;
    const normalized = {
      ...m,
      timestamp: normalizeTimestampMs(m.timestamp, 0),
    };
    if (normalized.id && byId.has(normalized.id)) {
      const existing = byId.get(normalized.id);
      for (const field of ['mediaUrl', 'mediaType', 'mediaMime', 'fileName', 'key']) {
        if (normalized[field] && !existing.msg[field]) existing.msg[field] = normalized[field];
      }
      if (normalized.timestamp && !existing.msg.timestamp) {
        existing.msg.timestamp = normalized.timestamp;
      }
      continue;
    }
    const entry = { msg: normalized, idx: i };
    if (normalized.id) byId.set(normalized.id, entry);
    deduped.push(entry);
  }

  deduped.sort((a, b) => {
    const diff = (a.msg.timestamp || 0) - (b.msg.timestamp || 0);
    if (diff !== 0) return diff;
    return reverseTies ? b.idx - a.idx : a.idx - b.idx;
  });

  // Mantener los 120 mensajes más recientes después de ordenar (más antiguo -> más nuevo)
  chat.messages = deduped.slice(-120).map((e) => e.msg);

  const last = chat.messages[chat.messages.length - 1];
  if (last) {
    chat.lastMessageAt = last.timestamp || chat.lastMessageAt || 0;
    chat.lastMessageText = mediaPreviewText(last);
    chat.lastFromMe = Boolean(last.fromMe);
    if (chat.lastFromMe) {
      chat.unreadCount = 0;
    }
  }
  return chat;
}

export function loadStore() {
  ensureDataDir();
  try {
    if (fs.existsSync(STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
      const chats = parsed.chats || {};
      for (const chat of Object.values(chats)) {
        const msgs = Array.isArray(chat?.messages) ? chat.messages : [];
        let desc = 0;
        let asc = 0;
        for (let i = 1; i < msgs.length; i++) {
          const prev = normalizeTimestampMs(msgs[i - 1]?.timestamp, 0);
          const curr = normalizeTimestampMs(msgs[i]?.timestamp, 0);
          if (curr < prev) desc++;
          else if (curr > prev) asc++;
        }
        sortAndNormalizeChatMessages(chat, { reverseTies: desc > asc });
      }
      return {
        labels: parsed.labels || {},
        chats,
        studentDirectory: parsed.studentDirectory || {},
      };
    }
  } catch {
    // ignore corrupt store
  }
  return structuredClone(DEFAULT_STORE);
}

let writeTimer = null;
export function scheduleSaveStore(store) {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    try {
      ensureDataDir();
      fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), 'utf8');
    } catch (err) {
      console.error('[MonitorStore] Error guardando store:', err);
    }
  }, 350);
}

export function getOrCreateChat(store, jid, meta = {}) {
  if (!jid || jid === 'status@broadcast' || jid.endsWith('@g.us')) return null;

  // Try to find existing chat by jid or matching phone
  const phone = normalizePhoneDigits(
    meta.phone || (jid.endsWith('@s.whatsapp.net') ? jid : resolveLidToPhone(jid)),
  );
  let key = jid;

  if (!store.chats[key] && phone) {
    const byPhone = Object.values(store.chats).find((c) => c.phone && c.phone === phone);
    if (byPhone) key = byPhone.jid;
  }

  if (!store.chats[key]) {
    const studentInfo = phone ? store.studentDirectory[phone] : null;
    store.chats[key] = {
      jid: key,
      altJid: meta.altJid || null,
      phone: phone || '',
      name: meta.name || studentInfo?.name || phone || key.split('@')[0],
      curso: studentInfo?.curso || '',
      escuela: studentInfo?.escuela || '',
      codigo: studentInfo?.codigo || '',
      seguimientoId: studentInfo?.seguimientoId || null,
      seguimientoEstado: studentInfo?.seguimientoEstado || '',
      labelIds: [],
      manualSuficiencia: Boolean(studentInfo),
      unreadCount: 0,
      lastMessageAt: 0,
      lastMessageText: '',
      lastFromMe: false,
      aiSummary: '',
      aiIntent: '',
      aiPriority: 'media',
      aiSuggestedReply: '',
      aiAttachGuide: false,
      aiShouldAutoReply: false,
      aiUpdatedAt: 0,
      aiSource: '',
      lastAutoReplyAt: 0,
      messages: [],
    };
  } else {
    const chat = store.chats[key];
    if (phone && !chat.phone) chat.phone = phone;
    if (meta.altJid && !chat.altJid) chat.altJid = meta.altJid;
    if (meta.name && (!chat.name || chat.name === chat.phone || chat.name === key.split('@')[0])) {
      chat.name = meta.name;
    }
    if (chat.phone && store.studentDirectory[chat.phone]) {
      const info = store.studentDirectory[chat.phone];
      if (info.name) chat.name = info.name;
      if (info.curso) chat.curso = info.curso;
      if (info.escuela) chat.escuela = info.escuela;
      if (info.codigo) chat.codigo = info.codigo;
      if (info.seguimientoId) chat.seguimientoId = info.seguimientoId;
      if (info.seguimientoEstado) chat.seguimientoEstado = info.seguimientoEstado;
      chat.manualSuficiencia = true;
    }
  }

  return store.chats[key];
}

export function appendChatMessage(store, jid, msgRecord, meta = {}) {
  const chat = getOrCreateChat(store, jid, meta);
  if (!chat) return null;

  const ts = normalizeTimestampMs(msgRecord.timestamp, Date.now());
  const normalized = { ...msgRecord, timestamp: ts };

  if (normalized.id) {
    const existing = chat.messages.find((m) => m.id === normalized.id);
    if (existing) {
      let changed = false;
      for (const field of ['mediaUrl', 'mediaType', 'mediaMime', 'fileName', 'key']) {
        if (normalized[field] && !existing[field]) {
          existing[field] = normalized[field];
          changed = true;
        }
      }
      if (normalized.text && !existing.text) {
        existing.text = normalized.text;
        changed = true;
      }
      if (changed) scheduleSaveStore(store);
      return chat;
    }
  }

  const prevLastTs = chat.lastMessageAt || 0;
  chat.messages.push(normalized);

  if (!meta.skipSort) {
    sortAndNormalizeChatMessages(chat);
  } else if (ts >= prevLastTs) {
    chat.lastMessageAt = ts;
    chat.lastMessageText = mediaPreviewText(normalized);
    chat.lastFromMe = Boolean(normalized.fromMe);
  }

  if (!meta.isHistory) {
    if (!normalized.fromMe && ts >= prevLastTs) {
      chat.unreadCount = (chat.unreadCount || 0) + 1;
    } else if (normalized.fromMe && chat.lastFromMe) {
      chat.unreadCount = 0;
    }
  }

  scheduleSaveStore(store);
  return chat;
}

/**
 * Aplica (o quita, si emoji está vacío) una reacción de WhatsApp sobre un mensaje del chat.
 * En chats 1 a 1 hay como máximo una reacción nuestra y una del estudiante.
 */
export function applyReaction(store, chat, targetId, { emoji, fromMe, timestamp }) {
  if (!chat || !targetId) return false;
  const target = (chat.messages || []).find((m) => m.id === targetId);
  if (!target) return false;
  const actor = fromMe ? 'me' : 'them';
  const list = Array.isArray(target.reactions) ? target.reactions.filter((r) => r.actor !== actor) : [];
  if (emoji) {
    list.push({ emoji, actor, fromMe: Boolean(fromMe), timestamp: normalizeTimestampMs(timestamp, Date.now()) });
  }
  target.reactions = list;
  scheduleSaveStore(store);
  return true;
}

export function resolveChatLabels(store, chat) {
  const names = [];
  for (const id of chat.labelIds || []) {
    const lbl = store.labels[id];
    if (lbl?.name) names.push(lbl.name);
  }
  return names;
}

export function chatHasLabel(store, chat, targetLabel) {
  if (!targetLabel) return true;
  const target = String(targetLabel).trim().toUpperCase();
  const names = resolveChatLabels(store, chat).map((n) => n.trim().toUpperCase());
  if (names.includes(target)) return true;
  if (target === 'SUFICIENCIA' && chat.manualSuficiencia) return true;
  return false;
}
