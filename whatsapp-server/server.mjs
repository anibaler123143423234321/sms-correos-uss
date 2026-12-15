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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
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

function normalizePeruJid(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return null;
  const full = digits.startsWith('51') && digits.length >= 11 ? digits : `51${digits}`;
  if (full.length < 11) return null;
  return `${full}@s.whatsapp.net`;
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

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 20e6) reject(new Error('Payload demasiado grande'));
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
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

  const url = req.url?.split('?')[0] || '/';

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
      const { phone, message, images } = await readBody(req);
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

      let lastId = null;
      if (String(message || '').trim()) {
        const sent = await sock.sendMessage(check.jid, { text: String(message) });
        lastId = sent?.key?.id || null;
      }

      if (hasImages) {
        for (const img of images) {
          let buffer = null;
          let mimetype = 'image/png';
          if (img?.publicPath) {
            const safeRel = String(img.publicPath).replace(/^\/+/, '');
            const fullPath = path.resolve(PUBLIC_DIR, safeRel);
            if (fullPath.startsWith(PUBLIC_DIR) && fs.existsSync(fullPath)) {
              buffer = fs.readFileSync(fullPath);
              if (fullPath.toLowerCase().endsWith('.jpg') || fullPath.toLowerCase().endsWith('.jpeg')) {
                mimetype = 'image/jpeg';
              }
            }
          } else if (img?.dataUrl) {
            const match = String(img.dataUrl).match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
            if (match) {
              mimetype = match[1];
              buffer = Buffer.from(match[2], 'base64');
            }
          }
          if (buffer) {
            await new Promise((r) => setTimeout(r, 700));
            const sentImg = await sock.sendMessage(check.jid, {
              image: buffer,
              mimetype,
              caption: img?.caption ? String(img.caption) : undefined,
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

  sendJson(res, 404, { ok: false, error: 'Ruta no encontrada' });
});

server.listen(PORT, HOST, () => {
  console.log(`[WhatsApp Server] Escuchando en http://${HOST}:${PORT}`);
  startSocket();
});
