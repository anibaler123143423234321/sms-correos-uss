import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  FileText,
  Monitor,
  Paperclip,
  Pencil,
  RotateCcw,
  Send,
  ShieldCheck,
  Smartphone,
  Smile,
  Sparkles,
  CircleStop,
  Pause,
  Play,
  MailCheck,
  Settings2,
  AlertTriangle,
  Timer,
  ListChecks,
  XCircle,
} from 'lucide-react';
import { EMOJI_CATEGORIES, STUDENT_VARIABLE_KEYS } from '../lib/defaults';
import { formatBytes } from '../lib/imageUtils';
import type {
  AssetPlacement,
  BatchSettings,
  EmailAsset,
  ExamVariable,
  MediaPreset,
  RenderedEmail,
  SendChannel,
  SendRunState,
  Student,
} from '../lib/types';
import { MediaManager } from './MediaManager';
import { SendLog, type SendLogEntry } from './SendLog';
import { RichEmailEditor, type RichEmailEditorHandle } from './RichEmailEditor';

export type ScreenComposerView = 'compose' | 'media' | 'preview';

interface EmailComposerProps {
  view: ScreenComposerView;
  subject: string;
  bodyHtml: string;
  customPlainText: string | null;
  examVariables: ExamVariable[];
  assets: EmailAsset[];
  totalEstimatedBytes: number;
  students: Student[];
  currentIndex: number;
  pendingSelectedCount: number;
  sending: boolean;
  progressValue: number;
  progressMax: number;
  progressText: string;
  sendLog: SendLogEntry[];
  previewStudent: Student;
  hasLoadedStudents: boolean;
  senderName: string;
  rendered: RenderedEmail;
  testEmail: string;
  testStatus: string;
  verifyingAssets: boolean;
  assetsVerified: boolean;
  onSelectStudentIndex: (index: number) => void;
  onRequestView: (view: ScreenComposerView) => void;
  onChangeSubject: (value: string) => void;
  onChangeBodyHtml: (value: string) => void;
  onChangeCustomPlainText: (value: string | null) => void;
  onApplyTemplate?: (templateId: 'suficiencia' | 'gex') => void;
  onResetTemplate: () => void;
  onEditAsset: (asset: EmailAsset) => void;
  onUpdateAsset: (id: string, patch: Partial<EmailAsset>) => void;
  onRemoveAsset: (id: string) => void;
  onMoveAsset: (id: string, direction: 'up' | 'down') => void;
  onUploadFiles: (files: FileList | File[], placement: AssetPlacement) => void;
  onReplaceAssetFile: (id: string, file: File) => void;
  onRestoreAssetOriginal: (id: string) => void;
  onAddPreset: (preset: MediaPreset) => void;
  onChangeTestEmail: (value: string) => void;
  onSendTest: () => void;
  onSendSelected: () => void;
  onStopSending: () => void;
  onVerifyAssets: () => void;
  onCopyPlainText: (text: string) => void;
  channel: SendChannel;
  gmailEmail: string | null;
  channelProblem: string | null;
  onOpenChannelConfig: () => void;
  batchSettings: BatchSettings;
  onChangeBatchSettings: (patch: Partial<BatchSettings>) => void;
  runState: SendRunState;
  onPauseSending: () => void;
  onResumeSending: () => void;
  sentToday: number;
  campaign: string;
  onChangeCampaign: (value: string) => void;
  replyStats: { tracked: number; replied: number; withAttachment: number; bounced: number };
  verifyingReplies: boolean;
  onVerifyReplies: () => void;
  checklist: { id: string; state: 'ok' | 'warn' | 'error'; label: string; detail?: string }[];
  /** masivos: el panel de siempre (Apps Script). estudiantes: Gmail con lotes y respuestas. */
  mode: 'masivos' | 'estudiantes';
}

const formatCountdown = (sec: number): string => {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}:${String(s).padStart(2, '0')} min` : `${s} s`;
};

const PHASE_LABEL: Record<SendRunState['phase'], string> = {
  idle: 'En espera',
  sending: 'Enviando…',
  'between-emails': 'Pausa entre correos',
  'between-batches': 'Pausa entre lotes',
  paused: 'En pausa',
};

export const EmailComposer: React.FC<EmailComposerProps> = ({
  view,
  subject,
  bodyHtml,
  customPlainText,
  examVariables,
  assets,
  totalEstimatedBytes,
  students,
  currentIndex,
  pendingSelectedCount,
  sending,
  progressValue,
  progressMax,
  progressText,
  sendLog,
  previewStudent,
  hasLoadedStudents,
  senderName,
  rendered,
  testEmail,
  testStatus,
  verifyingAssets,
  assetsVerified,
  onSelectStudentIndex,
  onRequestView,
  onChangeSubject,
  onChangeBodyHtml,
  onChangeCustomPlainText,
  onApplyTemplate,
  onResetTemplate,
  onEditAsset,
  onUpdateAsset,
  onRemoveAsset,
  onMoveAsset,
  onUploadFiles,
  onReplaceAssetFile,
  onRestoreAssetOriginal,
  onAddPreset,
  onChangeTestEmail,
  onSendTest,
  onSendSelected,
  onStopSending,
  onVerifyAssets,
  onCopyPlainText,
  channel,
  gmailEmail,
  channelProblem,
  onOpenChannelConfig,
  batchSettings,
  onChangeBatchSettings,
  runState,
  onPauseSending,
  onResumeSending,
  sentToday,
  campaign,
  onChangeCampaign,
  replyStats,
  verifyingReplies,
  onVerifyReplies,
  checklist,
  mode,
}) => {
  const pendientes = checklist.filter((c) => c.state !== 'ok').length;
  const [previewMode, setPreviewMode] = useState<'html' | 'plain'>('html');
  const [viewportMode, setViewportMode] = useState<'desktop' | 'mobile'>('desktop');
  const [subjectEmojiOpen, setSubjectEmojiOpen] = useState(false);
  const subjectInputRef = useRef<HTMLInputElement>(null);
  const richEditorRef = useRef<RichEmailEditorHandle>(null);

  const allVariableKeys = useMemo(() => {
    const keys = [...STUDENT_VARIABLE_KEYS, ...examVariables.map((v) => v.key), 'FIRMA'];
    return Array.from(new Set(keys));
  }, [examVariables]);

  const activeInlineAssets = useMemo(
    () => assets.filter((item) => item.placement === 'inline'),
    [assets]
  );

  const handleInsertSubjectEmoji = (emoji: string) => {
    const input = subjectInputRef.current;
    if (!input) {
      onChangeSubject(subject + emoji);
      return;
    }
    const start = input.selectionStart ?? subject.length;
    const end = input.selectionEnd ?? subject.length;
    const next = subject.slice(0, start) + emoji + subject.slice(end);
    onChangeSubject(next);
    window.requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  };

  const handleInsertImageToken = (cid: string) => {
    onRequestView('compose');
    window.setTimeout(() => {
      richEditorRef.current?.insertImageToken(cid);
    }, 40);
  };

  if (view === 'compose') {
    return (
      <section className="panel fill-panel compose-full-panel" aria-label="Editor visual tipo Word">
        <header className="compose-top-bar">
          <div className="compose-subject-field">
            <label htmlFor="emailSubject" className="sr-only">
              Asunto del correo
            </label>
            <span className="subject-tag">Asunto</span>
            <input
              ref={subjectInputRef}
              id="emailSubject"
              name="emailSubject"
              type="text"
              value={subject}
              onChange={(e) => onChangeSubject(e.target.value)}
              placeholder="Examen de suficiencia – {CURSO}"
            />
            <button
              type="button"
              className={`icon-btn ${subjectEmojiOpen ? 'is-active' : ''}`}
              onClick={() => setSubjectEmojiOpen((prev) => !prev)}
              title="Agregar emoji al asunto"
              aria-label="Agregar emoji al asunto"
            >
              <Smile size={15} />
            </button>
          </div>

          <div className="compose-top-actions">
            {onApplyTemplate && (
              <>
                <button
                  type="button"
                  className="btn-small btn-quiet"
                  onClick={() => onApplyTemplate('suficiencia')}
                  title="Cargar plantilla de Examen de Suficiencia ({CURSO} automático)"
                >
                  <span>Plantilla: Suficiencia</span>
                </button>
                <button
                  type="button"
                  className="btn-small btn-quiet"
                  onClick={() => onApplyTemplate('gex')}
                  title="Cargar plantilla de Computación para Gente con Experiencia (GEX)"
                >
                  <span>Plantilla: GEX</span>
                </button>
              </>
            )}
            <button
              type="button"
              className="btn-small btn-secondary"
              onClick={() => onRequestView('preview')}
            >
              <Eye size={14} aria-hidden="true" />
              <span>Ver vista previa</span>
            </button>
            <button type="button" className="btn-small btn-quiet" onClick={onResetTemplate}>
              <RotateCcw size={13} aria-hidden="true" />
              <span>Restaurar</span>
            </button>
          </div>
        </header>

        {subjectEmojiOpen && (
          <div className="subject-emoji-bar">
            {EMOJI_CATEGORIES[0].emojis.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="emoji-btn"
                onClick={() => handleInsertSubjectEmoji(emoji)}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        <div className="compose-editor-fill">
          <RichEmailEditor
            ref={richEditorRef}
            value={bodyHtml}
            onChange={onChangeBodyHtml}
            assets={assets}
            variableKeys={allVariableKeys}
            onEditAsset={onEditAsset}
            onUpdateAsset={onUpdateAsset}
            onPasteImageFiles={(files) => onUploadFiles(files, 'inline')}
          />
        </div>
      </section>
    );
  }

  if (view === 'media') {
    return (
      <section className="panel fill-panel media-full-panel" aria-label="Gestor de imágenes y adjuntos">
        <div className="panel-scroll-body">
          <MediaManager
            assets={assets}
            templateText={bodyHtml}
            totalEstimatedBytes={totalEstimatedBytes}
            onEditAsset={onEditAsset}
            onUpdateAsset={onUpdateAsset}
            onRemoveAsset={onRemoveAsset}
            onMoveAsset={onMoveAsset}
            onUploadFiles={onUploadFiles}
            onReplaceAssetFile={onReplaceAssetFile}
            onRestoreAssetOriginal={onRestoreAssetOriginal}
            onAddPreset={onAddPreset}
            onInsertTokenInTemplate={handleInsertImageToken}
          />
        </div>
      </section>
    );
  }

  // view === 'preview' -> Single-screen split: Preview (HTML / Plain Text) + Verification & Send sidebar
  return (
    <section className="preview-screen-grid" aria-label="Vista previa, verificación y envío">
      <article className="panel fill-panel preview-main-col" aria-label="Previsualización del mensaje">
        <header className="panel-header compact-header">
          <div className="config-tabs" role="tablist" aria-label="Formato de vista previa">
            <button
              id="preview-tab-html"
              type="button"
              role="tab"
              aria-selected={previewMode === 'html'}
              aria-controls="preview-tabpanel"
              className={`seg-btn ${previewMode === 'html' ? 'is-active' : ''}`}
              onClick={() => setPreviewMode('html')}
            >
              <Eye size={14} aria-hidden="true" />
              <span>Vista previa HTML</span>
            </button>
            <button
              id="preview-tab-plain"
              type="button"
              role="tab"
              aria-selected={previewMode === 'plain'}
              aria-controls="preview-tabpanel"
              className={`seg-btn ${previewMode === 'plain' ? 'is-active' : ''}`}
              onClick={() => setPreviewMode('plain')}
            >
              <FileText size={14} aria-hidden="true" />
              <span>Texto plano (text/plain)</span>
            </button>
          </div>

          <div className="panel-actions">
            {previewMode === 'html' ? (
              <div className="viewport-toggle" role="group" aria-label="Tamaño de vista previa">
                <button
                  type="button"
                  aria-pressed={viewportMode === 'desktop'}
                  className={`btn-xs ${viewportMode === 'desktop' ? 'btn-primary' : 'btn-quiet'}`}
                  onClick={() => setViewportMode('desktop')}
                >
                  <Monitor size={13} aria-hidden="true" />
                  <span>Escritorio</span>
                </button>
                <button
                  type="button"
                  aria-pressed={viewportMode === 'mobile'}
                  className={`btn-xs ${viewportMode === 'mobile' ? 'btn-primary' : 'btn-quiet'}`}
                  onClick={() => setViewportMode('mobile')}
                >
                  <Smartphone size={13} aria-hidden="true" />
                  <span>Móvil</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn-small btn-quiet"
                onClick={() => onCopyPlainText(rendered.text)}
              >
                <Copy size={14} aria-hidden="true" />
                <span>Copiar texto plano</span>
              </button>
            )}
          </div>
        </header>

        <div
          id="preview-tabpanel"
          role="tabpanel"
          aria-labelledby={`preview-tab-${previewMode}`}
          className="panel-scroll-body"
        >
          {previewMode === 'html' ? (
            <div className={`preview-envelope ${viewportMode === 'mobile' ? 'is-mobile' : ''}`}>
              <div className="preview-meta">
                <div>
                  <strong>De</strong>
                  <span>{senderName || 'Centro de Informática USS'}</span>
                </div>
                <div>
                  <strong>Para</strong>
                  <span>
                    {previewStudent.NOMBRE} &lt;{previewStudent.CORREO_INSTITUCIONAL || 'sin correo'}&gt;
                  </span>
                </div>
                <div>
                  <strong>Asunto</strong>
                  <span>{rendered.subject}</span>
                </div>
              </div>

              <div
                className="preview-html-body preview-html-body-tall"
                dangerouslySetInnerHTML={{ __html: rendered.html }}
              />

              {rendered.activeInlineAssets.length > 0 && (
                <div className="preview-quick-edit-bar">
                  <Sparkles size={13} aria-hidden="true" />
                  <span>¿Deseas corregir una fecha o resaltar un paso?</span>
                  <div className="preview-edit-links">
                    {rendered.activeInlineAssets.map((img) => (
                      <button
                        key={img.id}
                        type="button"
                        className="btn-xs btn-quiet"
                        onClick={() => onEditAsset(img)}
                      >
                        <Pencil size={11} aria-hidden="true" />
                        <span>Editar {img.cid}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="preview-attachments">
                <div className="attachment-heading">
                  <Paperclip size={13} aria-hidden="true" />
                  <span>
                    Archivos adjuntos · {rendered.activeAttachmentAssets.length} archivo(s)
                  </span>
                </div>

                {rendered.activeAttachmentAssets.length === 0 ? (
                  <p className="attachment-none">Sin archivos adjuntos en este envío.</p>
                ) : (
                  <div className="attachment-grid">
                    {rendered.activeAttachmentAssets.map((att) => (
                      <div className="attachment-card" key={att.id}>
                        <img src={att.editedDataUrl || att.sourceUrl} alt={att.alt || att.title} />
                        <div className="attachment-card-info">
                          <strong>{att.name}</strong>
                          <span>{att.sizeBytes ? formatBytes(att.sizeBytes) : 'Imagen adjunta'}</span>
                        </div>
                        <button
                          type="button"
                          className="btn-xs btn-quiet"
                          onClick={() => onEditAsset(att)}
                        >
                          <Pencil size={12} aria-hidden="true" />
                          <span>Editar</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="plain-pane">
              {activeInlineAssets.length > 0 && (
                <div className="plain-images-editor">
                  <span className="eyebrow">Etiquetas de imágenes dentro del texto plano</span>
                  {activeInlineAssets.map((asset) => (
                    <div className="plain-img-row" key={asset.id}>
                      <button
                        type="button"
                        className="plain-img-mini"
                        onClick={() => onEditAsset(asset)}
                        title="Abrir editor visual para esta imagen"
                      >
                        <img src={asset.editedDataUrl || asset.sourceUrl} alt={asset.title} />
                      </button>
                      <div className="plain-img-fields">
                        <div className="plain-img-meta">
                          <code>[[IMG:{asset.cid}]]</code>
                          <span>{asset.title}</span>
                        </div>
                        <input
                          id={`plain-tab-${asset.id}`}
                          name={`plain-tab-${asset.id}`}
                          type="text"
                          value={asset.plainTextLabel}
                          onChange={(e) =>
                            onUpdateAsset(asset.id, { plainTextLabel: e.target.value })
                          }
                          placeholder="Texto que representará esta imagen en correos sin HTML"
                        />
                      </div>
                      <button
                        type="button"
                        className="btn-xs btn-secondary"
                        onClick={() => onEditAsset(asset)}
                      >
                        <Pencil size={12} aria-hidden="true" />
                        <span>Editar foto</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="plain-mode-row">
                <label className="check-pill">
                  <input
                    id="customPlainToggle"
                    name="customPlainToggle"
                    type="checkbox"
                    checked={customPlainText !== null}
                    onChange={(e) => {
                      if (e.target.checked) {
                        onChangeCustomPlainText(rendered.text);
                      } else {
                        onChangeCustomPlainText(null);
                      }
                    }}
                  />
                  <span>Editar texto plano manualmente (anula sincronización automática)</span>
                </label>
              </div>

              {customPlainText !== null ? (
                <textarea
                  id="manualPlainText"
                  name="manualPlainText"
                  className="plain-textarea"
                  value={customPlainText}
                  onChange={(e) => onChangeCustomPlainText(e.target.value)}
                  aria-label="Editor manual de texto plano"
                />
              ) : (
                <pre className="plain-readonly">{rendered.text}</pre>
              )}
            </div>
          )}
        </div>
      </article>

      <aside className="panel fill-panel preview-side-col" aria-labelledby="preview-side-title">
        <header className="panel-header compact-header">
          <div>
            <span className="eyebrow">Control de salida</span>
            <h2 id="preview-side-title">Verificar y enviar</h2>
          </div>
        </header>

        {mode === 'masivos' ? (
        <div className="panel-scroll-body preview-side-stack">
          <div className="side-box">
            <span className="eyebrow">Estudiante en vista previa</span>
            {hasLoadedStudents ? (
              <div className="student-stepper">
                <button
                  type="button"
                  className="icon-btn"
                  disabled={currentIndex <= 0}
                  onClick={() => onSelectStudentIndex(Math.max(0, currentIndex - 1))}
                  aria-label="Estudiante anterior"
                >
                  <ChevronLeft size={15} />
                </button>
                <div className="student-stepper-info">
                  <strong>{previewStudent.NOMBRE}</strong>
                  <span>
                    {currentIndex + 1} de {students.length} · {previewStudent.ESCUELA || 'Sin escuela'}
                  </span>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={currentIndex >= students.length - 1}
                  onClick={() =>
                    onSelectStudentIndex(Math.min(students.length - 1, currentIndex + 1))
                  }
                  aria-label="Siguiente estudiante"
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            ) : (
              <p className="text-muted" style={{ margin: '4px 0 0' }}>
                Mostrando estudiante de ejemplo ({previewStudent.NOMBRE}).
              </p>
            )}
          </div>

          <div className="side-box">
            <span className="eyebrow">1. Validar imágenes en Apps Script</span>
            <p className="text-muted" style={{ margin: '0 0 8px' }}>
              Confirma {rendered.activeInlineAssets.length} imagen(es) en el cuerpo y{' '}
              {rendered.activeAttachmentAssets.length} adjunto(s) ({formatBytes(totalEstimatedBytes)}).
            </p>
            <button
              type="button"
              className={`btn-small ${assetsVerified ? 'btn-verified' : 'btn-secondary'}`}
              style={{ width: '100%' }}
              onClick={onVerifyAssets}
              disabled={verifyingAssets}
            >
              {assetsVerified ? (
                <CheckCircle2 size={14} aria-hidden="true" />
              ) : (
                <ShieldCheck size={14} aria-hidden="true" />
              )}
              <span>
                {verifyingAssets
                  ? 'Comprobando…'
                  : assetsVerified
                    ? 'Imágenes verificadas'
                    : 'Verificar imágenes sin enviar'}
              </span>
            </button>
          </div>

          <div className="side-box">
            <label htmlFor="testEmailInput">2. Enviar correo de prueba</label>
            <div className="side-test-stack">
              <input
                id="testEmailInput"
                name="testEmail"
                type="email"
                value={testEmail}
                onChange={(e) => onChangeTestEmail(e.target.value)}
                placeholder="tucorreo@uss.edu.pe"
              />
              <button
                type="button"
                className="btn-small btn-accent"
                style={{ width: '100%' }}
                onClick={onSendTest}
              >
                <Send size={13} aria-hidden="true" />
                <span>Enviar prueba</span>
              </button>
            </div>
            {testStatus && (
              <div className="test-status-line" style={{ marginTop: 8 }} aria-live="polite">
                {testStatus}
              </div>
            )}
          </div>

          <div className="side-box">
            <span className="eyebrow">3. Envío masivo a seleccionados</span>
            <p className="text-muted" style={{ margin: '0 0 8px' }}>
              Destinatarios pendientes seleccionados: <strong>{pendingSelectedCount}</strong>
            </p>
            <div className="side-batch-actions">
              <button
                type="button"
                className="btn-primary"
                style={{ width: '100%' }}
                onClick={onSendSelected}
                disabled={sending || pendingSelectedCount === 0}
              >
                <Send size={14} aria-hidden="true" />
                <span>Enviar seleccionados ({pendingSelectedCount})</span>
              </button>
              {sending && (
                <button
                  type="button"
                  className="btn-danger"
                  style={{ width: '100%' }}
                  onClick={onStopSending}
                >
                  <CircleStop size={14} aria-hidden="true" />
                  <span>Detener envío</span>
                </button>
              )}
            </div>
            <div className="progress-row" style={{ padding: '10px 0 0' }}>
              <progress value={progressValue} max={Math.max(1, progressMax)} />
              <span className="progress-label">{progressText}</span>
            </div>
            <SendLog entries={sendLog} done={progressValue} sending={sending} />
          </div>

          <div className="side-box">
            <span className="eyebrow">4. Respuestas y enviados</span>
            <p className="text-muted" style={{ margin: '0 0 8px' }}>
              Busca en "Enviados" del correo del Apps Script los correos con este asunto: marca como Enviado a quien ya
              lo recibió · <strong>{replyStats.replied}</strong> respondieron · <strong>{replyStats.withAttachment}</strong>{' '}
              con adjunto · <strong>{replyStats.bounced}</strong> no entregados.
            </p>
            <button
              type="button"
              className="btn-small btn-secondary"
              style={{ width: '100%' }}
              onClick={onVerifyReplies}
              disabled={sending || verifyingReplies || !subject.trim()}
            >
              <MailCheck size={14} aria-hidden="true" />
              <span>{verifyingReplies ? 'Revisando Enviados…' : 'Verificar respuestas'}</span>
            </button>
          </div>
        </div>
        ) : (
        <div className="panel-scroll-body preview-side-stack">
          <div
            className={`side-box verify-checklist ${pendientes === 0 ? 'is-ready' : checklist.some((c) => c.state === 'error') ? 'is-blocked' : 'is-pending'}`}
            role="status"
            aria-live="polite"
          >
            <div className="verify-checklist-head">
              <ListChecks size={15} aria-hidden="true" />
              <strong>Antes de enviar, verifica</strong>
              <span className="verify-checklist-count">
                {pendientes === 0 ? 'Todo listo' : `${pendientes} pendiente(s)`}
              </span>
            </div>
            <ul>
              {checklist.map((item) => (
                <li key={item.id} className={`verify-item verify-${item.state}`}>
                  {item.state === 'ok' ? (
                    <CheckCircle2 size={14} aria-hidden="true" />
                  ) : item.state === 'warn' ? (
                    <AlertTriangle size={14} aria-hidden="true" />
                  ) : (
                    <XCircle size={14} aria-hidden="true" />
                  )}
                  <span>
                    <span className="verify-item-label">{item.label}</span>
                    {item.detail && <span className="verify-item-detail">{item.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="side-box">
            <span className="eyebrow">Estudiante en vista previa</span>
            {hasLoadedStudents ? (
              <div className="student-stepper">
                <button
                  type="button"
                  className="icon-btn"
                  disabled={currentIndex <= 0}
                  onClick={() => onSelectStudentIndex(Math.max(0, currentIndex - 1))}
                  aria-label="Estudiante anterior"
                >
                  <ChevronLeft size={15} />
                </button>
                <div className="student-stepper-info">
                  <strong>{previewStudent.NOMBRE}</strong>
                  <span>
                    {currentIndex + 1} de {students.length} · {previewStudent.ESCUELA || 'Sin escuela'}
                  </span>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={currentIndex >= students.length - 1}
                  onClick={() =>
                    onSelectStudentIndex(Math.min(students.length - 1, currentIndex + 1))
                  }
                  aria-label="Siguiente estudiante"
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            ) : (
              <p className="text-muted" style={{ margin: '4px 0 0' }}>
                Mostrando estudiante de ejemplo ({previewStudent.NOMBRE}).
              </p>
            )}
          </div>

          <div className={`side-box channel-box ${channelProblem ? 'is-warning' : ''}`}>
            <div className="channel-box-head">
              <span className="eyebrow">Canal de envío</span>
              <button type="button" className="btn-xs btn-quiet" onClick={onOpenChannelConfig}>
                <Settings2 size={12} aria-hidden="true" />
                <span>Cambiar</span>
              </button>
            </div>
            <strong className="channel-box-name">
              {channel === 'gmail_api' ? 'Gmail institucional (OAuth 2.0)' : 'Google Apps Script'}
            </strong>
            <span className="text-muted channel-box-sub">
              {channel === 'gmail_api' ? gmailEmail || 'Cuenta sin conectar' : 'Cuenta dueña del script publicado'}
            </span>
            {channelProblem && (
              <p className="channel-box-alert" role="alert">
                <AlertTriangle size={13} aria-hidden="true" />
                <span>{channelProblem}</span>
              </p>
            )}
          </div>

          <div className="side-box">
            <span className="eyebrow">
              1. {channel === 'gmail_api' ? 'Validar imágenes (MIME local)' : 'Validar imágenes en Apps Script'}
            </span>
            <p className="text-muted" style={{ margin: '0 0 8px' }}>
              Confirma {rendered.activeInlineAssets.length} imagen(es) en el cuerpo y{' '}
              {rendered.activeAttachmentAssets.length} adjunto(s) ({formatBytes(totalEstimatedBytes)}).
            </p>
            <button
              type="button"
              className={`btn-small ${assetsVerified ? 'btn-verified' : 'btn-secondary'}`}
              style={{ width: '100%' }}
              onClick={onVerifyAssets}
              disabled={verifyingAssets}
            >
              {assetsVerified ? (
                <CheckCircle2 size={14} aria-hidden="true" />
              ) : (
                <ShieldCheck size={14} aria-hidden="true" />
              )}
              <span>
                {verifyingAssets
                  ? 'Comprobando…'
                  : assetsVerified
                    ? 'Imágenes verificadas'
                    : 'Verificar imágenes sin enviar'}
              </span>
            </button>
          </div>

          <div className="side-box">
            <label htmlFor="testEmailInput">2. Enviar correo de prueba</label>
            <div className="side-test-stack">
              <input
                id="testEmailInput"
                name="testEmail"
                type="email"
                value={testEmail}
                onChange={(e) => onChangeTestEmail(e.target.value)}
                placeholder="tucorreo@uss.edu.pe"
              />
              <button
                type="button"
                className="btn-small btn-accent"
                style={{ width: '100%' }}
                onClick={onSendTest}
                disabled={sending || Boolean(channelProblem)}
              >
                <Send size={13} aria-hidden="true" />
                <span>Enviar prueba</span>
              </button>
            </div>
            {testStatus && (
              <div className="test-status-line" style={{ marginTop: 8 }} aria-live="polite">
                {testStatus}
              </div>
            )}
          </div>

          <div className="side-box">
            <span className="eyebrow">3. Envío masivo seguro (por lotes)</span>
            <div className="field batch-field-wide">
              <label htmlFor="campaignName">Campaña</label>
              <input
                id="campaignName"
                type="text"
                value={campaign}
                onChange={(e) => onChangeCampaign(e.target.value)}
                placeholder="Ej. Suficiencia Computación III · dic-2026"
                disabled={sending}
              />
            </div>
            <div className="batch-grid">
              <div className="field">
                <label htmlFor="batchSize">Correos por lote</label>
                <input
                  id="batchSize"
                  type="number"
                  min={1}
                  max={500}
                  value={batchSettings.batchSize}
                  disabled={sending}
                  onChange={(e) => onChangeBatchSettings({ batchSize: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="batchPause">Pausa entre lotes (min)</label>
                <input
                  id="batchPause"
                  type="number"
                  min={0}
                  max={120}
                  value={batchSettings.batchPauseMin}
                  disabled={sending}
                  onChange={(e) => onChangeBatchSettings({ batchPauseMin: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="delayMin">Entre correos, mín. (s)</label>
                <input
                  id="delayMin"
                  type="number"
                  min={0}
                  max={120}
                  value={batchSettings.delayMinSec}
                  disabled={sending}
                  onChange={(e) => onChangeBatchSettings({ delayMinSec: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="delayMax">Entre correos, máx. (s)</label>
                <input
                  id="delayMax"
                  type="number"
                  min={0}
                  max={300}
                  value={batchSettings.delayMaxSec}
                  disabled={sending}
                  onChange={(e) => onChangeBatchSettings({ delayMaxSec: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="dailyLimit">Tope diario propio</label>
                <input
                  id="dailyLimit"
                  type="number"
                  min={1}
                  max={2000}
                  value={batchSettings.dailyLimit}
                  disabled={sending}
                  onChange={(e) => onChangeBatchSettings({ dailyLimit: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="recentHours">Anti-cruce (horas)</label>
                <input
                  id="recentHours"
                  type="number"
                  min={0}
                  max={720}
                  value={batchSettings.checkRecentHours}
                  disabled={sending}
                  onChange={(e) => onChangeBatchSettings({ checkRecentHours: Number(e.target.value) })}
                />
              </div>
            </div>

            <div className="daily-meter" aria-label="Correos enviados hoy">
              <div className="daily-meter-row">
                <span>Enviados hoy por {gmailEmail || 'tu cuenta'}</span>
                <strong>
                  {sentToday} / {batchSettings.dailyLimit}
                </strong>
              </div>
              <progress value={Math.min(sentToday, batchSettings.dailyLimit)} max={Math.max(1, batchSettings.dailyLimit)} />
            </div>

            <p className="text-muted" style={{ margin: '10px 0 8px' }}>
              Destinatarios pendientes seleccionados: <strong>{pendingSelectedCount}</strong>
              {pendingSelectedCount > 0 && batchSettings.batchSize > 0 && (
                <> · {Math.ceil(pendingSelectedCount / batchSettings.batchSize)} lote(s)</>
              )}
            </p>
            <div className="side-batch-actions">
              {!sending ? (
                <button
                  type="button"
                  className="btn-primary"
                  style={{ width: '100%' }}
                  onClick={onSendSelected}
                  disabled={pendingSelectedCount === 0 || Boolean(channelProblem)}
                >
                  <Send size={14} aria-hidden="true" />
                  <span>Enviar seleccionados ({pendingSelectedCount})</span>
                </button>
              ) : (
                <div className="run-controls">
                  {runState.phase === 'paused' ? (
                    <button type="button" className="btn-small btn-primary" onClick={onResumeSending}>
                      <Play size={14} aria-hidden="true" />
                      <span>Reanudar</span>
                    </button>
                  ) : (
                    <button type="button" className="btn-small btn-secondary" onClick={onPauseSending}>
                      <Pause size={14} aria-hidden="true" />
                      <span>Pausar</span>
                    </button>
                  )}
                  <button type="button" className="btn-small btn-danger" onClick={onStopSending}>
                    <CircleStop size={14} aria-hidden="true" />
                    <span>Detener</span>
                  </button>
                </div>
              )}
            </div>

            {sending && (
              <div className={`run-status run-${runState.phase}`} aria-live="polite">
                <Timer size={14} aria-hidden="true" />
                <span>
                  Lote {runState.batchIndex} de {runState.batchCount} · {PHASE_LABEL[runState.phase]}
                  {runState.countdownSec > 0 && runState.phase !== 'sending' && (
                    <> · reanuda en <strong>{formatCountdown(runState.countdownSec)}</strong></>
                  )}
                </span>
              </div>
            )}
            <div className="progress-row" style={{ padding: '10px 0 0' }}>
              <progress value={progressValue} max={Math.max(1, progressMax)} />
              <span className="progress-label">{progressText}</span>
            </div>
            <SendLog entries={sendLog} done={progressValue} sending={sending} />
          </div>

          <div className="side-box">
            <span className="eyebrow">4. Respuestas de estudiantes</span>
            {channel === 'gmail_api' ? (
              <>
                <p className="text-muted" style={{ margin: '0 0 8px' }}>
                  {replyStats.tracked} hilo(s) enviados por Gmail en esta sesión · <strong>{replyStats.replied}</strong>{' '}
                  respondieron · <strong>{replyStats.withAttachment}</strong> con adjunto.
                </p>
                <button
                  type="button"
                  className="btn-small btn-secondary"
                  style={{ width: '100%' }}
                  onClick={onVerifyReplies}
                  disabled={verifyingReplies || replyStats.tracked === 0 || !gmailEmail}
                >
                  <MailCheck size={14} aria-hidden="true" />
                  <span>{verifyingReplies ? 'Revisando hilos…' : 'Verificar respuestas'}</span>
                </button>
              </>
            ) : (
              <>
                <p className="text-muted" style={{ margin: '0 0 8px' }}>
                  Busca en "Enviados" del correo del Apps Script las conversaciones con este asunto ·{' '}
                  <strong>{replyStats.replied}</strong> respondieron · <strong>{replyStats.withAttachment}</strong> con
                  adjunto · <strong>{replyStats.bounced}</strong> no entregados.
                </p>
                <button
                  type="button"
                  className="btn-small btn-secondary"
                  style={{ width: '100%' }}
                  onClick={onVerifyReplies}
                  disabled={verifyingReplies || !subject.trim()}
                >
                  <MailCheck size={14} aria-hidden="true" />
                  <span>{verifyingReplies ? 'Revisando Enviados…' : 'Verificar respuestas'}</span>
                </button>
              </>
            )}
          </div>
        </div>
        )}
      </aside>
    </section>
  );
};
