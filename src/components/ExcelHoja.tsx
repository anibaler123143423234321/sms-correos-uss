import React, { useEffect, useMemo, useRef } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Filter, Mail } from 'lucide-react';
import { extractEmail } from '../lib/emailEngine';
import type { ExcelLeido, FilaExcel, Filtros, Orden } from '../lib/excelAtributos';

export interface Celda {
  /** Posición en las filas visibles (después de filtrar y ordenar). */
  fila: number;
  columna: number;
}

export interface Inmovilizado {
  filas: number;
  columnas: number;
}

/** Cómo se eligió una fila: como en Excel, Ctrl o Cmd suma y Mayús marca un rango. */
export interface ModoSeleccion {
  sumar: boolean;
  rango: boolean;
}

interface ExcelHojaProps {
  leido: ExcelLeido;
  filas: FilaExcel[];
  filtros: Filtros;
  orden: Orden | null;
  inmovilizado: Inmovilizado;
  activa: Celda | null;
  /** Filas seleccionadas, por su número de fila en el Excel. */
  seleccion: Set<number>;
  correoClave: string;
  maxFilas: number;
  onActivar: (celda: Celda) => void;
  onSeleccionarFila: (posicion: number, modo: ModoSeleccion) => void;
  /** Mayús + flecha: corre el extremo del rango `paso` filas, o hasta el borde. */
  onExtenderSeleccion: (paso: number, alBorde: boolean) => void;
  onArrastrarFila: (posicion: number) => void;
  onSeleccionarTodo: () => void;
  onLimpiarSeleccion: () => void;
  onAbrirFiltro: (clave: string, ancla: DOMRect) => void;
}

// Medidas fijas: con ellas se calcula dónde queda pegada cada fila o columna inmovilizada
const ALTO_LETRAS = 26;
const ALTO_TITULOS = 38;
const ALTO_FILA = 34;
const ANCHO_NUMERO = 56;

function anchoDeColumna(titulo: string, ejemplos: string[]): number {
  const largo = Math.max(titulo.length + 4, ...ejemplos.map((e) => e.length));
  return Math.round(Math.min(320, Math.max(112, largo * 7.4 + 28)));
}

/** La hoja con la cuadrícula de Excel: letras arriba, números a la izquierda y ▼ en cada título. */
export const ExcelHoja: React.FC<ExcelHojaProps> = ({
  leido,
  filas,
  filtros,
  orden,
  inmovilizado,
  activa,
  seleccion,
  correoClave,
  maxFilas,
  onActivar,
  onSeleccionarFila,
  onExtenderSeleccion,
  onArrastrarFila,
  onSeleccionarTodo,
  onLimpiarSeleccion,
  onAbrirFiltro,
}) => {
  const hojaRef = useRef<HTMLDivElement>(null);
  const arrastrando = useRef(false);
  const tipoPuntero = useRef('mouse');

  const anchos = useMemo(
    () =>
      leido.atributos.map((a) =>
        anchoDeColumna(a.columna, leido.filas.slice(0, 200).map((f) => f.valores[a.clave] || ''))
      ),
    [leido]
  );
  // Distancia desde la izquierda de cada columna, para pegar las inmovilizadas
  const izquierdas = useMemo(() => {
    let x = ANCHO_NUMERO;
    return anchos.map((w) => {
      const actual = x;
      x += w;
      return actual;
    });
  }, [anchos]);
  const anchoTotal = ANCHO_NUMERO + anchos.reduce((s, w) => s + w, 0);
  const mostradas = filas.slice(0, maxFilas);
  const todasSeleccionadas = filas.length > 0 && filas.every((f) => seleccion.has(f.fila));

  useEffect(() => {
    const soltar = () => {
      arrastrando.current = false;
    };
    window.addEventListener('pointerup', soltar);
    return () => window.removeEventListener('pointerup', soltar);
  }, []);

  // Con el teclado, la celda activa sigue a la vista sin quedar bajo lo inmovilizado
  useEffect(() => {
    if (!activa) return;
    const hoja = hojaRef.current;
    const celda = hoja?.querySelector<HTMLElement>(`[data-r="${activa.fila}"][data-c="${activa.columna}"]`);
    if (!hoja || !celda) return;
    const arriba = ALTO_LETRAS + ALTO_TITULOS + (activa.fila >= inmovilizado.filas ? inmovilizado.filas * ALTO_FILA : 0);
    const izquierda =
      ANCHO_NUMERO + (activa.columna >= inmovilizado.columnas ? anchos.slice(0, inmovilizado.columnas).reduce((s, w) => s + w, 0) : 0);
    if (activa.fila >= inmovilizado.filas) {
      if (celda.offsetTop - hoja.scrollTop < arriba) hoja.scrollTop = celda.offsetTop - arriba;
      else if (celda.offsetTop + celda.offsetHeight > hoja.scrollTop + hoja.clientHeight) {
        hoja.scrollTop = celda.offsetTop + celda.offsetHeight - hoja.clientHeight;
      }
    }
    if (activa.columna >= inmovilizado.columnas) {
      if (celda.offsetLeft - hoja.scrollLeft < izquierda) hoja.scrollLeft = celda.offsetLeft - izquierda;
      else if (celda.offsetLeft + celda.offsetWidth > hoja.scrollLeft + hoja.clientWidth) {
        hoja.scrollLeft = celda.offsetLeft + celda.offsetWidth - hoja.clientWidth;
      }
    }
  }, [activa, inmovilizado, anchos]);

  const mover = (df: number, dc: number) => {
    const actual = activa || { fila: 0, columna: 0 };
    onActivar({
      fila: Math.max(0, Math.min(mostradas.length - 1, actual.fila + df)),
      columna: Math.max(0, Math.min(leido.atributos.length - 1, actual.columna + dc)),
    });
  };

  const alTeclear = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!mostradas.length) return;
    const mod = e.ctrlKey || e.metaKey;
    const pasos: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    if (pasos[e.key]) {
      e.preventDefault();
      const [df, dc] = pasos[e.key];
      // Mayús + flecha arriba o abajo extiende la selección de filas; con Ctrl, hasta el borde
      if (e.shiftKey && df !== 0) {
        onExtenderSeleccion(df, mod);
        return;
      }
      // Ctrl + flecha salta al borde, como en Excel
      if (mod) mover(df * mostradas.length, dc * leido.atributos.length);
      else mover(df, dc);
    } else if (e.key === ' ' && activa) {
      // Espacio suma o quita la fila activa; Mayús + Espacio deja solo esa fila
      e.preventDefault();
      onSeleccionarFila(activa.fila, { sumar: !e.shiftKey, rango: false });
    } else if ((e.key === 'a' || e.key === 'A') && mod) {
      e.preventDefault();
      onSeleccionarTodo();
    } else if (e.key === 'Escape') {
      onLimpiarSeleccion();
    }
  };

  const fija = (columna: number) => columna < inmovilizado.columnas;
  const estiloColumna = (columna: number): React.CSSProperties =>
    fija(columna) ? { position: 'sticky', left: izquierdas[columna] } : {};
  const claseBorde = (columna: number) => (columna === inmovilizado.columnas - 1 ? ' xl-borde-col' : '');

  return (
    <div
      ref={hojaRef}
      className="xl-hoja"
      role="grid"
      tabIndex={0}
      aria-label="Hoja del Excel. Clic en el número de una fila para seleccionarla."
      aria-multiselectable="true"
      aria-rowcount={filas.length + 1}
      aria-colcount={leido.atributos.length + 1}
      onKeyDown={alTeclear}
    >
      <table style={{ width: anchoTotal }}>
        <colgroup>
          <col style={{ width: ANCHO_NUMERO }} />
          {anchos.map((w, i) => (
            <col key={leido.atributos[i].clave} style={{ width: w }} />
          ))}
        </colgroup>
        <thead>
          <tr className="xl-letras" style={{ height: ALTO_LETRAS }}>
            <th className="xl-esquina" style={{ top: 0, left: 0 }}>
              <button
                type="button"
                className={`xl-todo${todasSeleccionadas ? ' is-activo' : ''}`}
                onClick={onSeleccionarTodo}
                aria-label={todasSeleccionadas ? 'Quitar la selección de todas las filas' : 'Seleccionar todas las filas'}
                title={todasSeleccionadas ? 'Quitar la selección' : 'Seleccionar todas las filas'}
              />
            </th>
            {leido.atributos.map((a, c) => (
              <th
                key={a.clave}
                className={`xl-letra${fija(c) ? ' is-fija' : ''}${claseBorde(c)}${activa?.columna === c ? ' is-activa' : ''}`}
                style={{ top: 0, ...estiloColumna(c) }}
              >
                {a.letra}
              </th>
            ))}
          </tr>
          <tr className="xl-titulos" style={{ height: ALTO_TITULOS }}>
            <th className="xl-esquina" style={{ top: ALTO_LETRAS, left: 0 }}>
              {leido.filaTitulos}
            </th>
            {leido.atributos.map((a, c) => {
              const filtrada = Boolean(filtros[a.clave]);
              const ordenada = orden?.clave === a.clave ? orden.sentido : null;
              return (
                <th
                  key={a.clave}
                  className={`xl-titulo${fija(c) ? ' is-fija' : ''}${claseBorde(c)}${a.clave === correoClave ? ' is-correo' : ''}`}
                  style={{ top: ALTO_LETRAS, ...estiloColumna(c) }}
                  title={a.columna}
                >
                  <div className="xl-titulo-in">
                    {a.clave === correoClave && <Mail size={13} aria-label="Columna de correo" />}
                    <span className="xl-titulo-texto">{a.columna}</span>
                    <button
                      type="button"
                      className={`xl-flecha${filtrada || ordenada ? ' is-activo' : ''}`}
                      aria-label={`Filtrar y ordenar ${a.columna}`}
                      onClick={(e) => onAbrirFiltro(a.clave, e.currentTarget.getBoundingClientRect())}
                    >
                      {filtrada && <Filter size={11} aria-hidden="true" />}
                      {ordenada === 'asc' && <ArrowUp size={11} aria-hidden="true" />}
                      {ordenada === 'desc' && <ArrowDown size={11} aria-hidden="true" />}
                      {!filtrada && !ordenada && <ChevronDown size={13} aria-hidden="true" />}
                    </button>
                  </div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {mostradas.length === 0 ? (
            <tr>
              <td className="xl-numero" style={{ left: 0 }} />
              <td colSpan={leido.atributos.length} className="xl-sin-filas">
                Ninguna fila cumple los filtros. Borra alguno desde el ▼ de su columna.
              </td>
            </tr>
          ) : (
            mostradas.map((f, r) => {
              const filaFija = r < inmovilizado.filas;
              const top = ALTO_LETRAS + ALTO_TITULOS + r * ALTO_FILA;
              const bordeFila = r === inmovilizado.filas - 1 ? ' xl-borde-fila' : '';
              const elegida = seleccion.has(f.fila);
              return (
                <tr
                  key={f.fila}
                  style={{ height: ALTO_FILA }}
                  className={`${filaFija ? 'is-fija' : ''}${elegida ? ' is-sel' : ''}`}
                  aria-selected={elegida}
                >
                  <th
                    scope="row"
                    className={`xl-numero${bordeFila}${activa?.fila === r ? ' is-activa' : ''}${elegida ? ' is-sel' : ''}`}
                    style={{ left: 0, ...(filaFija ? { top } : {}) }}
                    title={`Fila ${f.fila}: clic para seleccionarla · Ctrl o Cmd suma filas · Mayús marca un rango`}
                    onPointerDown={(e) => {
                      tipoPuntero.current = e.pointerType;
                      // Al tocar, la fila se elige al soltar: así deslizar el dedo solo desplaza la hoja
                      if (e.pointerType !== 'mouse' || e.button !== 0) return;
                      e.preventDefault();
                      hojaRef.current?.focus({ preventScroll: true });
                      onSeleccionarFila(r, { sumar: e.ctrlKey || e.metaKey, rango: e.shiftKey });
                      arrastrando.current = !e.shiftKey;
                    }}
                    onClick={() => {
                      // En pantallas táctiles no hay Ctrl: cada toque suma o quita la fila
                      if (tipoPuntero.current !== 'mouse') onSeleccionarFila(r, { sumar: true, rango: false });
                    }}
                    onPointerEnter={() => {
                      if (arrastrando.current) onArrastrarFila(r);
                    }}
                  >
                    {f.fila}
                  </th>
                  {leido.atributos.map((a, c) => {
                    const esActiva = activa?.fila === r && activa.columna === c;
                    const valor = f.valores[a.clave];
                    // Una fila elegida sin correo válido no recibirá nada: se marca en su celda de correo
                    const sinCorreo = elegida && a.clave === correoClave && !extractEmail(valor);
                    return (
                      <td
                        key={a.clave}
                        data-r={r}
                        data-c={c}
                        className={`xl-celda${fija(c) ? ' is-fija' : ''}${filaFija ? ' is-fija-fila' : ''}${claseBorde(c)}${bordeFila}${esActiva ? ' is-activa' : ''}${sinCorreo ? ' is-sin-correo' : ''}`}
                        style={{ ...estiloColumna(c), ...(filaFija ? { position: 'sticky', top } : {}) }}
                        onMouseDown={() => onActivar({ fila: r, columna: c })}
                        title={sinCorreo ? 'Sin correo válido: esta fila no recibirá el correo' : valor || undefined}
                      >
                        {sinCorreo && !valor ? 'Sin correo' : valor}
                      </td>
                    );
                  })}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
};
