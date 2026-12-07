import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  KeyRound,
  LogOut,
  Mail,
  RefreshCw,
  Plus,
  RotateCcw,
  Signature,
  Trash2,
  Variable,
} from 'lucide-react';
import type { ConnectionConfig, ExamVariable, SignatureConfig } from '../lib/types';
import type { GmailToken } from '../lib/gmailApi';
import { SignatureEditor } from './SignatureEditor';

export type ConfigTab = 'variables' | 'signature' | 'connection';

interface ConfigDrawerProps {
  activeTab: ConfigTab;
  onChangeTab: (tab: ConfigTab) => void;
  connection: ConnectionConfig;
  onUpdateConnection: (patch: Partial<ConnectionConfig>, reconnectSheets?: boolean) => void;
  examVariables: ExamVariable[];
  onUpdateVariable: (key: string, value: string) => void;
  onAddVariable: (key: string, label: string, value: string) => void;
  onRemoveVariable: (key: string) => void;
  onResetVariables: () => void;
  signature: SignatureConfig;
  onUpdateSignature: (patch: Partial<SignatureConfig>) => void;
  onResetSignature: () => void;
  onOpenCodeModal: () => void;
  sessionEmail: string;
  gmailToken: GmailToken | null;
  gmailBusy: boolean;
  envClientId: string;
  sentToday: number;
  onConnectGmail: (forceConsent: boolean) => void;
  onDisconnectGmail: () => void;
  /** masivos: Apps Script como siempre. estudiantes: cuenta de Gmail (OAuth). */
  mode: 'masivos' | 'estudiantes';
}

export const ConfigDrawer: React.FC<ConfigDrawerProps> = ({
  activeTab,
  onChangeTab,
  connection,
  onUpdateConnection,
  examVariables,
  onUpdateVariable,
  onAddVariable,
  onRemoveVariable,
  onResetVariables,
  signature,
  onUpdateSignature,
  onResetSignature,
  onOpenCodeModal,
  sessionEmail,
  gmailToken,
  gmailBusy,
  envClientId,
  sentToday,
  onConnectGmail,
  onDisconnectGmail,
  mode,
}) => {
  const isGmail = mode === 'estudiantes';
  const accountMismatch =
    Boolean(gmailToken && sessionEmail) && gmailToken!.email.toLowerCase() !== sessionEmail.toLowerCase();
  const minutesLeft = gmailToken ? Math.max(0, Math.round((gmailToken.expiresAt - Date.now()) / 60000)) : 0;
  const [newKey, setNewKey] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newValue, setNewValue] = useState('');

  const handleAddVar = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedKey = newKey
      .trim()
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Z0-9_]+/g, '_');
    if (!cleanedKey) return;
    onAddVariable(cleanedKey, newLabel.trim() || cleanedKey, newValue.trim());
    setNewKey('');
    setNewLabel('');
    setNewValue('');
  };

  return (
    <section className="panel fill-panel config-full-panel" aria-label="Configuración general, variables y firma">
      <header className="panel-header compact-header">
        <div className="config-tabs" role="tablist" aria-label="Secciones de configuración">
          <button
            id="config-tab-signature"
            type="button"
            role="tab"
            aria-selected={activeTab === 'signature'}
            aria-controls="config-tabpanel"
            className={`seg-btn ${activeTab === 'signature' ? 'is-active' : ''}`}
            onClick={() => onChangeTab('signature')}
          >
            <Signature size={14} aria-hidden="true" />
            <span>Firma institucional</span>
          </button>
          <button
            id="config-tab-variables"
            type="button"
            role="tab"
            aria-selected={activeTab === 'variables'}
            aria-controls="config-tabpanel"
            className={`seg-btn ${activeTab === 'variables' ? 'is-active' : ''}`}
            onClick={() => onChangeTab('variables')}
          >
            <Variable size={14} aria-hidden="true" />
            <span>{isGmail ? 'Variables propias' : 'Variables del examen'} ({examVariables.length})</span>
          </button>
          <button
            id="config-tab-connection"
            type="button"
            role="tab"
            aria-selected={activeTab === 'connection'}
            aria-controls="config-tabpanel"
            className={`seg-btn ${activeTab === 'connection' ? 'is-active' : ''}`}
            onClick={() => onChangeTab('connection')}
          >
            <KeyRound size={14} aria-hidden="true" />
            <span>{isGmail ? 'Cuenta de Gmail y remitente' : 'Apps Script y remitente'}</span>
          </button>
        </div>

        {!isGmail && (
          <button type="button" className="btn-small btn-quiet" onClick={onOpenCodeModal}>
            <Code2 size={14} aria-hidden="true" />
            <span>Ver Code.gs</span>
          </button>
        )}
      </header>

      <div
        id="config-tabpanel"
        role="tabpanel"
        aria-labelledby={`config-tab-${activeTab}`}
        className="panel-scroll-body config-scroll-body"
      >
        {activeTab === 'connection' && (
          <div className="config-panel-grid">
            {isGmail && (
              <div className="gmail-connect-card field-wide">
                <div className="gmail-connect-head">
                  <Mail size={16} aria-hidden="true" />
                  <strong>Cuenta de Google conectada</strong>
                  {gmailToken ? (
                    <span className={`badge ${accountMismatch ? 'badge-error' : 'badge-ok'}`}>
                      {accountMismatch ? 'No coincide' : 'Conectada'}
                    </span>
                  ) : (
                    <span className="badge badge-pending">Sin conectar</span>
                  )}
                </div>

                {gmailToken ? (
                  <p className="gmail-connect-line">
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>
                      <strong>{gmailToken.email}</strong> · token válido ~{minutesLeft} min · {sentToday} enviados hoy
                    </span>
                  </p>
                ) : (
                  <p className="text-muted gmail-connect-line">
                    Conecta la cuenta de tu sesión ({sessionEmail || 'correo institucional'}) para enviar por Gmail API.
                  </p>
                )}

                {accountMismatch && (
                  <div className="gmail-alert" role="alert">
                    <AlertTriangle size={15} aria-hidden="true" />
                    <span>
                      Conectaste <strong>{gmailToken!.email}</strong>, pero tu sesión es <strong>{sessionEmail}</strong>. No se
                      enviará nada hasta que conectes la misma cuenta.
                    </span>
                  </div>
                )}

                <div className="gmail-connect-actions">
                  {!gmailToken ? (
                    <button
                      type="button"
                      className="btn-small btn-primary"
                      onClick={() => onConnectGmail(false)}
                      disabled={gmailBusy}
                    >
                      <Mail size={14} aria-hidden="true" />
                      <span>{gmailBusy ? 'Conectando…' : 'Conectar con Google (@uss.edu.pe)'}</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn-small btn-secondary"
                        onClick={() => onConnectGmail(accountMismatch)}
                        disabled={gmailBusy}
                      >
                        <RefreshCw size={14} aria-hidden="true" />
                        <span>{accountMismatch ? 'Elegir otra cuenta' : 'Renovar token'}</span>
                      </button>
                      <button type="button" className="btn-small btn-quiet" onClick={onDisconnectGmail} disabled={gmailBusy}>
                        <LogOut size={14} aria-hidden="true" />
                        <span>Desconectar</span>
                      </button>
                    </>
                  )}
                </div>

                <div className="field">
                  <label htmlFor="googleClientId">Client ID de Google (solo pruebas)</label>
                  <input
                    id="googleClientId"
                    type="text"
                    value={connection.googleClientId}
                    onChange={(e) => onUpdateConnection({ googleClientId: e.target.value.trim() })}
                    placeholder={envClientId ? `Del .env: ${envClientId.slice(0, 18)}…` : 'xxxxxxxx.apps.googleusercontent.com'}
                    autoComplete="off"
                  />
                </div>
                <p className="text-muted gmail-connect-note">
                  Permisos que se piden: enviar correos (gmail.send) y leer tus hilos (gmail.readonly) para detectar respuestas.
                  El token dura una hora, queda solo en esta pestaña y no se envía al Panel.
                </p>
              </div>
            )}

            {!isGmail && (
              <>
            <div className="field field-wide">
              <label htmlFor="webAppUrl">URL de Apps Script (termina en /exec)</label>
              <input
                id="webAppUrl"
                type="url"
                value={connection.webAppUrl}
                onChange={(e) => onUpdateConnection({ webAppUrl: e.target.value })}
                onBlur={() => onUpdateConnection({}, true)}
                placeholder="https://script.google.com/macros/s/.../exec"
              />
            </div>
            <div className="field">
              <label htmlFor="sendKey">Clave de envío</label>
              <input
                id="sendKey"
                type="password"
                value={connection.sendKey}
                onChange={(e) => onUpdateConnection({ sendKey: e.target.value })}
                onBlur={() => onUpdateConnection({}, true)}
                placeholder="Configurada en Code.gs"
                autoComplete="off"
              />
            </div>
              </>
            )}
            <div className="field">
              <label htmlFor="senderName">Nombre del remitente</label>
              <input
                id="senderName"
                type="text"
                value={connection.senderName}
                onChange={(e) => onUpdateConnection({ senderName: e.target.value })}
              />
            </div>
            {!isGmail && (
            <div className="config-inline-note field-wide">
              <span>
                Si agregas nuevas imágenes, subes un logo local de firma o cambias nombres de archivo, asegúrate de
                publicar el <strong>Code.gs v3 (dinámico)</strong> en tu proyecto de Google Apps Script.
              </span>
              <button type="button" className="btn-small btn-quiet" onClick={onOpenCodeModal}>
                <Code2 size={14} aria-hidden="true" />
                <span>Ver y copiar Code.gs</span>
              </button>
            </div>
            )}
          </div>
        )}

        {activeTab === 'variables' && (
          <div className="variables-config">
            <div className="variables-grid">
              {examVariables.map((item) => (
                <div className="var-card" key={item.key}>
                  <div className="var-card-head">
                    <label htmlFor={`var-${item.key}`}>{item.label}</label>
                    <div className="var-card-meta">
                      <code className="var-token">{`{${item.key}}`}</code>
                      {!item.builtIn && (
                        <button
                          type="button"
                          className="icon-btn icon-btn-danger"
                          onClick={() => onRemoveVariable(item.key)}
                          aria-label={`Eliminar variable ${item.key}`}
                          title="Eliminar variable"
                        >
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    id={`var-${item.key}`}
                    type="text"
                    value={item.value}
                    onChange={(e) => onUpdateVariable(item.key, e.target.value)}
                  />
                </div>
              ))}
            </div>

            <form className="add-var-row" onSubmit={handleAddVar}>
              <input
                id="newVarKey"
                name="newVarKey"
                type="text"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder="CLAVE (ej. ENLACE_ZOOM)"
                aria-label="Nombre de la nueva variable"
              />
              <input
                id="newVarLabel"
                name="newVarLabel"
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Etiqueta visible"
                aria-label="Etiqueta de la nueva variable"
              />
              <input
                id="newVarValue"
                name="newVarValue"
                type="text"
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                placeholder="Valor por defecto"
                aria-label="Valor de la nueva variable"
              />
              <button type="submit" className="btn-small btn-primary">
                <Plus size={14} aria-hidden="true" />
                <span>Agregar</span>
              </button>
              <button
                type="button"
                className="btn-small btn-quiet"
                onClick={onResetVariables}
                title="Restaurar variables predeterminadas"
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>Restaurar</span>
              </button>
            </form>
          </div>
        )}

        {activeTab === 'signature' && (
          <SignatureEditor
            signature={signature}
            onChange={onUpdateSignature}
            onReset={onResetSignature}
          />
        )}
      </div>
    </section>
  );
};
