import * as XLSX from 'xlsx';
import { extractEmail, normalizeText } from './emailEngine';
import type { Student, StudentStatus } from './types';

const COLUMN_ALIASES: Record<'NOMBRE' | 'CODIGO' | 'ESCUELA' | 'CORREO_INSTITUCIONAL', string[]> = {
  NOMBRE: ['nombres', 'nombre', 'apellidosynombres', 'nombresyapellidos', 'estudiante', 'alumno'],
  CODIGO: ['coduniv', 'codigo', 'codigouniversitario'],
  ESCUELA: ['escuela', 'escuelaprofesional', 'carrera', 'programa'],
  CORREO_INSTITUCIONAL: ['correoinstitucional', 'institucional', 'correouss', 'emailinstitucional'],
};

function findHeaderColumn(headers: string[], aliases: string[]): number {
  for (const alias of aliases) {
    const exact = headers.findIndex((header) => normalizeText(header) === normalizeText(alias));
    if (exact >= 0) return exact;
  }
  for (const alias of aliases) {
    if (alias.length < 4) continue;
    const partial = headers.findIndex((header) => normalizeText(header).includes(normalizeText(alias)));
    if (partial >= 0) return partial;
  }
  return -1;
}

function sheetToMatrix(sheet: XLSX.WorkSheet): string[][] {
  const ref = sheet['!ref'];
  if (!ref) return [];
  const range = XLSX.utils.decode_range(ref);
  const matrix: string[][] = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const row: string[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })];
      row.push(cell ? String(cell.w !== undefined ? cell.w : (cell.v ?? '')).trim() : '');
    }
    matrix.push(row);
  }
  return matrix;
}

export async function parseStudentsFile(
  file: File
): Promise<{ students: Student[]; sourceLabel: string }> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[sheetName];
  if (!worksheet || !worksheet['!ref']) {
    throw new Error('El archivo está vacío o no tiene hojas válidas.');
  }

  const firstExcelRow = XLSX.utils.decode_range(worksheet['!ref']).s.r + 1;
  const matrix = sheetToMatrix(worksheet);
  if (!matrix.length) throw new Error('El archivo no contiene filas.');

  const allAliases = Object.values(COLUMN_ALIASES).flat();
  let headerIndex = 0;
  let bestScore = -1;
  for (let i = 0; i < Math.min(15, matrix.length); i++) {
    const score = matrix[i].reduce((total, value) => {
      const normalized = normalizeText(value);
      return total + (allAliases.some((alias) => normalized.includes(normalizeText(alias))) ? 1 : 0);
    }, 0);
    if (score > bestScore) {
      bestScore = score;
      headerIndex = i;
    }
  }

  const headers = matrix[headerIndex];
  const cols = {
    NOMBRE: findHeaderColumn(headers, COLUMN_ALIASES.NOMBRE),
    CODIGO: findHeaderColumn(headers, COLUMN_ALIASES.CODIGO),
    ESCUELA: findHeaderColumn(headers, COLUMN_ALIASES.ESCUELA),
    CORREO_INSTITUCIONAL: findHeaderColumn(headers, COLUMN_ALIASES.CORREO_INSTITUCIONAL),
  };

  // Títulos únicos para cada columna («Columna S» si no tiene título)
  const usados = new Set<string>();
  const titulos = headers.map((titulo, i) => {
    let base = String(titulo || '').trim() || `Columna ${XLSX.utils.encode_col(i)}`;
    if (usados.has(base)) base = `${base} (${XLSX.utils.encode_col(i)})`;
    usados.add(base);
    return base;
  });

  const students: Student[] = matrix
    .slice(headerIndex + 1)
    .map((row, index) => ({
      SOURCE_ROW: firstExcelRow + headerIndex + 1 + index,
      SHEET_ROW: null,
      NOMBRE: cols.NOMBRE >= 0 ? row[cols.NOMBRE] || '' : '',
      CODIGO: cols.CODIGO >= 0 ? row[cols.CODIGO] || '' : '',
      ESCUELA: cols.ESCUELA >= 0 ? row[cols.ESCUELA] || '' : '',
      CORREO_INSTITUCIONAL: cols.CORREO_INSTITUCIONAL >= 0 ? extractEmail(row[cols.CORREO_INSTITUCIONAL]) : '',
      EXTRA: Object.fromEntries(titulos.map((titulo, i) => [titulo, String(row[i] ?? '').trim()])),
    }))
    .filter((s) => s.NOMBRE || s.CORREO_INSTITUCIONAL || Object.values(s.EXTRA).some(Boolean));

  return {
    students,
    sourceLabel: `${file.name} · ${sheetName}`,
  };
}

export function downloadStudentsCsvReport(
  students: Student[],
  statuses: Record<number, StudentStatus>
): void {
  const rows: (string | number)[][] = [
    ['Fila Excel', 'Nombre', 'Código', 'Escuela', 'Correo institucional', 'Estado', 'Detalle', 'Canal', 'Gmail message id', 'Gmail thread id', 'Respondió', 'Con adjunto'],
    ...students.map((student, index) => [
      student.SOURCE_ROW,
      student.NOMBRE,
      student.CODIGO,
      student.ESCUELA,
      student.CORREO_INSTITUCIONAL,
      statuses[index] ? statuses[index].type : 'pendiente',
      statuses[index]?.message || '',
      statuses[index]?.channel || '',
      statuses[index]?.gmailMessageId || '',
      statuses[index]?.gmailThreadId || '',
      statuses[index]?.replied ? 'sí' : '',
      statuses[index]?.hasReplyAttachment ? 'sí' : '',
    ]),
  ];

  const csv =
    '\ufeff' +
    rows
      .map((row) =>
        row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(',')
      )
      .join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `reporte-suficiencia-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
