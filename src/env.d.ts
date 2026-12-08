/// <reference types="astro/client" />

interface ImportMetaEnv {
  /** Raíz del backend del Panel (sin /api). Por defecto, producción. */
  readonly PUBLIC_AUTH_API_URL?: string;
  /** Client ID OAuth 2.0 (tipo «Aplicación web») de Google Cloud para Gmail API. */
  readonly PUBLIC_GOOGLE_CLIENT_ID?: string;
  /** Clave de envío de Apps Script (WEB_APP_KEY de Code.gs). No se sube al repositorio. */
  readonly PUBLIC_SEND_KEY?: string;
  /** URL de la aplicación web de Apps Script (termina en /exec). */
  readonly PUBLIC_WEB_APP_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
