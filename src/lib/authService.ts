export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  roleCode?: string;
  department: string;
  phone: string;
  avatarUrl?: string;
}

export interface AuthSession {
  user: AuthUser;
  token: string;
  loginAt: string;
}

/** Misma clave que usa el Panel de Administración (ecosistema-cinf) para compartir sesión en producción. */
const SESSION_KEY = 'cinf_uss_admin_session';

const DEFAULT_PROD_API_ROOT = 'https://informatica-uss.vercel.app';

export function resolveApiBase(): string {
  const explicit = (import.meta.env.PUBLIC_AUTH_API_URL as string | undefined)?.trim();
  if (explicit) return `${explicit.replace(/\/+$/, '')}/api`;

  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (host === 'informatica-uss.vercel.app' || host === 'ecosistema-uss.vercel.app') {
      return '/api';
    }
  }
  return `${DEFAULT_PROD_API_ROOT}/api`;
}

function getTokenExpirationMs(token: string): number | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64)) as { exp?: number };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

function normalizeUser(raw: Record<string, unknown>, fallbackEmail = ''): AuthUser {
  const perfiles = Array.isArray(raw.perfiles)
    ? (raw.perfiles as Array<Record<string, unknown>>)
    : [];
  const primaryPerfil = perfiles[0];
  const deptFromPerfil = primaryPerfil?.nombre
    ? String(primaryPerfil.nombre).replace(/\s+USS$/i, '').trim()
    : '';
  const persona = raw.persona as Record<string, unknown> | undefined;

  return {
    id: String(raw.id ?? raw.email ?? fallbackEmail),
    name: String(raw.name ?? '').trim(),
    email: String(raw.email ?? fallbackEmail).trim(),
    role: String(raw.role ?? 'Especialista CIS').trim(),
    roleCode: raw.roleCode ? String(raw.roleCode) : undefined,
    department: String(raw.department || deptFromPerfil || 'Centro de Informática').trim(),
    phone: String(raw.phone ?? persona?.telefono ?? '').trim(),
    avatarUrl: raw.avatarUrl ? String(raw.avatarUrl) : undefined,
  };
}

export const authService = {
  getSession(): AuthSession | null {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as {
        user?: Record<string, unknown>;
        token?: string;
        loginAt?: string;
      };
      if (!parsed?.user || !parsed?.token) return null;

      const expMs = getTokenExpirationMs(parsed.token);
      if (expMs !== null && Date.now() >= expMs) {
        window.localStorage.removeItem(SESSION_KEY);
        return null;
      }

      const user = normalizeUser(parsed.user);
      if (!user.email || !user.name) return null;

      return {
        user,
        token: parsed.token,
        loginAt: parsed.loginAt || new Date().toISOString(),
      };
    } catch {
      return null;
    }
  },

  logout(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore
    }
  },

  async login(
    email: string,
    password: string
  ): Promise<{ success: boolean; session?: AuthSession; error?: string }> {
    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password.trim();

    if (!cleanEmail || !cleanPassword) {
      return { success: false, error: 'Ingresa tu correo institucional y contraseña.' };
    }

    const apiBase = resolveApiBase();
    let resp: Response;
    try {
      resp = await fetch(`${apiBase}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password: cleanPassword }),
      });
    } catch {
      return {
        success: false,
        error:
          'No se pudo contactar al servidor de autenticación del Panel Admin. Verifica tu conexión e inténtalo nuevamente.',
      };
    }

    let data: Record<string, unknown> = {};
    try {
      data = (await resp.json()) as Record<string, unknown>;
    } catch {
      data = {};
    }

    if (!resp.ok || !data.success || !data.user || !data.token) {
      if (typeof data.message === 'string' && data.message.trim()) {
        return { success: false, error: data.message };
      }
      if (resp.status >= 500) {
        return {
          success: false,
          error: `Error en el servidor de autenticación (${resp.status}). Inténtalo nuevamente en unos minutos.`,
        };
      }
      return {
        success: false,
        error: 'Credenciales incorrectas o cuenta sin acceso al panel administrativo.',
      };
    }

    const rawUser = data.user as Record<string, unknown>;
    const normalized = normalizeUser(rawUser, cleanEmail);

    // Guardamos en formato compatible con ecosistema-cinf (cinf_uss_admin_session)
    const rawToStore = {
      user: { ...rawUser, ...normalized },
      token: String(data.token),
      loginAt: new Date().toISOString(),
    };

    try {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(rawToStore));
    } catch {
      // Ignore storage quota errors
    }

    return {
      success: true,
      session: {
        user: normalized,
        token: String(data.token),
        loginAt: rawToStore.loginAt,
      },
    };
  },
};
