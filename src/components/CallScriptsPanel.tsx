import React, { useMemo, useState } from 'react';
import { Check, Copy, Pencil, PhoneCall, RotateCcw, User } from 'lucide-react';
import { fillVariables } from '../lib/emailEngine';
import type { CallScriptItem, ExamVariable, SignatureConfig, Student } from '../lib/types';

interface CallScriptsPanelProps {
  scripts: CallScriptItem[];
  student: Student;
  hasLoadedStudents: boolean;
  examVariables: ExamVariable[];
  signature: SignatureConfig;
  onUpdateScript: (id: string, body: string) => void;
  onResetScripts: () => void;
  onCopyText: (text: string) => void;
}

export const CallScriptsPanel: React.FC<CallScriptsPanelProps> = ({
  scripts,
  student,
  hasLoadedStudents,
  examVariables,
  signature,
  onUpdateScript,
  onResetScripts,
  onCopyText,
}) => {
  const [selectedId, setSelectedId] = useState(scripts[0]?.id || 'alumno');
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);

  const currentScript = scripts.find((s) => s.id === selectedId) || scripts[0];

  const interpolated = useMemo(() => {
    if (!currentScript) return '';
    return fillVariables(currentScript.body, student, examVariables, signature);
  }, [currentScript, student, examVariables, signature]);

  const handleCopy = () => {
    onCopyText(interpolated.replace(/\*\*/g, ''));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  if (!currentScript) return null;

  return (
    <section className="scripts-layout" aria-label="Guiones interactivos de llamada">
      <aside className="panel scripts-sidebar">
        <div className="panel-header">
          <div>
            <span className="eyebrow">Atención telefónica</span>
            <h2>Guiones de llamada</h2>
          </div>
          <button type="button" className="btn-small btn-quiet" onClick={onResetScripts}>
            <RotateCcw size={13} aria-hidden="true" />
            <span>Restaurar</span>
          </button>
        </div>

        <div className="scripts-list">
          {scripts.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`script-list-item ${item.id === currentScript.id ? 'is-active' : ''}`}
              onClick={() => {
                setSelectedId(item.id);
                setEditing(false);
              }}
            >
              <PhoneCall size={15} aria-hidden="true" />
              <div>
                <strong>{item.title}</strong>
                <span>{item.audience}</span>
              </div>
            </button>
          ))}
        </div>

        <div className="script-student-box">
          <div className="script-student-head">
            <User size={14} aria-hidden="true" />
            <span>{hasLoadedStudents ? 'Estudiante activo en tabla' : 'Datos de ejemplo'}</span>
          </div>
          <strong>{student.NOMBRE}</strong>
          <span>{student.ESCUELA || 'Sin escuela registrada'}</span>
          <code>{student.CORREO_INSTITUCIONAL || 'Sin correo'}</code>
        </div>
      </aside>

      <article className="panel scripts-main">
        <div className="panel-header">
          <div>
            <span className="eyebrow">{currentScript.audience}</span>
            <h2>{currentScript.title}</h2>
          </div>
          <div className="panel-actions">
            <button
              type="button"
              className={`btn-small ${editing ? 'btn-primary' : 'btn-quiet'}`}
              onClick={() => setEditing((prev) => !prev)}
            >
              <Pencil size={13} aria-hidden="true" />
              <span>{editing ? 'Ver guion listo' : 'Editar plantilla'}</span>
            </button>
            <button type="button" className="btn-small btn-secondary" onClick={handleCopy}>
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>{copied ? 'Copiado' : 'Copiar guion'}</span>
            </button>
          </div>
        </div>

        <div className="scripts-content">
          {editing ? (
            <div className="field">
              <label htmlFor="scriptEditor">
                Plantilla editable (usa variables como {'{NOMBRE}'}, {'{ESCUELA}'}, {'{COSTO}'},{' '}
                {'{FECHAS_EXAMEN}'})
              </label>
              <textarea
                id="scriptEditor"
                className="script-textarea"
                value={currentScript.body}
                onChange={(e) => onUpdateScript(currentScript.id, e.target.value)}
              />
            </div>
          ) : (
            <div className="script-rendered">
              {interpolated.split('\n\n').map((block, idx) => {
                const lines = block.split('\n');
                const headingMatch = lines[0]?.match(/^\*\*(.+?)\*\*$/);
                if (headingMatch) {
                  return (
                    <div className="script-block" key={idx}>
                      <h3>{headingMatch[1]}</h3>
                      <p>{lines.slice(1).join('\n')}</p>
                    </div>
                  );
                }
                return (
                  <p className="script-paragraph" key={idx}>
                    {block.replace(/\*\*/g, '')}
                  </p>
                );
              })}
            </div>
          )}
        </div>
      </article>
    </section>
  );
};
