import React, { useMemo, useRef, useState } from 'react';
import type { WorkBook } from 'xlsx';
import { Copy, Download, FileSpreadsheet, Search, Upload, X } from 'lucide-react';
import { atributosDeHoja, descargarAtributosCsv, leerLibro, type ExcelLeido, type TipoAtributo } from '../lib/excelAtributos';

interface ExcelAtributosPanelProps {
  onCopyText: (text: string) => void;
  onError: (message: string) => void;
}

const TIPOS: Record<TipoAtributo, { label: string; clase: string }> = {
  texto: { label: 'Texto', clase: 'badge-pending' },
  numero: { label: 'Número', clase: 'badge-wait' },
  fecha: { label: 'Fecha', clase: 'badge-wait' },
  correo: { label: 'Correo', clase: 'badge-ok' },
  vacio: { label: 'Vacía', clase: 'badge-error' },
};

const FILAS_VISIBLES = 200;

/**
 * Lee cualquier Excel o CSV y convierte cada columna en un atributo {CLAVE},
 * sin esperar columnas fijas como NOMBRE o CORREO.
 */
export const ExcelAtributosPanel: React.FC<ExcelAtributosPanelProps> = ({ onCopyText, onError }) => {
  const [libro, setLibro] = useState<WorkBook | null>(null);
  const [leido, setLeido] = useState<ExcelLeido | null>(null);
  const [vista, setVista] = useState<'atributos' | 'datos'>('atributos');
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(false);
  const [arrastrando, setArrastrando] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const cargarArchivo = async (archivo: File) => {
    if (!/\.(xlsx|xls|csv)$/i.test(archivo.name)) {
      onError('Sube un archivo .xlsx, .xls o .csv.');
      return;
    }
    setCargando(true);
    try {
      const nuevo = await leerLibro(archivo);
      setLibro(nuevo);
      setLeido(atributosDeHoja(nuevo, archivo.name));
      setBusqueda('');
    } catch (error) {
      onError(error instanceof Error ? error.message : 'No se pudo leer el archivo.');
    } finally {
      setCargando(false);
    }
  };

  const cambiarHoja = (hoja: string) => {
    if (!libro || !leido) return;
    try {
      setLeido(atributosDeHoja(libro, leido.archivo, hoja));
    } catch (error) {
      onError(error instanceof Error ? error.message : 'No se pudo leer la hoja.');
    }
  };

  const limpiar = () => {
    setLibro(null);
    setLeido(null);
    setBusqueda('');
  };

  const termino = busqueda.trim().toLowerCase();
  const atributosVisibles = useMemo(
    () =>
      (leido?.atributos || []).filter(
        (a) => !termino || a.clave.toLowerCase().includes(termino) || a.columna.toLowerCase().includes(termino)
      ),
    [leido, termino]
  );
  const filasVisibles = useMemo(
    () =>
      (leido?.filas || []).filter(
        (f) => !termino || Object.values(f.valores).some((v) => v.toLowerCase().includes(termino))
      ),
    [leido, termino]
  );

  const totalFilas = leido?.filas.length || 0;
  const todasLasClaves = leido?.atributos.map((a) => `{${a.clave}}`).join('\n') || '';

  return (
    <section className="panel fill-panel atributos-panel" aria-label="Atributos desde Excel">
      <div className="panel-header compact-header">
        <div>
          <span className="eyebrow">Excel libre</span>
          <h2>Atributos por columna</h2>
        </div>

        <div className="panel-actions">
          {leido && leido.hojas.length > 1 && (
            <label className="sheet-picker" htmlFor="atributosHoja">
              <span>Hoja</span>
              <select id="atributosHoja" value={leido.hoja} onChange={(e) => cambiarHoja(e.target.value)}>
                {leido.hojas.map((hoja) => (
                  <option key={hoja} value={hoja}>
                    {hoja}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            className="btn-small btn-quiet"
            disabled={!leido?.atributos.length}
            onClick={() => onCopyText(todasLasClaves)}
          >
            <Copy size={14} aria-hidden="true" />
            <span>Copiar atributos</span>
          </button>
          <button
            type="button"
            className="btn-small btn-quiet"
            disabled={!leido}
            onClick={() => leido && descargarAtributosCsv(leido)}
            title="Descargar la lista de atributos en CSV"
          >
            <Download size={14} aria-hidden="true" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      <div
        className={`dropzone ${arrastrando ? 'is-dragover' : ''}`}
        onDragEnter={(e) => {
          e.preventDefault();
          setArrastrando(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setArrastrando(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setArrastrando(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setArrastrando(false);
          const archivo = e.dataTransfer.files?.[0];
          if (archivo) void cargarArchivo(archivo);
        }}
      >
        <div className="dropzone-left">
          <div className="dropzone-icon" aria-hidden="true">
            <FileSpreadsheet size={18} />
          </div>
          <div className="dropzone-copy">
            <span className="dropzone-title">{leido ? leido.archivo : 'Carga cualquier Excel o CSV'}</span>
            <span className="dropzone-info">
              {cargando
                ? 'Leyendo el archivo…'
                : leido
                  ? `Hoja «${leido.hoja}» · títulos en la fila ${leido.filaTitulos}`
                  : 'Cada columna se convierte en un atributo, sin importar sus títulos'}
            </span>
          </div>
        </div>

        <div className="dropzone-actions">
          {leido && (
            <button type="button" className="btn-small btn-quiet" onClick={limpiar}>
              <X size={14} aria-hidden="true" />
              <span>Quitar</span>
            </button>
          )}
          <button
            type="button"
            className="btn-small btn-secondary"
            disabled={cargando}
            onClick={() => inputRef.current?.click()}
          >
            <Upload size={14} aria-hidden="true" />
            <span>{leido ? 'Cambiar archivo' : 'Subir Excel/CSV'}</span>
          </button>
          <input
            ref={inputRef}
            id="atributosExcelFile"
            name="atributosExcelFile"
            type="file"
            accept=".xlsx,.xls,.csv"
            className="sr-only"
            onChange={(e) => {
              const archivo = e.target.files?.[0];
              if (archivo) void cargarArchivo(archivo);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <strong>{leido?.atributos.length || 0}</strong>
          <span>Atributos</span>
        </div>
        <div className="stat-card stat-selected">
          <strong>{totalFilas}</strong>
          <span>Filas con datos</span>
        </div>
        <div className="stat-card stat-sent">
          <strong>{leido?.atributos.filter((a) => a.tipo === 'correo').length || 0}</strong>
          <span>Columnas de correo</span>
        </div>
        <div className="stat-card stat-error">
          <strong>{leido?.atributos.filter((a) => a.tipo === 'vacio').length || 0}</strong>
          <span>Columnas vacías</span>
        </div>
      </div>

      <div className="filters-row" role="tablist" aria-label="Vista del Excel">
        <button
          type="button"
          role="tab"
          aria-selected={vista === 'atributos'}
          className={`filter-chip ${vista === 'atributos' ? 'is-active' : ''}`}
          onClick={() => setVista('atributos')}
        >
          Atributos
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={vista === 'datos'}
          className={`filter-chip ${vista === 'datos' ? 'is-active' : ''}`}
          onClick={() => setVista('datos')}
        >
          Datos del Excel
        </button>
      </div>

      <div className="toolbar">
        <div className="search-box">
          <Search size={15} className="search-icon" aria-hidden="true" />
          <input
            id="atributosBusqueda"
            name="atributosBusqueda"
            type="search"
            placeholder={vista === 'atributos' ? 'Buscar un atributo o columna' : 'Buscar en las filas'}
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
          />
          {busqueda && (
            <button type="button" className="search-clear" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda">
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="table-wrap">
        {vista === 'atributos' ? (
          <table className="atributos-tabla">
            <thead>
              <tr>
                <th>Atributo</th>
                <th>Columna del Excel</th>
                <th>Tipo</th>
                <th>Llenas</th>
                <th>Distintos</th>
                <th>Ejemplos</th>
              </tr>
            </thead>
            <tbody>
              {!leido ? (
                <tr>
                  <td colSpan={6} className="empty-cell">
                    Sube un Excel o CSV: sus columnas aparecerán aquí como atributos.
                  </td>
                </tr>
              ) : atributosVisibles.length === 0 ? (
                <tr>
                  <td colSpan={6} className="empty-cell">
                    Ningún atributo coincide con «{busqueda}».
                  </td>
                </tr>
              ) : (
                atributosVisibles.map((a) => (
                  <tr key={a.clave}>
                    <td>
                      <button
                        type="button"
                        className="atributo-clave"
                        onClick={() => onCopyText(`{${a.clave}}`)}
                        title="Copiar para usarlo en el mensaje"
                      >
                        <span>{`{${a.clave}}`}</span>
                        <Copy size={12} aria-hidden="true" />
                      </button>
                    </td>
                    <td className="atributo-columna">
                      <span className="atributo-letra">{a.letra}</span> {a.columna}
                    </td>
                    <td>
                      <span className={`badge ${TIPOS[a.tipo].clase}`}>{TIPOS[a.tipo].label}</span>
                    </td>
                    <td className="col-mono">
                      {a.llenos} / {totalFilas}
                    </td>
                    <td className="col-mono">{a.unicos}</td>
                    <td className="atributo-ejemplos">{a.ejemplos.join(' · ') || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        ) : (
          <table className="atributos-datos">
            <thead>
              <tr>
                <th>Fila</th>
                {leido?.atributos.map((a) => <th key={a.clave}>{a.clave}</th>)}
              </tr>
            </thead>
            <tbody>
              {!leido || filasVisibles.length === 0 ? (
                <tr>
                  <td colSpan={(leido?.atributos.length || 0) + 1} className="empty-cell">
                    {leido ? `Ninguna fila coincide con «${busqueda}».` : 'Sube un Excel o CSV para ver sus filas.'}
                  </td>
                </tr>
              ) : (
                filasVisibles.slice(0, FILAS_VISIBLES).map((f) => (
                  <tr key={f.fila}>
                    <td className="col-mono">{f.fila}</td>
                    {leido.atributos.map((a) => (
                      <td key={a.clave}>{f.valores[a.clave] || '—'}</td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>
      {vista === 'datos' && filasVisibles.length > FILAS_VISIBLES && (
        <p className="atributos-nota">
          Se muestran las primeras {FILAS_VISIBLES} de {filasVisibles.length} filas.
        </p>
      )}
    </section>
  );
};
