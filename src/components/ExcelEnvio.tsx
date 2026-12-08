import React, { useMemo, useRef, useState } from 'react';
import { confirmDialog } from '../lib/confirmDialog';
import { Send, Square } from 'lucide-react';
import { sendEmailViaAppsScript } from '../lib/appsScript';
import { BATCH_DELAY_MS } from '../lib/defaults';
import { isValidEmail } from '../lib/emailEngine';
import type { Destinatario, ModoEnvio } from '../lib/plantillaExcel';
import { readJsonStorage, writeJsonStorage } from '../lib/storage';
import type { ConnectionConfig, EmailAsset, RenderedEmail, SignatureConfig, Student } from '../lib/types';

interface ExcelEnvioProps {
  modo: ModoEnvio;
  destinatarios: Destinatario[];
  /** Arma el correo final (sin marcas de vista previa) con los datos de una fila. */
  construirCorreo: (destinatario: Destinatario | null) => RenderedEmail;
  /** Destinatario cuyos datos llenan el correo de prueba. */
  muestra: Destinatario | null;
  asunto: string;
  /** Cambia cuando cambia el asunto, el mensaje o las imágenes: obliga a una prueba nueva. */
  contenidoClave: string;
  bloqueado: boolean;
  assets: EmailAsset[];
  signature: SignatureConfig;
  connection: ConnectionConfig;
  onToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

type EstadoFila = { tipo: 'ok' | 'error'; mensaje?: string };

const ENVIADOS_KEY = 'xl_enviados';
const PRUEBA_KEY = 'xl_correoPrueba';

const estudianteDe = (correo: string): Student => ({
  SOURCE_ROW: 0,
  SHEET_ROW: null,
  NOMBRE: '',
  CODIGO: '',
  ESCUELA: '',
  CORREO_INSTITUCIONAL: correo,
});

const esperar = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/** Correos ya enviados con un asunto: evita mandar dos veces el mismo correo. */
function leerEnviados(asunto: string): Set<string> {
  const todos = readJsonStorage<Record<string, string[]>>(ENVIADOS_KEY, {});
  return new Set(todos[asunto] || []);
}

function guardarEnviado(asunto: string, correo: string) {
  const todos = readJsonStorage<Record<string, string[]>>(ENVIADOS_KEY, {});
  const lista = new Set(todos[asunto] || []);
  lista.add(correo);
  writeJsonStorage(ENVIADOS_KEY, { ...todos, [asunto]: [...lista] });
}

/**
 * Paso final de la plantilla: prueba a un correo y envío uno por fila por
 * Apps Script, con confirmación, progreso, pausa y sin repetir destinatarios.
 */
export const ExcelEnvio: React.FC<ExcelEnvioProps> = ({
  modo,
  destinatarios,
  construirCorreo,
  muestra,
  asunto,
  contenidoClave,
  bloqueado,
  assets,
  signature,
  connection,
  onToast,
}) => {
  const [correoPrueba, setCorreoPrueba] = useState(() => readJsonStorage<string>(PRUEBA_KEY, ''));
  const [estadoPrueba, setEstadoPrueba] = useState('');
  const [probando, setProbando] = useState(false);
  const [pruebaDe, setPruebaDe] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [progreso, setProgreso] = useState({ hechos: 0, total: 0, errores: 0 });
  const [estados, setEstados] = useState<Record<string, EstadoFila>>({});
  const [enviadosVersion, setEnviadosVersion] = useState(0);
  const detenerRef = useRef(false);

  const conexionLista = Boolean(connection.webAppUrl.trim() && connection.sendKey.trim());
  const pruebaVigente = pruebaDe === contenidoClave;
  const logo = { dataUrl: signature.logoDataUrl, showLogo: signature.showLogo };

  const pendientes = useMemo(() => {
    const enviados = leerEnviados(asunto);
    const vistos = new Set<string>();
    return destinatarios.filter((d) => {
      const correo = d.correo.toLowerCase();
      if (enviados.has(correo) || vistos.has(correo)) return false;
      vistos.add(correo);
      return true;
    });
    // enviadosVersion fuerza a releer la lista guardada después de cada envío.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destinatarios, asunto, enviadosVersion]);
  const yaEnviados = destinatarios.length - pendientes.length;

  const enviarUno = (destino: string, datos: Destinatario | null) =>
    sendEmailViaAppsScript({
      config: connection,
      student: estudianteDe(destino),
      destination: destino,
      rendered: construirCorreo(datos),
      assets,
      signatureLogo: logo,
      updateSheet: false,
      activeSheetGid: '',
    });

  const enviarPrueba = async () => {
    const destino = correoPrueba.trim();
    if (!isValidEmail(destino)) {
      setEstadoPrueba('Escribe un correo válido para la prueba.');
      return;
    }
    if (!conexionLista) {
      setEstadoPrueba('Falta la URL de Apps Script o la clave en Configuración.');
      return;
    }
    setProbando(true);
    setEstadoPrueba(`Enviando prueba a ${destino}…`);
    const resultado = await enviarUno(destino, muestra);
    setProbando(false);
    if (resultado.type === 'ok') {
      setPruebaDe(contenidoClave);
      setEstadoPrueba(`Prueba enviada a ${destino}. ${resultado.message || ''}`.trim());
      onToast(`Prueba enviada a ${destino}. Revísala antes del envío masivo.`, 'success');
    } else {
      setEstadoPrueba(`No se pudo enviar: ${resultado.message || 'error desconocido'}`);
      onToast(resultado.message || 'No se pudo enviar la prueba.', 'error');
    }
  };

  const enviarTodos = async () => {
    const lote = pendientes;
    if (!lote.length) return;
    const ok = await confirmDialog(
      `Se enviarán ${lote.length} correo${lote.length === 1 ? '' : 's'} desde la cuenta del Apps Script, ` +
        `uno por fila, con el asunto «${asunto.trim()}».\n\n¿Continuar?`
    );
    if (!ok) return;

    detenerRef.current = false;
    setEnviando(true);
    setProgreso({ hechos: 0, total: lote.length, errores: 0 });
    let errores = 0;

    for (let i = 0; i < lote.length; i++) {
      if (detenerRef.current) break;
      const d = lote[i];
      const correo = d.correo.toLowerCase();
      const resultado = await enviarUno(d.correo, d);
      if (resultado.type === 'ok') {
        guardarEnviado(asunto, correo);
        setEstados((prev) => ({ ...prev, [correo]: { tipo: 'ok' } }));
      } else {
        errores++;
        setEstados((prev) => ({ ...prev, [correo]: { tipo: 'error', mensaje: resultado.message } }));
      }
      setProgreso({ hechos: i + 1, total: lote.length, errores });
      if (i < lote.length - 1 && !detenerRef.current) await esperar(BATCH_DELAY_MS);
    }

    setEnviando(false);
    setEnviadosVersion((v) => v + 1);
    onToast(
      detenerRef.current
        ? 'Envío detenido. Los que faltan quedan pendientes.'
        : `Envío terminado${errores ? ` con ${errores} error${errores === 1 ? '' : 'es'}` : ''}.`,
      errores ? 'error' : 'success'
    );
  };

  const errores = Object.entries(estados).filter(([, e]) => e.tipo === 'error');

  return (
    <div className="side-box xl-envio">
      <span className="eyebrow">Envío por Apps Script</span>

      <label htmlFor="xlCorreoPrueba">1. Correo de prueba</label>
      <div className="side-test-stack">
        <input
          id="xlCorreoPrueba"
          name="xlCorreoPrueba"
          type="email"
          value={correoPrueba}
          placeholder="tucorreo@uss.edu.pe"
          onChange={(e) => {
            setCorreoPrueba(e.target.value);
            writeJsonStorage(PRUEBA_KEY, e.target.value);
          }}
        />
        <button
          type="button"
          className="btn-small btn-accent"
          disabled={probando || enviando || bloqueado}
          onClick={enviarPrueba}
        >
          <Send size={13} aria-hidden="true" />
          <span>{probando ? 'Enviando…' : 'Enviar prueba'}</span>
        </button>
      </div>
      {estadoPrueba && (
        <div className="test-status-line" aria-live="polite">
          {estadoPrueba}
        </div>
      )}

      <label>2. Envío a los destinatarios</label>
      {modo === 'grupal' ? (
        <p className="xl-destinos-nota">
          Apps Script envía un correo por persona. Cambia a «Individual» para enviar desde aquí.
        </p>
      ) : (
        <>
          <p className="xl-destinos-nota">
            {pendientes.length} pendiente{pendientes.length === 1 ? '' : 's'}
            {yaEnviados > 0 && ` · ${yaEnviados} ya enviado${yaEnviados === 1 ? '' : 's'} con este asunto`}
            {!pruebaVigente && ' · primero envía una prueba con este contenido'}
          </p>
          {enviando ? (
            <button
              type="button"
              className="btn-small btn-danger"
              style={{ width: '100%' }}
              onClick={() => {
                detenerRef.current = true;
              }}
            >
              <Square size={13} aria-hidden="true" />
              <span>Detener envío</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn-small btn-primary"
              style={{ width: '100%' }}
              disabled={bloqueado || !conexionLista || !pruebaVigente || pendientes.length === 0}
              onClick={enviarTodos}
            >
              <Send size={13} aria-hidden="true" />
              <span>Enviar a {pendientes.length}</span>
            </button>
          )}
          {progreso.total > 0 && (
            <div className="progress-row">
              <progress value={progreso.hechos} max={progreso.total} aria-label="Progreso de envío" />
              <span className="progress-label" aria-live="polite">
                {progreso.hechos} de {progreso.total}
                {progreso.errores > 0 && ` · ${progreso.errores} con error`}
              </span>
            </div>
          )}
          {errores.length > 0 && (
            <ul className="xl-envio-errores">
              {errores.slice(0, 20).map(([correo, e]) => (
                <li key={correo}>
                  <strong>{correo}</strong>
                  <span>{e.mensaje}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
};
