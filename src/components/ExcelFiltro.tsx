import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownAZ, ArrowDownZA, FilterX, Mail, Search } from 'lucide-react';

interface ExcelFiltroProps {
  columna: string;
  /** Posición del botón ▼ que abrió el menú, en coordenadas de la ventana. */
  ancla: DOMRect;
  valores: { valor: string; cuenta: number }[];
  /** Valores marcados hoy; undefined si la columna no tiene filtro. */
  seleccion?: Set<string>;
  esCorreo: boolean;
  onOrdenar: (sentido: 'asc' | 'desc') => void;
  onAplicar: (permitidos: Set<string> | null) => void;
  onUsarComoCorreo: () => void;
  onCerrar: () => void;
}

const MAX_VALORES = 1000;
const VACIAS = '(Vacías)';

/**
 * El menú ▼ de una columna, como el autofiltro de Excel: ordenar, buscar y
 * marcar los valores que se quieren ver. Nada se aplica hasta «Aceptar».
 */
export const ExcelFiltro: React.FC<ExcelFiltroProps> = ({
  columna,
  ancla,
  valores,
  seleccion,
  esCorreo,
  onOrdenar,
  onAplicar,
  onUsarComoCorreo,
  onCerrar,
}) => {
  const [busqueda, setBusqueda] = useState('');
  const [marcados, setMarcados] = useState<Set<string>>(
    () => new Set(seleccion ? valores.map((v) => v.valor).filter((v) => seleccion.has(v)) : valores.map((v) => v.valor))
  );
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fuera = (e: MouseEvent) => {
      const destino = e.target as Element;
      // El ▼ de una columna abre, cierra o cambia el menú con su propio clic
      if (destino.closest?.('.xl-flecha')) return;
      if (menuRef.current && !menuRef.current.contains(destino)) onCerrar();
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCerrar();
    };
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    window.addEventListener('resize', onCerrar);
    return () => {
      document.removeEventListener('mousedown', fuera);
      document.removeEventListener('keydown', tecla);
      window.removeEventListener('resize', onCerrar);
    };
  }, [onCerrar]);

  const termino = busqueda.trim().toLowerCase();
  const enLista = useMemo(
    () => valores.filter((v) => !termino || (v.valor || VACIAS).toLowerCase().includes(termino)),
    [valores, termino]
  );
  const mostrados = enLista.slice(0, MAX_VALORES);
  const todosMarcados = enLista.length > 0 && enLista.every((v) => marcados.has(v.valor));
  const algunoMarcado = enLista.some((v) => marcados.has(v.valor));

  const alternarTodos = () => {
    setMarcados((prev) => {
      const nuevo = new Set(prev);
      enLista.forEach((v) => (todosMarcados ? nuevo.delete(v.valor) : nuevo.add(v.valor)));
      return nuevo;
    });
  };

  const alternar = (valor: string) => {
    setMarcados((prev) => {
      const nuevo = new Set(prev);
      if (nuevo.has(valor)) nuevo.delete(valor);
      else nuevo.add(valor);
      return nuevo;
    });
  };

  const aceptar = () => {
    // Con una búsqueda, Excel filtra solo por lo marcado dentro de lo encontrado
    const elegidos = termino ? enLista.filter((v) => marcados.has(v.valor)).map((v) => v.valor) : [...marcados];
    const todos = !termino && valores.every((v) => marcados.has(v.valor));
    onAplicar(todos ? null : new Set(elegidos));
  };

  // En el celular el menú sube desde abajo, a todo el ancho, como una hoja de opciones
  const movil = window.innerWidth <= 640;
  const ancho = 288;
  const izquierda = Math.max(8, Math.min(ancla.left, window.innerWidth - ancho - 8));
  const arriba = Math.min(ancla.bottom + 4, window.innerHeight - 440);
  const posicion: React.CSSProperties = movil
    ? { left: 8, right: 8, bottom: 8 }
    : { left: izquierda, top: Math.max(8, arriba), width: ancho };

  return (
    <>
    {movil && <div className="xl-filtro-fondo" aria-hidden="true" />}
    <div
      ref={menuRef}
      className={`xl-filtro${movil ? ' is-movil' : ''}`}
      role="dialog"
      aria-label={`Filtro de ${columna}`}
      style={posicion}
    >
      {movil && <strong className="xl-filtro-titulo">{columna}</strong>}
      <button type="button" className="xl-filtro-item" onClick={() => onOrdenar('asc')}>
        <ArrowDownAZ size={15} aria-hidden="true" />
        <span>Ordenar de A a Z</span>
      </button>
      <button type="button" className="xl-filtro-item" onClick={() => onOrdenar('desc')}>
        <ArrowDownZA size={15} aria-hidden="true" />
        <span>Ordenar de Z a A</span>
      </button>
      <div className="xl-filtro-sep" />
      <button
        type="button"
        className="xl-filtro-item"
        disabled={!seleccion}
        onClick={() => onAplicar(null)}
      >
        <FilterX size={15} aria-hidden="true" />
        <span>Borrar filtro de «{columna}»</span>
      </button>
      <button type="button" className="xl-filtro-item" disabled={esCorreo} onClick={onUsarComoCorreo}>
        <Mail size={15} aria-hidden="true" />
        <span>{esCorreo ? 'Es la columna de correo' : 'Usar como columna de correo'}</span>
      </button>
      <div className="xl-filtro-sep" />

      <div className="xl-filtro-buscar">
        <Search size={14} aria-hidden="true" />
        <input
          type="text"
          placeholder="Buscar"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          aria-label={`Buscar valores de ${columna}`}
          autoFocus={!movil}
        />
      </div>

      <div className="xl-filtro-lista" role="group" aria-label="Valores de la columna">
        <label className="xl-filtro-valor is-todos">
          <input
            type="checkbox"
            checked={todosMarcados}
            ref={(el) => {
              if (el) el.indeterminate = algunoMarcado && !todosMarcados;
            }}
            onChange={alternarTodos}
            disabled={!enLista.length}
          />
          <span>{termino ? '(Seleccionar todos los resultados)' : '(Seleccionar todo)'}</span>
        </label>
        {mostrados.map((v) => (
          <label key={v.valor || VACIAS} className="xl-filtro-valor">
            <input type="checkbox" checked={marcados.has(v.valor)} onChange={() => alternar(v.valor)} />
            <span className={v.valor ? '' : 'is-vacia'}>{v.valor || VACIAS}</span>
            <em>{v.cuenta}</em>
          </label>
        ))}
        {!enLista.length && <p className="xl-filtro-nada">No hay coincidencias.</p>}
        {enLista.length > MAX_VALORES && (
          <p className="xl-filtro-nada">
            Se muestran {MAX_VALORES} de {enLista.length} valores: usa «Buscar».
          </p>
        )}
      </div>

      <div className="xl-filtro-acciones">
        <button type="button" className="btn-small btn-primary" onClick={aceptar} disabled={!algunoMarcado}>
          Aceptar
        </button>
        <button type="button" className="btn-small btn-quiet" onClick={onCerrar}>
          Cancelar
        </button>
      </div>
    </div>
    </>
  );
};
