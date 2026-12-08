import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { WorkBook } from 'xlsx';
import {
  ArrowRight,
  Columns3,
  Copy,
  Download,
  FileSpreadsheet,
  FilterX,
  Mail,
  Search,
  Snowflake,
  Upload,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  atributosDeHoja,
  columnaDeCorreo,
  descargarAtributosCsv,
  filasVisibles,
  leerLibro,
  valoresDeColumna,
  type ExcelLeido,
  type Filtros,
  type Orden,
  type TipoAtributo,
} from '../lib/excelAtributos';
import { extractEmail } from '../lib/emailEngine';
import type { Destinatario, ModoEnvio } from '../lib/plantillaExcel';
import type { ConnectionConfig, SignatureConfig } from '../lib/types';
import { ExcelFiltro } from './ExcelFiltro';
import { ExcelHoja, type Celda, type Inmovilizado, type ModoSeleccion } from './ExcelHoja';
import { ExcelPlantilla } from './ExcelPlantilla';

interface ExcelAtributosPanelProps {
  onCopyText: (text: string) => void;
  onToast: (message: string, type?: 'info' | 'success' | 'error') => void;
  signature: SignatureConfig;
  senderName: string;
  senderEmail: string;
  connection: ConnectionConfig;
}

const TIPOS: Record<TipoAtributo, { label: string; clase: string }> = {
  texto: { label: 'Texto', clase: 'badge-pending' },
  numero: { label: 'Número', clase: 'badge-wait' },
  fecha: { label: 'Fecha', clase: 'badge-wait' },
  correo: { label: 'Correo', clase: 'badge-ok' },
  vacio: { label: 'Vacía', clase: 'badge-error' },
};

const MAX_FILAS = 500;
const SIN_INMOVILIZAR: Inmovilizado = { filas: 0, columnas: 0 };
const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios);

/**
 * Lee cualquier Excel o CSV y convierte cada columna en un atributo {CLAVE}.
 * La hoja se filtra, inmoviliza y selecciona como en Excel; las filas
 * seleccionadas son los destinatarios de la plantilla, uno por fila
 * (individual) o todos en un solo correo (grupal).
 */
export const ExcelAtributosPanel: React.FC<ExcelAtributosPanelProps> = ({
  onCopyText,
  onToast,
  signature,
  senderName,
  senderEmail,
  connection,
}) => {
  const [libro, setLibro] = useState<WorkBook | null>(null);
  const [leido, setLeido] = useState<ExcelLeido | null>(null);
  const [paso, setPaso] = useState<'hoja' | 'plantilla'>('hoja');
  const [vista, setVista] = useState<'hoja' | 'atributos'>('hoja');
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(false);
  const [arrastrando, setArrastrando] = useState(false);
  const [filtros, setFiltros] = useState<Filtros>({});
  const [orden, setOrden] = useState<Orden | null>(null);
  const [inmovilizado, setInmovilizado] = useState<Inmovilizado>(SIN_INMOVILIZAR);
  const [activa, setActiva] = useState<Celda | null>(null);
  const [seleccion, setSeleccion] = useState<Set<number>>(new Set());
  const [menuFiltro, setMenuFiltro] = useState<{ clave: string; ancla: DOMRect } | null>(null);
  const [menuInmovilizar, setMenuInmovilizar] = useState(false);
  const [correoClave, setCorreoClave] = useState('');
  const [modo, setModo] = useState<ModoEnvio>('individual');
  const inputRef = useRef<HTMLInputElement>(null);
  const inmovilizarRef = useRef<HTMLDivElement>(null);
  /** Posición donde empieza un rango con Mayús: la última fila o celda elegida sin Mayús. */
  const anclaRef = useRef<number | null>(null);
  /** Filas que ya estaban elegidas antes del rango actual: Mayús extiende el rango sin perderlas. */
  const baseRef = useRef<Set<number>>(new Set());
  /** Extremo móvil del rango: Mayús + flecha lo corre una fila, como en Excel. */
  const extremoRef = useRef<number | null>(null);

  /** Hoja nueva: sin filtros, paneles ni selección, y su columna de correo más probable. */
  const mostrarHoja = (nuevo: ExcelLeido) => {
    setLeido(nuevo);
    setFiltros({});
    setOrden(null);
    setInmovilizado(SIN_INMOVILIZAR);
    setActiva(null);
    setSeleccion(new Set());
    anclaRef.current = null;
    extremoRef.current = null;
    setMenuFiltro(null);
    setPaso('hoja');
    setCorreoClave(columnaDeCorreo(nuevo));
  };

  const cargarArchivo = async (archivo: File) => {
    if (!/\.(xlsx|xls|csv)$/i.test(archivo.name)) {
      onToast('Sube un archivo .xlsx, .xls o .csv.', 'error');
      return;
    }
    setCargando(true);
    try {
      const nuevo = await leerLibro(archivo);
      setLibro(nuevo);
      mostrarHoja(atributosDeHoja(nuevo, archivo.name));
      setBusqueda('');
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'No se pudo leer el archivo.', 'error');
    } finally {
      setCargando(false);
    }
  };

  const cambiarHoja = (hoja: string) => {
    if (!libro || !leido) return;
    try {
      mostrarHoja(atributosDeHoja(libro, leido.archivo, hoja));
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'No se pudo leer la hoja.', 'error');
    }
  };

  const quitar = () => {
    setLibro(null);
    setLeido(null);
    setBusqueda('');
    setFiltros({});
    setOrden(null);
    setInmovilizado(SIN_INMOVILIZAR);
    setActiva(null);
    setSeleccion(new Set());
    setCorreoClave('');
    setPaso('hoja');
  };

  useEffect(() => {
    if (!menuInmovilizar) return;
    const fuera = (e: MouseEvent) => {
      if (!inmovilizarRef.current?.contains(e.target as Node)) setMenuInmovilizar(false);
    };
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && setMenuInmovilizar(false);
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('mousedown', fuera);
      document.removeEventListener('keydown', tecla);
    };
  }, [menuInmovilizar]);

  const visibles = useMemo(() => (leido ? filasVisibles(leido, filtros, orden) : []), [leido, filtros, orden]);
  const totalFilas = leido?.filas.length || 0;
  const hayFiltros = Object.keys(filtros).length > 0;

  // Lo que se ve seleccionado es lo que se envía: un filtro saca de la selección las filas que oculta
  useEffect(() => {
    const ids = new Set(visibles.map((f) => f.fila));
    setSeleccion((prev) => {
      const quedan = [...prev].filter((id) => ids.has(id));
      return quedan.length === prev.size ? prev : new Set(quedan);
    });
    anclaRef.current = null;
    extremoRef.current = null;
  }, [visibles]);

  const termino = busqueda.trim().toLowerCase();
  const atributosVisibles = useMemo(
    () =>
      (leido?.atributos || []).filter(
        (a) => !termino || a.clave.toLowerCase().includes(termino) || a.columna.toLowerCase().includes(termino)
      ),
    [leido, termino]
  );

  /** Destinatarios: las filas seleccionadas, en el orden de la hoja, con su correo validado. */
  const envio = useMemo(() => {
    const elegidas = visibles.filter((f) => seleccion.has(f.fila));
    const destinatarios: Destinatario[] = [];
    let sinCorreo = 0;
    for (const f of elegidas) {
      const correo = correoClave ? extractEmail(f.valores[correoClave]).toLowerCase() : '';
      if (correo) destinatarios.push({ fila: f.fila, correo, valores: f.valores });
      else sinCorreo += 1;
    }
    const unicos = new Set(destinatarios.map((d) => d.correo)).size;
    return { elegidas: elegidas.length, destinatarios, sinCorreo, unicos };
  }, [visibles, seleccion, correoClave]);

  const correosValidos = useMemo(
    () => (correoClave ? visibles.filter((f) => extractEmail(f.valores[correoClave])).length : 0),
    [visibles, correoClave]
  );

  const cerrarFiltro = useCallback(() => setMenuFiltro(null), []);

  const aplicarFiltro = (clave: string, permitidos: Set<string> | null) => {
    setFiltros((prev) => {
      const nuevo = { ...prev };
      if (permitidos) nuevo[clave] = permitidos;
      else delete nuevo[clave];
      return nuevo;
    });
    setActiva(null);
    setMenuFiltro(null);
  };

  const ordenar = (clave: string, sentido: 'asc' | 'desc') => {
    setOrden({ clave, sentido });
    setActiva(null);
    setMenuFiltro(null);
  };

  const borrarFiltros = () => {
    setFiltros({});
    setOrden(null);
    setActiva(null);
  };

  const inmovilizar = (valor: Inmovilizado) => {
    setInmovilizado(valor);
    setMenuInmovilizar(false);
  };

  /** Clic en una celda: la vuelve activa y desde su fila empieza el próximo rango con Mayús. */
  const activarCelda = (celda: Celda) => {
    setActiva(celda);
    anclaRef.current = celda.fila;
    extremoRef.current = celda.fila;
    baseRef.current = seleccion;
  };

  /** Marca desde el ancla hasta la fila dada, sumándola a lo que ya estaba elegido. */
  const marcarRango = (posicion: number, sumar: boolean) => {
    if (anclaRef.current === null) {
      anclaRef.current = activa?.fila ?? posicion;
      baseRef.current = seleccion;
    }
    extremoRef.current = posicion;
    const desde = Math.min(anclaRef.current, visibles.length - 1);
    const [a, b] = desde < posicion ? [desde, posicion] : [posicion, desde];
    const tramo = visibles.slice(a, b + 1).map((f) => f.fila);
    setSeleccion(new Set([...(sumar ? seleccion : baseRef.current), ...tramo]));
  };

  /** Mayús + flecha: corre el extremo del rango una fila (o hasta el borde con Ctrl). */
  const extenderSeleccion = (paso: number, alBorde: boolean) => {
    const ultima = Math.min(visibles.length, MAX_FILAS) - 1;
    if (ultima < 0) return;
    const desde = extremoRef.current ?? activa?.fila;
    if (desde === undefined) {
      seleccionarFila(0, { sumar: false, rango: false });
      return;
    }
    const hasta = alBorde ? (paso < 0 ? 0 : ultima) : Math.max(0, Math.min(ultima, desde + paso));
    setActiva((prev) => ({ fila: hasta, columna: prev?.columna ?? 0 }));
    marcarRango(hasta, false);
  };

  /**
   * Como en Excel: clic elige solo esa fila, Ctrl o Cmd suma o quita una
   * y Mayús extiende desde la última elegida sin perder las anteriores.
   */
  const seleccionarFila = (posicion: number, { sumar, rango }: ModoSeleccion) => {
    const fila = visibles[posicion];
    if (!fila) return;
    setActiva((prev) => ({ fila: posicion, columna: prev?.columna ?? 0 }));
    if (rango) {
      marcarRango(posicion, sumar);
      return;
    }
    anclaRef.current = posicion;
    extremoRef.current = posicion;
    if (!sumar) {
      baseRef.current = new Set();
      setSeleccion(new Set([fila.fila]));
      return;
    }
    const nueva = new Set(seleccion);
    if (nueva.has(fila.fila)) {
      nueva.delete(fila.fila);
      baseRef.current = nueva;
    } else {
      baseRef.current = seleccion;
      nueva.add(fila.fila);
    }
    setSeleccion(nueva);
  };

  /** Arrastrar sobre los números marca el rango desde donde empezó, sin mover la celda activa. */
  const arrastrarFila = (posicion: number) => {
    if (anclaRef.current !== null && visibles[posicion]) marcarRango(posicion, false);
  };

  const todasSeleccionadas = visibles.length > 0 && visibles.every((f) => seleccion.has(f.fila));
  const seleccionarTodo = () => {
    setSeleccion(todasSeleccionadas ? new Set() : new Set(visibles.map((f) => f.fila)));
    anclaRef.current = null;
    extremoRef.current = null;
  };
  const limpiarSeleccion = () => {
    setSeleccion(new Set());
    anclaRef.current = null;
    extremoRef.current = null;
  };

  const irAPlantilla = () => {
    if (!envio.destinatarios.length) return;
    setMenuFiltro(null);
    setMenuInmovilizar(false);
    setPaso('plantilla');
  };

  const atributoActivo = activa && leido ? leido.atributos[activa.columna] : null;
  const filaActiva = activa ? visibles[activa.fila] : null;
  const referencia = atributoActivo && filaActiva ? `${atributoActivo.letra}${filaActiva.fila}` : '';
  const atributoMenu = menuFiltro && leido ? leido.atributos.find((a) => a.clave === menuFiltro.clave) : null;
  const atributoCorreo = leido?.atributos.find((a) => a.clave === correoClave) || null;
  const todasLasClaves = leido?.atributos.map((a) => `{${a.clave}}`).join('\n') || '';
  const estaInmovilizado = inmovilizado.filas > 0 || inmovilizado.columnas > 0;

  const resumenEnvio = (() => {
    if (!leido) return 'Sube un Excel para elegir a quién se envía.';
    if (!correoClave) return 'Elige qué columna tiene el correo de cada fila.';
    if (!envio.elegidas) {
      return 'Selecciona las filas que recibirán el correo: clic en su número, o en la esquina de la hoja para elegirlas todas.';
    }
    const base =
      modo === 'individual'
        ? `${envio.destinatarios.length} ${plural(envio.destinatarios.length, 'correo', 'correos')}, uno por fila, con los datos de cada fila.`
        : `Un solo correo para ${envio.unicos} ${plural(envio.unicos, 'destinatario', 'destinatarios')}, en copia oculta (CCO).`;
    return envio.sinCorreo
      ? `${base} ${envio.sinCorreo} ${plural(envio.sinCorreo, 'fila no tiene', 'filas no tienen')} correo válido.`
      : base;
  })();

  const estado = leido
    ? [
        hayFiltros ? `Se encontraron ${visibles.length} de ${totalFilas} registros` : `${totalFilas} registros`,
        visibles.length > MAX_FILAS ? `se muestran las primeras ${MAX_FILAS} filas` : '',
        estaInmovilizado ? 'paneles inmovilizados' : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : 'Listo';

  return (
    <section className="panel fill-panel atributos-panel" aria-labelledby="excel-atributos-title">
      <header className="panel-header compact-header">
        <div>
          <span className="eyebrow">Excel libre</span>
          <h2 id="excel-atributos-title">{paso === 'plantilla' ? 'Plantilla del correo' : 'Atributos por columna'}</h2>
        </div>

        {paso === 'hoja' && (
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
        )}
      </header>

      {paso === 'plantilla' && leido ? (
        <ExcelPlantilla
          atributos={leido.atributos}
          destinatarios={envio.destinatarios}
          sinCorreo={envio.sinCorreo}
          modo={modo}
          onCambiarModo={setModo}
          columnaCorreo={atributoCorreo ? `${atributoCorreo.letra} · ${atributoCorreo.columna}` : ''}
          signature={signature}
          senderName={senderName}
          senderEmail={senderEmail}
          connection={connection}
          onVolver={() => setPaso('hoja')}
          onCopyText={onCopyText}
          onToast={onToast}
        />
      ) : (
        <>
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
                <button type="button" className="btn-small btn-quiet" onClick={quitar}>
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

          <div className="stats-grid xl-stats">
            <div className="stat-card">
              <strong>{leido?.atributos.length || 0}</strong>
              <span>Atributos</span>
            </div>
            <div className="stat-card">
              <strong>{hayFiltros ? `${visibles.length} / ${totalFilas}` : totalFilas}</strong>
              <span>{hayFiltros ? 'Filas con el filtro' : 'Filas con datos'}</span>
            </div>
            <div className="stat-card stat-sent">
              <strong>{correosValidos}</strong>
              <span>Con correo válido</span>
            </div>
            <div className="stat-card stat-selected">
              <strong>{envio.elegidas}</strong>
              <span>{plural(envio.elegidas, 'Fila seleccionada', 'Filas seleccionadas')}</span>
            </div>
          </div>

          <div className="filters-row" role="tablist" aria-label="Vista del Excel">
            <button
              type="button"
              role="tab"
              aria-selected={vista === 'hoja'}
              className={`filter-chip ${vista === 'hoja' ? 'is-active' : ''}`}
              onClick={() => setVista('hoja')}
            >
              Hoja
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={vista === 'atributos'}
              className={`filter-chip ${vista === 'atributos' ? 'is-active' : ''}`}
              onClick={() => setVista('atributos')}
            >
              Atributos
            </button>
          </div>

          {vista === 'hoja' ? (
            <>
              <div className="xl-envio" aria-label="Destinatarios del envío">
                <label className="xl-envio-correo" htmlFor="atributosCorreo">
                  <Mail size={14} aria-hidden="true" />
                  <span>Columna de correo</span>
                  <select
                    id="atributosCorreo"
                    value={correoClave}
                    disabled={!leido}
                    onChange={(e) => setCorreoClave(e.target.value)}
                  >
                    <option value="">Elegir columna…</option>
                    {leido?.atributos.map((a) => (
                      <option key={a.clave} value={a.clave}>
                        {a.letra} · {a.columna}
                        {a.tipo === 'correo' ? ' (correos)' : ''}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="xl-modo" role="radiogroup" aria-label="Tipo de envío">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={modo === 'individual'}
                    className={modo === 'individual' ? 'is-active' : ''}
                    onClick={() => setModo('individual')}
                  >
                    <User size={14} aria-hidden="true" />
                    <span>Individual</span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={modo === 'grupal'}
                    className={modo === 'grupal' ? 'is-active' : ''}
                    onClick={() => setModo('grupal')}
                  >
                    <Users size={14} aria-hidden="true" />
                    <span>Grupal</span>
                  </button>
                </div>

                <p className="xl-envio-resumen">{resumenEnvio}</p>
              </div>

              <div className="xl-barra">
                <div className="xl-referencia" aria-label="Celda seleccionada">
                  {referencia || '—'}
                </div>
                <div
                  className="xl-contenido"
                  title={filaActiva && atributoActivo ? filaActiva.valores[atributoActivo.clave] : ''}
                >
                  <em>fx</em>
                  <span>{filaActiva && atributoActivo ? filaActiva.valores[atributoActivo.clave] : ''}</span>
                </div>

                <div className="xl-barra-botones">
                  <div className="xl-menu" ref={inmovilizarRef}>
                    <button
                      type="button"
                      className={`btn-small ${estaInmovilizado ? 'btn-secondary' : 'btn-quiet'}`}
                      disabled={!leido}
                      aria-haspopup="menu"
                      aria-expanded={menuInmovilizar}
                      onClick={() => setMenuInmovilizar((v) => !v)}
                    >
                      <Snowflake size={14} aria-hidden="true" />
                      <span>Inmovilizar</span>
                    </button>
                    {menuInmovilizar && (
                      <div className="xl-menu-lista" role="menu">
                        <button
                          type="button"
                          role="menuitem"
                          disabled={!activa || (activa.fila === 0 && activa.columna === 0)}
                          onClick={() => activa && inmovilizar({ filas: activa.fila, columnas: activa.columna })}
                        >
                          <Snowflake size={15} aria-hidden="true" />
                          <span>
                            <strong>Inmovilizar paneles</strong>
                            <small>
                              {activa
                                ? `Fija las filas de arriba y las columnas a la izquierda de ${referencia}.`
                                : 'Primero haz clic en una celda de la hoja.'}
                            </small>
                          </span>
                        </button>
                        <button type="button" role="menuitem" onClick={() => inmovilizar({ filas: 0, columnas: 1 })}>
                          <Columns3 size={15} aria-hidden="true" />
                          <span>
                            <strong>Inmovilizar primera columna</strong>
                            <small>La columna A queda visible al desplazarte a la derecha.</small>
                          </span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={!estaInmovilizado}
                          onClick={() => inmovilizar(SIN_INMOVILIZAR)}
                        >
                          <X size={15} aria-hidden="true" />
                          <span>
                            <strong>Movilizar paneles</strong>
                            <small>Las filas y columnas vuelven a desplazarse.</small>
                          </span>
                        </button>
                        <p className="xl-menu-nota">Las letras y los títulos de las columnas siempre quedan fijos.</p>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className="btn-small btn-quiet"
                    disabled={!hayFiltros && !orden}
                    onClick={borrarFiltros}
                  >
                    <FilterX size={14} aria-hidden="true" />
                    <span>Borrar filtros</span>
                  </button>
                </div>
              </div>

              {leido ? (
                <ExcelHoja
                  leido={leido}
                  filas={visibles}
                  filtros={filtros}
                  orden={orden}
                  inmovilizado={inmovilizado}
                  activa={activa}
                  seleccion={seleccion}
                  correoClave={correoClave}
                  maxFilas={MAX_FILAS}
                  onActivar={activarCelda}
                  onSeleccionarFila={seleccionarFila}
                  onExtenderSeleccion={extenderSeleccion}
                  onArrastrarFila={arrastrarFila}
                  onSeleccionarTodo={seleccionarTodo}
                  onLimpiarSeleccion={limpiarSeleccion}
                  onAbrirFiltro={(clave, ancla) =>
                    setMenuFiltro((actual) => (actual?.clave === clave ? null : { clave, ancla }))
                  }
                />
              ) : (
                <div className="xl-vacia">
                  Sube un Excel o CSV: lo verás aquí como en Excel, con filtros en cada columna.
                </div>
              )}

              <div className="xl-pie">
                <span className="xl-pie-estado">{estado}</span>
                {leido && (
                  <div className="xl-pie-acciones">
                    {envio.elegidas > 0 ? (
                      <>
                        <span className="xl-pie-sel">
                          <strong>{envio.elegidas}</strong>{' '}
                          {plural(envio.elegidas, 'fila seleccionada', 'filas seleccionadas')}
                        </span>
                        <button type="button" className="btn-small btn-quiet" onClick={limpiarSeleccion}>
                          <X size={14} aria-hidden="true" />
                          <span>Quitar selección</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn-small btn-quiet"
                        disabled={!visibles.length}
                        onClick={seleccionarTodo}
                      >
                        <span>Seleccionar {hayFiltros ? 'las visibles' : 'todas'} ({visibles.length})</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-small btn-primary xl-ir"
                      disabled={!envio.destinatarios.length}
                      onClick={irAPlantilla}
                      title={
                        !correoClave
                          ? 'Elige la columna de correo'
                          : !envio.elegidas
                            ? 'Selecciona al menos una fila'
                            : !envio.destinatarios.length
                              ? 'Las filas seleccionadas no tienen un correo válido'
                              : undefined
                      }
                    >
                      <span>Ir a la plantilla</span>
                      {envio.destinatarios.length > 0 && (
                        <em className="xl-ir-num">
                          {modo === 'grupal' ? `1 → ${envio.unicos}` : envio.destinatarios.length}
                        </em>
                      )}
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="toolbar">
                <div className="search-box">
                  <Search size={15} className="search-icon" aria-hidden="true" />
                  <input
                    id="atributosBusqueda"
                    name="atributosBusqueda"
                    type="search"
                    placeholder="Buscar un atributo o columna"
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                  />
                  {busqueda && (
                    <button
                      type="button"
                      className="search-clear"
                      onClick={() => setBusqueda('')}
                      aria-label="Limpiar búsqueda"
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              <div className="table-wrap" role="region" aria-label="Tabla de atributos extraídos" tabIndex={0}>
                <table className="atributos-tabla">
                  <caption className="sr-only">Atributos generados a partir de las columnas del archivo Excel</caption>
                  <thead>
                    <tr>
                      <th scope="col">Atributo</th>
                      <th scope="col">Columna del Excel</th>
                      <th scope="col">Tipo</th>
                      <th scope="col">Llenas</th>
                      <th scope="col">Distintos</th>
                      <th scope="col">Ejemplos</th>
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
                            {a.clave === correoClave && (
                              <span className="badge badge-ok atributo-envio">Correo de envío</span>
                            )}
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
              </div>
            </>
          )}
        </>
      )}

      {menuFiltro && atributoMenu && leido && paso === 'hoja' && (
        <ExcelFiltro
          key={menuFiltro.clave}
          columna={atributoMenu.columna}
          ancla={menuFiltro.ancla}
          valores={valoresDeColumna(leido, menuFiltro.clave, filtros)}
          seleccion={filtros[menuFiltro.clave]}
          esCorreo={menuFiltro.clave === correoClave}
          onOrdenar={(sentido) => ordenar(menuFiltro.clave, sentido)}
          onAplicar={(permitidos) => aplicarFiltro(menuFiltro.clave, permitidos)}
          onUsarComoCorreo={() => {
            setCorreoClave(menuFiltro.clave);
            setMenuFiltro(null);
          }}
          onCerrar={cerrarFiltro}
        />
      )}
    </section>
  );
};
