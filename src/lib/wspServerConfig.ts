const PRODUCTION_WSP_URL = 'https://uss-whatsapp-server.onrender.com';

function getDefaultWspServerUrl(): string {
  const fromEnv = String(import.meta.env.PUBLIC_WSP_SERVER_URL || '').trim().replace(/\/+$/, '');
  if (fromEnv) return fromEnv;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      return 'http://127.0.0.1:4322';
    }
    return PRODUCTION_WSP_URL;
  }
  return 'http://127.0.0.1:4322';
}

export const WSP_SERVER_URL_KEY = 'uss_wsp_server_url_v1';

const SUPABASE_URL = String(import.meta.env.PUBLIC_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_KEY = String(import.meta.env.PUBLIC_SUPABASE_ANON_KEY || '').trim();

export function getInitialWspServerUrl(): string {
  const fallback = getDefaultWspServerUrl();
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(WSP_SERVER_URL_KEY);
      if (saved && /^https?:\/\//i.test(saved.trim())) {
        const clean = saved.trim().replace(/\/+$/, '');
        // En producción nunca dejar guardado 127.0.0.1 por accidente
        const isProd = !['localhost', '127.0.0.1'].includes(window.location.hostname);
        if (isProd && /127\.0\.0\.1|localhost/.test(clean)) {
          return fallback;
        }
        return clean;
      }
    } catch {
      // ignore
    }
  }
  return fallback;
}

export function saveLocalWspServerUrl(url: string): string {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(clean)) return '';
  try {
    window.localStorage.setItem(WSP_SERVER_URL_KEY, clean);
  } catch {
    // ignore
  }
  return clean;
}

/**
 * Lee la URL compartida del servidor WhatsApp desde Supabase (tbl_gex_config, id='wsp_server_url')
 * para que cualquier cuenta que inicie sesión use el mismo servidor QR en producción.
 */
export async function fetchSharedWspServerUrl(): Promise<string | null> {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/tbl_gex_config?id=eq.wsp_server_url&select=config`,
      {
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
        },
      },
    );
    if (!res.ok) return null;
    const rows = await res.json();
    const url = rows?.[0]?.config?.url;
    if (typeof url === 'string' && /^https?:\/\//i.test(url.trim())) {
      const clean = url.trim().replace(/\/+$/, '');
      saveLocalWspServerUrl(clean);
      return clean;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function publishSharedWspServerUrl(url: string): Promise<void> {
  const clean = saveLocalWspServerUrl(url);
  if (!clean || !SUPABASE_URL || !SUPABASE_KEY) return;
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/tbl_gex_config`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        id: 'wsp_server_url',
        config: { url: clean, updated_at: new Date().toISOString() },
      }),
    });
  } catch {
    // ignore if RLS blocks anon write
  }
}
