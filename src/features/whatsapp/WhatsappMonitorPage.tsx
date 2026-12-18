import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  Settings2,
  SmilePlus,
  Sparkles,
  Tag,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { StudioShell } from '../studio/StudioShell';
import { useStudioWorkspace } from '../studio/useStudioWorkspace';
import { detectarCursoSuficiencia } from '../../lib/emailEngine';
import {
  fetchSharedWspServerUrl,
  getInitialWspServerUrl,
  publishSharedWspServerUrl,
  saveLocalWspServerUrl,
} from '../../lib/wspServerConfig';

const WSP_SENT_STORAGE_KEY = 'uss_wsp_sent_phones_v1';

interface ChatReaction {
  emoji: string;
  actor: 'me' | 'them';
  fromMe: boolean;
  timestamp: number;
}

interface ChatMessage {
  id: string;
  fromMe: boolean;
  autoReplied?: boolean;
  text: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video' | 'audio' | 'sticker' | 'document';
  mediaMime?: string;
  fileName?: string;
  deleted?: boolean;
  reactions?: ChatReaction[];
  timestamp: number;
}

interface PendingAttachment {
  id: string;
  name: string;
  mimetype: string;
  size: number;
  dataUrl: string;
}

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '🙏', '🎉', '✅'];

type SuficienciaCurso = 'Computación II' | 'Computación III';
type SuficienciaCarrera = 'civil' | 'arquitectura' | 'mecanica' | 'sistemas';

const CARRERAS_SUFICIENCIA: Array<{ key: SuficienciaCarrera; label: string; fullName: string }> = [
  { key: 'civil', label: 'Ing. Civil', fullName: 'Ingeniería Civil' },
  { key: 'arquitectura', label: 'Arquitectura', fullName: 'Arquitectura' },
  { key: 'mecanica', label: 'Ing. Mecánica', fullName: 'Ingeniería Mecánica Eléctrica' },
  { key: 'sistemas', label: 'Ing. de Sistemas', fullName: 'Ingeniería de Sistemas' },
];

function getTemarioPublicPath(curso: SuficienciaCurso, carrera: SuficienciaCarrera): string {
  const folder = curso === 'Computación II' ? 'computacion-ii' : 'computacion-iii';
  const ext = curso === 'Computación II' && carrera === 'civil' ? 'jpeg' : 'png';
  return `media/temarios/${folder}/${carrera}.${ext}`;
}

function detectCarreraKey(escuela?: string): SuficienciaCarrera | '' {
  const n = String(escuela || '').toLowerCase();
  if (n.includes('civil')) return 'civil';
  if (n.includes('arquitectura')) return 'arquitectura';
  if (n.includes('mecanica') || n.includes('mecánica')) return 'mecanica';
  if (n.includes('sistema')) return 'sistemas';
  return '';
}

function buildTemarioIntroTemplate(
  studentName: string,
  curso: SuficienciaCurso,
  carrera: SuficienciaCarrera,
): string {
  const first = String(studentName || '').trim().split(/\s+/)[0];
  const saludo = first && !/^\+?\d+$/.test(first) ? `Hola ${first}` : '¡Hola!';
  const carreraInfo = CARRERAS_SUFICIENCIA.find((c) => c.key === carrera)?.fullName || carrera;
  return `${saludo}, en el *Examen de Suficiencia de ${curso}* para *${carreraInfo}* evaluamos de forma práctica el manejo de las herramientas informáticas aplicadas a tu carrera.\n\n📌 *Importante:* Para enviarte el *documento completo con el temario detallado* y el enlace de Zoom, primero debes realizar el pago de *S/ 120.00* en *Campus USS* (plazo máximo *4 de enero*).\n\nApenas realices tu pago, registra tu voucher aquí 👉 https://informatica-uss.vercel.app/suficiencia y te enviaremos el temario completo al instante. 🙌`;
}

function getInitials(name: string): string {
  const parts = String(name || 'US')
    .replace(/^\+/, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return 'US';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function formatFileSize(bytes: number): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface MonitorChat {
  jid: string;
  phone: string;
  name: string;
  curso: string;
  escuela: string;
  codigo: string;
  seguimientoId?: number | null;
  seguimientoEstado?: string;
  labels: string[];
  manualSuficiencia: boolean;
  unreadCount: number;
  lastMessageAt: number;
  lastMessageText: string;
  lastFromMe: boolean;
  aiSummary: string;
  aiIntent: string;
  aiPriority: 'alta' | 'media' | 'baja';
  aiSuggestedReply: string;
  aiAttachGuide: boolean;
  aiShouldAutoReply: boolean;
  aiSource: string;
  aiUpdatedAt: number;
  lastAutoReplyAt: number;
  messageCount: number;
  messages?: ChatMessage[];
}

interface MonitorLabel {
  id: string;
  name: string;
  color: number;
  count: number;
}

interface MonitorConfig {
  autoReplyEnabled: boolean;
  targetLabel: string;
  includeMatchedSuficiencia: boolean;
  replyDelaySec: number;
  aiProvider: 'auto' | 'groq' | 'gemini' | 'openai' | 'local';
  aiBaseUrl: string;
  aiModel: string;
  hasGroqKey: boolean;
  hasGeminiKey: boolean;
  hasOpenaiKey: boolean;
  customContext: string;
}

const SEGUIMIENTO_ESTADOS: Array<{ value: string; label: string; bg: string; color: string }> = [
  { value: 'sin_contactar', label: 'Sin contactar', bg: 'var(--surface-soft)', color: 'var(--muted)' },
  { value: 'contactado', label: 'Contactado', bg: 'var(--surface-tint)', color: 'var(--brand-2)' },
  { value: 'programado', label: 'Programado (Interesado)', bg: 'var(--warning-soft)', color: 'var(--warning)' },
  { value: 'pagado', label: 'Pagó (S/ 120)', bg: 'var(--success-soft)', color: 'var(--success)' },
  { value: 'silabo_enviado', label: 'Sílabo / Zoom enviado', bg: 'var(--success-soft)', color: 'var(--success)' },
  { value: 'acreditado', label: 'Acreditado', bg: 'var(--success-soft)', color: 'var(--success)' },
  { value: 'no_interesado', label: 'No interesado', bg: 'var(--danger-soft)', color: 'var(--danger)' },
];

const INTENT_LABELS: Record<string, { label: string; bg: string; color: string }> = {
  interesado: { label: 'Interesado', bg: 'var(--success-soft)', color: 'var(--success)' },
  duda_pago: { label: 'Duda de pago', bg: 'var(--warning-soft)', color: 'var(--warning)' },
  ya_pago: { label: 'Ya pagó / Voucher', bg: 'var(--success-soft)', color: 'var(--success)' },
  consulta_fechas: { label: 'Fechas / Horarios', bg: 'var(--surface-tint)', color: 'var(--brand-2)' },
  duda_curso: { label: 'Duda de curso', bg: 'var(--surface-tint)', color: 'var(--brand-2)' },
  problema_tramite: { label: 'Problema trámite', bg: 'var(--danger-soft)', color: 'var(--danger)' },
  seguimiento_sin_respuesta: { label: 'Sin respuesta (Animar)', bg: 'var(--warning-soft)', color: 'var(--warning)' },
  agradecido: { label: 'Confirmó / Gracias', bg: 'var(--surface-soft)', color: 'var(--muted)' },
  no_interesa: { label: 'No interesa', bg: 'var(--surface-soft)', color: 'var(--muted)' },
  otro: { label: 'Consulta', bg: 'var(--surface-soft)', color: 'var(--muted)' },
};

function normalizeTs(raw: number): number {
  const num = Number(raw || 0);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return num < 1e12 ? num * 1000 : num;
}

function sortMessagesChronologically(messages: ChatMessage[]): ChatMessage[] {
  if (!messages.length) return [];
  let desc = 0;
  let asc = 0;
  for (let i = 1; i < messages.length; i++) {
    const prev = normalizeTs(messages[i - 1].timestamp);
    const curr = normalizeTs(messages[i].timestamp);
    if (curr < prev) desc++;
    else if (curr > prev) asc++;
  }
  const reverseTies = desc > asc;
  return messages
    .map((m, idx) => ({ m: { ...m, timestamp: normalizeTs(m.timestamp) }, idx }))
    .sort((a, b) => {
      const diff = a.m.timestamp - b.m.timestamp;
      if (diff !== 0) return diff;
      return reverseTies ? b.idx - a.idx : a.idx - b.idx;
    })
    .map((entry) => entry.m);
}

function getDayKey(ts: number): string {
  const ms = normalizeTs(ts);
  if (!ms) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatDateSeparator(ts: number): string {
  const ms = normalizeTs(ts);
  if (!ms) return '';
  try {
    const d = new Date(ms);
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const msgStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((todayStart - msgStart) / 86_400_000);
    if (diffDays === 0) return 'Hoy';
    if (diffDays === 1) return 'Ayer';
    return d.toLocaleDateString('es-PE', {
      day: 'numeric',
      month: 'short',
      year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
    });
  } catch {
    return '';
  }
}

function formatChatListTime(ts: number): string {
  const ms = normalizeTs(ts);
  if (!ms) return '';
  try {
    const d = new Date(ms);
    const now = new Date();
    if (getDayKey(ms) === getDayKey(now.getTime())) {
      return d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
    }
    return formatDateSeparator(ms);
  } catch {
    return '';
  }
}

function formatTime(ts: number): string {
  const ms = normalizeTs(ts);
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export const WhatsappMonitorPage: React.FC = () => {
  const state = useStudioWorkspace({ workspace: 'masivos', autoConnectSheet: false });

  const [wspServerUrl, setWspServerUrl] = useState<string>(() => getInitialWspServerUrl());
  const [serverUrlDraft, setServerUrlDraft] = useState(wspServerUrl);
  const [serverStatus, setServerStatus] = useState<'offline' | 'disconnected' | 'connecting' | 'qr' | 'connected'>('offline');
  const [serverPhone, setServerPhone] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  useEffect(() => {
    fetchSharedWspServerUrl().then((sharedUrl) => {
      if (sharedUrl && sharedUrl !== wspServerUrl) {
        setWspServerUrl(sharedUrl);
        setServerUrlDraft(sharedUrl);
      }
    });
  }, []);

  const [chats, setChats] = useState<MonitorChat[]>([]);
  const [labels, setLabels] = useState<MonitorLabel[]>([]);
  const [labelFilter, setLabelFilter] = useState<string>('SUFICIENCIA');
  const [search, setSearch] = useState('');
  const [selectedJid, setSelectedJid] = useState<string | null>(null);
  const [activeChat, setActiveChat] = useState<MonitorChat | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const shouldScrollToBottomRef = useRef(false);
  const lastRenderedMsgIdRef = useRef<string>('');

  const [replyDraft, setReplyDraft] = useState('');
  const [attachGuide, setAttachGuide] = useState(false);
  const [attachTemario, setAttachTemario] = useState(false);
  const [selectedCurso, setSelectedCurso] = useState<SuficienciaCurso>('Computación III');
  const [selectedCarrera, setSelectedCarrera] = useState<SuficienciaCarrera | ''>('');
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [reactionPickerMsgId, setReactionPickerMsgId] = useState<string | null>(null);
  const [sendingReply, setSendingReply] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [syncingPhones, setSyncingPhones] = useState(false);
  const [syncingSupabase, setSyncingSupabase] = useState(false);
  const [updatingEstado, setUpdatingEstado] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [showConfig, setShowConfig] = useState(false);
  const [config, setConfig] = useState<MonitorConfig>({
    autoReplyEnabled: false,
    targetLabel: 'SUFICIENCIA',
    includeMatchedSuficiencia: true,
    replyDelaySec: 6,
    aiProvider: 'auto',
    aiBaseUrl: 'https://api.groq.com/openai/v1',
    aiModel: 'qwen/qwen3.8-27b',
    hasGroqKey: false,
    hasGeminiKey: false,
    hasOpenaiKey: false,
    customContext: '',
  });
  const [groqKeyInput, setGroqKeyInput] = useState('');
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [openaiKeyInput, setOpenaiKeyInput] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);

  const fetchAll = useCallback(async () => {
    try {
      const [statusRes, chatsRes, labelsRes, cfgRes] = await Promise.all([
        fetch(`${wspServerUrl}/status`),
        fetch(
          `${wspServerUrl}/monitor/chats?label=${encodeURIComponent(labelFilter)}&q=${encodeURIComponent(search)}`,
        ),
        fetch(`${wspServerUrl}/monitor/labels`),
        fetch(`${wspServerUrl}/monitor/config`),
      ]);

      if (!statusRes.ok) throw new Error('offline');
      const statusData = await statusRes.json();
      setServerStatus(statusData.status || 'disconnected');
      setServerPhone(statusData.phone || null);
      setQrDataUrl(statusData.qrDataUrl || null);

      if (chatsRes.ok) {
        const chatsData = await chatsRes.json();
        setChats(chatsData.chats || []);
      }
      if (labelsRes.ok) {
        const labelsData = await labelsRes.json();
        setLabels(labelsData.labels || []);
      }
      if (cfgRes.ok) {
        const cfgData = await cfgRes.json();
        if (cfgData.config) setConfig(cfgData.config);
      }
    } catch {
      setServerStatus('offline');
    }
  }, [wspServerUrl, labelFilter, search]);

  const fetchChatDetail = useCallback(
    async (jid: string) => {
      try {
        const res = await fetch(`${wspServerUrl}/monitor/chats/${encodeURIComponent(jid)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.ok && data.chat) {
          setActiveChat(data.chat);
        }
      } catch {
        // ignore
      }
    },
    [wspServerUrl],
  );

  useEffect(() => {
    fetchAll();
    const id = window.setInterval(fetchAll, 4000);
    return () => window.clearInterval(id);
  }, [fetchAll]);

  useEffect(() => {
    if (!selectedJid) {
      setActiveChat(null);
      return;
    }
    fetchChatDetail(selectedJid);
    const id = window.setInterval(() => fetchChatDetail(selectedJid), 4000);
    return () => window.clearInterval(id);
  }, [selectedJid, fetchChatDetail]);

  const handleCloseChat = useCallback(() => {
    setReactionPickerMsgId(null);
    setSelectedJid(null);
    setActiveChat(null);
    setReplyDraft('');
    setAttachGuide(false);
    setAttachTemario(false);
    setSelectedCarrera('');
    setAttachments([]);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (reactionPickerMsgId) {
        setReactionPickerMsgId(null);
        return;
      }
      if (selectedJid) {
        handleCloseChat();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reactionPickerMsgId, selectedJid, handleCloseChat]);

  const handleSelectChat = async (chat: MonitorChat) => {
    shouldScrollToBottomRef.current = true;
    lastRenderedMsgIdRef.current = '';
    setReactionPickerMsgId(null);
    setSelectedJid(chat.jid);
    setReplyDraft('');
    setAttachGuide(false);
    setAttachTemario(false);
    setSelectedCurso(chat.curso === 'Computación II' ? 'Computación II' : 'Computación III');
    setSelectedCarrera(detectCarreraKey(chat.escuela));
    setAttachments([]);
    await fetchChatDetail(chat.jid);
  };

  const sortedMessages = useMemo(
    () => sortMessagesChronologically(activeChat?.messages || []),
    [activeChat?.messages],
  );

  useEffect(() => {
    if (!activeChat || activeChat.jid !== selectedJid) return;
    const container = messagesContainerRef.current;
    if (!container) return;

    const lastMsg = sortedMessages[sortedMessages.length - 1];
    const lastKey = lastMsg ? `${lastMsg.id}:${sortedMessages.length}` : `empty:${activeChat.jid}`;
    const hasNewLastMsg = lastKey !== lastRenderedMsgIdRef.current;
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    const isNearBottom = distanceFromBottom < 140;

    if (shouldScrollToBottomRef.current || (hasNewLastMsg && (isNearBottom || lastMsg?.fromMe))) {
      const behavior = shouldScrollToBottomRef.current ? 'auto' : 'smooth';
      container.scrollTo({ top: container.scrollHeight, behavior });
      shouldScrollToBottomRef.current = false;
    }
    lastRenderedMsgIdRef.current = lastKey;
  }, [activeChat, selectedJid, sortedMessages]);

  const handleToggleAutoReply = async () => {
    const next = !config.autoReplyEnabled;
    try {
      const res = await fetch(`${wspServerUrl}/monitor/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ autoReplyEnabled: next }),
      });
      const data = await res.json();
      if (data.ok && data.config) {
        setConfig(data.config);
        state.addToast(
          next
            ? `Auto-respuesta IA activada para etiqueta ${data.config.targetLabel}`
            : 'Auto-respuesta IA pausada (modo copiloto)',
          next ? 'success' : 'info',
        );
      }
    } catch {
      state.addToast('No se pudo actualizar el modo automático', 'error');
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await fetch(`${wspServerUrl}/monitor/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetLabel: config.targetLabel,
          includeMatchedSuficiencia: config.includeMatchedSuficiencia,
          replyDelaySec: config.replyDelaySec,
          aiProvider: config.aiProvider,
          aiBaseUrl: config.aiBaseUrl,
          aiModel: config.aiModel,
          customContext: config.customContext,
          ...(groqKeyInput.trim() ? { aiApiKey: groqKeyInput.trim() } : {}),
          ...(geminiKeyInput.trim() ? { geminiApiKey: geminiKeyInput.trim() } : {}),
          ...(openaiKeyInput.trim() ? { openaiApiKey: openaiKeyInput.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (data.ok && data.config) {
        setConfig(data.config);
        setGroqKeyInput('');
        setGeminiKeyInput('');
        setOpenaiKeyInput('');
        setShowConfig(false);
        state.addToast('Configuración de monitoreo IA guardada', 'success');
      }
    } catch {
      state.addToast('Error al guardar la configuración', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSyncSupabase = async () => {
    setSyncingSupabase(true);
    try {
      const res = await fetch(`${wspServerUrl}/monitor/supabase/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ periodo: '2027-01' }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        state.addToast(
          `Seguimiento USS sincronizado (${data.totalRows} alumnos, ${data.linked} chats vinculados)`,
          'success',
        );
        fetchAll();
        if (selectedJid) fetchChatDetail(selectedJid);
      } else {
        state.addToast(data.error || 'Error al sincronizar con Seguimiento USS', 'error');
      }
    } catch {
      state.addToast('Sin conexión al servidor WhatsApp', 'error');
    } finally {
      setSyncingSupabase(false);
    }
  };

  const handleUpdateEstado = async (nextEstado: string) => {
    if (!activeChat || !nextEstado) return;
    setUpdatingEstado(true);
    try {
      const res = await fetch(`${wspServerUrl}/monitor/chats/${encodeURIComponent(activeChat.jid)}/estado`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado: nextEstado }),
      });
      const data = await res.json();
      if (res.ok && data.ok && data.chat) {
        setActiveChat((prev) => (prev ? { ...prev, ...data.chat } : data.chat));
        const label = SEGUIMIENTO_ESTADOS.find((e) => e.value === nextEstado)?.label || nextEstado;
        state.addToast(`Estado actualizado en Seguimiento USS: ${label}`, 'success');
        fetchAll();
      } else {
        state.addToast(data.error || 'No se pudo actualizar el estado en Supabase', 'error');
      }
    } catch {
      state.addToast('Sin conexión al servidor WhatsApp', 'error');
    } finally {
      setUpdatingEstado(false);
    }
  };

  const handleSyncPhones = async () => {
    setSyncingPhones(true);
    try {
      const payload: Array<{ phone: string; name?: string; curso?: string; escuela?: string; codigo?: string }> = [];
      for (const s of state.students || []) {
        const rawPhone =
          s.EXTRA?.Tlf_1_Num || s.EXTRA?.Celular || s.EXTRA?.Telefono || s.EXTRA?.Tlf_2_Num || '';
        if (rawPhone) {
          payload.push({
            phone: rawPhone,
            name: s.NOMBRE,
            curso: detectarCursoSuficiencia(s),
            escuela: s.ESCUELA,
            codigo: s.CODIGO,
          });
        }
      }
      try {
        const rawSent = window.localStorage.getItem(WSP_SENT_STORAGE_KEY);
        if (rawSent) {
          const parsed = JSON.parse(rawSent);
          if (Array.isArray(parsed)) {
            for (const p of parsed) {
              if (typeof p === 'string' && !payload.some((x) => x.phone === p)) {
                payload.push({ phone: p });
              }
            }
          }
        }
      } catch {
        // ignore
      }

      const res = await fetch(`${wspServerUrl}/monitor/sync-phones`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phones: payload }),
      });
      const data = await res.json();
      if (data.ok) {
        state.addToast(
          `Directorio sincronizado (${data.totalDirectory} contactos, ${data.linked} chats vinculados a Suficiencia)`,
          'success',
        );
        fetchAll();
      }
    } catch {
      state.addToast('No se pudo sincronizar con el servidor WhatsApp', 'error');
    } finally {
      setSyncingPhones(false);
    }
  };

  const handleReanalyze = async () => {
    if (!activeChat) return;
    setAnalyzing(true);
    try {
      const activeMode = labelFilter.toUpperCase().includes('GEX')
        ? 'gex'
        : labelFilter.toUpperCase().includes('SUFICIENCIA')
          ? 'suficiencia'
          : 'auto';
      const carreraName = selectedCarrera
        ? CARRERAS_SUFICIENCIA.find((c) => c.key === selectedCarrera)?.fullName || ''
        : '';
      const res = await fetch(`${wspServerUrl}/monitor/chats/${encodeURIComponent(activeChat.jid)}/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: activeMode,
          curso: selectedCurso,
          carrera: carreraName,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok && data.chat) {
        setActiveChat((prev) => (prev ? { ...prev, ...data.chat } : data.chat));
        setReplyDraft(data.chat.aiSuggestedReply || '');
        setAttachGuide(Boolean(data.chat.aiAttachGuide));
        state.addToast(`Respuesta actualizada (${data.chat.aiSource || 'IA'})`, 'success');
        fetchAll();
      } else {
        state.addToast(data.error || 'No se pudo generar otra respuesta IA', 'error');
      }
    } catch {
      state.addToast('Sin conexión al servidor WhatsApp (reinicia npm run wsp)', 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleToggleSuficienciaTag = async () => {
    if (!activeChat) return;
    try {
      const res = await fetch(`${wspServerUrl}/monitor/chats/${encodeURIComponent(activeChat.jid)}/label`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ manualSuficiencia: !activeChat.manualSuficiencia }),
      });
      const data = await res.json();
      if (data.ok && data.chat) {
        setActiveChat((prev) => (prev ? { ...prev, ...data.chat } : data.chat));
        fetchAll();
      }
    } catch {
      state.addToast('Error al actualizar etiqueta', 'error');
    }
  };

  const readFilesAsAttachments = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files || []);
      if (!list.length) return;
      const loaded: PendingAttachment[] = [];
      for (const file of list) {
        if (file.size > 25 * 1024 * 1024) {
          state.addToast(`"${file.name}" supera el límite de 25 MB`, 'error');
          continue;
        }
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
          reader.readAsDataURL(file);
        }).catch(() => '');
        if (dataUrl) {
          loaded.push({
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            name: file.name || 'archivo',
            mimetype: file.type || 'application/octet-stream',
            size: file.size,
            dataUrl,
          });
        }
      }
      if (loaded.length) {
        setAttachments((prev) => [...prev, ...loaded]);
      }
    },
    [state],
  );

  const handlePasteInComposer = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      await readFilesAsAttachments(files);
    }
  };

  const handleSendReaction = async (msg: ChatMessage, emoji: string) => {
    if (!activeChat) return;
    const alreadyMine = (msg.reactions || []).some((r) => r.fromMe && r.emoji === emoji);
    const nextEmoji = alreadyMine ? '' : emoji;
    setReactionPickerMsgId(null);
    try {
      const res = await fetch(`${wspServerUrl}/monitor/chats/${encodeURIComponent(activeChat.jid)}/react`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId: msg.id, emoji: nextEmoji }),
      });
      const data = await res.json();
      if (res.ok && data.ok && data.chat) {
        setActiveChat(data.chat);
      } else {
        state.addToast(data.error || 'No se pudo enviar la reacción', 'error');
      }
    } catch {
      state.addToast('Sin conexión al servidor WhatsApp', 'error');
    }
  };

  const handleSendReply = async () => {
    if (!activeChat) return;
    const temarioPath =
      attachTemario && selectedCarrera ? getTemarioPublicPath(selectedCurso, selectedCarrera) : '';
    if (!replyDraft.trim() && !attachGuide && !temarioPath && attachments.length === 0) return;
    setSendingReply(true);
    try {
      const res = await fetch(`${wspServerUrl}/monitor/chats/${encodeURIComponent(activeChat.jid)}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: replyDraft.trim(),
          attachGuide,
          attachTemarioPath: temarioPath || undefined,
          attachments: attachments.map((a) => ({
            name: a.name,
            mimetype: a.mimetype,
            dataUrl: a.dataUrl,
          })),
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok && data.chat) {
        shouldScrollToBottomRef.current = true;
        setActiveChat(data.chat);
        setReplyDraft('');
        setAttachGuide(false);
        setAttachTemario(false);
        setAttachments([]);
        state.addToast('Enviado por WhatsApp', 'success');
        fetchAll();
      } else {
        state.addToast(data.error || 'Error al enviar respuesta', 'error');
      }
    } catch {
      state.addToast('Sin conexión al servidor WhatsApp', 'error');
    } finally {
      setSendingReply(false);
    }
  };

  const handleSaveServerUrl = async () => {
    const clean = saveLocalWspServerUrl(serverUrlDraft);
    if (!clean) return;
    setWspServerUrl(clean);
    await publishSharedWspServerUrl(clean);
    state.addToast('URL del servidor WhatsApp guardada y compartida', 'success');
  };

  const handleConnectQr = async () => {
    try {
      const res = await fetch(`${wspServerUrl}/connect`, { method: 'POST' });
      const data = await res.json();
      if (data.status) setServerStatus(data.status);
      if (data.qrDataUrl) setQrDataUrl(data.qrDataUrl);
      fetchAll();
    } catch {
      state.addToast('No se pudo conectar con el servidor WhatsApp', 'error');
    }
  };

  const stats = useMemo(() => {
    const unread = chats.reduce((acc, c) => acc + (c.unreadCount || 0), 0);
    const high = chats.filter((c) => c.aiPriority === 'alta' && !c.lastFromMe).length;
    return { total: chats.length, unread, high };
  }, [chats]);

  return (
    <StudioShell activeModule="whatsapp" activeSubmodule="whatsapp-monitoreo" state={state}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', height: 'calc(100vh - 110px)', minHeight: '580px' }}>
        {/* Barra superior de estado y control IA */}
        <section className="panel" style={{ padding: '16px 18px', display: 'grid', gap: '12px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '6px 12px',
                  borderRadius: '999px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  background: serverStatus === 'connected' ? 'var(--success-soft)' : 'var(--danger-soft)',
                  color: serverStatus === 'connected' ? 'var(--success)' : 'var(--danger)',
                }}
              >
                {serverStatus === 'connected' ? <CheckCircle2 size={15} /> : <WifiOff size={15} />}
                <span>
                  {serverStatus === 'connected'
                    ? `WhatsApp conectado (+${serverPhone || ''})`
                    : serverStatus === 'offline'
                      ? 'Servidor WhatsApp apagado'
                      : 'WhatsApp desconectado'}
                </span>
              </div>

              <div style={{ fontSize: '13px', color: 'var(--muted)' }}>
                <strong>{stats.total}</strong> chats monitoreados ·{' '}
                <strong>{stats.unread}</strong> sin leer ·{' '}
                <strong style={{ color: stats.high > 0 ? 'var(--danger)' : 'inherit' }}>
                  {stats.high}
                </strong>{' '}
                prioridad alta
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-small btn-primary"
                onClick={handleSyncSupabase}
                disabled={syncingSupabase || serverStatus === 'offline'}
                title="Carga los 167 alumnos y estados desde Seguimiento Examen de Suficiencia (Supabase)"
              >
                <RefreshCw size={14} />
                <span>{syncingSupabase ? 'Sincronizando…' : 'Sincronizar Seguimiento USS'}</span>
              </button>

              <a
                href="https://informatica-uss.vercel.app/admin?tab=capacitaciones&subtab=suficiencia"
                target="_blank"
                rel="noreferrer"
                className="btn-small btn-quiet"
                style={{ textDecoration: 'none' }}
              >
                <ExternalLink size={14} />
                <span>Seguimiento</span>
              </a>

              <button
                type="button"
                className="btn-small btn-quiet"
                onClick={handleSyncPhones}
                disabled={syncingPhones || serverStatus === 'offline'}
              >
                <Users size={15} />
                <span>{syncingPhones ? 'Sincronizando…' : 'Padrón Excel'}</span>
              </button>

              <button
                type="button"
                className="btn-small btn-quiet"
                onClick={() => setShowConfig((v) => !v)}
              >
                <Settings2 size={15} />
                <span>Configurar IA</span>
              </button>

              <button
                type="button"
                className={`btn-small ${config.autoReplyEnabled ? 'btn-primary' : 'btn-quiet'}`}
                onClick={handleToggleAutoReply}
                disabled={serverStatus === 'offline'}
                title="Activa o pausa el envío automático de respuestas para chats de Suficiencia"
              >
                <Bot size={15} />
                <span>
                  {config.autoReplyEnabled ? 'Auto-respuesta IA: ACTIVA' : 'Modo Copiloto (Manual)'}
                </span>
              </button>
            </div>
          </div>

          {serverStatus !== 'connected' && serverStatus !== 'offline' && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '10px',
                background: 'var(--surface-soft)',
                border: '1px solid var(--line)',
                display: 'flex',
                alignItems: 'center',
                gap: '16px',
                flexWrap: 'wrap',
              }}
            >
              {serverStatus === 'qr' && qrDataUrl ? (
                <>
                  <img
                    src={qrDataUrl}
                    alt="Código QR para vincular WhatsApp"
                    style={{ width: '132px', height: '132px', borderRadius: '8px', border: '1px solid var(--line-strong)' }}
                  />
                  <div style={{ fontSize: '13px', display: 'grid', gap: '4px' }}>
                    <strong>Escanea el QR con el WhatsApp del Centro de Informática</strong>
                    <span style={{ color: 'var(--muted)' }}>
                      WhatsApp → Dispositivos vinculados → Vincular dispositivo. Una vez escaneado, todas las cuentas conectadas a este servidor verán la sesión activa.
                    </span>
                  </div>
                </>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: '10px', flexWrap: 'wrap', fontSize: '13px' }}>
                  <span>
                    {serverStatus === 'connecting'
                      ? 'Iniciando sesión de WhatsApp y generando código QR…'
                      : 'La sesión de WhatsApp está desconectada en el servidor.'}
                  </span>
                  <button type="button" className="btn-small btn-primary" onClick={handleConnectQr}>
                    Generar QR / Conectar
                  </button>
                </div>
              )}
            </div>
          )}

          {serverStatus === 'offline' && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '10px',
                background: 'var(--surface-soft)',
                border: '1px solid var(--line)',
                display: 'grid',
                gap: '8px',
                fontSize: '13px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                <span>
                  {typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname) ? (
                    <>Inicia el servidor local con <code>npm run wsp</code> para recibir mensajes y usar la IA.</>
                  ) : (
                    <>Conectando con el servidor de WhatsApp… (si estuvo inactivo, puede tardar ~30 s en despertar).</>
                  )}
                </span>
                <button type="button" className="btn-small btn-primary" onClick={fetchAll}>
                  <RefreshCw size={13} />
                  <span>Reintentar conexión</span>
                </button>
              </div>
              <details style={{ fontSize: '12px', color: 'var(--muted)' }}>
                <summary style={{ cursor: 'pointer' }}>Configuración avanzada de servidor</summary>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginTop: '8px' }}>
                  <input
                    type="url"
                    value={serverUrlDraft}
                    onChange={(e) => setServerUrlDraft(e.target.value)}
                    style={{ flex: 1, padding: '5px 8px', fontSize: '12.5px', borderRadius: '6px', border: '1px solid var(--line-strong)' }}
                  />
                  <button type="button" className="btn-small" onClick={handleSaveServerUrl}>
                    Guardar URL
                  </button>
                </div>
              </details>
            </div>
          )}

          {showConfig && (
            <form
              onSubmit={handleSaveConfig}
              style={{
                padding: '14px',
                borderRadius: '10px',
                background: 'var(--surface-soft)',
                border: '1px solid var(--line)',
                display: 'grid',
                gap: '12px',
              }}
            >
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                  gap: '10px',
                  fontSize: '13px',
                }}
              >
                <label style={{ display: 'grid', gap: '4px' }}>
                  <span>Etiqueta WhatsApp objetivo</span>
                  <input
                    type="text"
                    value={config.targetLabel}
                    onChange={(e) => setConfig((c) => ({ ...c, targetLabel: e.target.value }))}
                    placeholder="SUFICIENCIA"
                  />
                </label>

                <label style={{ display: 'grid', gap: '4px' }}>
                  <span>Motor de IA</span>
                  <select
                    value={config.aiProvider}
                    onChange={(e) =>
                      setConfig((c) => ({
                        ...c,
                        aiProvider: e.target.value as MonitorConfig['aiProvider'],
                      }))
                    }
                  >
                    <option value="auto">Automático (Groq Qwen / Gemini / OpenAI / Local)</option>
                    <option value="groq">Groq (Qwen 3.8 27B)</option>
                    <option value="gemini">Google Gemini 2.5 Flash</option>
                    <option value="openai">OpenAI GPT-4o mini</option>
                    <option value="local">Motor Local Suficiencia (sin API)</option>
                  </select>
                </label>

                <label style={{ display: 'grid', gap: '4px' }}>
                  <span>Demora antes de auto-responder (seg)</span>
                  <input
                    type="number"
                    min={2}
                    max={60}
                    value={config.replyDelaySec}
                    onChange={(e) => setConfig((c) => ({ ...c, replyDelaySec: Number(e.target.value) }))}
                  />
                </label>

                <label style={{ display: 'grid', gap: '4px' }}>
                  <span>Base URL (Groq / OpenAI compatible)</span>
                  <input
                    type="url"
                    value={config.aiBaseUrl}
                    onChange={(e) => setConfig((c) => ({ ...c, aiBaseUrl: e.target.value }))}
                    placeholder="https://api.groq.com/openai/v1"
                  />
                </label>

                <label style={{ display: 'grid', gap: '4px' }}>
                  <span>Modelo IA</span>
                  <input
                    type="text"
                    value={config.aiModel}
                    onChange={(e) => setConfig((c) => ({ ...c, aiModel: e.target.value }))}
                    placeholder="qwen/qwen3.8-27b"
                  />
                </label>

                <label style={{ display: 'grid', gap: '4px' }}>
                  <span>
                    Groq API Key {config.hasGroqKey ? '(configurada ✓)' : '(opcional)'}
                  </span>
                  <input
                    type="password"
                    value={groqKeyInput}
                    onChange={(e) => setGroqKeyInput(e.target.value)}
                    placeholder={config.hasGroqKey ? '••••••••••••' : 'gsk_...'}
                  />
                </label>

                <label style={{ display: 'grid', gap: '4px' }}>
                  <span>
                    Gemini API Key {config.hasGeminiKey ? '(configurada ✓)' : '(opcional)'}
                  </span>
                  <input
                    type="password"
                    value={geminiKeyInput}
                    onChange={(e) => setGeminiKeyInput(e.target.value)}
                    placeholder={config.hasGeminiKey ? '••••••••••••' : 'AIza...'}
                  />
                </label>

                <label style={{ display: 'grid', gap: '4px' }}>
                  <span>
                    OpenAI API Key {config.hasOpenaiKey ? '(configurada ✓)' : '(opcional)'}
                  </span>
                  <input
                    type="password"
                    value={openaiKeyInput}
                    onChange={(e) => setOpenaiKeyInput(e.target.value)}
                    placeholder={config.hasOpenaiKey ? '••••••••••••' : 'sk-...'}
                  />
                </label>
              </div>

              <label style={{ display: 'grid', gap: '4px', fontSize: '13px' }}>
                <span>Indicaciones extra para la IA (fechas, cambios o reglas adicionales)</span>
                <textarea
                  rows={2}
                  value={config.customContext}
                  onChange={(e) => setConfig((c) => ({ ...c, customContext: e.target.value }))}
                  placeholder="Ej: Si preguntan por Computación I, indicar que también aplica el mismo monto S/ 120.00."
                />
              </label>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                  <input
                    type="checkbox"
                    checked={config.includeMatchedSuficiencia}
                    onChange={(e) =>
                      setConfig((c) => ({ ...c, includeMatchedSuficiencia: e.target.checked }))
                    }
                  />
                  <span>Incluir también chats vinculados del padrón/envíos aunque no tengan etiqueta sincronizada</span>
                </label>
                <button type="submit" className="btn-small btn-primary" disabled={savingConfig}>
                  {savingConfig ? 'Guardando…' : 'Guardar configuración'}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Bandeja dividida: Lista de chats (izq) + Hilo y Copiloto IA (der) */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(290px, 370px) 1fr',
            gap: '14px',
            flex: 1,
            minHeight: 0,
            alignItems: 'stretch',
          }}
        >
          {/* Lista de conversaciones */}
          <section
            className="panel"
            style={{
              padding: '14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              height: '100%',
              minHeight: 0,
              overflow: 'hidden',
            }}
          >
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn-small ${labelFilter === 'SUFICIENCIA' ? 'btn-primary' : 'btn-quiet'}`}
                onClick={() => setLabelFilter('SUFICIENCIA')}
              >
                <Tag size={13} />
                <span>SUFICIENCIA</span>
              </button>
              <button
                type="button"
                className={`btn-small ${labelFilter === 'ALL' ? 'btn-primary' : 'btn-quiet'}`}
                onClick={() => setLabelFilter('ALL')}
              >
                <span>Todos</span>
              </button>
              {labels
                .filter((l) => l.name.toUpperCase() !== 'SUFICIENCIA')
                .map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    className={`btn-small ${labelFilter === l.name ? 'btn-primary' : 'btn-quiet'}`}
                    onClick={() => setLabelFilter(l.name)}
                  >
                    <span>
                      {l.name} ({l.count})
                    </span>
                  </button>
                ))}
            </div>

            <div style={{ position: 'relative' }}>
              <Search
                size={15}
                style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }}
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar estudiante, número o resumen…"
                style={{ width: '100%', paddingLeft: '32px' }}
              />
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                overflowY: 'auto',
                flex: 1,
                minHeight: 0,
                paddingRight: '4px',
              }}
            >
              {chats.length === 0 ? (
                <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: '13px', color: 'var(--muted)' }}>
                  No hay chats registrados aún en <strong>{labelFilter === 'ALL' ? 'Todos' : labelFilter}</strong>.
                  Cuando los estudiantes respondan por WhatsApp aparecerán aquí con su resumen IA.
                </div>
              ) : (
                chats.map((chat) => {
                  const isSelected = selectedJid === chat.jid;
                  return (
                    <div
                      key={chat.jid}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectChat(chat)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectChat(chat);
                        }
                      }}
                      style={{
                        textAlign: 'left',
                        padding: '11px 12px',
                        borderRadius: '10px',
                        border: isSelected ? '1.5px solid var(--brand-2)' : '1px solid var(--line)',
                        background: isSelected ? 'var(--surface-tint)' : 'var(--surface)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                        flexShrink: 0,
                        width: '100%',
                        boxSizing: 'border-box',
                        cursor: 'pointer',
                        transition: 'border-color 0.15s ease, background-color 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px' }}>
                        <strong
                          style={{
                            fontSize: '13.5px',
                            color: 'var(--ink)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {chat.name}
                        </strong>
                        <span style={{ fontSize: '11px', color: 'var(--muted)', flexShrink: 0 }}>
                          {formatChatListTime(chat.lastMessageAt)}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        {chat.seguimientoEstado && (() => {
                          const est = SEGUIMIENTO_ESTADOS.find((e) => e.value === chat.seguimientoEstado);
                          if (!est) return null;
                          return (
                            <span
                              style={{
                                fontSize: '10.5px',
                                fontWeight: 600,
                                padding: '2px 7px',
                                borderRadius: '999px',
                                background: est.bg,
                                color: est.color,
                              }}
                            >
                              {est.label}
                            </span>
                          );
                        })()}
                        {chat.curso && (
                          <span style={{ fontSize: '11px', color: 'var(--muted)' }}>{chat.curso}</span>
                        )}
                        {chat.phone && chat.name !== `+${chat.phone}` && (
                          <span style={{ fontSize: '11px', color: 'var(--muted)' }}>+{chat.phone}</span>
                        )}
                        {chat.unreadCount > 0 && (
                          <span
                            style={{
                              marginLeft: 'auto',
                              fontSize: '11px',
                              fontWeight: 700,
                              padding: '1px 7px',
                              borderRadius: '999px',
                              background: 'var(--brand-2)',
                              color: '#fff',
                            }}
                          >
                            {chat.unreadCount}
                          </span>
                        )}
                      </div>

                      <p
                        style={{
                          margin: 0,
                          fontSize: '12px',
                          color: 'var(--muted)',
                          lineHeight: 1.4,
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }}
                      >
                        {chat.lastMessageText || 'Sin mensajes recientes'}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Detalle de chat + Respuesta */}
          <section
            className="panel"
            style={{
              padding: '16px 18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              height: '100%',
              minHeight: 0,
              overflow: 'hidden',
            }}
          >
            {!activeChat ? (
              <div
                style={{
                  display: 'grid',
                  placeItems: 'center',
                  textAlign: 'center',
                  padding: '48px 20px',
                  color: 'var(--muted)',
                  fontSize: '14px',
                }}
              >
                <div style={{ maxWidth: '380px', display: 'grid', gap: '8px', justifyItems: 'center' }}>
                  <Bot size={28} />
                  <strong>Selecciona un chat para ver el resumen IA</strong>
                  <span>
                    Cada mensaje entrante de tus chats etiquetados como <strong>SUFICIENCIA</strong> se analiza automáticamente con las reglas del Examen de Suficiencia USS.
                  </span>
                </div>
              </div>
            ) : (
              <>
                {/* Cabecera profesional del estudiante */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '12px',
                    paddingBottom: '12px',
                    borderBottom: '1px solid var(--line)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 260px' }}>
                    <div
                      aria-hidden="true"
                      style={{
                        width: '42px',
                        height: '42px',
                        borderRadius: '999px',
                        background: 'var(--brand-2)',
                        color: '#ffffff',
                        display: 'grid',
                        placeItems: 'center',
                        fontWeight: 700,
                        fontSize: '14px',
                        flexShrink: 0,
                        letterSpacing: '0.02em',
                      }}
                    >
                      {getInitials(activeChat.name)}
                    </div>

                    <div style={{ minWidth: 0, display: 'grid', gap: '4px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <h2
                          style={{
                            margin: 0,
                            fontSize: '16px',
                            lineHeight: 1.2,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {activeChat.name}
                        </h2>
                        {activeChat.curso && (
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 600,
                              padding: '2px 8px',
                              borderRadius: '999px',
                              background: 'var(--surface-tint)',
                              color: 'var(--brand-2)',
                            }}
                          >
                            {activeChat.curso}
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '12px', color: 'var(--muted)' }}>
                        <span>+{activeChat.phone || activeChat.jid}</span>
                        {activeChat.phone && (
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(activeChat.phone);
                              state.addToast('Número copiado', 'info');
                            }}
                            title="Copiar número"
                            style={{
                              minHeight: 'auto',
                              padding: '2px 5px',
                              border: '1px solid var(--line)',
                              borderRadius: '6px',
                              fontSize: '11px',
                              color: 'var(--muted)',
                            }}
                          >
                            <Copy size={11} />
                          </button>
                        )}
                        {activeChat.codigo && <span>· Cód. {activeChat.codigo}</span>}
                        {activeChat.escuela && <span>· {activeChat.escuela}</span>}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <select
                      aria-label="Estado en Seguimiento USS"
                      value={activeChat.seguimientoEstado || ''}
                      disabled={updatingEstado}
                      onChange={(e) => handleUpdateEstado(e.target.value)}
                      style={{
                        fontSize: '12.5px',
                        fontWeight: 600,
                        padding: '6px 10px',
                        borderRadius: '8px',
                        border: '1px solid var(--line-strong)',
                        background: 'var(--surface)',
                      }}
                    >
                      <option value="" disabled>
                        Estado Seguimiento USS…
                      </option>
                      {SEGUIMIENTO_ESTADOS.map((est) => (
                        <option key={est.value} value={est.value}>
                          {est.label}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      className={`btn-small ${activeChat.manualSuficiencia ? 'btn-primary' : 'btn-quiet'}`}
                      onClick={handleToggleSuficienciaTag}
                    >
                      <Tag size={14} />
                      <span>{activeChat.manualSuficiencia ? 'SUFICIENCIA' : 'Etiquetar'}</span>
                    </button>

                    <button
                      type="button"
                      className="btn-small btn-quiet"
                      onClick={handleCloseChat}
                      title="Cerrar chat (Esc)"
                      aria-label="Cerrar chat (Esc)"
                    >
                      <X size={15} />
                      <span>Esc</span>
                    </button>
                  </div>
                </div>

                {/* Historial de mensajes (más antiguo arriba, más reciente abajo) */}
                <div
                  ref={messagesContainerRef}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    flex: 1,
                    minHeight: 0,
                    overflowY: 'auto',
                    padding: '12px',
                    borderRadius: '10px',
                    background: 'var(--surface-soft)',
                    border: '1px solid var(--line)',
                  }}
                >
                  <div style={{ flex: '1 1 auto' }} />
                  {sortedMessages.map((m, idx) => {
                    const prevDay = idx > 0 ? getDayKey(sortedMessages[idx - 1].timestamp) : '';
                    const currDay = getDayKey(m.timestamp);
                    const showDate = Boolean(currDay && currDay !== prevDay);
                    return (
                      <React.Fragment key={m.id || `${m.timestamp}_${idx}`}>
                        {showDate && (
                          <div style={{ alignSelf: 'center', margin: '6px 0 2px', flexShrink: 0 }}>
                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: 600,
                                color: 'var(--muted)',
                                background: 'var(--surface)',
                                border: '1px solid var(--line)',
                                borderRadius: '999px',
                                padding: '2px 10px',
                              }}
                            >
                              {formatDateSeparator(m.timestamp)}
                            </span>
                          </div>
                        )}
                        <div
                          style={{
                            alignSelf: m.fromMe ? 'flex-end' : 'flex-start',
                            maxWidth: '82%',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: m.fromMe ? 'flex-end' : 'flex-start',
                            gap: '4px',
                            flexShrink: 0,
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '6px',
                              flexDirection: m.fromMe ? 'row-reverse' : 'row',
                            }}
                          >
                            <div
                              style={{
                                padding: '8px 12px',
                                borderRadius: '10px',
                                background: m.fromMe ? 'var(--brand-2)' : 'var(--surface)',
                                color: m.fromMe ? '#ffffff' : 'var(--ink)',
                                border: m.fromMe ? 'none' : '1px solid var(--line)',
                                fontSize: '13px',
                                lineHeight: 1.4,
                                whiteSpace: 'pre-wrap',
                              }}
                            >
                              {m.deleted ? (
                                <em style={{ opacity: 0.75 }}>🚫 Mensaje eliminado</em>
                              ) : (
                                <div>
                                  {m.mediaUrl && (m.mediaType === 'video' ? (
                                    <video
                                      controls
                                      src={`${wspServerUrl}${m.mediaUrl}`}
                                      style={{
                                        maxWidth: '260px',
                                        maxHeight: '240px',
                                        borderRadius: '8px',
                                        display: 'block',
                                        marginBottom: m.text ? '6px' : '0',
                                      }}
                                    />
                                  ) : m.mediaType === 'audio' ? (
                                    <audio
                                      controls
                                      src={`${wspServerUrl}${m.mediaUrl}`}
                                      style={{ maxWidth: '250px', display: 'block', marginBottom: m.text ? '6px' : '0' }}
                                    />
                                  ) : m.mediaType === 'document' ? (
                                    <a
                                      href={`${wspServerUrl}${m.mediaUrl}?download=1`}
                                      target="_blank"
                                      rel="noreferrer"
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '8px',
                                        padding: '8px 10px',
                                        borderRadius: '8px',
                                        background: m.fromMe ? 'rgba(255,255,255,0.14)' : 'var(--surface-soft)',
                                        color: m.fromMe ? '#ffffff' : 'var(--ink)',
                                        textDecoration: 'none',
                                        fontWeight: 600,
                                        fontSize: '12.5px',
                                        marginBottom: m.text ? '6px' : '0',
                                      }}
                                    >
                                      <FileText size={16} />
                                      <span>{m.fileName || 'Documento adjunto'}</span>
                                    </a>
                                  ) : (
                                    <a href={`${wspServerUrl}${m.mediaUrl}`} target="_blank" rel="noreferrer">
                                      <img
                                        src={`${wspServerUrl}${m.mediaUrl}`}
                                        alt={m.fileName || 'Imagen adjunta de WhatsApp'}
                                        style={{
                                          maxWidth: m.mediaType === 'sticker' ? '140px' : '250px',
                                          maxHeight: '260px',
                                          borderRadius: '8px',
                                          display: 'block',
                                          marginBottom: m.text && m.text !== '[Imagen adjunta]' ? '6px' : '0',
                                        }}
                                      />
                                    </a>
                                  ))}
                                  {(!m.mediaUrl || (m.text && m.text !== '[Imagen adjunta]')) && m.text}
                                </div>
                              )}
                              <div
                                style={{
                                  fontSize: '10.5px',
                                  opacity: 0.78,
                                  marginTop: '4px',
                                  textAlign: 'right',
                                }}
                              >
                                {m.autoReplied ? 'Auto IA · ' : ''}
                                {formatTime(m.timestamp)}
                              </div>
                            </div>

                            {!m.deleted && serverStatus === 'connected' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setReactionPickerMsgId((prev) => (prev === m.id ? null : m.id))
                                }
                                title="Reaccionar al mensaje"
                                aria-label="Reaccionar al mensaje"
                                style={{
                                  minHeight: '28px',
                                  padding: '4px 6px',
                                  borderRadius: '999px',
                                  border: '1px solid var(--line)',
                                  background: 'var(--surface)',
                                  color: 'var(--muted)',
                                  flexShrink: 0,
                                }}
                              >
                                <SmilePlus size={14} />
                              </button>
                            )}
                          </div>

                          {reactionPickerMsgId === m.id && (
                            <div
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '4px 8px',
                                borderRadius: '999px',
                                background: 'var(--surface)',
                                border: '1px solid var(--line-strong)',
                                boxShadow: '0 4px 14px rgba(0,0,0,0.12)',
                              }}
                            >
                              {QUICK_REACTIONS.map((em) => {
                                const isMine = (m.reactions || []).some((r) => r.fromMe && r.emoji === em);
                                return (
                                  <button
                                    key={em}
                                    type="button"
                                    onClick={() => handleSendReaction(m, em)}
                                    style={{
                                      minHeight: '28px',
                                      padding: '2px 6px',
                                      fontSize: '15px',
                                      borderRadius: '999px',
                                      border: isMine ? '1px solid var(--brand-2)' : '1px solid transparent',
                                      background: isMine ? 'var(--surface-tint)' : 'transparent',
                                    }}
                                  >
                                    {em}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {Array.isArray(m.reactions) && m.reactions.length > 0 && (
                            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                              {Object.entries(
                                m.reactions.reduce<Record<string, { count: number; mine: boolean }>>((acc, r) => {
                                  if (!r.emoji) return acc;
                                  const prev = acc[r.emoji] || { count: 0, mine: false };
                                  acc[r.emoji] = { count: prev.count + 1, mine: prev.mine || Boolean(r.fromMe) };
                                  return acc;
                                }, {}),
                              ).map(([emoji, info]) => (
                                <button
                                  key={emoji}
                                  type="button"
                                  onClick={() => serverStatus === 'connected' && handleSendReaction(m, emoji)}
                                  title={info.mine ? 'Clic para quitar tu reacción' : 'Clic para reaccionar'}
                                  style={{
                                    minHeight: '22px',
                                    padding: '1px 7px',
                                    fontSize: '12px',
                                    borderRadius: '999px',
                                    border: info.mine ? '1px solid var(--brand-2)' : '1px solid var(--line)',
                                    background: info.mine ? 'var(--surface-tint)' : 'var(--surface)',
                                  }}
                                >
                                  {emoji}
                                  {info.count > 1 ? ` ${info.count}` : ''}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </React.Fragment>
                    );
                  })}
                </div>

                {/* Compositor de respuesta y adjuntos */}
                <div style={{ display: 'grid', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                    <label style={{ fontSize: '13px', fontWeight: 600 }}>Respuesta sugerida / manual</label>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,video/*,audio/*"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          if (e.target.files) readFilesAsAttachments(e.target.files);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        className="btn-small btn-quiet"
                        onClick={() => fileInputRef.current?.click()}
                        title="Adjuntar imágenes, PDFs, documentos o audios (también puedes pegar imágenes con Ctrl+V)"
                      >
                        <Paperclip size={13} />
                        <span>Adjuntar archivos</span>
                      </button>

                      <button
                        type="button"
                        className="btn-small btn-quiet"
                        onClick={handleReanalyze}
                        disabled={analyzing}
                        title="Lee los últimos mensajes del chat y genera una respuesta con IA"
                      >
                        <Sparkles size={13} />
                        <span>
                          {analyzing
                            ? 'Generando…'
                            : replyDraft
                              ? 'Generar otra respuesta IA'
                              : 'Generar respuesta IA'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {attachments.length > 0 && (
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      {attachments.map((att) => (
                        <div
                          key={att.id}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '4px 8px',
                            borderRadius: '8px',
                            border: '1px solid var(--line-strong)',
                            background: 'var(--surface-soft)',
                            fontSize: '12px',
                          }}
                        >
                          {att.mimetype.startsWith('image/') ? (
                            <img
                              src={att.dataUrl}
                              alt={att.name}
                              style={{ width: '24px', height: '24px', objectFit: 'cover', borderRadius: '4px' }}
                            />
                          ) : (
                            <FileText size={14} />
                          )}
                          <span style={{ maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {att.name}
                          </span>
                          <span style={{ color: 'var(--muted)', fontSize: '11px' }}>{formatFileSize(att.size)}</span>
                          <button
                            type="button"
                            onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                            aria-label={`Quitar ${att.name}`}
                            style={{ minHeight: 'auto', padding: '2px', border: 'none', background: 'transparent' }}
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Selector rápido de Curso + Carrera para introducción de temario */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      flexWrap: 'wrap',
                      padding: '6px 10px',
                      borderRadius: '8px',
                      background: 'var(--surface-soft)',
                      border: '1px solid var(--line)',
                      fontSize: '12px',
                    }}
                  >
                    <span style={{ fontWeight: 600, color: 'var(--muted)' }}>Temario:</span>
                    {(['Computación II', 'Computación III'] as SuficienciaCurso[]).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => {
                          setSelectedCurso(c);
                          if (selectedCarrera) {
                            setReplyDraft(buildTemarioIntroTemplate(activeChat.name, c, selectedCarrera));
                          }
                        }}
                        style={{
                          minHeight: '26px',
                          padding: '2px 8px',
                          fontSize: '11.5px',
                          borderRadius: '6px',
                          border: selectedCurso === c ? '1px solid var(--brand-2)' : '1px solid var(--line)',
                          background: selectedCurso === c ? 'var(--brand-2)' : 'var(--surface)',
                          color: selectedCurso === c ? '#ffffff' : 'var(--ink)',
                        }}
                      >
                        {c === 'Computación II' ? 'Comp. II' : 'Comp. III'}
                      </button>
                    ))}
                    <span style={{ color: 'var(--line-strong)' }}>|</span>
                    {CARRERAS_SUFICIENCIA.map((car) => (
                      <button
                        key={car.key}
                        type="button"
                        onClick={() => {
                          setSelectedCarrera(car.key);
                          setReplyDraft(buildTemarioIntroTemplate(activeChat.name, selectedCurso, car.key));
                        }}
                        style={{
                          minHeight: '26px',
                          padding: '2px 8px',
                          fontSize: '11.5px',
                          borderRadius: '6px',
                          border: selectedCarrera === car.key ? '1px solid var(--brand-2)' : '1px solid var(--line)',
                          background: selectedCarrera === car.key ? 'var(--surface-tint)' : 'var(--surface)',
                          color: selectedCarrera === car.key ? 'var(--brand-2)' : 'var(--ink)',
                        }}
                      >
                        {car.label}
                      </button>
                    ))}
                  </div>

                  <textarea
                    rows={3}
                    value={replyDraft}
                    onChange={(e) => setReplyDraft(e.target.value)}
                    onPaste={handlePasteInComposer}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                        e.preventDefault();
                        handleSendReply();
                      }
                    }}
                    placeholder="Escribe o pega una imagen (Ctrl+V). Ctrl+Enter para enviar…"
                    style={{ width: '100%', fontSize: '13.5px', lineHeight: 1.45 }}
                  />

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                    <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px' }}>
                        <input
                          type="checkbox"
                          checked={attachGuide}
                          onChange={(e) => setAttachGuide(e.target.checked)}
                        />
                        <span>Adjuntar afiche y guía de pago en Campus USS</span>
                      </label>

                      {selectedCarrera && (
                        <label
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: 'var(--brand-2)' }}
                          title="Enviar el temario completo solo si el estudiante ya pagó los S/ 120.00"
                        >
                          <input
                            type="checkbox"
                            checked={attachTemario}
                            onChange={(e) => setAttachTemario(e.target.checked)}
                          />
                          <span>
                            Adjuntar temario ({selectedCurso === 'Computación II' ? 'Comp. II' : 'Comp. III'} ·{' '}
                            {CARRERAS_SUFICIENCIA.find((c) => c.key === selectedCarrera)?.label})
                          </span>
                        </label>
                      )}
                    </div>

                    <button
                      type="button"
                      className="btn-small btn-primary"
                      onClick={handleSendReply}
                      disabled={sendingReply || serverStatus !== 'connected'}
                    >
                      <Send size={14} />
                      <span>{sendingReply ? 'Enviando…' : 'Enviar por WhatsApp'}</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </StudioShell>
  );
};
