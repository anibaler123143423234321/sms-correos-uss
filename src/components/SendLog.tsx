import React from 'react';
import type { StudentStatus } from '../lib/types';

export interface SendLogEntry {
  idx: number;
  nombre: string;
  correo: string;
  status?: StudentStatus;
}

const estadoDe = (status?: StudentStatus): { texto: string; clase: string } => {
  if (!status) return { texto: 'En cola', clase: 'badge-pending' };
  if (status.type === 'wait') return { texto: 'Enviando…', clase: 'badge-wait' };
  if (status.type === 'ok') return { texto: 'Enviado', clase: 'badge-ok' };
  return { texto: status.bounced ? 'No entregado' : 'Error', clase: 'badge-error' };
};

/**
 * Registro en vivo del envío masivo: lo último arriba (el que se está enviando y
 * los ya enviados), y al final cuántos siguen en cola.
 */
export const SendLog: React.FC<{ entries: SendLogEntry[]; done: number; sending: boolean }> = ({
  entries,
  done,
  sending,
}) => {
  if (!entries.length) return null;
  // Los primeros `done` ya se procesaron; el siguiente es el que se está enviando
  const procesados = entries.slice(0, Math.min(entries.length, done + (sending ? 1 : 0)));
  const enviados = procesados.filter((e) => e.status?.type === 'ok').length;
  const errores = procesados.filter((e) => e.status?.type === 'error').length;
  const enCola = entries.length - procesados.length;
  const recientes = [...procesados].reverse();

  return (
    <div className="send-log">
      <div className="send-log-head" aria-live="polite">
        <strong>Estado de cada correo</strong>
        <span>
          {enviados} enviados · {errores} con error · {enCola} en cola
        </span>
      </div>
      <ol className="send-log-list">
        {recientes.map((e) => {
          const estado = estadoDe(e.status);
          return (
            <li key={e.idx} className="send-log-item">
              <span className="send-log-num">{procesados.indexOf(e) + 1}</span>
              <span className="send-log-who">
                <span className="send-log-name">{e.nombre || '(sin nombre)'}</span>
                <span className="send-log-mail">{e.correo}</span>
              </span>
              <span className={`badge ${estado.clase}`} title={e.status?.message}>
                {estado.texto}
              </span>
            </li>
          );
        })}
        {enCola > 0 && <li className="send-log-more">{enCola} en cola…</li>}
      </ol>
    </div>
  );
};
