import { escapeHtml } from './emailEngine';
import type { Atributo } from './excelAtributos';

/** Un destinatario: la fila del Excel con su correo ya validado. */
export interface Destinatario {
  fila: number;
  correo: string;
  valores: Record<string, string>;
}

export type ModoEnvio = 'individual' | 'grupal';

const TOKEN = /\{\s*([A-Za-z0-9_]+)\s*\}/g;

/** Campos que no salen de una columna: el correo de cada destinatario y la firma. */
const CAMPOS_DEL_ENVIO = new Set(['CORREO', 'EMAIL', 'CORREO_INSTITUCIONAL', 'FIRMA']);

export function camposUsados(...textos: string[]): string[] {
  const claves = new Set<string>();
  for (const texto of textos) {
    for (const m of texto.matchAll(TOKEN)) claves.add(m[1].toUpperCase());
  }
  return [...claves];
}

/** Las llaves se escriben como entidades: así un dato del Excel nunca se toma por otro campo. */
const sinLlaves = (texto: string) => texto.replace(/\{/g, '&#123;').replace(/\}/g, '&#125;');

interface OpcionesCombinar {
  html: boolean;
  /** Vista previa: marca en color los campos que faltan o están vacíos. */
  marcar?: boolean;
  firma?: string;
}

/**
 * Reemplaza cada {CAMPO} por el dato de la fila. Sin destinatario (correo
 * grupal) solo se reemplazan los campos del envío, no los de una fila.
 */
export function combinar(
  texto: string,
  destinatario: Destinatario | null,
  claves: Set<string>,
  { html, marcar = false, firma = '' }: OpcionesCombinar
): string {
  return texto.replace(TOKEN, (original, bruta: string) => {
    const clave = bruta.toUpperCase();
    let valor: string | null = null;
    if (clave === 'FIRMA') valor = firma;
    else if (CAMPOS_DEL_ENVIO.has(clave) && !claves.has(clave)) valor = destinatario?.correo ?? null;
    else if (claves.has(clave) && destinatario) valor = destinatario.valores[clave] ?? '';

    if (valor === null) {
      if (!html) return original;
      return marcar ? `<mark class="xl-campo-falta">&#123;${clave}&#125;</mark>` : `&#123;${clave}&#125;`;
    }
    if (!html) return valor;
    if (!valor && marcar) return `<mark class="xl-campo-vacio">${clave} vacío</mark>`;
    return sinLlaves(escapeHtml(valor));
  });
}

export interface Revision {
  id: string;
  estado: 'ok' | 'warn' | 'error';
  texto: string;
  detalle?: string;
}

/** Lo que hay que corregir antes de enviar, en el orden en que conviene leerlo. */
export function revisarPlantilla(params: {
  asunto: string;
  cuerpoHtml: string;
  atributos: Atributo[];
  destinatarios: Destinatario[];
  sinCorreo: number;
  modo: ModoEnvio;
  firmaLista: boolean;
}): Revision[] {
  const { asunto, cuerpoHtml, atributos, destinatarios, sinCorreo, modo, firmaLista } = params;
  const claves = new Set(atributos.map((a) => a.clave));
  const textoCuerpo = cuerpoHtml.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').trim();
  const usados = camposUsados(asunto, cuerpoHtml);
  const desconocidos = usados.filter((c) => !claves.has(c) && !CAMPOS_DEL_ENVIO.has(c));
  const deFila = usados.filter((c) => claves.has(c) || (CAMPOS_DEL_ENVIO.has(c) && c !== 'FIRMA'));
  const lista: Revision[] = [];

  lista.push(
    destinatarios.length
      ? {
          id: 'destinatarios',
          estado: sinCorreo ? 'warn' : 'ok',
          texto:
            modo === 'individual'
              ? `${destinatarios.length} correo${destinatarios.length === 1 ? '' : 's'} individual${destinatarios.length === 1 ? '' : 'es'}`
              : `1 correo grupal para ${new Set(destinatarios.map((d) => d.correo)).size} destinatarios en CCO`,
          detalle: sinCorreo
            ? `${sinCorreo} fila${sinCorreo === 1 ? '' : 's'} seleccionada${sinCorreo === 1 ? '' : 's'} no tiene${sinCorreo === 1 ? '' : 'n'} un correo válido y no se incluye${sinCorreo === 1 ? '' : 'n'}.`
            : undefined,
        }
      : { id: 'destinatarios', estado: 'error', texto: 'Ninguna fila seleccionada tiene un correo válido' }
  );

  lista.push(
    asunto.trim()
      ? { id: 'asunto', estado: 'ok', texto: 'Asunto escrito' }
      : { id: 'asunto', estado: 'error', texto: 'Escribe el asunto' }
  );
  lista.push(
    textoCuerpo
      ? { id: 'mensaje', estado: 'ok', texto: 'Mensaje escrito' }
      : { id: 'mensaje', estado: 'error', texto: 'Escribe el mensaje' }
  );

  if (desconocidos.length) {
    lista.push({
      id: 'desconocidos',
      estado: 'error',
      texto: `${desconocidos.map((c) => `{${c}}`).join(', ')} no es una columna de este Excel`,
      detalle: 'Corrígelo o elige el campo en la lista de columnas.',
    });
  }

  if (modo === 'grupal' && deFila.length) {
    lista.push({
      id: 'grupal',
      estado: 'error',
      texto: `En un correo grupal no se puede usar ${deFila.map((c) => `{${c}}`).join(', ')}`,
      detalle: 'Todos reciben el mismo texto. Quita esos campos o cambia a envío individual.',
    });
  }

  if (modo === 'individual') {
    const vacios = usados
      .filter((c) => claves.has(c))
      .map((c) => ({ c, n: destinatarios.filter((d) => !(d.valores[c] || '').trim()).length }))
      .filter(({ n }) => n > 0);
    if (vacios.length) {
      lista.push({
        id: 'vacios',
        estado: 'warn',
        texto: 'Hay campos vacíos en algunas filas',
        detalle: vacios.map(({ c, n }) => `{${c}} en ${n} de ${destinatarios.length}`).join(' · '),
      });
    }
    const repetidos = destinatarios.length - new Set(destinatarios.map((d) => d.correo)).size;
    if (repetidos > 0) {
      lista.push({
        id: 'repetidos',
        estado: 'warn',
        texto: `${repetidos} correo${repetidos === 1 ? '' : 's'} se repite${repetidos === 1 ? '' : 'n'} en varias filas`,
        detalle: 'Esa persona recibirá un correo por cada fila.',
      });
    }
  }

  lista.push(
    firmaLista
      ? { id: 'firma', estado: 'ok', texto: 'Firma institucional lista' }
      : {
          id: 'firma',
          estado: 'warn',
          texto: 'Completa tu firma',
          detalle: 'Falta el nombre o el correo en Configuración y firma.',
        }
  );

  return lista;
}
