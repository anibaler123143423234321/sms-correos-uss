import type React from 'react';
import { Bot, Columns3, FileSpreadsheet, GraduationCap, KeyRound, Mail, MessageCircle, PhoneCall, Send, SlidersHorizontal } from 'lucide-react';

export type ModuleKey = 'correos-masivos' | 'correos-estudiantes' | 'whatsapp' | 'excel-atributos';
export type CorreosMasivosSubKey = 'suficiencia' | 'guiones' | 'configuracion';
export type CorreosEstudiantesSubKey = 'estudiantes' | 'estudiantes-config';
export type WhatsappSubKey = 'whatsapp-envio' | 'whatsapp-monitoreo';
export type ExcelAtributosSubKey = 'atributos';
export type SubmoduleKey = CorreosMasivosSubKey | CorreosEstudiantesSubKey | WhatsappSubKey | ExcelAtributosSubKey;

/**
 * Dos espacios de trabajo con contenido propio: «masivos» envía por Apps Script
 * (como siempre) y «estudiantes» por Gmail institucional con OAuth.
 */
export type Workspace = 'masivos' | 'estudiantes';

export const workspaceOf = (moduleKey: ModuleKey): Workspace =>
  moduleKey === 'correos-estudiantes' ? 'estudiantes' : 'masivos';

export const isStudioSubmodule = (sub: SubmoduleKey): boolean => sub === 'suficiencia' || sub === 'estudiantes';
export const isConfigSubmodule = (sub: SubmoduleKey): boolean =>
  sub === 'configuracion' || sub === 'estudiantes-config';

export interface ModuleDef {
  key: ModuleKey;
  label: string;
  description: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  defaultSubmodule: SubmoduleKey;
  href: string;
}

export interface SubmoduleDef {
  key: SubmoduleKey;
  label: string;
  description: string;
  href: string;
  icon?: React.ComponentType<{ size?: number; className?: string }>;
}

export interface NavGroupDef {
  id: string;
  label: string;
  modules: ModuleKey[];
}

export const MODULE_DEF: Record<ModuleKey, ModuleDef> = {
  'correos-masivos': {
    key: 'correos-masivos',
    label: 'Envío de correos masivos',
    description: 'Gestión de campañas, plantillas interactivas e imágenes para estudiantes USS.',
    icon: Mail,
    defaultSubmodule: 'suficiencia',
    href: '/correos-masivos/suficiencia',
  },
  'correos-estudiantes': {
    key: 'correos-estudiantes',
    label: 'Envío de correos a estudiantes',
    description: 'Envío desde tu Gmail institucional, por lotes, con detección de respuestas y auditoría en el Panel.',
    icon: GraduationCap,
    defaultSubmodule: 'estudiantes',
    href: '/correos-estudiantes/estudiantes',
  },
  whatsapp: {
    key: 'whatsapp',
    label: 'Envío de WhatsApp',
    description: 'Conexión por QR y envío automático por lotes con pausas anti-bloqueo desde Excel.',
    icon: MessageCircle,
    defaultSubmodule: 'whatsapp-envio',
    href: '/whatsapp',
  },
  'excel-atributos': {
    key: 'excel-atributos',
    label: 'Atributos desde Excel',
    description: 'Carga cualquier Excel o CSV y convierte cada columna en un atributo.',
    icon: FileSpreadsheet,
    defaultSubmodule: 'atributos',
    href: '/excel-atributos',
  },
};

export const NAV_GROUPS: NavGroupDef[] = [
  {
    id: 'comunicaciones',
    label: 'Comunicaciones',
    modules: ['correos-masivos', 'correos-estudiantes', 'whatsapp', 'excel-atributos'],
  },
];

export const SUBMODULES: Record<ModuleKey, SubmoduleDef[]> = {
  'correos-masivos': [
    {
      key: 'suficiencia',
      label: 'Correos de suficiencia',
      description: 'Estudio de envío masivo, editor tipo Word y editor de imágenes para Computación III.',
      href: '/correos-masivos/suficiencia',
      icon: Send,
    },
    {
      key: 'guiones',
      label: 'Guiones de llamada',
      description: 'Guiones telefónicos interactivos para alumnos y apoderados.',
      href: '/correos-masivos/guiones',
      icon: PhoneCall,
    },
    {
      key: 'configuracion',
      label: 'Configuración y firma',
      description: 'Firma institucional, variables del examen y conexión con Apps Script.',
      href: '/correos-masivos/configuracion',
      icon: SlidersHorizontal,
    },
  ],
  'correos-estudiantes': [
    {
      key: 'estudiantes',
      label: 'Correos a estudiantes',
      description: 'Redacta, verifica y envía por lotes desde tu cuenta @uss.edu.pe.',
      href: '/correos-estudiantes/estudiantes',
      icon: Send,
    },
    {
      key: 'estudiantes-config',
      label: 'Cuenta de Gmail y firma',
      description: 'Conexión OAuth con Google, remitente, firma y variables propias.',
      href: '/correos-estudiantes/configuracion',
      icon: KeyRound,
    },
  ],
  whatsapp: [
    {
      key: 'whatsapp-envio',
      label: 'WhatsApp masivo',
      description: 'Envío automático por QR con pausas humanas o apertura manual por wa.me.',
      href: '/whatsapp',
      icon: MessageCircle,
    },
    {
      key: 'whatsapp-monitoreo',
      label: 'Monitoreo y Respuesta IA',
      description: 'Monitorea chats por etiqueta SUFICIENCIA, resume con IA y responde automáticamente.',
      href: '/whatsapp/monitoreo',
      icon: Bot,
    },
  ],
  'excel-atributos': [
    {
      key: 'atributos',
      label: 'Columnas a atributos',
      description: 'Lee las columnas de cualquier Excel y las lista como atributos {CLAVE}.',
      href: '/excel-atributos',
      icon: Columns3,
    },
  ],
};

export const DEFAULT_APP_HREF = MODULE_DEF['correos-masivos'].href;

export function isModuleKey(value: string | null): value is ModuleKey {
  return value !== null && value in MODULE_DEF;
}

export function isValidSubmodule(moduleKey: ModuleKey, value: string | null): value is SubmoduleKey {
  if (!value) return false;
  return (SUBMODULES[moduleKey] || []).some((sub) => sub.key === value);
}

export function getSubmoduleHref(moduleKey: ModuleKey, subKey?: SubmoduleKey): string {
  const subs = SUBMODULES[moduleKey] || [];
  const found = subKey ? subs.find((sub) => sub.key === subKey) : undefined;
  return found?.href || MODULE_DEF[moduleKey].href;
}

export function resolveLegacyRoute(modParam: string | null, subParam: string | null): string {
  if (!isModuleKey(modParam)) return DEFAULT_APP_HREF;
  const subKey = isValidSubmodule(modParam, subParam) ? subParam : MODULE_DEF[modParam].defaultSubmodule;
  return getSubmoduleHref(modParam, subKey);
}
