import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import {
  appendChatMessage,
  applyReaction,
  chatHasLabel,
  getOrCreateChat,
  loadConfig,
  loadStore,
  normalizePhoneDigits,
  normalizeTimestampMs,
  resolveChatLabels,
  resolveLidToPhone,
  saveConfig,
  scheduleSaveStore,
  sortAndNormalizeChatMessages,
} from './store.mjs';
import {
  kindForMime,
  registerMediaMessage,
  resolveMediaFile,
  saveOutgoingMedia,
  unwrapMessage,
} from './media.mjs';
import { analyzeConversation } from './ai.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Cargar variables de ../.env si no están ya en process.env
try {
  const envPath = path.resolve(__dirname, '..', '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const k = trimmed.slice(0, eqIdx).trim();
      const v = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      if (k && !(k in process.env)) process.env[k] = v;
    }
  }
} catch {
  // ignore .env read errors
}
const AUTH_DIR = process.env.WSP_AUTH_DIR
  ? path.resolve(process.env.WSP_AUTH_DIR)
  : path.join(__dirname, 'auth');
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const PORT = Number(process.env.PORT || process.env.WSP_PORT || 4322);
const HOST = process.env.WSP_HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');

let sock = null;
let status = 'disconnected'; // 'disconnected' | 'connecting' | 'qr' | 'connected'
let qrDataUrl = null;
let connectedPhone = null;
let connectedName = null;
let lastError = null;
let starting = false;

const store = loadStore();
let monitorConfig = loadConfig();
const pendingAutoReplies = new Map();

function enrichChatIdentityAndSummary(chat) {
  if (!chat) return;
  if (!chat.phone && chat.jid.includes('@lid')) {
    const resolved = resolveLidToPhone(chat.jid);
    if (resolved) chat.phone = resolved;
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
  const rawLid = chat.jid.split('@')[0];
  if (!chat.name || chat.name === rawLid || chat.name === chat.phone) {
    for (const m of chat.messages || []) {
      if (m.fromMe && m.text) {
        const match = m.text.match(/^Hola\s+([A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ\s]{3,55}?),\s+te saludamos/i);
        if (match) {
          chat.name = match[1].trim();
          break;
        }
      }
    }
  }
}

const GUIDE_IMAGES = ['media/afiche-examen-suficiencia.png', 'media/guia-programacion-pago.png'];
const mediaInflight = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (const c of Object.values(store.chats)) {
  enrichChatIdentityAndSummary(c);
}
scheduleSaveStore(store);

function normalizePeruJid(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return null;
  const full = digits.startsWith('51') && digits.length >= 11 ? digits : `51${digits}`;
  if (full.length < 11) return null;
  return `${full}@s.whatsapp.net`;
}

/** Texto legible de un mensaje sin multimedia (la multimedia se registra aparte). */
function extractMessageText(msg) {
  const m = unwrapMessage(msg?.message);
  if (!m) return '';
  if (m.conversation) return m.conversation;
  if (m.extendedTextMessage?.text) return m.extendedTextMessage.text;
  if (m.buttonsResponseMessage?.selectedDisplayText) return m.buttonsResponseMessage.selectedDisplayText;
  if (m.listResponseMessage?.title) return m.listResponseMessage.title;
  if (m.templateButtonReplyMessage?.selectedDisplayText) return m.templateButtonReplyMessage.selectedDisplayText;
  if (m.contactMessage?.displayName) return `👤 Contacto: ${m.contactMessage.displayName}`;
  if (m.locationMessage) return '📍 Ubicación compartida';
  return '';
}

function extractReaction(msg) {
  const m = unwrapMessage(msg?.message);
  const r = m?.reactionMessage;
  if (!r?.key?.id) return null;
  return {
    targetId: r.key.id,
    emoji: r.text || '',
    fromMe: Boolean(msg.key?.fromMe),
    timestamp: r.senderTimestampMs || msg.messageTimestamp,
  };
}

function extractRevokedId(msg) {
  const m = unwrapMessage(msg?.message);
  const p = m?.protocolMessage;
  if (p && (p.type === 0 || p.type === 'REVOKE') && p.key?.id) return p.key.id;
  return null;
}

function buildMessageRecord(msg, ts) {
  const media = registerMediaMessage(msg);
  const text = media ? media.caption : extractMessageText(msg);
  if (!text && !media) return null;
  const record = {
    id: msg.key?.id || `msg_${ts}_${Math.random().toString(36).slice(2, 7)}`,
    fromMe: Boolean(msg.key?.fromMe),
    text: text || '',
    timestamp: ts,
  };
  if (media) {
    record.mediaUrl = media.mediaUrl;
    record.mediaType = media.mediaType;
    record.mediaMime = media.mediaMime;
    if (media.fileName) record.fileName = media.fileName;
  }
  if (msg.key?.id && msg.key?.remoteJid) {
    record.key = { remoteJid: msg.key.remoteJid, fromMe: Boolean(msg.key.fromMe), id: msg.key.id };
  }
  return record;
}

/** Procesa reacciones y mensajes eliminados. Devuelve true si el mensaje ya fue manejado. */
function handleSpecialMessage(msg, jid, meta) {
  const reaction = extractReaction(msg);
  if (reaction) {
    const chat = getOrCreateChat(store, jid, meta);
    applyReaction(store, chat, reaction.targetId, reaction);
    return true;
  }
  const revokedId = extractRevokedId(msg);
  if (revokedId) {
    const chat = getOrCreateChat(store, jid, meta);
    const target = chat?.messages?.find((m) => m.id === revokedId);
    if (target) {
      target.deleted = true;
      target.text = '';
      scheduleSaveStore(store);
    }
    return true;
  }
  return false;
}

function getChatSendJid(chat) {
  if (chat.jid.endsWith('@s.whatsapp.net')) return chat.jid;
  if (chat.altJid && chat.altJid.endsWith('@s.whatsapp.net')) return chat.altJid;
  if (chat.phone) return `${chat.phone}@s.whatsapp.net`;
  return chat.jid;
}

function toStoredKey(key) {
  if (!key?.id || !key?.remoteJid) return undefined;
  return { remoteJid: key.remoteJid, fromMe: Boolean(key.fromMe), id: key.id };
}

function readPublicFile(relPath) {
  const safeRel = String(relPath).replace(/^\/+/, '');
  const fullPath = path.resolve(PUBLIC_DIR, safeRel);
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath)) return null;
  const lower = fullPath.toLowerCase();
  const mimetype = lower.endsWith('.jpg') || lower.endsWith('.jpeg') ? 'image/jpeg' : 'image/png';
  return { buffer: fs.readFileSync(fullPath), mimetype, fileName: path.basename(fullPath) };
}

function parseDataUrl(dataUrl) {
  const match = String(dataUrl || '').match(/^data:([^;,]*)(;base64)?,(.*)$/s);
  if (!match) return null;
  const mimetype = match[1] || 'application/octet-stream';
  const buffer = match[2] ? Buffer.from(match[3], 'base64') : Buffer.from(decodeURIComponent(match[3]), 'utf8');
  return { mimetype, buffer };
}

/**
 * Envía un archivo (imagen, video, audio o documento) y lo registra en el chat con su vista previa.
 */
async function sendMediaToChat(chat, targetJid, { buffer, mimetype, fileName, caption }) {
  const kind = kindForMime(mimetype);
  let content;
  if (kind === 'image') content = { image: buffer, mimetype, caption: caption || undefined };
  else if (kind === 'video') content = { video: buffer, mimetype, caption: caption || undefined };
  else if (kind === 'audio') content = { audio: buffer, mimetype };
  else {
    content = {
      document: buffer,
      mimetype: mimetype || 'application/octet-stream',
      fileName: fileName || 'archivo',
      caption: caption || undefined,
    };
  }
  const sent = await sock.sendMessage(targetJid, content);
  const id = sent?.key?.id || `out_${Date.now()}`;
  const fields = saveOutgoingMedia(id, buffer, { kind, mimetype, fileName });
  appendChatMessage(store, chat.jid, {
    id,
    fromMe: true,
    text: caption || '',
    ...fields,
    key: toStoredKey(sent?.key),
    timestamp: Date.now(),
  });
  return sent;
}

async function sendGuideImages(chat, targetJid) {
  for (const rel of GUIDE_IMAGES) {
    const file = readPublicFile(rel);
    if (!file) {
      console.warn(`[WhatsApp] No se encontró public/${rel}`);
      continue;
    }
    await sleep(650);
    await sendMediaToChat(chat, targetJid, file);
  }
}

function resolveIncomingJidAndPhone(msg) {
  const remoteJid = msg?.key?.remoteJid || '';
  const altJid = msg?.key?.remoteJidAlt || msg?.key?.senderPn || '';
  let phone = '';
  if (remoteJid.endsWith('@s.whatsapp.net')) {
    phone = normalizePhoneDigits(remoteJid);
  } else if (altJid && altJid.includes('@s.whatsapp.net')) {
    phone = normalizePhoneDigits(altJid);
  } else if (altJid && /^\d{9,15}$/.test(altJid.replace(/\D/g, ''))) {
    phone = normalizePhoneDigits(altJid);
  }
  const preferredJid = remoteJid.endsWith('@s.whatsapp.net')
    ? remoteJid
    : altJid.endsWith('@s.whatsapp.net')
      ? altJid
      : remoteJid;
  return { jid: preferredJid, altJid: remoteJid !== preferredJid ? remoteJid : altJid || null, phone };
}

async function sendPublicImage(chat, targetJid, publicPath) {
  const file = readPublicFile(publicPath);
  if (!file) return null;
  await sleep(650);
  return sendMediaToChat(chat, targetJid, file);
}

async function runAnalysisAndMaybeAutoReply(chat, { isNewIncoming = false, regenerate = false, mode = 'auto', curso = '', carrera = '' } = {}) {
  try {
    const chatWithLabels = { ...chat, labels: resolveChatLabels(store, chat) };
    const analysis = await analyzeConversation(chatWithLabels, monitorConfig, { regenerate, mode, curso, carrera });
    chat.aiSummary = analysis.resumen;
    chat.aiIntent = analysis.intencion;
    chat.aiPriority = analysis.prioridad;
    chat.aiSuggestedReply = analysis.respuestaSugerida;
    chat.aiAttachGuide = analysis.adjuntarGuia;
    chat.aiShouldAutoReply = analysis.shouldAutoReply;
    chat.aiSource = analysis.aiSource;
    chat.aiUpdatedAt = Date.now();
    scheduleSaveStore(store);

    if (!isNewIncoming) return;
    if (!monitorConfig.autoReplyEnabled) return;
    if (!analysis.shouldAutoReply || !analysis.respuestaSugerida) return;
    if (status !== 'connected' || !sock) return;

    const matchesTarget =
      chatHasLabel(store, chat, monitorConfig.targetLabel) ||
      (monitorConfig.includeMatchedSuficiencia && chat.manualSuficiencia);
    if (!matchesTarget) return;

    // Anti-spam cooldown: don't auto-reply to the same chat within 60 seconds
    if (chat.lastAutoReplyAt && Date.now() - chat.lastAutoReplyAt < 60_000) return;

    if (pendingAutoReplies.has(chat.jid)) {
      clearTimeout(pendingAutoReplies.get(chat.jid));
    }

    const delayMs = Math.max(2, Number(monitorConfig.replyDelaySec || 6)) * 1000;
    const timer = setTimeout(async () => {
      pendingAutoReplies.delete(chat.jid);
      if (!monitorConfig.autoReplyEnabled || status !== 'connected' || !sock) return;
      if (chat.lastFromMe) return; // Coordinator already replied manually

      try {
        const targetJid = getChatSendJid(chat);
        const sent = await sock.sendMessage(targetJid, { text: analysis.respuestaSugerida });
        chat.lastAutoReplyAt = Date.now();
        appendChatMessage(store, chat.jid, {
          id: sent?.key?.id || `auto_${Date.now()}`,
          fromMe: true,
          autoReplied: true,
          text: analysis.respuestaSugerida,
          key: toStoredKey(sent?.key),
          timestamp: Date.now(),
        });

        if (analysis.adjuntarGuia) {
          await sendGuideImages(chat, targetJid);
        }
        console.log(`[Monitor IA] Auto-respuesta enviada a ${chat.name} (${chat.phone || chat.jid})`);
      } catch (err) {
        console.error('[Monitor IA] Error enviando auto-respuesta:', err);
      }
    }, delayMs);

    pendingAutoReplies.set(chat.jid, timer);
  } catch (err) {
    console.error('[Monitor IA] Error analizando chat:', err);
  }
}

async function startSocket() {
  if (starting || status === 'connected') return;
  starting = true;
  lastError = null;
  status = 'connecting';

  try {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    const { version } = await fetchLatestBaileysVersion();

    sock = makeWASocket({
      version,
      auth: state,
      browser: Browsers.macOS('Desktop'),
      syncFullHistory: false,
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        status = 'qr';
        qrDataUrl = await QRCode.toDataURL(qr, { margin: 2, width: 280 });
      }

      if (connection === 'open') {
        status = 'connected';
        qrDataUrl = null;
        connectedPhone = sock?.user?.id ? sock.user.id.split(':')[0].split('@')[0] : null;
        connectedName = sock?.user?.name || null;
        lastError = null;
        console.log(`[WhatsApp] Conectado como ${connectedName || ''} (${connectedPhone || ''})`);
      }

      if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode;
        const shouldReconnect = code !== DisconnectReason.loggedOut;
        status = 'disconnected';
        qrDataUrl = null;
        connectedPhone = null;
        connectedName = null;
        sock = null;
        if (shouldReconnect) {
          console.log('[WhatsApp] Reconectando...');
          setTimeout(() => startSocket(), 2500);
        } else {
          console.log('[WhatsApp] Sesión cerrada. Limpiando credenciales para nuevo QR...');
          fs.rmSync(AUTH_DIR, { recursive: true, force: true });
          setTimeout(() => startSocket(), 1500);
        }
      }
    });

    // Sincronización de etiquetas de WhatsApp Business
    sock.ev.on('labels.edit', (label) => {
      if (!label?.id) return;
      if (label.deleted) {
        delete store.labels[label.id];
      } else {
        store.labels[label.id] = {
          id: label.id,
          name: label.name || `Etiqueta ${label.id}`,
          color: label.color ?? 0,
        };
      }
      scheduleSaveStore(store);
    });

    sock.ev.on('labels.association', ({ association, type }) => {
      const chatId = association?.chatId;
      const labelId = association?.labelId;
      if (!chatId || !labelId) return;
      const chat = getOrCreateChat(store, chatId);
      if (!chat) return;
      const set = new Set(chat.labelIds || []);
      if (type === 'add' || association.type === 'add') {
        set.add(labelId);
      } else if (type === 'remove' || association.type === 'remove') {
        set.delete(labelId);
      }
      chat.labelIds = Array.from(set);
      scheduleSaveStore(store);
    });

    sock.ev.on('chats.upsert', (chats) => {
      for (const c of chats || []) {
        if (!c?.id) continue;
        getOrCreateChat(store, c.id, { name: c.name || c.verifiedName || undefined });
      }
      scheduleSaveStore(store);
    });

    sock.ev.on('contacts.upsert', (contacts) => {
      for (const ct of contacts || []) {
        if (!ct?.id) continue;
        const contactName = ct.name || ct.notify || ct.verifiedName;
        const phone = ct.phoneNumber ? normalizePhoneDigits(ct.phoneNumber) : resolveLidToPhone(ct.id);
        if (contactName || phone) {
          getOrCreateChat(store, ct.id, { name: contactName || undefined, phone: phone || undefined });
        }
      }
      scheduleSaveStore(store);
    });

    sock.ev.on('messaging-history.set', ({ chats, contacts, messages }) => {
      for (const ct of contacts || []) {
        if (!ct?.id) continue;
        const contactName = ct.name || ct.notify || ct.verifiedName;
        const phone = ct.phoneNumber ? normalizePhoneDigits(ct.phoneNumber) : resolveLidToPhone(ct.id);
        if (contactName || phone) {
          getOrCreateChat(store, ct.id, { name: contactName || undefined, phone: phone || undefined });
        }
      }
      for (const c of chats || []) {
        if (!c?.id) continue;
        getOrCreateChat(store, c.id, { name: c.name || c.verifiedName || undefined });
      }
      // Baileys entrega el historial en orden descendente; invertimos y ordenamos ascendente
      const orderedHistory = [...(messages || [])]
        .reverse()
        .map((msg, idx) => ({ msg, idx, ts: normalizeTimestampMs(msg?.messageTimestamp, 0) }))
        .sort((a, b) => (a.ts - b.ts) || (a.idx - b.idx));

      for (const { msg, ts } of orderedHistory) {
        const { jid, altJid, phone } = resolveIncomingJidAndPhone(msg);
        if (!jid || jid === 'status@broadcast' || jid.endsWith('@g.us')) continue;
        const fromMe = Boolean(msg.key?.fromMe);
        const meta = { altJid, phone, name: !fromMe ? msg.pushName || undefined : undefined };
        if (handleSpecialMessage(msg, jid, meta)) continue;
        const record = buildMessageRecord(msg, ts || Date.now());
        if (!record) continue;
        appendChatMessage(store, jid, record, { ...meta, isHistory: true, skipSort: true });
      }
      for (const c of Object.values(store.chats)) {
        sortAndNormalizeChatMessages(c);
        enrichChatIdentityAndSummary(c);
      }
      scheduleSaveStore(store);
    });

    // Monitoreo en tiempo real de mensajes entrantes y salientes
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify' && type !== 'append') return;

      const isHistory = type !== 'notify';
      const orderedBatch = [...(messages || [])]
        .map((msg, idx) => ({ msg, idx, ts: normalizeTimestampMs(msg?.messageTimestamp, Date.now()) }))
        .sort((a, b) => (a.ts - b.ts) || (a.idx - b.idx));

      for (const { msg, ts } of orderedBatch) {
        if (!msg?.message) continue;
        const { jid, altJid, phone } = resolveIncomingJidAndPhone(msg);
        if (!jid || jid === 'status@broadcast' || jid.endsWith('@g.us')) continue;

        const fromMe = Boolean(msg.key?.fromMe);
        const meta = { altJid, phone, name: !fromMe ? msg.pushName || undefined : undefined };
        if (handleSpecialMessage(msg, jid, meta)) continue;

        const record = buildMessageRecord(msg, ts);
        if (!record) continue;

        const chat = appendChatMessage(store, jid, record, { ...meta, isHistory });

        if (chat && !fromMe && type === 'notify' && monitorConfig.autoReplyEnabled) {
          await runAnalysisAndMaybeAutoReply(chat, { isNewIncoming: true });
        }
      }
    });
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    status = 'disconnected';
    console.error('[WhatsApp] Error al iniciar:', lastError);
  } finally {
    starting = false;
  }
}

function sendJson(res, code, data) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(data));
}

function readBody(req, maxBytes = 20e6) {
  return new Promise((resolve, reject) => {
    let body = '';
    let aborted = false;
    req.on('data', (chunk) => {
      if (aborted) return;
      body += chunk;
      if (body.length > maxBytes) {
        aborted = true;
        reject(new Error('Los archivos superan el tamaño permitido.'));
      }
    });
    req.on('end', () => {
      if (aborted) return;
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function serializeChatSummary(chat) {
  const rawLid = chat.jid.split('@')[0];
  const displayName =
    chat.name && chat.name !== rawLid
      ? chat.name
      : chat.phone
        ? `+${chat.phone}`
        : chat.name || rawLid;

  return {
    jid: chat.jid,
    phone: chat.phone,
    name: displayName,
    curso: chat.curso,
    escuela: chat.escuela,
    codigo: chat.codigo,
    seguimientoId: chat.seguimientoId || null,
    seguimientoEstado: chat.seguimientoEstado || '',
    labels: resolveChatLabels(store, chat),
    manualSuficiencia: Boolean(chat.manualSuficiencia),
    unreadCount: chat.unreadCount || 0,
    lastMessageAt: chat.lastMessageAt || 0,
    lastMessageText: chat.lastMessageText || '',
    lastFromMe: Boolean(chat.lastFromMe),
    aiSummary: chat.aiSummary || '',
    aiIntent: chat.aiIntent || '',
    aiPriority: chat.aiPriority || 'media',
    aiSuggestedReply: chat.aiSuggestedReply || '',
    aiAttachGuide: Boolean(chat.aiAttachGuide),
    aiShouldAutoReply: Boolean(chat.aiShouldAutoReply),
    aiSource: chat.aiSource || '',
    aiUpdatedAt: chat.aiUpdatedAt || 0,
    lastAutoReplyAt: chat.lastAutoReplyAt || 0,
    messageCount: (chat.messages || []).length,
  };
}

function sanitizeConfigForClient(cfg) {
  return {
    autoReplyEnabled: Boolean(cfg.autoReplyEnabled),
    targetLabel: cfg.targetLabel || 'SUFICIENCIA',
    includeMatchedSuficiencia: Boolean(cfg.includeMatchedSuficiencia),
    replyDelaySec: Number(cfg.replyDelaySec || 6),
    aiProvider: cfg.aiProvider || 'auto',
    aiBaseUrl: cfg.aiBaseUrl || process.env.AI_BASE_URL || 'https://api.groq.com/openai/v1',
    aiModel: cfg.aiModel || process.env.AI_MODEL || 'qwen/qwen3.8-27b',
    hasGroqKey: Boolean((cfg.aiApiKey || process.env.AI_API_KEY || '').trim()),
    hasGeminiKey: Boolean((cfg.geminiApiKey || process.env.GEMINI_API_KEY || '').trim()),
    hasOpenaiKey: Boolean((cfg.openaiApiKey || process.env.OPENAI_API_KEY || '').trim()),
    customContext: cfg.customContext || '',
  };
}

function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (process.env.SUPABASE_ANON_KEY || '').trim();
  return { url, key, enabled: Boolean(url && key) };
}

async function syncFromSupabaseSeguimiento(periodo = '2027-01') {
  const { url, key, enabled } = getSupabaseConfig();
  if (!enabled) {
    throw new Error('Faltan SUPABASE_URL o SUPABASE_ANON_KEY en .env');
  }
  const endpoint = `${url}/rest/v1/tbl_suficiencia_seguimiento?periodo=eq.${encodeURIComponent(periodo)}&select=id,cod_univ,nombres,escuela,curso_objetivo,celular,celular_2,estado,contactado_whatsapp`;
  const res = await fetch(endpoint, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
    },
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Supabase HTTP ${res.status}: ${txt.slice(0, 150)}`);
  }
  const rows = await res.json();
  let linked = 0;

  for (const r of Array.isArray(rows) ? rows : []) {
    const phones = [normalizePhoneDigits(r.celular), normalizePhoneDigits(r.celular_2)].filter(Boolean);
    for (const digits of phones) {
      store.studentDirectory[digits] = {
        name: r.nombres || '',
        curso: r.curso_objetivo || '',
        escuela: r.escuela || '',
        codigo: r.cod_univ || '',
        seguimientoId: r.id,
        seguimientoEstado: r.estado || '',
      };
      const existingChat = Object.values(store.chats).find((c) => c.phone === digits);
      if (existingChat) {
        enrichChatIdentityAndSummary(existingChat);
        linked++;
      }
    }
  }

  for (const c of Object.values(store.chats)) {
    enrichChatIdentityAndSummary(c);
  }
  scheduleSaveStore(store);
  return { totalRows: Array.isArray(rows) ? rows.length : 0, linked };
}

async function updateSupabaseEstado(chat, nextEstado) {
  const { url, key, enabled } = getSupabaseConfig();
  if (!enabled) {
    throw new Error('Faltan SUPABASE_URL o SUPABASE_ANON_KEY en .env');
  }
  if (!chat.seguimientoId) {
    await syncFromSupabaseSeguimiento();
  }
  if (!chat.seguimientoId) {
    throw new Error('Este chat aún no está vinculado a un registro de Seguimiento USS (verifica su número).');
  }

  const endpoint = `${url}/rest/v1/tbl_suficiencia_seguimiento?id=eq.${chat.seguimientoId}`;
  const res = await fetch(endpoint, {
    method: 'PATCH',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({
      estado: nextEstado,
      contactado_whatsapp: true,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Supabase HTTP ${res.status}: ${txt.slice(0, 150)}`);
  }

  chat.seguimientoEstado = nextEstado;
  if (chat.phone && store.studentDirectory[chat.phone]) {
    store.studentDirectory[chat.phone].seguimientoEstado = nextEstado;
  }
  scheduleSaveStore(store);
  return chat;
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const url = parsedUrl.pathname;

  if (req.method === 'GET' && url === '/') {
    return sendJson(res, 200, { ok: true, service: 'uss-whatsapp-server', status });
  }

  if (req.method === 'GET' && url === '/status') {
    return sendJson(res, 200, {
      ok: true,
      status,
      qrDataUrl,
      phone: connectedPhone,
      name: connectedName,
      error: lastError,
    });
  }

  if (req.method === 'POST' && url === '/connect') {
    await startSocket();
    return sendJson(res, 200, { ok: true, status, qrDataUrl });
  }

  if (req.method === 'POST' && url === '/logout') {
    try {
      if (sock) await sock.logout();
    } catch {
      // ignore
    }
    sock = null;
    status = 'disconnected';
    qrDataUrl = null;
    connectedPhone = null;
    connectedName = null;
    fs.rmSync(AUTH_DIR, { recursive: true, force: true });
    return sendJson(res, 200, { ok: true, status });
  }

  if (req.method === 'POST' && url === '/send') {
    if (!sock || status !== 'connected') {
      return sendJson(res, 400, { ok: false, error: 'WhatsApp no está conectado. Escanea el QR primero.' });
    }
    try {
      const { phone, message, images, studentMeta } = await readBody(req);
      const jid = normalizePeruJid(phone);
      if (!jid) {
        return sendJson(res, 400, { ok: false, error: 'Número de celular inválido.' });
      }
      const hasImages = Array.isArray(images) && images.length > 0;
      if (!String(message || '').trim() && !hasImages) {
        return sendJson(res, 400, { ok: false, error: 'El mensaje está vacío.' });
      }

      const [check] = await sock.onWhatsApp(jid);
      if (!check?.exists) {
        return sendJson(res, 404, { ok: false, error: 'El número no tiene cuenta de WhatsApp.' });
      }

      const phoneDigits = normalizePhoneDigits(phone);
      if (studentMeta?.name && phoneDigits) {
        store.studentDirectory[phoneDigits] = {
          name: studentMeta.name,
          curso: studentMeta.curso || '',
          escuela: studentMeta.escuela || '',
          codigo: studentMeta.codigo || '',
        };
      }

      const chatForSend = getOrCreateChat(store, check.jid, { phone: phoneDigits, name: studentMeta?.name });
      let lastId = null;
      if (String(message || '').trim()) {
        const sent = await sock.sendMessage(check.jid, { text: String(message) });
        lastId = sent?.key?.id || null;
        appendChatMessage(
          store,
          check.jid,
          {
            id: lastId || `out_${Date.now()}`,
            fromMe: true,
            text: String(message),
            key: toStoredKey(sent?.key),
            timestamp: Date.now(),
          },
          { phone: phoneDigits, name: studentMeta?.name },
        );
      }

      if (hasImages && chatForSend) {
        for (const img of images) {
          let file = null;
          if (img?.publicPath) {
            file = readPublicFile(img.publicPath);
          } else if (img?.dataUrl) {
            const parsed = parseDataUrl(img.dataUrl);
            if (parsed) file = { ...parsed, fileName: img.name || 'imagen' };
          }
          if (file) {
            await sleep(700);
            const sentImg = await sendMediaToChat(chatForSend, check.jid, {
              ...file,
              caption: img?.caption ? String(img.caption) : '',
            });
            lastId = sentImg?.key?.id || lastId;
          }
        }
      }

      return sendJson(res, 200, { ok: true, messageId: lastId });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return sendJson(res, 500, { ok: false, error: msg });
    }
  }

  // ---- MONITOREO & IA ENDPOINTS ----

  if (req.method === 'GET' && url.startsWith('/monitor/media/')) {
    const name = decodeURIComponent(url.slice('/monitor/media/'.length));
    try {
      let pending = mediaInflight.get(name);
      if (!pending) {
        pending = resolveMediaFile(name, () => (status === 'connected' ? sock : null));
        mediaInflight.set(name, pending);
        pending.finally(() => mediaInflight.delete(name));
      }
      const file = await pending;
      if (!file) {
        return sendJson(res, 404, { ok: false, error: 'Archivo no disponible' });
      }
      const stat = fs.statSync(file.filePath);
      const asDownload = parsedUrl.searchParams.get('download') === '1';
      res.writeHead(200, {
        'Content-Type': file.mimetype || 'application/octet-stream',
        'Content-Length': stat.size,
        'Content-Disposition': `${asDownload ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(file.fileName || 'archivo')}`,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'private, max-age=86400',
      });
      fs.createReadStream(file.filePath).pipe(res);
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }

  if (req.method === 'GET' && url === '/monitor/labels') {
    const labelList = Object.values(store.labels).map((lbl) => {
      const count = Object.values(store.chats).filter((c) => (c.labelIds || []).includes(lbl.id)).length;
      return { ...lbl, count };
    });
    return sendJson(res, 200, { ok: true, labels: labelList });
  }

  if (req.method === 'GET' && url === '/monitor/config') {
    return sendJson(res, 200, { ok: true, config: sanitizeConfigForClient(monitorConfig) });
  }

  if (req.method === 'POST' && url === '/monitor/config') {
    try {
      const body = await readBody(req);
      const patch = {};
      if (typeof body.autoReplyEnabled === 'boolean') patch.autoReplyEnabled = body.autoReplyEnabled;
      if (typeof body.targetLabel === 'string') patch.targetLabel = body.targetLabel.trim() || 'SUFICIENCIA';
      if (typeof body.includeMatchedSuficiencia === 'boolean') {
        patch.includeMatchedSuficiencia = body.includeMatchedSuficiencia;
      }
      if (body.replyDelaySec !== undefined) {
        patch.replyDelaySec = Math.min(60, Math.max(2, Number(body.replyDelaySec) || 6));
      }
      if (['auto', 'groq', 'gemini', 'openai', 'local'].includes(body.aiProvider)) {
        patch.aiProvider = body.aiProvider;
      }
      if (typeof body.aiBaseUrl === 'string' && body.aiBaseUrl.trim()) {
        patch.aiBaseUrl = body.aiBaseUrl.trim();
      }
      if (typeof body.aiModel === 'string' && body.aiModel.trim()) {
        patch.aiModel = body.aiModel.trim();
      }
      if (typeof body.aiApiKey === 'string' && body.aiApiKey.trim()) {
        patch.aiApiKey = body.aiApiKey.trim();
      }
      if (typeof body.geminiApiKey === 'string' && body.geminiApiKey.trim()) {
        patch.geminiApiKey = body.geminiApiKey.trim();
      }
      if (body.clearGeminiKey === true) patch.geminiApiKey = '';
      if (typeof body.openaiApiKey === 'string' && body.openaiApiKey.trim()) {
        patch.openaiApiKey = body.openaiApiKey.trim();
      }
      if (body.clearOpenaiKey === true) patch.openaiApiKey = '';
      if (typeof body.customContext === 'string') patch.customContext = body.customContext;

      monitorConfig = saveConfig(patch);
      return sendJson(res, 200, { ok: true, config: sanitizeConfigForClient(monitorConfig) });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }

  if (req.method === 'POST' && url === '/monitor/supabase/sync') {
    try {
      const body = await readBody(req).catch(() => ({}));
      const result = await syncFromSupabaseSeguimiento(body?.periodo || '2027-01');
      return sendJson(res, 200, { ok: true, ...result });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }

  if (req.method === 'POST' && url === '/monitor/sync-phones') {
    try {
      const { phones } = await readBody(req);
      let linked = 0;
      for (const item of Array.isArray(phones) ? phones : []) {
        const digits = normalizePhoneDigits(item?.phone);
        if (!digits) continue;
        store.studentDirectory[digits] = {
          name: item.name || store.studentDirectory[digits]?.name || '',
          curso: item.curso || store.studentDirectory[digits]?.curso || '',
          escuela: item.escuela || store.studentDirectory[digits]?.escuela || '',
          codigo: item.codigo || store.studentDirectory[digits]?.codigo || '',
        };
        const existingChat = Object.values(store.chats).find((c) => c.phone === digits);
        if (existingChat) {
          if (item.name) existingChat.name = item.name;
          if (item.curso) existingChat.curso = item.curso;
          if (item.escuela) existingChat.escuela = item.escuela;
          if (item.codigo) existingChat.codigo = item.codigo;
          existingChat.manualSuficiencia = true;
          linked++;
        }
      }
      scheduleSaveStore(store);
      return sendJson(res, 200, { ok: true, totalDirectory: Object.keys(store.studentDirectory).length, linked });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  }

  if (req.method === 'GET' && url === '/monitor/chats') {
    const labelFilter = (parsedUrl.searchParams.get('label') || '').trim();
    const q = (parsedUrl.searchParams.get('q') || '').trim().toLowerCase();

    let list = Object.values(store.chats);
    if (labelFilter && labelFilter.toUpperCase() !== 'ALL') {
      list = list.filter((c) => chatHasLabel(store, c, labelFilter));
    }
    if (q) {
      list = list.filter((c) => {
        return (
          (c.name || '').toLowerCase().includes(q) ||
          (c.phone || '').includes(q) ||
          (c.codigo || '').toLowerCase().includes(q) ||
          (c.aiSummary || '').toLowerCase().includes(q) ||
          (c.lastMessageText || '').toLowerCase().includes(q)
        );
      });
    }

    list.sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0));
    return sendJson(res, 200, {
      ok: true,
      chats: list.map(serializeChatSummary),
      total: Object.keys(store.chats).length,
    });
  }

  const chatMatch = url.match(/^\/monitor\/chats\/([^/]+)(\/analyze|\/reply|\/label|\/estado|\/react)?$/);
  if (chatMatch) {
    const jid = decodeURIComponent(chatMatch[1]);
    const action = chatMatch[2] || '';
    const chat = store.chats[jid];

    if (!chat) {
      return sendJson(res, 404, { ok: false, error: 'Chat no encontrado' });
    }

    if (req.method === 'GET' && !action) {
      sortAndNormalizeChatMessages(chat);
      enrichChatIdentityAndSummary(chat);
      return sendJson(res, 200, {
        ok: true,
        chat: {
          ...serializeChatSummary(chat),
          messages: chat.messages || [],
        },
      });
    }

    if (req.method === 'POST' && action === '/analyze') {
      const body = await readBody(req).catch(() => ({}));
      const mode = body?.mode === 'gex' || body?.mode === 'suficiencia' ? body.mode : 'auto';
      const curso = typeof body?.curso === 'string' ? body.curso.trim() : '';
      const carrera = typeof body?.carrera === 'string' ? body.carrera.trim() : '';
      await runAnalysisAndMaybeAutoReply(chat, { isNewIncoming: false, regenerate: true, mode, curso, carrera });
      return sendJson(res, 200, { ok: true, chat: serializeChatSummary(chat) });
    }

    if (req.method === 'POST' && action === '/label') {
      const body = await readBody(req);
      chat.manualSuficiencia = typeof body.manualSuficiencia === 'boolean'
        ? body.manualSuficiencia
        : !chat.manualSuficiencia;
      scheduleSaveStore(store);
      return sendJson(res, 200, { ok: true, chat: serializeChatSummary(chat) });
    }

    if (req.method === 'POST' && action === '/estado') {
      try {
        const body = await readBody(req);
        const estado = String(body.estado || '').trim();
        const valid = ['sin_contactar', 'contactado', 'programado', 'pagado', 'silabo_enviado', 'acreditado', 'no_interesado'];
        if (!valid.includes(estado)) {
          return sendJson(res, 400, { ok: false, error: 'Estado no válido.' });
        }
        await updateSupabaseEstado(chat, estado);
        return sendJson(res, 200, { ok: true, chat: serializeChatSummary(chat) });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (req.method === 'POST' && action === '/react') {
      if (!sock || status !== 'connected') {
        return sendJson(res, 400, { ok: false, error: 'WhatsApp no está conectado.' });
      }
      try {
        const { messageId, emoji } = await readBody(req);
        const target = (chat.messages || []).find((m) => m.id === messageId);
        if (!target) {
          return sendJson(res, 404, { ok: false, error: 'Mensaje no encontrado.' });
        }
        const targetJid = getChatSendJid(chat);
        const msgKey = target.key || {
          remoteJid: targetJid,
          fromMe: Boolean(target.fromMe),
          id: target.id,
        };
        await sock.sendMessage(targetJid, {
          react: { text: String(emoji || ''), key: msgKey },
        });
        applyReaction(store, chat, target.id, {
          emoji: String(emoji || ''),
          fromMe: true,
          timestamp: Date.now(),
        });
        return sendJson(res, 200, {
          ok: true,
          chat: { ...serializeChatSummary(chat), messages: chat.messages || [] },
        });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }

    if (req.method === 'POST' && action === '/reply') {
      if (!sock || status !== 'connected') {
        return sendJson(res, 400, { ok: false, error: 'WhatsApp no está conectado.' });
      }
      try {
        const { message, attachGuide, attachTemarioPath, attachments } = await readBody(req, 45e6);
        const text = String(message || '').trim();
        const extraFiles = Array.isArray(attachments) ? attachments : [];
        const safeTemario =
          typeof attachTemarioPath === 'string' && attachTemarioPath.startsWith('media/temarios/')
            ? attachTemarioPath
            : '';
        if (!text && !attachGuide && !safeTemario && extraFiles.length === 0) {
          return sendJson(res, 400, { ok: false, error: 'Escribe una respuesta o adjunta un archivo antes de enviar.' });
        }

        const targetJid = getChatSendJid(chat);
        let lastId = null;
        if (text) {
          const sent = await sock.sendMessage(targetJid, { text });
          lastId = sent?.key?.id || null;
          appendChatMessage(store, chat.jid, {
            id: lastId || `rep_${Date.now()}`,
            fromMe: true,
            text,
            key: toStoredKey(sent?.key),
            timestamp: Date.now(),
          });
        }

        if (attachGuide) {
          await sendGuideImages(chat, targetJid);
        }

        if (safeTemario) {
          const file = readPublicFile(safeTemario);
          if (file) {
            await sleep(450);
            const sentTem = await sendMediaToChat(chat, targetJid, file);
            lastId = sentTem?.key?.id || lastId;
          }
        }

        for (const att of extraFiles) {
          const parsed = parseDataUrl(att?.dataUrl);
          if (!parsed) continue;
          await sleep(450);
          const sentAtt = await sendMediaToChat(chat, targetJid, {
            buffer: parsed.buffer,
            mimetype: att?.mimetype || parsed.mimetype,
            fileName: att?.name || 'archivo',
            caption: att?.caption ? String(att.caption) : '',
          });
          lastId = sentAtt?.key?.id || lastId;
        }

        return sendJson(res, 200, {
          ok: true,
          messageId: lastId,
          chat: { ...serializeChatSummary(chat), messages: chat.messages || [] },
        });
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  sendJson(res, 404, { ok: false, error: 'Ruta no encontrada' });
});

server.listen(PORT, HOST, () => {
  console.log(`[WhatsApp Server] Escuchando en http://${HOST}:${PORT}`);
  startSocket();
});
