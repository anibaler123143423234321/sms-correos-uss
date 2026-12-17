import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  LogOut,
  MessageCircle,
  Pause,
  Play,
  QrCode,
  RefreshCw,
  Send,
  Square,
  Upload,
  Users,
} from 'lucide-react';
import { StudioShell } from '../studio/StudioShell';
import { useStudioWorkspace } from '../studio/useStudioWorkspace';
import { parseStudentsFile } from '../../lib/excelParser';
import { detectarCursoSuficiencia } from '../../lib/emailEngine';
import type { Student } from '../../lib/types';

const DEFAULT_WSP_SERVER_URL = String(
  import.meta.env.PUBLIC_WSP_SERVER_URL || 'http://127.0.0.1:4322',
).replace(/\/+$/, '');
const WSP_SERVER_URL_KEY = 'uss_wsp_server_url_v1';
const WSP_SENT_STORAGE_KEY = 'uss_wsp_sent_phones_v1';

// Teléfonos exactos de los 16 estudiantes confirmados en las capturas de WhatsApp
const INITIAL_SENT_PHONES = [
  '51920545850', '51957487038', // #1 ALTAMIRANO CHANAME (@saida.chaname)
  '51983089637',                // #2 AREVALO HERNANDEZ
  '51916012774',                // #4 BACA CABREJOS
  '51943799524',                // #5 BARCO DE LA PIEDRA (@andresbp30)
  '51939808816', '51988132306', // #6 BARSALLO LLONTOP
  '51916446911',                // #8 CALDERON TORRES (@abnerc11)
  '51937639834',                // #9 CARRANZA GALAN
  '51958905566',                // #11 ESTRADA CRUZ
  '51925167137',                // #13 HUAMANTA BARBOZA
  '51948036707',                // #15 MENDOZA CRUZADO
  '51968779604',                // #18 PEREZ BALAREZO (@Alex_Perez1709)
  '51963529998',                // #19 RAMIREZ VILLANUEVA
  '51947988251',                // #20 RIVERA RUIZ
  '51915184486',                // #21 SARANGO LLAGUENTA (@NicolthSarango)
  '51950007292',                // #22 TACZA CRUZADO
  '51946453955',                // #23 TERAN ZULEN
];

function loadSentPhones(): Set<string> {
  const base = new Set<string>(INITIAL_SENT_PHONES);
  try {
    const raw = window.localStorage.getItem(WSP_SENT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const p of parsed) if (typeof p === 'string') base.add(p);
      }
    }
  } catch {
    // ignore
  }
  return base;
}

function saveSentPhone(phone: string): void {
  if (!phone) return;
  try {
    const set = loadSentPhones();
    set.add(phone);
    window.localStorage.setItem(WSP_SENT_STORAGE_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
}

type WspConnectionStatus = 'offline' | 'disconnected' | 'connecting' | 'qr' | 'connected';

interface WspServerState {
  status: WspConnectionStatus;
  qrDataUrl: string | null;
  phone: string | null;
  name: string | null;
  error?: string | null;
}

interface WspSendStatus {
  state: 'pending' | 'sending' | 'sent' | 'error' | 'skipped';
  message?: string;
}

const DEFAULT_WSP_SUFICIENCIA = `Hola {NOMBRE}, te saludamos del Centro de Informática de la USS.

Te recordamos que los cursos regulares de *{CURSO}* ya no volverán a abrirse, por lo que esta es tu oportunidad para completar tu acreditación rindiendo el *Examen de Suficiencia de {CURSO}* (S/ 120.00) sin llevar el curso completo.

¿Deseas que te ayudemos con los pasos para programarlo en Campus USS?`;

const DEFAULT_WSP_GEX = `Hola {NOMBRE}, te saludamos del Centro de Informática de la USS.

Te escribimos respecto a tu trámite o modalidad de *Computación para Gente con Experiencia (GEX)* de la escuela de {ESCUELA}. Quedamos atentos a cualquier consulta.`;

const PHONE_COLUMN_CANDIDATES = ['Tlf_1_Num', 'Tlf_2_Num', 'Celular', 'Telefono', 'Tlf1', 'Phone'];

function normalizePhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('51') && digits.length >= 11) return digits;
  if (digits.length >= 9) return `51${digits}`;
  return '';
}

function getStudentPhone(student: Student, column: string): string {
  if (column && student.EXTRA?.[column]) {
    const p = normalizePhone(student.EXTRA[column]);
    if (p) return p;
  }
  for (const cand of PHONE_COLUMN_CANDIDATES) {
    const val = student.EXTRA?.[cand];
    if (val) {
      const p = normalizePhone(val);
      if (p) return p;
    }
  }
  return '';
}

function renderWspMessage(template: string, student: Student): string {
  const curso = detectarCursoSuficiencia(student);
  const vars: Record<string, string> = {
    NOMBRE: student.NOMBRE || '',
    CODIGO: student.CODIGO || '',
    ESCUELA: student.ESCUELA || '',
    CORREO_INSTITUCIONAL: student.CORREO_INSTITUCIONAL || '',
    CURSO: curso,
    ...(student.EXTRA || {}),
  };
  return template.replace(/\{\s*([A-Za-z0-9_]+)\s*\}/g, (match, key) => {
    const found = Object.entries(vars).find(([k]) => k.toUpperCase() === String(key).toUpperCase());
    return found ? String(found[1] ?? '') : match;
  });
}

function formatWhatsappPreviewHtml(text: string): string {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped
    .replace(/\*([^*\n]+)\*/g, '<strong>$1</strong>')
    .replace(/_([^_\n]+)_/g, '<em>$1</em>')
    .replace(/~([^~\n]+)~/g, '<s>$1</s>')
    .replace(/\n/g, '<br />');
}

export const WhatsappPage: React.FC = () => {
  const state = useStudioWorkspace({ workspace: 'masivos', autoConnectSheet: false });

  const [wspServerUrl, setWspServerUrl] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem(WSP_SERVER_URL_KEY);
      if (saved && /^https?:\/\//i.test(saved.trim())) {
        return saved.trim().replace(/\/+$/, '');
      }
    } catch {
      // ignore
    }
    return DEFAULT_WSP_SERVER_URL;
  });
  const [serverUrlDraft, setServerUrlDraft] = useState(wspServerUrl);

  const [serverState, setServerState] = useState<WspServerState>({
    status: 'offline',
    qrDataUrl: null,
    phone: null,
    name: null,
  });

  const [students, setStudents] = useState<Student[]>([]);
  const [sourceLabel, setSourceLabel] = useState('');
  const [phoneCol, setPhoneCol] = useState('Tlf_1_Num');
  const [cursoFilter, setCursoFilter] = useState<'all' | 'Computación III' | 'Computación II'>('all');
  const [search, setSearch] = useState('');
  const [messageTemplate, setMessageTemplate] = useState(DEFAULT_WSP_SUFICIENCIA);
  const [attachAfiche, setAttachAfiche] = useState(true);
  const [attachGuia, setAttachGuia] = useState(true);
  const [customImages, setCustomImages] = useState<Array<{ name: string; dataUrl: string }>>([]);
  const imgFileRef = useRef<HTMLInputElement>(null);

  // Configuración anti-bloqueo
  const [delayMin, setDelayMin] = useState(8);
  const [delayMax, setDelayMax] = useState(15);
  const [batchEvery, setBatchEvery] = useState(20);
  const [batchPauseSec, setBatchPauseSec] = useState(30);

  const [statuses, setStatuses] = useState<Record<number, WspSendStatus>>({});
  const [isSending, setIsSending] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const stopRef = useRef(false);
  const pauseRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const fetchServerStatus = useCallback(async () => {
    try {
      const res = await fetch(`${wspServerUrl}/status`);
      if (!res.ok) throw new Error('offline');
      const data = await res.json();
      setServerState({
        status: data.status || 'disconnected',
        qrDataUrl: data.qrDataUrl || null,
        phone: data.phone || null,
        name: data.name || null,
        error: data.error || null,
      });
    } catch {
      setServerState({ status: 'offline', qrDataUrl: null, phone: null, name: null });
    }
  }, [wspServerUrl]);

  useEffect(() => {
    fetchServerStatus();
    const id = window.setInterval(fetchServerStatus, 3000);
    return () => window.clearInterval(id);
  }, [fetchServerStatus]);

  const availablePhoneColumns = useMemo(() => {
    const keys = new Set<string>();
    for (const s of students.slice(0, 20)) {
      for (const k of Object.keys(s.EXTRA || {})) keys.add(k);
    }
    return Array.from(keys);
  }, [students]);

  const filteredIndexes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const out: number[] = [];
    students.forEach((s, idx) => {
      const curso = detectarCursoSuficiencia(s);
      if (cursoFilter !== 'all' && curso !== cursoFilter) return;
      if (q) {
        const phone = getStudentPhone(s, phoneCol);
        const match =
          s.NOMBRE.toLowerCase().includes(q) ||
          s.CODIGO.toLowerCase().includes(q) ||
          s.ESCUELA.toLowerCase().includes(q) ||
          phone.includes(q);
        if (!match) return;
      }
      out.push(idx);
    });
    return out;
  }, [students, cursoFilter, search, phoneCol]);

  const previewStudent = useMemo(() => {
    if (filteredIndexes.length > 0) return students[filteredIndexes[0]];
    return {
      SOURCE_ROW: 2,
      SHEET_ROW: null,
      NOMBRE: 'OYOLA LAYNES LIANA IVONNE',
      CODIGO: '2201801234',
      ESCUELA: 'Ing. Civil',
      CORREO_INSTITUCIONAL: 'olaynesliana@uss.edu.pe',
      EXTRA: { TRADICIONAL: '2', COMPUTACION_III: '0', Tlf_1_Num: '999888777' },
    } as Student;
  }, [filteredIndexes, students]);

  const handleUploadExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await parseStudentsFile(file);
      const firstExtra = parsed.students[0]?.EXTRA || {};
      const detected = PHONE_COLUMN_CANDIDATES.find((c) => c in firstExtra) || phoneCol;
      if (detected) setPhoneCol(detected);

      const alreadySent = loadSentPhones();
      const initialStatuses: Record<number, WspSendStatus> = {};
      let skippedCount = 0;
      parsed.students.forEach((s, idx) => {
        const p = getStudentPhone(s, detected);
        if (p && alreadySent.has(p)) {
          initialStatuses[idx] = { state: 'sent', message: 'Ya enviado previamente' };
          skippedCount++;
        }
      });

      setStudents(parsed.students);
      setSourceLabel(parsed.sourceLabel);
      setStatuses(initialStatuses);
      state.addToast(
        skippedCount > 0
          ? `${parsed.students.length} registros cargados (${skippedCount} ya enviados se omiten automáticamente).`
          : `${parsed.students.length} registros cargados para WhatsApp.`,
        'success',
      );
    } catch (err) {
      state.addToast(err instanceof Error ? err.message : 'Error leyendo el Excel.', 'error');
    }
  };

  const handleSaveServerUrl = () => {
    const clean = serverUrlDraft.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(clean)) {
      state.addToast('Ingresa una URL válida que empiece por http:// o https://', 'error');
      return;
    }
    setWspServerUrl(clean);
    setServerUrlDraft(clean);
    try {
      window.localStorage.setItem(WSP_SERVER_URL_KEY, clean);
    } catch {
      // ignore
    }
    state.addToast('URL del servidor WhatsApp actualizada.', 'success');
  };

  const handleLogoutWsp = async () => {
    try {
      await fetch(`${wspServerUrl}/logout`, { method: 'POST' });
      await fetchServerStatus();
      state.addToast('Sesión de WhatsApp cerrada. Escanea un nuevo QR cuando gustes.', 'info');
    } catch {
      state.addToast('No se pudo comunicar con el servidor WhatsApp.', 'error');
    }
  };

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const handleStartAutoSend = async () => {
    if (serverState.status !== 'connected') {
      state.addToast('Primero inicia `npm run wsp` y escanea el QR de WhatsApp.', 'error');
      return;
    }

    const queue = filteredIndexes.filter((idx) => {
      const st = statuses[idx]?.state;
      return st !== 'sent' && Boolean(getStudentPhone(students[idx], phoneCol));
    });

    if (queue.length === 0) {
      state.addToast('No hay destinatarios pendientes con celular válido.', 'info');
      return;
    }

    stopRef.current = false;
    pauseRef.current = false;
    setIsSending(true);
    setIsPaused(false);

    let sentCount = 0;

    for (let i = 0; i < queue.length; i++) {
      if (stopRef.current) break;
      while (pauseRef.current && !stopRef.current) {
        await sleep(500);
      }
      if (stopRef.current) break;

      const idx = queue[i];
      const student = students[idx];
      const phone = getStudentPhone(student, phoneCol);
      const message = renderWspMessage(messageTemplate, student);

      setStatuses((prev) => ({ ...prev, [idx]: { state: 'sending' } }));

      const imagesPayload = [
        ...(attachAfiche ? [{ publicPath: 'media/afiche-examen-suficiencia.png', name: 'afiche-examen-suficiencia.png' }] : []),
        ...(attachGuia ? [{ publicPath: 'media/guia-programacion-pago.png', name: 'guia-programacion-pago.png' }] : []),
        ...customImages.map((img) => ({ dataUrl: img.dataUrl, name: img.name })),
      ];

      try {
        const res = await fetch(`${wspServerUrl}/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone,
            message,
            images: imagesPayload,
            studentMeta: {
              name: student.NOMBRE,
              curso: detectarCursoSuficiencia(student),
              escuela: student.ESCUELA,
              codigo: student.CODIGO,
            },
          }),
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          sentCount++;
          saveSentPhone(phone);
          setStatuses((prev) => ({ ...prev, [idx]: { state: 'sent', message: 'Enviado' } }));
        } else {
          setStatuses((prev) => ({
            ...prev,
            [idx]: { state: 'error', message: data.error || 'Error al enviar' },
          }));
        }
      } catch {
        setStatuses((prev) => ({
          ...prev,
          [idx]: { state: 'error', message: 'Sin conexión al servidor WhatsApp' },
        }));
      }

      if (i < queue.length - 1 && !stopRef.current) {
        const minMs = Math.max(2, delayMin) * 1000;
        const maxMs = Math.max(minMs, delayMax * 1000);
        const waitMs = Math.floor(minMs + Math.random() * (maxMs - minMs));
        await sleep(waitMs);

        if (batchEvery > 0 && (i + 1) % batchEvery === 0 && !stopRef.current) {
          await sleep(Math.max(5, batchPauseSec) * 1000);
        }
      }
    }

    setIsSending(false);
    setIsPaused(false);
    state.addToast(
      stopRef.current
        ? `Envío detenido (${sentCount} enviados).`
        : `Envío completado: ${sentCount} mensaje(s) de WhatsApp enviados.`,
      'success',
    );
  };

  const handleExportCsv = () => {
    if (students.length === 0) return;
    const rows = [
      ['N°', 'Código', 'Nombre', 'Escuela', 'Curso', 'Celular', 'Estado', 'Detalle'],
      ...filteredIndexes.map((idx, i) => {
        const s = students[idx];
        const st = statuses[idx];
        return [
          i + 1,
          s.CODIGO,
          s.NOMBRE,
          s.ESCUELA,
          detectarCursoSuficiencia(s),
          getStudentPhone(s, phoneCol),
          st?.state || 'pending',
          st?.message || '',
        ];
      }),
    ];
    const csv =
      '\ufeff' +
      rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reporte-whatsapp-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const sentTotal = filteredIndexes.filter((idx) => statuses[idx]?.state === 'sent').length;
  const errorTotal = filteredIndexes.filter((idx) => statuses[idx]?.state === 'error').length;
  const validPhones = filteredIndexes.filter((idx) => Boolean(getStudentPhone(students[idx], phoneCol))).length;

  return (
    <StudioShell activeModule="whatsapp" activeSubmodule="whatsapp-envio" state={state}>
      <div className="tab-stage" style={{ display: 'grid', gap: '16px' }}>
        {/* Conexión QR + Configuración anti-bloqueo */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
            gap: '16px',
          }}
        >
          <section className="panel" style={{ padding: '18px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h2 style={{ margin: 0, fontSize: '15px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <QrCode size={17} />
                <span>Conexión WhatsApp (QR automático)</span>
              </h2>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" className="btn-small btn-secondary" onClick={fetchServerStatus}>
                  <RefreshCw size={13} />
                  <span>Actualizar</span>
                </button>
                {serverState.status === 'connected' && (
                  <button type="button" className="btn-small btn-quiet" onClick={handleLogoutWsp}>
                    <LogOut size={13} />
                    <span>Desvincular</span>
                  </button>
                )}
              </div>
            </div>

            {serverState.status === 'offline' && (
              <div style={{ fontSize: '13px', color: '#4b5b53', lineHeight: 1.5 }}>
                <p style={{ margin: '0 0 8px' }}>
                  El servidor local de WhatsApp está apagado. Para enviar automáticamente, abre otra terminal en{' '}
                  <code>enviar-sms-correos</code> y ejecuta:
                </p>
                <pre
                  style={{
                    margin: 0,
                    padding: '10px 12px',
                    borderRadius: '8px',
                    background: '#f3f6f4',
                    fontSize: '12.5px',
                    overflowX: 'auto',
                  }}
                >
                  npm run wsp
                </pre>
                <p style={{ margin: '8px 0 0', fontSize: '12px', color: '#6b7a72' }}>
                  También puedes usar los botones individuales de <strong>wa.me</strong> en la tabla sin encender el servidor.
                </p>
                <div style={{ display: 'flex', gap: '6px', marginTop: '10px', alignItems: 'center' }}>
                  <input
                    type="url"
                    value={serverUrlDraft}
                    onChange={(e) => setServerUrlDraft(e.target.value)}
                    placeholder="https://tu-wsp-server.onrender.com"
                    aria-label="URL del servidor WhatsApp"
                    style={{
                      flex: 1,
                      padding: '6px 10px',
                      fontSize: '12.5px',
                      borderRadius: '8px',
                      border: '1px solid #cfd9d2',
                    }}
                  />
                  <button type="button" className="btn-small" onClick={handleSaveServerUrl}>
                    Guardar URL
                  </button>
                </div>
              </div>
            )}

            {serverState.status === 'connecting' && (
              <p style={{ fontSize: '13px', color: '#4b5b53' }}>Iniciando sesión de WhatsApp y generando QR…</p>
            )}

            {serverState.status === 'qr' && serverState.qrDataUrl && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
                <img
                  src={serverState.qrDataUrl}
                  alt="Código QR para vincular WhatsApp"
                  style={{ width: '160px', height: '160px', borderRadius: '10px', border: '1px solid #d5ded7' }}
                />
                <div style={{ fontSize: '13px', color: '#33423b', maxWidth: '260px', lineHeight: 1.45 }}>
                  <strong>Escanea con tu WhatsApp:</strong>
                  <ol style={{ paddingLeft: '18px', margin: '6px 0 0' }}>
                    <li>Abre WhatsApp en el celular del área.</li>
                    <li>Ve a <em>Dispositivos vinculados → Vincular dispositivo</em>.</li>
                    <li>Apunta al código QR.</li>
                  </ol>
                </div>
              </div>
            )}

            {serverState.status === 'connected' && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '12px',
                  borderRadius: '10px',
                  background: '#edf7f1',
                  border: '1px solid #bfe3cc',
                  color: '#175436',
                  fontSize: '13.5px',
                }}
              >
                <CheckCircle2 size={18} />
                <div>
                  <strong>Conectado y listo para enviar</strong>
                  <div style={{ fontSize: '12px' }}>
                    {serverState.name ? `${serverState.name} · ` : ''}+{serverState.phone}
                  </div>
                </div>
              </div>
            )}
          </section>

          <section className="panel" style={{ padding: '18px' }}>
            <h2 style={{ margin: '0 0 12px', fontSize: '15px' }}>Ritmo anti-bloqueo</h2>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '13px' }}>
              <label style={{ display: 'grid', gap: '4px' }}>
                <span>Pausa mínima (seg)</span>
                <input
                  type="number"
                  min={2}
                  max={60}
                  value={delayMin}
                  onChange={(e) => setDelayMin(Number(e.target.value))}
                />
              </label>
              <label style={{ display: 'grid', gap: '4px' }}>
                <span>Pausa máxima (seg)</span>
                <input
                  type="number"
                  min={3}
                  max={120}
                  value={delayMax}
                  onChange={(e) => setDelayMax(Number(e.target.value))}
                />
              </label>
              <label style={{ display: 'grid', gap: '4px' }}>
                <span>Descanso cada N mensajes</span>
                <input
                  type="number"
                  min={5}
                  max={100}
                  value={batchEvery}
                  onChange={(e) => setBatchEvery(Number(e.target.value))}
                />
              </label>
              <label style={{ display: 'grid', gap: '4px' }}>
                <span>Duración descanso (seg)</span>
                <input
                  type="number"
                  min={5}
                  max={300}
                  value={batchPauseSec}
                  onChange={(e) => setBatchPauseSec(Number(e.target.value))}
                />
              </label>
            </div>
          </section>
        </div>

        {/* Carga de Excel + Redacción y vista previa */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
            gap: '16px',
          }}
        >
          <section className="panel" style={{ padding: '18px', display: 'grid', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <h2 style={{ margin: 0, fontSize: '15px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <MessageCircle size={17} />
                <span>Mensaje de WhatsApp</span>
              </h2>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  className="btn-small btn-quiet"
                  onClick={() => {
                    setMessageTemplate(DEFAULT_WSP_SUFICIENCIA);
                    setAttachAfiche(true);
                    setAttachGuia(true);
                  }}
                >
                  Plantilla: Suficiencia
                </button>
                <button
                  type="button"
                  className="btn-small btn-quiet"
                  onClick={() => {
                    setMessageTemplate(DEFAULT_WSP_GEX);
                    setAttachAfiche(false);
                    setAttachGuia(false);
                  }}
                >
                  Plantilla: GEX
                </button>
              </div>
            </div>

            <textarea
              rows={8}
              value={messageTemplate}
              onChange={(e) => setMessageTemplate(e.target.value)}
              style={{ width: '100%', fontFamily: 'inherit', fontSize: '13.5px', padding: '10px', borderRadius: '8px' }}
            />
            <div style={{ fontSize: '12px', color: '#5c6c64' }}>
              Variables disponibles: <code>{'{NOMBRE}'}</code>, <code>{'{CURSO}'}</code> (detecta Computación II / III automático),{' '}
              <code>{'{ESCUELA}'}</code>, <code>{'{CODIGO}'}</code>.
            </div>

            <div
              style={{
                borderTop: '1px solid #e6ece8',
                paddingTop: '10px',
                display: 'grid',
                gap: '8px',
                fontSize: '12.5px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <strong style={{ color: '#2b3d34' }}>Imágenes adjuntas al enviar por WhatsApp:</strong>
                <div>
                  <input
                    ref={imgFileRef}
                    type="file"
                    accept="image/*"
                    multiple
                    hidden
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      e.target.value = '';
                      for (const file of files) {
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === 'string') {
                            setCustomImages((prev) => [...prev, { name: file.name, dataUrl: reader.result as string }]);
                          }
                        };
                        reader.readAsDataURL(file);
                      }
                    }}
                  />
                  <button type="button" className="btn-small btn-quiet" onClick={() => imgFileRef.current?.click()}>
                    <Upload size={13} />
                    <span>Otra imagen</span>
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={attachAfiche}
                    onChange={(e) => setAttachAfiche(e.target.checked)}
                  />
                  <span>Afiche Examen de Suficiencia</span>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={attachGuia}
                    onChange={(e) => setAttachGuia(e.target.checked)}
                  />
                  <span>Guía de programación y pago</span>
                </label>
              </div>
              {customImages.length > 0 && (
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {customImages.map((img, i) => (
                    <span
                      key={`${img.name}-${i}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '3px 8px',
                        borderRadius: '6px',
                        background: '#edf2ef',
                        fontSize: '12px',
                      }}
                    >
                      {img.name}
                      <button
                        type="button"
                        onClick={() => setCustomImages((prev) => prev.filter((_, idx) => idx !== i))}
                        style={{ border: 0, background: 'transparent', cursor: 'pointer', fontWeight: 700 }}
                        aria-label={`Quitar ${img.name}`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="panel" style={{ padding: '18px', display: 'grid', gap: '10px', alignContent: 'start' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ margin: 0, fontSize: '15px' }}>Vista previa (WhatsApp)</h2>
              <span style={{ fontSize: '12px', color: '#5c6c64' }}>
                {previewStudent.NOMBRE} · {detectarCursoSuficiencia(previewStudent)}
              </span>
            </div>
            <div
              style={{
                background: '#efeae2',
                border: '1px solid #d9d3c7',
                borderRadius: '12px',
                padding: '12px',
                display: 'grid',
                gap: '8px',
              }}
            >
              <div
                style={{
                  background: '#d9fdd3',
                  border: '1px solid #bfe8b8',
                  borderRadius: '10px 10px 2px 10px',
                  padding: '10px 12px',
                  fontSize: '13.5px',
                  lineHeight: 1.5,
                  color: '#111b21',
                  justifySelf: 'end',
                  maxWidth: '100%',
                }}
                dangerouslySetInnerHTML={{
                  __html: formatWhatsappPreviewHtml(renderWspMessage(messageTemplate, previewStudent)),
                }}
              />

              {(attachAfiche || attachGuia || customImages.length > 0) && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '8px' }}>
                  {attachAfiche && (
                    <div
                      style={{
                        background: '#d9fdd3',
                        border: '1px solid #bfe8b8',
                        borderRadius: '10px',
                        padding: '6px',
                      }}
                    >
                      <img
                        src="/media/afiche-examen-suficiencia.png"
                        alt="Afiche Examen de Suficiencia"
                        style={{ width: '100%', height: '120px', objectFit: 'cover', borderRadius: '6px', display: 'block' }}
                      />
                    </div>
                  )}
                  {attachGuia && (
                    <div
                      style={{
                        background: '#d9fdd3',
                        border: '1px solid #bfe8b8',
                        borderRadius: '10px',
                        padding: '6px',
                      }}
                    >
                      <img
                        src="/media/guia-programacion-pago.png"
                        alt="Guía de programación y pago"
                        style={{ width: '100%', height: '120px', objectFit: 'cover', borderRadius: '6px', display: 'block' }}
                      />
                    </div>
                  )}
                  {customImages.map((img, i) => (
                    <div
                      key={`prev-${img.name}-${i}`}
                      style={{
                        background: '#d9fdd3',
                        border: '1px solid #bfe8b8',
                        borderRadius: '10px',
                        padding: '6px',
                      }}
                    >
                      <img
                        src={img.dataUrl}
                        alt={img.name}
                        style={{ width: '100%', height: '120px', objectFit: 'cover', borderRadius: '6px', display: 'block' }}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Destinatarios y cola */}
        <section className="panel" style={{ padding: '18px', display: 'grid', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: '15px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Users size={17} />
                <span>Destinatarios ({filteredIndexes.length})</span>
              </h2>
              {sourceLabel && <span style={{ fontSize: '12px', color: '#5c6c64' }}>{sourceLabel}</span>}
              <span style={{ fontSize: '12px', color: '#1d5b45', fontWeight: 600 }}>
                {validPhones} con celular · {sentTotal} enviados · {errorTotal} con error
              </span>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={handleUploadExcel} hidden />
              <button type="button" className="btn-small btn-secondary" onClick={() => fileRef.current?.click()}>
                <Upload size={14} />
                <span>Subir Excel</span>
              </button>
              <button
                type="button"
                className="btn-small btn-secondary"
                onClick={handleExportCsv}
                disabled={filteredIndexes.length === 0}
              >
                <Download size={14} />
                <span>Exportar CSV</span>
              </button>
              {!isSending ? (
                <button
                  type="button"
                  className="btn-small btn-primary"
                  onClick={handleStartAutoSend}
                  disabled={validPhones === 0 || serverState.status !== 'connected'}
                >
                  <Send size={14} />
                  <span>Enviar automático ({validPhones - sentTotal})</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn-small btn-secondary"
                    onClick={() => {
                      const next = !isPaused;
                      pauseRef.current = next;
                      setIsPaused(next);
                    }}
                  >
                    {isPaused ? <Play size={14} /> : <Pause size={14} />}
                    <span>{isPaused ? 'Reanudar' : 'Pausar'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn-small btn-quiet"
                    onClick={() => {
                      stopRef.current = true;
                    }}
                  >
                    <Square size={14} />
                    <span>Detener</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre, código, escuela o celular…"
              style={{ flex: '1 1 220px' }}
            />
            <select value={cursoFilter} onChange={(e) => setCursoFilter(e.target.value as typeof cursoFilter)}>
              <option value="all">Todos los cursos</option>
              <option value="Computación III">Computación III</option>
              <option value="Computación II">Computación II</option>
            </select>
            <select value={phoneCol} onChange={(e) => setPhoneCol(e.target.value)}>
              {(availablePhoneColumns.length > 0 ? availablePhoneColumns : PHONE_COLUMN_CANDIDATES).map((col) => (
                <option key={col} value={col}>
                  Columna celular: {col}
                </option>
              ))}
            </select>
          </div>

          <div style={{ overflowX: 'auto', maxHeight: '420px', overflowY: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ textAlign: 'left', borderBottom: '1px solid #d5ded7', color: '#4b5b53' }}>
                  <th style={{ padding: '8px' }}>#</th>
                  <th style={{ padding: '8px' }}>Estudiante</th>
                  <th style={{ padding: '8px' }}>Escuela</th>
                  <th style={{ padding: '8px' }}>Curso</th>
                  <th style={{ padding: '8px' }}>Celular (+51)</th>
                  <th style={{ padding: '8px' }}>Estado</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>Manual</th>
                </tr>
              </thead>
              <tbody>
                {filteredIndexes.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: '24px', textAlign: 'center', color: '#6b7a72' }}>
                      Sube un archivo Excel (por ejemplo <code>ingenierias_suficiencia_todos.xlsx</code>) para empezar.
                    </td>
                  </tr>
                ) : (
                  filteredIndexes.map((idx, pos) => {
                    const s = students[idx];
                    const phone = getStudentPhone(s, phoneCol);
                    const curso = detectarCursoSuficiencia(s);
                    const st = statuses[idx];
                    const waUrl = phone
                      ? `https://wa.me/${phone}?text=${encodeURIComponent(renderWspMessage(messageTemplate, s))}`
                      : '';
                    return (
                      <tr key={idx} style={{ borderBottom: '1px solid #eef2ef' }}>
                        <td style={{ padding: '8px', color: '#6b7a72' }}>{pos + 1}</td>
                        <td style={{ padding: '8px' }}>
                          <div style={{ fontWeight: 600 }}>{s.NOMBRE}</div>
                          <div style={{ fontSize: '11.5px', color: '#6b7a72' }}>{s.CODIGO}</div>
                        </td>
                        <td style={{ padding: '8px' }}>{s.ESCUELA}</td>
                        <td style={{ padding: '8px', fontWeight: 600, color: '#1d5b45' }}>{curso}</td>
                        <td style={{ padding: '8px', fontFamily: 'monospace' }}>{phone ? `+${phone}` : 'Sin celular'}</td>
                        <td style={{ padding: '8px' }}>
                          {st?.state === 'sent' && <span style={{ color: '#15803d', fontWeight: 600 }}>Enviado</span>}
                          {st?.state === 'sending' && <span style={{ color: '#0369a1', fontWeight: 600 }}>Enviando…</span>}
                          {st?.state === 'error' && (
                            <span style={{ color: '#b91c1c' }} title={st.message}>
                              Error: {st.message}
                            </span>
                          )}
                          {(!st || st.state === 'pending') && <span style={{ color: '#6b7a72' }}>Pendiente</span>}
                        </td>
                        <td style={{ padding: '8px', textAlign: 'right' }}>
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn-small btn-quiet"
                              title="Abrir chat en WhatsApp Web"
                            >
                              <ExternalLink size={13} />
                              <span>wa.me</span>
                            </a>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </StudioShell>
  );
};
