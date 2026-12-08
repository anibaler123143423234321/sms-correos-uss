import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Download,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  FileSpreadsheet,
  RefreshCw,
  Search,
  Send,
  Square,
  CircleStop,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { isValidEmail, normalizeText } from '../lib/emailEngine';
import type { FilterMode, SheetTab, Student, StudentStatus } from '../lib/types';
import { ExcelFiltro } from './ExcelFiltro';

interface StudentPanelProps {
  students: Student[];
  statuses: Record<number, StudentStatus>;
  selected: Set<number>;
  currentIndex: number;
  sheetTabs: SheetTab[];
  selectedSheetGid: string;
  loadingSheet: boolean;
  sending: boolean;
  sourceTitle: string;
  emptyMessage: string;
  progressValue: number;
  progressMax: number;
  progressText: string;
  onSelectSheetGid: (gid: string) => void;
  onLoadSheet: () => void;
  /** false: sin Google Sheets (lee la hoja vía Apps Script) ni datos de ejemplo. */
  allowSheet?: boolean;
  onUploadFile: (file: File) => void;
  onLoadDemoStudents: () => void;
  /** Toma el correo de otra columna del Excel subido. */
  onUseEmailColumn?: (columna: string) => void;
  onExportCsv: () => void;
  onSelectCurrent: (index: number) => void;
  onToggleSelect: (index: number) => void;
  onSelectMany: (indices: number[], mode: 'add' | 'replace' | 'remove') => void;
  onClearSelection: () => void;
  onSendOne: (index: number) => void;
  onSendSelected: () => void;
  onStopSending: () => void;
}

const FILTER_OPTIONS: { id: FilterMode; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'pending', label: 'Pendientes' },
  { id: 'sent', label: 'Enviados' },
  { id: 'replied', label: 'Respondieron' },
  { id: 'error', label: 'Con error' },
  { id: 'noemail', label: 'Sin correo' },
];

export const StudentPanel: React.FC<StudentPanelProps> = ({
  students,
  statuses,
  selected,
  currentIndex,
  sheetTabs,
  selectedSheetGid,
  loadingSheet,
  sending,
  sourceTitle,
  emptyMessage,
  progressValue,
  progressMax,
  progressText,
  onSelectSheetGid,
  onLoadSheet,
  allowSheet = true,
  onUploadFile,
  onLoadDemoStudents,
  onUseEmailColumn,
  onExportCsv,
  onSelectCurrent,
  onToggleSelect,
  onSelectMany,
  onClearSelection,
  onSendOne,
  onSendSelected,
  onStopSending,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Filtros por columna del Excel subido, como el autofiltro de Excel
  const [colFilters, setColFilters] = useState<Record<string, Set<string>>>({});
  const [colSort, setColSort] = useState<{ columna: string; sentido: 'asc' | 'desc' } | null>(null);
  const [menuColumna, setMenuColumna] = useState<{ columna: string; ancla: DOMRect } | null>(null);
  const [emailColumn, setEmailColumn] = useState('');

  const columnasClave = Object.keys(students.find((st) => st.EXTRA)?.EXTRA || {}).join('\u0001');
  const columnas = useMemo(() => (columnasClave ? columnasClave.split('\u0001') : []), [columnasClave]);

  // Un archivo con otras columnas empieza sin filtros (cambiar la columna de correo no los borra)
  useEffect(() => {
    setColFilters({});
    setColSort(null);
    setMenuColumna(null);
  }, [columnasClave]);

  const pasaColumnas = useCallback(
    (student: Student, excepto?: string) =>
      Object.entries(colFilters).every(
        ([columna, permitidos]) => columna === excepto || permitidos.has(student.EXTRA?.[columna] ?? '')
      ),
    [colFilters]
  );

  const visibleEntries = useMemo(() => {
    const query = normalizeText(search);
    const entries = students
      .map((student, index) => ({ student, index }))
      .filter(({ student, index }) => {
        if (!pasaColumnas(student)) return false;
        if (query && !normalizeText(Object.values(student.EXTRA || student).join(' ')).includes(query)) {
          return false;
        }
        const status = statuses[index];
        if (filter === 'pending') return !(status && status.type === 'ok');
        if (filter === 'sent') return Boolean(status && status.type === 'ok');
        if (filter === 'replied') return Boolean(status?.replied);
        if (filter === 'error') return Boolean(status && status.type === 'error');
        if (filter === 'noemail') return !isValidEmail(student.CORREO_INSTITUCIONAL);
        return true;
      });
    if (colSort) {
      const factor = colSort.sentido === 'asc' ? 1 : -1;
      entries.sort(
        (a, b) =>
          factor *
          (a.student.EXTRA?.[colSort.columna] ?? '').localeCompare(b.student.EXTRA?.[colSort.columna] ?? '', 'es', {
            numeric: true,
            sensitivity: 'base',
          })
      );
    }
    return entries;
  }, [students, statuses, search, filter, pasaColumnas, colSort]);

  /** Valores de una columna con su cantidad, contando solo lo que dejan pasar los otros filtros. */
  const valoresDe = (columna: string) => {
    const cuentas = new Map<string, number>();
    students.forEach((student) => {
      if (!pasaColumnas(student, columna)) return;
      const valor = student.EXTRA?.[columna] ?? '';
      cuentas.set(valor, (cuentas.get(valor) || 0) + 1);
    });
    return [...cuentas.entries()]
      .map(([valor, cuenta]) => ({ valor, cuenta }))
      .sort((a, b) => a.valor.localeCompare(b.valor, 'es', { numeric: true, sensitivity: 'base' }));
  };

  const filtrosActivos = Object.entries(colFilters);

  // Paginación: la tabla dibuja una página; los totales cuentan todo lo filtrado
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(0);
  const totalPages = Math.max(1, Math.ceil(visibleEntries.length / pageSize));
  useEffect(() => setPage(0), [search, filter, colFilters, colSort, pageSize, students]);
  const currentPage = Math.min(page, totalPages - 1);
  const pageEntries = visibleEntries.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const visibleWithEmail = visibleEntries.filter(({ student }) => isValidEmail(student.CORREO_INSTITUCIONAL)).length;
  const visibleReplied = visibleEntries.filter(({ index }) => statuses[index]?.replied).length;
  const visibleSelected = visibleEntries.filter(({ index }) => selected.has(index)).length;
  const hayFiltro = visibleEntries.length !== students.length;
  const cerrarMenu = useCallback(() => setMenuColumna(null), []);

  const stats = useMemo(() => {
    let validCount = 0;
    let sentCount = 0;
    let errorCount = 0;
    students.forEach((student, idx) => {
      if (isValidEmail(student.CORREO_INSTITUCIONAL)) validCount++;
      const status = statuses[idx];
      if (status?.type === 'ok') sentCount++;
      if (status?.type === 'error') errorCount++;
    });
    const pendingSelected = [...selected].filter((idx) => statuses[idx]?.type !== 'ok').length;
    return { validCount, sentCount, errorCount, pendingSelected };
  }, [students, statuses, selected]);

  const selectableVisible = useMemo(
    () => visibleEntries.filter(({ student }) => isValidEmail(student.CORREO_INSTITUCIONAL)),
    [visibleEntries]
  );

  const allVisibleChecked =
    selectableVisible.length > 0 &&
    selectableVisible.every(({ index }) => selected.has(index));

  const someVisibleChecked =
    selectableVisible.some(({ index }) => selected.has(index)) && !allVisibleChecked;

  const handleToggleAllVisible = () => {
    const indices = selectableVisible.map(({ index }) => index);
    onSelectMany(indices, allVisibleChecked ? 'remove' : 'add');
  };

  const handleSelectPendingVisible = () => {
    const indices = selectableVisible
      .filter(({ index }) => statuses[index]?.type !== 'ok')
      .map(({ index }) => index);
    onSelectMany(indices, 'replace');
  };

  const renderBadge = (status: StudentStatus | undefined, hasEmail: boolean) => {
    if (!hasEmail) return <span className="badge badge-error">Sin correo</span>;
    if (!status) return <span className="badge badge-pending">Pendiente</span>;
    if (status.type === 'wait') return <span className="badge badge-wait">Enviando…</span>;
    if (status.type === 'ok' && status.replied) {
      return (
        <span
          className={`badge ${status.hasReplyAttachment ? 'badge-ok' : 'badge-reply'}`}
          title={status.repliedAt ? `Respondió el ${new Date(status.repliedAt).toLocaleString('es-PE')}` : undefined}
        >
          {status.hasReplyAttachment ? 'Respondió · con adjunto' : 'Respondió'}
        </span>
      );
    }
    if (status.type === 'ok') {
      return status.attachmentsVerified === false ? (
        <span className="badge badge-wait" title={status.message}>
          Enviado · sin confirmar
        </span>
      ) : (
        <span className="badge badge-ok">Enviado</span>
      );
    }
    return (
      <span className="badge badge-error" title={status.message}>
        {status.bounced ? 'No entregado' : 'Error'}
      </span>
    );
  };

  return (
    <section className="panel fill-panel student-panel" aria-labelledby="students-panel-title">
      <header className="panel-header compact-header">
        <div>
          <span className="eyebrow">Destinatarios</span>
          <h2 id="students-panel-title">Estudiantes</h2>
        </div>

        <div className="panel-actions">
          {allowSheet && (
          <>
          <label className="sheet-picker" htmlFor="sheetSelector">
            <span>Pestaña</span>
            <select
              id="sheetSelector"
              value={selectedSheetGid}
              disabled={loadingSheet || sheetTabs.length < 2}
              onChange={(e) => onSelectSheetGid(e.target.value)}
            >
              {sheetTabs.length === 0 ? (
                <option value="">Sin pestañas</option>
              ) : (
                sheetTabs.map((tab) => (
                  <option key={tab.gid} value={tab.gid}>
                    {tab.name}
                  </option>
                ))
              )}
            </select>
          </label>

          <button
            type="button"
            className="btn-small btn-primary"
            onClick={onLoadSheet}
            disabled={loadingSheet}
          >
            <RefreshCw size={14} className={loadingSheet ? 'spin' : ''} aria-hidden="true" />
            <span>{loadingSheet ? 'Conectando…' : 'Leer Sheet'}</span>
          </button>
          </>
          )}

          <button
            type="button"
            className="btn-small btn-quiet"
            onClick={onExportCsv}
            disabled={!students.length}
            title="Exportar reporte CSV"
          >
            <Download size={14} aria-hidden="true" />
            <span>CSV</span>
          </button>
        </div>
      </header>

      <div
        className={`dropzone ${dragOver ? 'is-dragover' : ''}`}
        onDragEnter={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const file = e.dataTransfer.files?.[0];
          if (file) onUploadFile(file);
        }}
      >
        <div className="dropzone-left">
          <div className="dropzone-icon" aria-hidden="true">
            <FileSpreadsheet size={18} />
          </div>
          <div className="dropzone-copy">
            <span className="dropzone-title">{sourceTitle}</span>
            <span className="dropzone-info">
              {students.length > 0
                ? `${students.length} registros · ${stats.validCount} correos válidos`
                : 'Arrastra un .xlsx, .xls o .csv aquí, o carga datos de ejemplo para probar'}
            </span>
          </div>
        </div>

        <div className="dropzone-actions">
          {students.length === 0 && allowSheet && (
            <button type="button" className="btn-small btn-quiet" onClick={onLoadDemoStudents}>
              <UserCheck size={14} aria-hidden="true" />
              <span>Cargar ejemplo</span>
            </button>
          )}
          <button
            type="button"
            className="btn-small btn-secondary"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={14} aria-hidden="true" />
            <span>Subir Excel/CSV</span>
          </button>
          <input
            ref={fileInputRef}
            id="studentExcelFile"
            name="studentExcelFile"
            type="file"
            accept=".xlsx,.xls,.csv"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUploadFile(file);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      <ul className="stats-grid" aria-label="Resumen de destinatarios">
        <li className="stat-card">
          <strong>{students.length}</strong>
          <span>Cargados</span>
        </li>
        <li className="stat-card stat-selected">
          <strong>{selected.size}</strong>
          <span>Seleccionados</span>
        </li>
        <li className="stat-card stat-sent">
          <strong>{stats.sentCount}</strong>
          <span>Enviados</span>
        </li>
        <li className="stat-card stat-error">
          <strong>{stats.errorCount}</strong>
          <span>Con error</span>
        </li>
      </ul>

      <div className="filters-row" role="group" aria-label="Filtrar estudiantes">
        {FILTER_OPTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={filter === item.id}
            className={`filter-chip ${filter === item.id ? 'is-active' : ''}`}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {columnas.length > 0 && (
        <div className="col-filters-row" role="group" aria-label="Filtros por columna del Excel">
          <span className="col-filters-label">
            <Filter size={13} aria-hidden="true" />
            Columnas
          </span>
          <div className="col-filters-list">
            {columnas.map((columna) => {
              const activo = Boolean(colFilters[columna]);
              const esCorreo = columna === emailColumn;
              return (
                <button
                  key={columna}
                  type="button"
                  className={`xl-flecha col-filter-btn ${activo ? 'is-active' : ''} ${esCorreo ? 'is-email' : ''}`}
                  aria-haspopup="dialog"
                  aria-expanded={menuColumna?.columna === columna}
                  title={activo ? `Filtrado: ${[...colFilters[columna]].slice(0, 5).join(', ') || '(Vacías)'}` : `Filtrar ${columna}`}
                  onClick={(e) => {
                    const ancla = e.currentTarget.getBoundingClientRect();
                    setMenuColumna((actual) => (actual?.columna === columna ? null : { columna, ancla }));
                  }}
                >
                  <span>{columna}</span>
                  {activo && <em>{colFilters[columna].size}</em>}
                  <ChevronDown size={12} aria-hidden="true" />
                </button>
              );
            })}
          </div>
          {filtrosActivos.length > 0 && (
            <button type="button" className="btn-xs btn-quiet" onClick={() => setColFilters({})}>
              <X size={12} aria-hidden="true" />
              <span>Borrar filtros</span>
            </button>
          )}
        </div>
      )}

      {menuColumna && (
        <ExcelFiltro
          key={menuColumna.columna}
          columna={menuColumna.columna}
          ancla={menuColumna.ancla}
          valores={valoresDe(menuColumna.columna)}
          seleccion={colFilters[menuColumna.columna]}
          esCorreo={menuColumna.columna === emailColumn}
          onOrdenar={(sentido) => {
            setColSort({ columna: menuColumna.columna, sentido });
            setMenuColumna(null);
          }}
          onAplicar={(permitidos) => {
            setColFilters((prev) => {
              const nuevo = { ...prev };
              if (permitidos) nuevo[menuColumna.columna] = permitidos;
              else delete nuevo[menuColumna.columna];
              return nuevo;
            });
            setMenuColumna(null);
          }}
          onUsarComoCorreo={() => {
            setEmailColumn(menuColumna.columna);
            onUseEmailColumn?.(menuColumna.columna);
            setMenuColumna(null);
          }}
          onCerrar={cerrarMenu}
        />
      )}

      <div className="toolbar" role="search" aria-label="Buscar y seleccionar estudiantes">
        <div className="search-box">
          <Search size={15} className="search-icon" aria-hidden="true" />
          <input
            id="studentSearch"
            name="studentSearch"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, código, escuela o correo…"
            aria-label="Buscar estudiante"
          />
          {search && (
            <button
              type="button"
              className="search-clear"
              onClick={() => setSearch('')}
              aria-label="Limpiar búsqueda"
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="toolbar-buttons">
          <button
            type="button"
            className="btn-small btn-quiet"
            onClick={() =>
              onSelectMany(
                selectableVisible.map(({ index }) => index),
                'add'
              )
            }
            disabled={!selectableVisible.length}
          >
            <CheckSquare size={14} aria-hidden="true" />
            <span>Visibles ({selectableVisible.length})</span>
          </button>

          <button
            type="button"
            className="btn-small btn-quiet"
            onClick={handleSelectPendingVisible}
            disabled={!selectableVisible.length}
          >
            <span>Pendientes</span>
          </button>

          <button
            type="button"
            className="btn-small btn-quiet"
            onClick={onClearSelection}
            disabled={selected.size === 0}
          >
            <Square size={14} aria-hidden="true" />
            <span>Limpiar</span>
          </button>

          <button
            type="button"
            className="btn-small btn-primary"
            onClick={onSendSelected}
            disabled={sending || stats.pendingSelected === 0}
          >
            <Send size={14} aria-hidden="true" />
            <span>Enviar ({stats.pendingSelected})</span>
          </button>

          {sending && (
            <button type="button" className="btn-small btn-danger" onClick={onStopSending}>
              <CircleStop size={14} aria-hidden="true" />
              <span>Detener</span>
            </button>
          )}
        </div>
      </div>

      <div className="progress-row">
        <progress value={progressValue} max={Math.max(1, progressMax)} aria-label="Progreso de envío" />
        <span className="progress-label" aria-live="polite">{progressText}</span>
      </div>

      {students.length > 0 && (
        <div className="result-summary" aria-live="polite">
          <span>
            <strong>{visibleEntries.length}</strong>
            {hayFiltro ? ` de ${students.length} filas con los filtros` : ' filas'}
          </span>
          <span>
            <strong>{visibleWithEmail}</strong> con correo válido
          </span>
          {visibleReplied > 0 && (
            <span>
              <strong>{visibleReplied}</strong> respondieron
            </span>
          )}
          {visibleEntries.length - visibleWithEmail > 0 && (
            <span>
              <strong>{visibleEntries.length - visibleWithEmail}</strong> sin correo
            </span>
          )}
          <span>
            <strong>{visibleSelected}</strong> seleccionadas
          </span>
        </div>
      )}

      <div className="table-wrap" role="region" aria-label="Tabla de estudiantes" tabIndex={0}>
        <table>
          <caption className="sr-only">Lista de estudiantes destinatarios</caption>
          <thead>
            <tr>
              <th scope="col" className="col-check">
                <input
                  id="selectAllVisible"
                  name="selectAllVisible"
                  type="checkbox"
                  checked={allVisibleChecked}
                  ref={(el) => {
                    if (el) el.indeterminate = someVisibleChecked;
                  }}
                  disabled={!selectableVisible.length}
                  onChange={handleToggleAllVisible}
                  aria-label="Seleccionar todos los visibles"
                />
              </th>
              <th scope="col">Fila</th>
              <th scope="col">Estudiante</th>
              <th scope="col">Escuela</th>
              <th scope="col">Correo</th>
              <th scope="col">Estado</th>
              <th scope="col">Acción</th>
            </tr>
          </thead>
          <tbody>
            {visibleEntries.length === 0 ? (
              <tr>
                <td colSpan={7} className="empty-cell">
                  {students.length ? 'Sin resultados para este filtro.' : emptyMessage}
                </td>
              </tr>
            ) : (
              pageEntries.map(({ student, index }) => {
                const hasEmail = isValidEmail(student.CORREO_INSTITUCIONAL);
                const isSelected = selected.has(index);
                const isCurrent = index === currentIndex;
                return (
                  <tr
                    key={`${student.SOURCE_ROW}-${index}`}
                    className={`${isSelected ? 'is-selected' : ''} ${isCurrent ? 'is-preview' : ''}`}
                    onClick={() => onSelectCurrent(index)}
                  >
                    <td
                      className="col-check"
                      onClick={(e) => {
                        e.stopPropagation();
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={!hasEmail}
                        onChange={() => onToggleSelect(index)}
                        aria-label={`Seleccionar ${student.NOMBRE}`}
                      />
                    </td>
                    <td className="col-mono">{student.SOURCE_ROW}</td>
                    <td>
                      <div className="student-name">{student.NOMBRE || '(sin nombre)'}</div>
                      {student.CODIGO && <div className="student-sub">{student.CODIGO}</div>}
                    </td>
                    <td className="col-school">{student.ESCUELA || '—'}</td>
                    <td className="col-email">
                      {student.CORREO_INSTITUCIONAL || (
                        <span className="text-danger">Sin correo</span>
                      )}
                    </td>
                    <td>{renderBadge(statuses[index], hasEmail)}</td>
                    <td
                      onClick={(e) => {
                        e.stopPropagation();
                      }}
                    >
                      <button
                        type="button"
                        className="btn-small btn-quiet"
                        disabled={!hasEmail || sending}
                        onClick={() => onSendOne(index)}
                      >
                        Enviar
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {visibleEntries.length > 0 && (
        <nav className="pager" aria-label="Páginas de la tabla">
          <span className="pager-info">
            {currentPage * pageSize + 1}–{Math.min((currentPage + 1) * pageSize, visibleEntries.length)} de{' '}
            {visibleEntries.length}
          </span>
          <label className="pager-size">
            <span>Filas por página</span>
            <select
              name="pageSize"
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
            >
              {[10, 25, 50, 100, 200, 500].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <div className="pager-nav">
            <button
              type="button"
              className="icon-btn"
              disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}
              aria-label="Página anterior"
            >
              <ChevronLeft size={15} />
            </button>
            <span>
              Página {currentPage + 1} de {totalPages}
            </span>
            <button
              type="button"
              className="icon-btn"
              disabled={currentPage >= totalPages - 1}
              onClick={() => setPage(currentPage + 1)}
              aria-label="Página siguiente"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </nav>
      )}
    </section>
  );
};
