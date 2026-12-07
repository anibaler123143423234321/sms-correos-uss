import type React from 'react';
import { Columns3, FileSpreadsheet, GraduationCap, KeyRound, Mail, PhoneCall, Send, SlidersHorizontal } from 'lucide-react';

export type ModuleKey = 'correos-masivos' | 'correos-estudiantes' | 'excel-atributos';
export type CorreosMasivosSubKey = 'suficiencia' | 'guiones' | 'configuracion';
export type CorreosEstudiantesSubKey = 'estudiantes' | 'estudiantes-config';
export type ExcelAtributosSubKey = 'atributos';
export type SubmoduleKey = CorreosMasivosSubKey | CorreosEstudiantesSubKey | ExcelAtributosSubKey;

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
}

export interface SubmoduleDef {
  key: SubmoduleKey;
  label: string;
  description: string;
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
  },
  'correos-estudiantes': {
    key: 'correos-estudiantes',
    label: 'Envío de correos a estudiantes',
    description: 'Envío desde tu Gmail institucional, por lotes, con detección de respuestas y auditoría en el Panel.',
    icon: GraduationCap,
    defaultSubmodule: 'estudiantes',
  },
  'excel-atributos': {
    key: 'excel-atributos',
    label: 'Atributos desde Excel',
    description: 'Carga cualquier Excel o CSV y convierte cada columna en un atributo.',
    icon: FileSpreadsheet,
    defaultSubmodule: 'atributos',
  },
};

export const NAV_GROUPS: NavGroupDef[] = [
  {
    id: 'comunicaciones',
    label: 'Comunicaciones',
    modules: ['correos-masivos', 'correos-estudiantes', 'excel-atributos'],
  },
];

export const SUBMODULES: Record<ModuleKey, SubmoduleDef[]> = {
  'correos-masivos': [
    {
      key: 'suficiencia',
      label: 'Correos de suficiencia',
      description: 'Estudio de envío masivo, editor tipo Word y editor de imágenes para Computación III.',
      icon: Send,
    },
    {
      key: 'guiones',
      label: 'Guiones de llamada',
      description: 'Guiones telefónicos interactivos para alumnos y apoderados.',
      icon: PhoneCall,
    },
    {
      key: 'configuracion',
      label: 'Configuración y firma',
      description: 'Firma institucional, variables del examen y conexión con Apps Script.',
      icon: SlidersHorizontal,
    },
  ],
  'correos-estudiantes': [
    {
      key: 'estudiantes',
      label: 'Correos a estudiantes',
      description: 'Redacta, verifica y envía por lotes desde tu cuenta @uss.edu.pe.',
      icon: Send,
    },
    {
      key: 'estudiantes-config',
      label: 'Cuenta de Gmail y firma',
      description: 'Conexión OAuth con Google, remitente, firma y variables propias.',
      icon: KeyRound,
    },
  ],
  'excel-atributos': [
    {
      key: 'atributos',
      label: 'Columnas a atributos',
      description: 'Lee las columnas de cualquier Excel y las lista como atributos {CLAVE}.',
      icon: Columns3,
    },
  ],
};

export function isModuleKey(value: string | null): value is ModuleKey {
  return value !== null && value in MODULE_DEF;
}

export function isValidSubmodule(moduleKey: ModuleKey, value: string | null): value is SubmoduleKey {
  if (!value) return false;
  return (SUBMODULES[moduleKey] || []).some((sub) => sub.key === value);
}
