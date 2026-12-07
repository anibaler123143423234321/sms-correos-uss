import * as XLSX from 'xlsx';
import { isValidEmail } from './emailEngine';

export type TipoAtributo = 'texto' | 'numero' | 'fecha' | 'correo' | 'vacio';

/** Una columna del Excel convertida en atributo: {CLAVE} se usa en las plantillas. */
export interface Atributo {
  clave: string;
  columna: string;
  /** Letra de la columna en el Excel (A, B, … AA). */
  letra: string;
  tipo: TipoAtributo;
  llenos: number;
  unicos: number;
  ejemplos: string[];
}

export interface ExcelLeido {
  archivo: string;
  hojas: string[];
  hoja: string;
  /** Fila del Excel donde están los títulos (1 = primera fila). */
  filaTitulos: number;
  atributos: Atributo[];
  filas: { fila: number; valores: Record<string, string> }[];
}

function matrizDeHoja(hoja: XLSX.WorkSheet): { matriz: string[][]; filaInicial: number; colInicial: number } {
  const ref = hoja['!ref'];
  if (!ref) return { matriz: [], filaInicial: 0, colInicial: 0 };
  const rango = XLSX.utils.decode_range(ref);
  const matriz: string[][] = [];
  for (let r = rango.s.r; r <= rango.e.r; r++) {
    const fila: string[] = [];
    for (let c = rango.s.c; c <= rango.e.c; c++) {
      const celda = hoja[XLSX.utils.encode_cell({ r, c })];
      fila.push(celda ? String(celda.w ?? celda.v ?? '').trim() : '');
    }
    matriz.push(fila);
  }
  return { matriz, filaInicial: rango.s.r, colInicial: rango.s.c };
}

/** «Correo institucional» → CORREO_INSTITUCIONAL, el formato de las variables {CLAVE}. */
export function claveDeColumna(texto: string): string {
  const clave = texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ñ/gi, 'N')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return /^[0-9]/.test(clave) ? `C_${clave}` : clave;
}

const FECHA = /^(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2})(\s.*)?$/;
const NUMERO = /^-?[\d\s.,]+%?$/;

function tipoDe(valores: string[]): TipoAtributo {
  if (!valores.length) return 'vacio';
  const todos = (prueba: (v: string) => boolean) => valores.every(prueba);
  if (todos((v) => isValidEmail(v))) return 'correo';
  if (todos((v) => FECHA.test(v))) return 'fecha';
  if (todos((v) => NUMERO.test(v) && /\d/.test(v))) return 'numero';
  return 'texto';
}

/**
 * La fila de títulos es la que tiene más celdas con texto entre las primeras
 * 15: así se salta el logo, el título del reporte o las filas en blanco.
 */
function filaDeTitulos(matriz: string[][]): number {
  let mejor = 0;
  let puntaje = -1;
  for (let i = 0; i < Math.min(15, matriz.length); i++) {
    const llenas = matriz[i].filter((v) => v && !NUMERO.test(v)).length;
    if (llenas > puntaje) {
      puntaje = llenas;
      mejor = i;
    }
  }
  return mejor;
}

export async function leerLibro(archivo: File): Promise<XLSX.WorkBook> {
  const libro = XLSX.read(await archivo.arrayBuffer(), { type: 'array' });
  if (!libro.SheetNames.length) throw new Error('El archivo no tiene hojas.');
  return libro;
}

export function atributosDeHoja(libro: XLSX.WorkBook, nombreArchivo: string, hojaElegida?: string): ExcelLeido {
  const hoja = hojaElegida && libro.Sheets[hojaElegida] ? hojaElegida : libro.SheetNames[0];
  const { matriz, filaInicial, colInicial } = matrizDeHoja(libro.Sheets[hoja]);
  if (!matriz.some((fila) => fila.some(Boolean))) {
    throw new Error(`La hoja «${hoja}» está vacía.`);
  }

  const indiceTitulos = filaDeTitulos(matriz);
  const titulos = matriz[indiceTitulos];
  const datos = matriz.slice(indiceTitulos + 1).filter((fila) => fila.some(Boolean));

  // Dos columnas con el mismo título no pueden compartir clave: la segunda lleva _2
  const usadas = new Map<string, number>();
  const columnas = titulos
    .map((titulo, i) => ({ titulo, i }))
    .filter(({ titulo, i }) => titulo || datos.some((fila) => fila[i]))
    .map(({ titulo, i }) => {
      const letra = XLSX.utils.encode_col(colInicial + i);
      const base = claveDeColumna(titulo) || `COLUMNA_${letra}`;
      const vez = (usadas.get(base) || 0) + 1;
      usadas.set(base, vez);
      return { i, letra, columna: titulo || `Columna ${letra}`, clave: vez > 1 ? `${base}_${vez}` : base };
    });

  const atributos: Atributo[] = columnas.map(({ i, letra, columna, clave }) => {
    const valores = datos.map((fila) => fila[i] || '').filter(Boolean);
    return {
      clave,
      columna,
      letra,
      tipo: tipoDe(valores),
      llenos: valores.length,
      unicos: new Set(valores).size,
      ejemplos: [...new Set(valores)].slice(0, 3),
    };
  });

  const filas = matriz
    .slice(indiceTitulos + 1)
    .map((fila, n) => ({
      fila: filaInicial + indiceTitulos + 2 + n,
      valores: Object.fromEntries(columnas.map(({ i, clave }) => [clave, fila[i] || ''])),
    }))
    .filter(({ valores }) => Object.values(valores).some(Boolean));

  return {
    archivo: nombreArchivo,
    hojas: libro.SheetNames,
    hoja,
    filaTitulos: filaInicial + indiceTitulos + 1,
    atributos,
    filas,
  };
}

export function descargarAtributosCsv(leido: ExcelLeido): void {
  const filas = [
    ['Atributo', 'Columna en el Excel', 'Letra', 'Tipo', 'Celdas llenas', 'Valores distintos', 'Ejemplos'],
    ...leido.atributos.map((a) => [`{${a.clave}}`, a.columna, a.letra, a.tipo, a.llenos, a.unicos, a.ejemplos.join(' | ')]),
  ];
  const csv = '﻿' + filas.map((f) => f.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = `atributos-${leido.archivo.replace(/\.[^.]+$/, '')}.csv`;
  enlace.click();
  URL.revokeObjectURL(url);
}
