import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Image as ImageIcon, Pencil, Users } from 'lucide-react';
import {
  DEFAULT_ASSETS,
  BATCH_DELAY_MS,
  DEFAULT_BATCH_SETTINGS,
  DEFAULT_BODY_HTML,
  DEFAULT_CALL_SCRIPTS,
  DEFAULT_CONNECTION,
  DEFAULT_EXAM_VARIABLES,
  DEFAULT_SIGNATURE,
  DEFAULT_SUBJECT,
  SAMPLE_PREVIEW_STUDENT,
} from '../lib/defaults';
import {
  fetchSheetTabs,
  fetchStudentsFromSheet,
  sendEmailViaAppsScript,
  validateEmailAssetsRemote,
} from '../lib/appsScript';
import { isValidEmail, legacyMarkdownToHtml, renderEmail } from '../lib/emailEngine';
import {
  connectGmail,
  disconnectGmail,
  getThreadReplyInfo,
  GmailAuthError,
  readStoredToken,
  resolveGoogleClientId,
  type GmailToken,
} from '../lib/gmailApi';
import { sendEmailViaGmail, validateGmailPayload } from '../lib/gmailSender';
import {
  checkRecentSends,
  getSentToday,
  incrementSentToday,
  logEmailSend,
  reportReply,
} from '../lib/auditLog';
import { downloadStudentsCsvReport, parseStudentsFile } from '../lib/excelParser';
import {
  estimateDataUrlBytes,
  readFileAsDataUrl,
  sanitizeCid,
  sanitizeFilename,
} from '../lib/imageUtils';
import {
  clearAllAssetBinaries,
  deleteAssetBinary,
  loadAssetBinary,
  readJsonStorage,
  readLegacyString,
  saveAssetBinary,
  writeJsonStorage,
} from '../lib/storage';
import type {
  AssetPlacement,
  BatchSettings,
  CallScriptItem,
  ConnectionConfig,
  EmailAsset,
  ExamVariable,
  MediaPreset,
  SendChannel,
  SendRunState,
  SheetTab,
  SignatureConfig,
  Student,
  StudentStatus,
  ThemeMode,
  ToastItem,
} from '../lib/types';
import { authService, type AuthSession, type AuthUser } from '../lib/authService';
import { importFlyerToEstudiantes, isAllowedFlyerOrigin, isFlyerMessage } from '../lib/flyerImport';
import {
  MODULE_DEF,
  SUBMODULES,
  isModuleKey,
  isConfigSubmodule,
  isStudioSubmodule,
  isValidSubmodule,
  workspaceOf,
  type ModuleKey,
  type Workspace,
  type SubmoduleKey,
} from '../lib/navigation';
import { AdminSidebar } from './AdminSidebar';
import { CallScriptsPanel } from './CallScriptsPanel';
import { ExcelAtributosPanel } from './ExcelAtributosPanel';
import { CodeGsModal } from './CodeGsModal';
import { ConfigDrawer, type ConfigTab } from './ConfigDrawer';
import { EmailComposer } from './EmailComposer';
import { ImageEditorModal } from './ImageEditorModal';
import { LoginPage } from './LoginPage';
import { StudentPanel } from './StudentPanel';
import { TopBar } from './TopBar';

const SIGNATURE_LOGO_DB_KEY = '__signature_logo__';

const IDLE_RUN: SendRunState = { phase: 'idle', countdownSec: 0, batchIndex: 0, batchCount: 0 };

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

const clampInt = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

function sanitizeBatchSettings(raw: Partial<BatchSettings>): BatchSettings {
  const d = DEFAULT_BATCH_SETTINGS;
  const delayMinSec = clampInt(raw.delayMinSec, 0, 120, d.delayMinSec);
  return {
    batchSize: clampInt(raw.batchSize, 1, 500, d.batchSize),
    delayMinSec,
    delayMaxSec: Math.max(delayMinSec, clampInt(raw.delayMaxSec, 0, 300, d.delayMaxSec)),
    batchPauseMin: clampInt(raw.batchPauseMin, 0, 120, d.batchPauseMin),
    dailyLimit: clampInt(raw.dailyLimit, 1, 2000, d.dailyLimit),
    checkRecentHours: clampInt(raw.checkRecentHours, 0, 720, d.checkRecentHours),
  };
}

const DEMO_STUDENTS: Student[] = [
  SAMPLE_PREVIEW_STUDENT,
  {
    SOURCE_ROW: 3,
    SHEET_ROW: null,
    NOMBRE: 'Carlos Eduardo Mendoza Díaz',
    CODIGO: '0020208741',
    ESCUELA: 'Arquitectura',
    CORREO_INSTITUCIONAL: 'mendozadiaz@uss.edu.pe',
  },
  {
    SOURCE_ROW: 4,
    SHEET_ROW: null,
    NOMBRE: 'Lucía Alejandra Torres Ríos',
    CODIGO: '0020221930',
    ESCUELA: 'Ingeniería Civil',
    CORREO_INSTITUCIONAL: 'torresrios@uss.edu.pe',
  },
  {
    SOURCE_ROW: 5,
    SHEET_ROW: null,
    NOMBRE: 'Diego Armando Paredes León',
    CODIGO: '0020196402',
    ESCUELA: 'Ingeniería Mecánica Eléctrica',
    CORREO_INSTITUCIONAL: '',
  },
];

export type StudioTabKey = 'students' | 'compose' | 'media' | 'preview';

function buildSignatureFromUser(
  user: AuthUser,
  savedPartial?: Partial<SignatureConfig>,
  logoDataUrl?: string
): SignatureConfig {
  return {
    ...DEFAULT_SIGNATURE,
    ...savedPartial,
    name: savedPartial?.name || user.name || DEFAULT_SIGNATURE.name,
    role: savedPartial?.role || user.role || DEFAULT_SIGNATURE.role,
    department: savedPartial?.department || user.department || DEFAULT_SIGNATURE.department,
    email: savedPartial?.email || user.email || DEFAULT_SIGNATURE.email,
    phone: savedPartial?.phone || user.phone || DEFAULT_SIGNATURE.phone,
    socials:
      Array.isArray(savedPartial?.socials) && savedPartial.socials.length > 0
        ? savedPartial.socials
        : DEFAULT_SIGNATURE.socials,
    logoDataUrl: logoDataUrl || undefined,
  };
}

interface StudioWorkspaceProps {
  workspace: Workspace;
  onSwitchWorkspace: (next: Workspace) => void;
  /** Aviso al llegar desde el generador de flyers. */
  flyerNotice?: string | null;
}

/**
 * Cada módulo es un espacio propio: «Envío de correos masivos» sigue con Apps
 * Script como siempre; «Envío de correos a estudiantes» usa Gmail (OAuth) y
 * guarda su contenido aparte (claves con prefijo est_), vacío al empezar.
 * Cambiar de módulo vuelve a montar el espacio con lo suyo.
 */
export const EmailStudioApp: React.FC = () => {
  const [workspace, setWorkspace] = useState<Workspace>('masivos');
  /** Abierto desde el generador de flyers: se espera la imagen antes de montar. */
  const [flyerState, setFlyerState] = useState<'none' | 'waiting' | 'done' | 'failed'>('none');
  const [flyerTitle, setFlyerTitle] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const mod = params.get('modulo');
    if (isModuleKey(mod)) setWorkspace(workspaceOf(mod));
    if (params.get('desde') !== 'flyers' || !window.opener) return;

    const opener = window.opener as Window;
    setFlyerState('waiting');
    const cleanUrl = () => {
      params.delete('desde');
      window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
    };
    const timer = window.setTimeout(() => {
      window.removeEventListener('message', onMessage);
      cleanUrl();
      setFlyerState('failed');
    }, 30_000);
    const onMessage = async (event: MessageEvent) => {
      if (event.source !== opener || !isAllowedFlyerOrigin(event.origin) || !isFlyerMessage(event.data)) return;
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
      try {
        setFlyerTitle(await importFlyerToEstudiantes(event.data));
        opener.postMessage({ type: 'uss-flyer-recibido' }, event.origin);
        setWorkspace('estudiantes');
        setFlyerState('done');
      } catch {
        setFlyerState('failed');
      }
      cleanUrl();
    };
    window.addEventListener('message', onMessage);
    // El aviso no lleva datos: el generador responde solo a su propio origen de Correos
    opener.postMessage({ type: 'uss-correos-listo' }, '*');
    return () => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
    };
  }, []);

  if (flyerState === 'waiting') {
    return (
      <div className="flyer-receiving" role="status">
        <strong>Recibiendo el flyer…</strong>
        <span>La imagen se agregará al mensaje de «Envío de correos a estudiantes».</span>
      </div>
    );
  }

  return (
    <StudioWorkspace
      key={workspace}
      workspace={workspace}
      onSwitchWorkspace={setWorkspace}
      flyerNotice={
        flyerState === 'done'
          ? `${flyerTitle} agregado al mensaje. Escribe el asunto, carga los estudiantes y envía una prueba.`
          : flyerState === 'failed'
            ? 'No llegó la imagen del generador de flyers. Vuelve a pulsar «Enviar por correo a estudiantes».'
            : null
      }
    />
  );
};

const StudioWorkspace: React.FC<StudioWorkspaceProps> = ({ workspace, onSwitchWorkspace, flyerNotice }) => {
  const isEst = workspace === 'estudiantes';
  /** Clave de almacenamiento del contenido de este módulo. */
  const sk = (key: string) => (isEst ? `est_${key}` : key);
  const [session, setSession] = useState<AuthSession | null>(() => authService.getSession());
  const [hydrated, setHydrated] = useState(false);
  const [activeModule, setActiveModule] = useState<ModuleKey>('correos-masivos');
  const [activeSubmodule, setActiveSubmodule] = useState<SubmoduleKey>('suficiencia');
  const [studioTab, setStudioTab] = useState<StudioTabKey>('students');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [configTab, setConfigTab] = useState<ConfigTab>('signature');
  const [codeModalOpen, setCodeModalOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>('light');

  const [connection, setConnection] = useState<ConnectionConfig>(DEFAULT_CONNECTION);
  const [signature, setSignature] = useState<SignatureConfig>(DEFAULT_SIGNATURE);
  const [examVariables, setExamVariables] = useState<ExamVariable[]>(DEFAULT_EXAM_VARIABLES);
  const [subject, setSubject] = useState(DEFAULT_SUBJECT);
  const [bodyHtml, setBodyHtml] = useState(DEFAULT_BODY_HTML);
  const [customPlainText, setCustomPlainText] = useState<string | null>(null);
  const [assets, setAssets] = useState<EmailAsset[]>(DEFAULT_ASSETS);
  const [callScripts, setCallScripts] = useState<CallScriptItem[]>(DEFAULT_CALL_SCRIPTS);

  const [editingAssetId, setEditingAssetId] = useState<string | null>(null);

  const [sheetTabs, setSheetTabs] = useState<SheetTab[]>([]);
  const [selectedSheetGid, setSelectedSheetGid] = useState('');
  const [activeSheetGid, setActiveSheetGid] = useState('');
  const [loadingSheet, setLoadingSheet] = useState(false);

  const [students, setStudents] = useState<Student[]>([]);
  const [statuses, setStatuses] = useState<Record<number, StudentStatus>>({});
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [sourceTitle, setSourceTitle] = useState(
    workspace === 'estudiantes' ? 'Carga desde Excel o CSV' : 'Carga desde Google Sheets o Excel'
  );
  const [emptyMessage, setEmptyMessage] = useState(
    workspace === 'estudiantes'
      ? 'Sin destinatarios todavía. Sube un archivo Excel/CSV con los estudiantes.'
      : 'Pulsa “Leer Sheet”, sube un archivo Excel/CSV o carga datos de ejemplo para probar.'
  );

  const [sending, setSending] = useState(false);
  const stopSignalRef = useRef(false);
  const [progressValue, setProgressValue] = useState(0);
  const [progressMax, setProgressMax] = useState(1);
  const [progressText, setProgressText] = useState('Listo');

  const [assetsVerified, setAssetsVerified] = useState(false);
  const [verifyingAssets, setVerifyingAssets] = useState(false);
  const [testEmail, setTestEmail] = useState('');
  const [testStatus, setTestStatus] = useState('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [gmailToken, setGmailToken] = useState<GmailToken | null>(null);
  const gmailTokenRef = useRef<GmailToken | null>(null);
  const [gmailBusy, setGmailBusy] = useState(false);
  const [batchSettings, setBatchSettings] = useState<BatchSettings>(DEFAULT_BATCH_SETTINGS);
  const [runState, setRunState] = useState<SendRunState>(IDLE_RUN);
  const pauseSignalRef = useRef(false);
  const [campaign, setCampaign] = useState('');
  const [sentToday, setSentToday] = useState(0);
  const [verifyingReplies, setVerifyingReplies] = useState(false);
  /** Huella del correo con la que salió la última prueba correcta. */
  const [testedSignature, setTestedSignature] = useState<string | null>(null);
  /** Reloj de 30 s para refrescar los minutos que le quedan al token. */
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    gmailTokenRef.current = gmailToken;
  }, [gmailToken]);

  const addToast = useCallback((message: string, type: ToastItem['type'] = 'info', durationMs = 3600) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, durationMs);
  }, []);

  // Hydrate persisted state from localStorage + IndexedDB
  useEffect(() => {
    let active = true;

    const hydrate = async () => {
      const savedTheme = readJsonStorage<ThemeMode>(
        'theme',
        (readLegacyString('theme') as ThemeMode) || 'light'
      );
      setTheme(savedTheme);
      document.documentElement.dataset.theme = savedTheme;

      setSidebarCollapsed(readJsonStorage<boolean>('sidebarCollapsed', false));

      const params = new URLSearchParams(window.location.search);
      const reqMod = params.get('modulo');
      const reqSub = params.get('sub');
      const fallbackMod: ModuleKey = isEst ? 'correos-estudiantes' : 'correos-masivos';
      const resolvedMod: ModuleKey =
        isModuleKey(reqMod) && workspaceOf(reqMod) === workspace ? reqMod : fallbackMod;
      const resolvedSub: SubmoduleKey = isValidSubmodule(resolvedMod, reqSub)
        ? reqSub
        : MODULE_DEF[resolvedMod].defaultSubmodule;
      setActiveModule(resolvedMod);
      setActiveSubmodule(resolvedSub);

      const rawConn = readJsonStorage<Partial<ConnectionConfig>>('connection', {});
      const savedConn: ConnectionConfig = {
        webAppUrl: rawConn.webAppUrl?.trim() || readLegacyString('webAppUrl') || DEFAULT_CONNECTION.webAppUrl,
        sendKey: rawConn.sendKey?.trim() || readLegacyString('sendKey') || DEFAULT_CONNECTION.sendKey,
        senderName: rawConn.senderName?.trim() || readLegacyString('senderName') || DEFAULT_CONNECTION.senderName,
        googleClientId: rawConn.googleClientId?.trim() || '',
      };
      setConnection(savedConn);
      setGmailToken(readStoredToken());
      setBatchSettings(sanitizeBatchSettings(readJsonStorage<Partial<BatchSettings>>(sk('batchSettings'), {})));
      setCampaign(readJsonStorage<string>(sk('campaign'), ''));

      const activeSession = authService.getSession();
      setSession(activeSession);

      const sigStorageKey = activeSession ? `signature_${activeSession.user.id}` : 'signature';
      const savedSigPartial = readJsonStorage<Partial<SignatureConfig>>(sigStorageKey, {});
      const savedLogoBinary = await loadAssetBinary(SIGNATURE_LOGO_DB_KEY);
      const mergedSig: SignatureConfig = activeSession
        ? buildSignatureFromUser(activeSession.user, savedSigPartial, savedLogoBinary)
        : {
            ...DEFAULT_SIGNATURE,
            name: readLegacyString('signatureName') || DEFAULT_SIGNATURE.name,
            email: readLegacyString('signatureEmail') || DEFAULT_SIGNATURE.email,
            ...savedSigPartial,
            socials:
              Array.isArray(savedSigPartial.socials) && savedSigPartial.socials.length > 0
                ? savedSigPartial.socials
                : DEFAULT_SIGNATURE.socials,
            logoDataUrl: savedLogoBinary || undefined,
          };
      setSignature(mergedSig);

      if (isEst) {
        // Módulo nuevo: sin plantilla ni variables precargadas
        setExamVariables(readJsonStorage<ExamVariable[]>(sk('examVariables'), []));
        setSubject(readJsonStorage<string>(sk('subject'), ''));
        setBodyHtml(readJsonStorage<string>(sk('bodyHtml'), ''));
      } else {
      setExamVariables(readJsonStorage<ExamVariable[]>('examVariables', DEFAULT_EXAM_VARIABLES));
      setSubject(readJsonStorage<string>('subject', readLegacyString('subject') || DEFAULT_SUBJECT));

      const savedRichHtml = readJsonStorage<string | null>('bodyHtml', null);
      if (savedRichHtml) {
        setBodyHtml(savedRichHtml);
      } else {
        const prevTemplate = readJsonStorage<string | null>('template', null);
        setBodyHtml(prevTemplate ? legacyMarkdownToHtml(prevTemplate) : DEFAULT_BODY_HTML);
      }
      }

      setCustomPlainText(readJsonStorage<string | null>(sk('customPlainText'), null));
      setCallScripts(readJsonStorage<CallScriptItem[]>('callScripts', DEFAULT_CALL_SCRIPTS));
      setTestEmail(readJsonStorage<string>(sk('testEmail'), ''));

      const savedAssetsMeta = readJsonStorage<EmailAsset[]>(sk('assetsMeta'), isEst ? [] : DEFAULT_ASSETS);
      const hydratedAssets = await Promise.all(
        savedAssetsMeta.map(async (item) => {
          const binary = await loadAssetBinary(item.id);
          if (binary) {
            return {
              ...item,
              editedDataUrl: binary,
              sizeBytes: estimateDataUrlBytes(binary),
            };
          }
          return item;
        })
      );

      if (active) {
        setAssets(hydratedAssets);
        setHydrated(true);
      }
    };

    hydrate();
    return () => {
      active = false;
    };
  }, []);

  // Llegada desde el generador de flyers: se avisa una vez y se abre la redacción
  const flyerNoticeShownRef = useRef(false);
  useEffect(() => {
    if (!hydrated || !flyerNotice || flyerNoticeShownRef.current) return;
    flyerNoticeShownRef.current = true;
    const ok = !flyerNotice.startsWith('No llegó');
    addToast(flyerNotice, ok ? 'success' : 'error', 12_000);
    if (ok) setStudioTab('compose');
  }, [hydrated, flyerNotice, addToast]);

  // Measure built-in public media file sizes once so the payload meter is accurate
  useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;
    const unmeasured = assets.filter((a) => !a.sizeBytes && !a.editedDataUrl && a.sourceUrl);
    if (!unmeasured.length) return;

    Promise.all(
      unmeasured.map(async (asset) => {
        try {
          const resp = await fetch(asset.sourceUrl, { method: 'HEAD' });
          const len = Number(resp.headers.get('content-length') || 0);
          return { id: asset.id, bytes: len };
        } catch {
          return { id: asset.id, bytes: 0 };
        }
      })
    ).then((results) => {
      if (cancelled) return;
      const byId = new Map(results.filter((r) => r.bytes > 0).map((r) => [r.id, r.bytes]));
      if (byId.size === 0) return;
      setAssets((prev) =>
        prev.map((item) => (byId.has(item.id) ? { ...item, sizeBytes: byId.get(item.id) } : item))
      );
    });

    return () => {
      cancelled = true;
    };
  }, [hydrated, assets]);

  // Persist settings to localStorage (binaries stored in IndexedDB)
  useEffect(() => {
    if (!hydrated) return;
    writeJsonStorage('theme', theme);
    document.documentElement.dataset.theme = theme;
  }, [hydrated, theme]);

  useEffect(() => {
    if (!hydrated) return;
    writeJsonStorage('sidebarCollapsed', sidebarCollapsed);
  }, [hydrated, sidebarCollapsed]);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => !prev);
  }, []);

  // ⌘B / Ctrl+B toggles sidebar without interfering with bold inside inputs or the Word editor
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'b') {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) {
        return;
      }
      e.preventDefault();
      if (window.matchMedia('(min-width: 1024px)').matches) {
        toggleSidebarCollapsed();
      } else {
        setSidebarOpen((prev) => !prev);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [toggleSidebarCollapsed]);

  // Lock body scroll & close mobile drawer on Escape or resize to desktop
  useEffect(() => {
    if (!sidebarOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    const desktopMq = window.matchMedia('(min-width: 1024px)');
    const onResize = () => {
      if (desktopMq.matches) setSidebarOpen(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    desktopMq.addEventListener('change', onResize);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
      desktopMq.removeEventListener('change', onResize);
    };
  }, [sidebarOpen]);

  const syncNavigationUrl = (modKey: ModuleKey, subKey: SubmoduleKey) => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('modulo', modKey);
      url.searchParams.set('sub', subKey);
      window.history.replaceState({}, '', url);
    } catch {
      // Ignore history errors
    }
  };

  /** Otro módulo es otro espacio: se guarda la URL y se monta el suyo. */
  const switchWorkspaceIfNeeded = (modKey: ModuleKey, subKey: SubmoduleKey): boolean => {
    if (workspaceOf(modKey) === workspace) return false;
    if (sending) {
      addToast('Hay un envío en curso. Deténlo antes de cambiar de módulo.', 'error');
      return true;
    }
    setSidebarOpen(false);
    syncNavigationUrl(modKey, subKey);
    onSwitchWorkspace(workspaceOf(modKey));
    return true;
  };

  const handleSelectModule = (modKey: ModuleKey) => {
    const moduleDef = MODULE_DEF[modKey];
    if (switchWorkspaceIfNeeded(modKey, moduleDef.defaultSubmodule)) return;
    const nextSub = modKey === activeModule ? activeSubmodule : moduleDef.defaultSubmodule;
    setActiveModule(modKey);
    setActiveSubmodule(nextSub);
    setSidebarOpen(false);
    syncNavigationUrl(modKey, nextSub);
  };

  const handleSelectSubmodule = (modKey: ModuleKey, subKey: SubmoduleKey) => {
    if (switchWorkspaceIfNeeded(modKey, subKey)) return;
    setActiveModule(modKey);
    setActiveSubmodule(subKey);
    setSidebarOpen(false);
    syncNavigationUrl(modKey, subKey);
  };

  useEffect(() => {
    if (!hydrated) return;
    writeJsonStorage('connection', connection);
  }, [hydrated, connection]);

  useEffect(() => {
    if (!hydrated || !session) return;
    const { logoDataUrl: _omitLogo, ...sigMeta } = signature;
    writeJsonStorage(`signature_${session.user.id}`, sigMeta);
    if (signature.logoDataUrl) {
      saveAssetBinary(SIGNATURE_LOGO_DB_KEY, signature.logoDataUrl);
    } else {
      deleteAssetBinary(SIGNATURE_LOGO_DB_KEY);
    }
  }, [hydrated, session, signature]);

  useEffect(() => {
    if (!hydrated) return;
    writeJsonStorage(sk('examVariables'), examVariables);
  }, [hydrated, examVariables]);

  useEffect(() => {
    if (!hydrated) return;
    writeJsonStorage(sk('subject'), subject);
    writeJsonStorage(sk('bodyHtml'), bodyHtml);
    writeJsonStorage(sk('customPlainText'), customPlainText);
  }, [hydrated, subject, bodyHtml, customPlainText]);

  useEffect(() => {
    if (!hydrated) return;
    const metadataOnly = assets.map(({ editedDataUrl: _omit, ...rest }) => rest);
    writeJsonStorage(sk('assetsMeta'), metadataOnly);
  }, [hydrated, assets]);

  useEffect(() => {
    if (!hydrated) return;
    writeJsonStorage('callScripts', callScripts);
  }, [hydrated, callScripts]);

  useEffect(() => {
    if (!hydrated) return;
    writeJsonStorage(sk('testEmail'), testEmail);
  }, [hydrated, testEmail]);

  useEffect(() => {
    if (!hydrated) return;
    writeJsonStorage(sk('batchSettings'), batchSettings);
  }, [hydrated, batchSettings]);

  useEffect(() => {
    if (!hydrated) return;
    writeJsonStorage(sk('campaign'), campaign);
  }, [hydrated, campaign]);

  const loadStudentsForGid = useCallback(
    async (conn: ConnectionConfig, gid: string, silent = false) => {
      setLoadingSheet(true);
      try {
        const result = await fetchStudentsFromSheet(conn, gid);
        setActiveSheetGid(result.sheetGid);
        setStudents(result.students);
        setStatuses({});
        setSelected(new Set());
        setCurrentIndex(result.students.length > 0 ? 0 : -1);
        setSourceTitle(
          result.sheetName
            ? `Hoja activa: ${result.sheetName} · GID ${result.sheetGid}`
            : 'Hoja activa de Google Sheets'
        );
        setEmptyMessage(
          'No hay filas elegibles. Se muestran solo registros con Computación III en 0, estado pendiente y correo válido.'
        );
        setProgressValue(0);
        setProgressMax(Math.max(1, result.students.length));
        setProgressText('Listo');
        if (!silent) {
          addToast(`${result.students.length} estudiantes leídos desde Google Sheets.`, 'success');
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Error de conexión';
        setEmptyMessage(`No se pudo cargar la hoja: ${msg}`);
        addToast(`No se pudo cargar la hoja: ${msg}`, 'error');
      } finally {
        setLoadingSheet(false);
      }
    },
    [addToast]
  );

  const connectSheetOptions = useCallback(
    async (conn: ConnectionConfig, silent = false) => {
      if (!conn.webAppUrl.trim() || !conn.sendKey.trim()) return;
      setLoadingSheet(true);
      try {
        const { sheets, selectedSheetGid: defaultGid } = await fetchSheetTabs(conn);
        setSheetTabs(sheets);
        const savedGid = readJsonStorage<string>('sheetGid', readLegacyString('sheetGid') || '');
        const validGids = new Set(sheets.map((s) => s.gid));
        const chosen = validGids.has(savedGid) ? savedGid : defaultGid;
        setSelectedSheetGid(chosen);
        writeJsonStorage('sheetGid', chosen);
        await loadStudentsForGid(conn, chosen, silent);
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Error de red';
        setSheetTabs([]);
        setEmptyMessage(`No se pudo conectar con Google Sheets: ${msg}`);
        addToast(`No se pudieron cargar las pestañas: ${msg}`, 'error');
      } finally {
        setLoadingSheet(false);
      }
    },
    [addToast, loadStudentsForGid]
  );

  const didAutoConnectRef = useRef(false);
  useEffect(() => {
    // El módulo de estudiantes empieza vacío: no lee la hoja de suficiencia
    if (isEst || !hydrated || !session || didAutoConnectRef.current) return;
    didAutoConnectRef.current = true;
    connectSheetOptions(connection, true);
  }, [isEst, hydrated, session, connection, connectSheetOptions]);

  const handleLoginSuccess = async (nextSession: AuthSession) => {
    setSession(nextSession);
    didAutoConnectRef.current = false;
    const savedLogoBinary = await loadAssetBinary(SIGNATURE_LOGO_DB_KEY);
    const savedForUser = readJsonStorage<Partial<SignatureConfig>>(
      `signature_${nextSession.user.id}`,
      {}
    );
    setSignature(buildSignatureFromUser(nextSession.user, savedForUser, savedLogoBinary));
    addToast(`Bienvenido, ${nextSession.user.name}.`, 'success');
  };

  const handleLogout = () => {
    authService.logout();
    setSession(null);
    didAutoConnectRef.current = false;
    setSidebarOpen(false);
  };

  const previewStudent = students[currentIndex] || SAMPLE_PREVIEW_STUDENT;

  const renderedPreview = useMemo(
    () =>
      renderEmail({
        subject,
        bodyHtml,
        student: previewStudent,
        examVariables,
        signature,
        assets,
        preview: true,
        customPlainTextOverride: customPlainText,
      }),
    [subject, bodyHtml, previewStudent, examVariables, signature, assets, customPlainText]
  );

  const totalEstimatedBytes = useMemo(() => {
    const assetsBytes = assets
      .filter((item) => item.placement !== 'disabled')
      .reduce((acc, item) => acc + (item.sizeBytes || 0), 0);
    const sigLogoBytes =
      signature.showLogo && signature.logoDataUrl ? estimateDataUrlBytes(signature.logoDataUrl) : 0;
    return assetsBytes + sigLogoBytes;
  }, [assets, signature.showLogo, signature.logoDataUrl]);

  const invalidateVerification = useCallback((reason?: string) => {
    setAssetsVerified(false);
    if (reason) setTestStatus(reason);
  }, []);

  const handleUpdateConnection = (patch: Partial<ConnectionConfig>, reconnectSheets = false) => {
    const next = { ...connection, ...patch };
    setConnection(next);
    if (patch.webAppUrl !== undefined || patch.sendKey !== undefined) {
      invalidateVerification('Verifica las imágenes tras cambiar la conexión de Apps Script.');
    }
    if (reconnectSheets) {
      connectSheetOptions(next, false);
    }
  };

  const handleUpdateSignature = (patch: Partial<SignatureConfig>) => {
    setSignature((prev) => ({ ...prev, ...patch }));
    if (patch.logoDataUrl !== undefined || patch.showLogo !== undefined) {
      invalidateVerification('El logo de la firma cambió. Verifica antes de enviar.');
    }
  };

  const handleResetSignature = () => {
    const resetSig = session
      ? buildSignatureFromUser(session.user)
      : DEFAULT_SIGNATURE;
    setSignature(resetSig);
    deleteAssetBinary(SIGNATURE_LOGO_DB_KEY);
    addToast('Firma restaurada con los datos de tu sesión.', 'success');
  };

  const handleUpdateVariable = (key: string, value: string) => {
    setExamVariables((prev) => prev.map((item) => (item.key === key ? { ...item, value } : item)));
  };

  const handleAddVariable = (key: string, label: string, value: string) => {
    if (examVariables.some((item) => item.key === key)) {
      addToast(`La variable {${key}} ya existe.`, 'error');
      return;
    }
    setExamVariables((prev) => [...prev, { key, label, value }]);
    addToast(`Variable {${key}} agregada.`, 'success');
  };

  const handleRemoveVariable = (key: string) => {
    setExamVariables((prev) => prev.filter((item) => item.key !== key));
  };

  const handleResetVariables = () => {
    setExamVariables(DEFAULT_EXAM_VARIABLES);
    addToast('Variables del examen restauradas.', 'success');
  };

  const handleUpdateAsset = (id: string, patch: Partial<EmailAsset>) => {
    setAssets((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
    if (patch.placement !== undefined || patch.name !== undefined || patch.cid !== undefined) {
      invalidateVerification('Las imágenes cambiaron. Pulsa “Verificar imágenes sin enviar” antes de enviar.');
    }
  };

  const handleSaveEditedAsset = async (
    assetId: string,
    editedDataUrl: string,
    mimeType: string,
    sizeBytes: number
  ) => {
    await saveAssetBinary(assetId, editedDataUrl);
    setAssets((prev) =>
      prev.map((item) => {
        if (item.id !== assetId) return item;
        const nextExt = mimeType === 'image/jpeg' ? 'jpg' : 'png';
        const nextName =
          mimeType === 'image/jpeg' && item.name.endsWith('.png')
            ? item.name.replace(/\.png$/i, `.${nextExt}`)
            : item.name;
        return {
          ...item,
          editedDataUrl,
          mimeType,
          name: nextName,
          sizeBytes,
        };
      })
    );
    invalidateVerification('Imagen editada aplicada al correo. Verifica antes de enviar.');
    addToast('Imagen actualizada en el editor, correo y vista previa.', 'success');
  };

  const handleUploadAssetFiles = async (files: FileList | File[], placement: AssetPlacement) => {
    const fileList = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (!fileList.length) {
      addToast('Selecciona un archivo de imagen válido (PNG, JPG o WEBP).', 'error');
      return;
    }

    const existingCids = new Set(assets.map((a) => a.cid));
    const newAssets: EmailAsset[] = [];

    for (const file of fileList) {
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const baseName = file.name.replace(/\.[^.]+$/, '') || 'imagen';
        const cid = sanitizeCid(baseName, existingCids);
        existingCids.add(cid);
        const id = `asset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await saveAssetBinary(id, dataUrl);
        newAssets.push({
          id,
          cid,
          name: sanitizeFilename(file.name, 'png'),
          title: baseName.replace(/[-_]+/g, ' '),
          placement,
          sourceUrl: '',
          editedDataUrl: dataUrl,
          mimeType: file.type || 'image/png',
          alt: `Imagen: ${baseName}`,
          plainTextLabel: `[Imagen incluida: ${baseName}]`,
          widthPercent: 92,
          maxWidthPx: 920,
          align: 'center',
          rounded: true,
          border: false,
          sizeBytes: estimateDataUrlBytes(dataUrl),
        });
      } catch (error) {
        addToast(
          error instanceof Error ? error.message : 'No se pudo procesar la imagen.',
          'error'
        );
      }
    }

    if (newAssets.length > 0) {
      setAssets((prev) => [...prev, ...newAssets]);
      if (placement === 'inline') {
        const tokens = newAssets.map((a) => `<p>[[IMG:${a.cid}]]</p>`).join('');
        setBodyHtml((prev) => `${prev}${tokens}`);
      }
      invalidateVerification('Nueva imagen añadida. Verifica con Apps Script antes de enviar.');
      addToast(`${newAssets.length} imagen(es) agregada(s) al documento.`, 'success');
    }
  };

  const handleReplaceAssetFile = async (id: string, file: File) => {
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const sizeBytes = estimateDataUrlBytes(dataUrl);
      await saveAssetBinary(id, dataUrl);
      setAssets((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
              ...item,
              editedDataUrl: dataUrl,
              mimeType: file.type || 'image/png',
              sizeBytes,
            }
            : item
        )
      );
      invalidateVerification('Archivo de imagen reemplazado. Verifica antes de enviar.');
      addToast('Imagen reemplazada correctamente.', 'success');
    } catch {
      addToast('No se pudo leer el archivo seleccionado.', 'error');
    }
  };

  const handleRestoreAssetOriginal = async (id: string) => {
    await deleteAssetBinary(id);
    setAssets((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
            ...item,
            editedDataUrl: undefined,
            mimeType: 'image/png',
            sizeBytes: undefined,
          }
          : item
      )
    );
    invalidateVerification('Imagen restaurada a su versión original.');
    addToast('Se restauró la imagen original.', 'success');
  };

  const handleRemoveAsset = async (id: string) => {
    await deleteAssetBinary(id);
    setAssets((prev) => prev.filter((item) => item.id !== id));
    invalidateVerification('Se quitó una imagen del correo.');
  };

  const handleMoveAsset = (id: string, direction: 'up' | 'down') => {
    setAssets((prev) => {
      const idx = prev.findIndex((item) => item.id === id);
      if (idx < 0) return prev;
      const target = direction === 'up' ? idx - 1 : idx + 1;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleAddPreset = (preset: MediaPreset) => {
    const existingCids = new Set(assets.map((a) => a.cid));
    const cid = sanitizeCid(preset.cid, existingCids);
    const id = `asset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newAsset: EmailAsset = {
      id,
      cid,
      name: preset.name,
      title: preset.title,
      placement: preset.defaultPlacement,
      sourceUrl: preset.sourceUrl,
      mimeType: 'image/png',
      alt: preset.alt,
      plainTextLabel: preset.plainTextLabel,
      widthPercent: 92,
      maxWidthPx: 920,
      align: 'center',
      rounded: true,
      border: false,
    };
    setAssets((prev) => [...prev, newAsset]);
    invalidateVerification('Recurso de Galería USS agregado. Verifica antes de enviar.');
    addToast(`"${preset.title}" agregado. Pulsa “Ubicar en texto” para insertarlo en el documento.`, 'success');
  };

  const handleResetTemplateAndAssets = async () => {
    if (isEst) {
      // Solo borra lo de este módulo; la plantilla de masivos queda intacta
      await Promise.all(assets.map((a) => deleteAssetBinary(a.id)));
      setSubject('');
      setBodyHtml('');
      setCustomPlainText(null);
      setAssets([]);
      invalidateVerification('Contenido vaciado.');
      addToast('Asunto, cuerpo e imágenes de este módulo vaciados.', 'success');
      return;
    }
    await clearAllAssetBinaries();
    setSubject(DEFAULT_SUBJECT);
    setBodyHtml(DEFAULT_BODY_HTML);
    setCustomPlainText(null);
    setAssets(DEFAULT_ASSETS);
    invalidateVerification('Plantilla e imágenes restauradas a los valores iniciales.');
    addToast('Plantilla e imágenes predeterminadas restauradas.', 'success');
  };

  const handleUploadExcel = async (file: File) => {
    try {
      const result = await parseStudentsFile(file);
      setActiveSheetGid('');
      setStudents(result.students);
      setStatuses({});
      setSelected(new Set());
      setCurrentIndex(result.students.length > 0 ? 0 : -1);
      setSourceTitle(result.sourceLabel);
      setEmptyMessage('El archivo no contiene filas con nombre o correo reconocible.');
      setProgressValue(0);
      setProgressMax(Math.max(1, result.students.length));
      setProgressText('Listo');
      addToast(`${result.students.length} estudiantes cargados desde archivo.`, 'success');
    } catch (error) {
      addToast(
        error instanceof Error ? error.message : 'No se pudo leer el archivo Excel.',
        'error'
      );
    }
  };

  const handleLoadDemoStudents = () => {
    setActiveSheetGid('');
    setStudents(DEMO_STUDENTS);
    setStatuses({});
    setSelected(new Set([0, 1, 2]));
    setCurrentIndex(0);
    setSourceTitle('Estudiantes de ejemplo (modo demostración)');
    setProgressValue(0);
    setProgressMax(DEMO_STUDENTS.length);
    setProgressText('Listo');
    addToast('Se cargaron 4 estudiantes de ejemplo para probar la vista previa.', 'success');
  };

  const signatureLogoPayload = useMemo(
    () => ({ dataUrl: signature.logoDataUrl, showLogo: signature.showLogo }),
    [signature.logoDataUrl, signature.showLogo]
  );

  const sessionEmail = session?.user.email.toLowerCase() || '';
  const channel: SendChannel = isEst ? 'gmail_api' : 'apps_script';
  /** Cuenta desde la que sale el correo: la de Google conectada o, con Apps Script, la de la sesión. */
  const sendingAccount = channel === 'gmail_api' ? gmailToken?.email || '' : sessionEmail;

  const channelProblem = useMemo(() => {
    if (channel !== 'gmail_api') return null;
    if (!gmailToken) return 'Conecta tu cuenta de Google en Configuración antes de enviar.';
    if (sessionEmail && gmailToken.email !== sessionEmail) {
      return `La cuenta conectada (${gmailToken.email}) no es la de tu sesión (${sessionEmail}).`;
    }
    return null;
  }, [channel, gmailToken, sessionEmail]);

  const refreshSentToday = useCallback(() => setSentToday(getSentToday(sendingAccount)), [sendingAccount]);
  useEffect(() => {
    refreshSentToday();
  }, [refreshSentToday]);

  // El token de Google vence a la hora: se descarta al vencer para que la UI lo muestre
  useEffect(() => {
    if (!gmailToken) return;
    const ms = gmailToken.expiresAt - Date.now();
    const timer = window.setTimeout(() => setGmailToken(readStoredToken()), Math.max(0, ms) + 500);
    return () => window.clearTimeout(timer);
  }, [gmailToken]);

  const handleConnectGmail = async (forceConsent: boolean) => {
    setGmailBusy(true);
    try {
      const token = await connectGmail({
        clientId: resolveGoogleClientId(connection.googleClientId),
        hintEmail: sessionEmail || undefined,
        forceConsent,
      });
      setGmailToken(token);
      if (sessionEmail && token.email !== sessionEmail) {
        addToast(`Conectaste ${token.email}, que no es la cuenta de tu sesión. No se enviará nada desde ella.`, 'error');
      } else {
        addToast(`Gmail conectado: ${token.email}.`, 'success');
      }
    } catch (error) {
      addToast(error instanceof Error ? error.message : 'No se pudo conectar con Google.', 'error');
    } finally {
      setGmailBusy(false);
    }
  };

  const handleDisconnectGmail = async () => {
    setGmailBusy(true);
    await disconnectGmail(gmailToken);
    setGmailToken(null);
    setGmailBusy(false);
    addToast('Cuenta de Google desconectada.', 'info');
  };

  const handleVerifyAssets = async () => {
    setVerifyingAssets(true);
    if (channel === 'gmail_api') {
      setTestStatus('Armando el correo MIME localmente, sin enviar…');
      try {
        const result = await validateGmailPayload({
          senderName: connection.senderName,
          fromEmail: gmailToken?.email || sessionEmail,
          rendered: renderEmail({
            subject,
            bodyHtml,
            student: previewStudent,
            examVariables,
            signature,
            assets,
            preview: false,
            customPlainTextOverride: customPlainText,
          }),
          assets,
          signatureLogo: signatureLogoPayload,
        });
        setAssetsVerified(true);
        setTestStatus(result.message);
        addToast('Imágenes listas para Gmail API.', 'success');
      } catch (error) {
        setAssetsVerified(false);
        const msg = error instanceof Error ? error.message : 'Error de verificación';
        setTestStatus(`No se pudo verificar: ${msg}`);
        addToast(msg, 'error');
      } finally {
        setVerifyingAssets(false);
      }
      return;
    }

    setTestStatus('Comprobando imágenes en Apps Script sin enviar correos…');
    try {
      const result = await validateEmailAssetsRemote(connection, assets, signatureLogoPayload);
      setAssetsVerified(true);
      setTestStatus(result.message);
      addToast('Imágenes confirmadas por Apps Script.', 'success');
    } catch (error) {
      setAssetsVerified(false);
      const msg = error instanceof Error ? error.message : 'Error de verificación';
      setTestStatus(`No se pudo verificar: ${msg}`);
      addToast(msg, 'error');
    } finally {
      setVerifyingAssets(false);
    }
  };

  const sendToStudent = useCallback(
    async (student: Student, destination: string, updateSheet: boolean): Promise<StudentStatus> => {
      if (!signature.name.trim()) {
        return { type: 'error', message: 'Completa el nombre en la firma institucional.' };
      }
      if (!isValidEmail(signature.email)) {
        return { type: 'error', message: 'Escribe un correo válido en la firma institucional.' };
      }
      if (!assetsVerified) {
        return {
          type: 'error',
          message: 'Primero pulsa “Verificar imágenes sin enviar” para confirmar los archivos.',
        };
      }
      const rendered = renderEmail({
        subject,
        bodyHtml,
        student,
        examVariables,
        signature,
        assets,
        preview: false,
        customPlainTextOverride: customPlainText,
      });

      if (channel === 'gmail_api') {
        const token = gmailTokenRef.current;
        if (!token || Date.now() >= token.expiresAt) {
          return { type: 'error', channel, message: new GmailAuthError().message };
        }
        if (sessionEmail && token.email !== sessionEmail) {
          return { type: 'error', channel, message: 'La cuenta de Google conectada no coincide con tu sesión.' };
        }
        const result = await sendEmailViaGmail({
          token,
          senderName: connection.senderName.trim(),
          destination: destination || student.CORREO_INSTITUCIONAL,
          rendered,
          assets,
          signatureLogo: signatureLogoPayload,
        });
        if (result.type === 'error' && !readStoredToken()) setGmailToken(null);
        return result;
      }

      const result = await sendEmailViaAppsScript({
        config: connection,
        student,
        destination,
        rendered,
        assets,
        signatureLogo: signatureLogoPayload,
        updateSheet,
        activeSheetGid,
      });
      return { ...result, channel: 'apps_script' };
    },
    [
      signature,
      assetsVerified,
      subject,
      bodyHtml,
      examVariables,
      assets,
      customPlainText,
      connection,
      channel,
      sessionEmail,
      signatureLogoPayload,
      activeSheetGid,
    ]
  );

  /** Cuenta el envío del día y lo reporta al Panel sin esperar ni frenar el envío. */
  const afterSend = useCallback(
    (student: Student, destination: string, result: StudentStatus, isTest: boolean, index?: number) => {
      // Masivos sigue como siempre: sin auditoría ni contador
      if (!isEst) return;
      if (result.type === 'ok') setSentToday(incrementSentToday(sendingAccount));
      const renderedSubject = renderEmail({
        subject,
        bodyHtml: '',
        student,
        examVariables,
        signature,
        assets: [],
        preview: true,
      }).subject;
      void logEmailSend({
        channel: result.channel || channel,
        campaign: campaign.trim() || renderedSubject,
        senderEmail: sendingAccount,
        recipientEmail: destination || student.CORREO_INSTITUCIONAL,
        recipientName: isTest ? `Prueba: ${student.NOMBRE}` : student.NOMBRE,
        studentCode: student.CODIGO,
        school: student.ESCUELA,
        subject: renderedSubject,
        status: result.type === 'ok' ? (isTest ? 'test' : 'sent') : 'error',
        errorMessage: result.type === 'ok' ? undefined : result.message,
        gmailMessageId: result.gmailMessageId,
        gmailThreadId: result.gmailThreadId,
      }).then((logId) => {
        if (!logId || index === undefined) return;
        setStatuses((prev) => (prev[index] ? { ...prev, [index]: { ...prev[index], logId } } : prev));
      });
    },
    [isEst, sendingAccount, subject, examVariables, signature, campaign, channel]
  );

  const handleSendOne = async (index: number) => {
    const student = students[index];
    if (!student) return;
    if (channelProblem) {
      addToast(channelProblem, 'error');
      return;
    }
    if (
      isEst &&
      !testOk &&
      !window.confirm(
        `Aún no te has enviado una prueba de esta versión del correo.\n\n¿Enviar igual a ${student.NOMBRE || student.CORREO_INSTITUCIONAL}?`
      )
    ) {
      return;
    }
    setStatuses((prev) => ({ ...prev, [index]: { type: 'wait' } }));
    const res = await sendToStudent(student, '', true);
    setStatuses((prev) => ({ ...prev, [index]: res }));
    afterSend(student, '', res, false, index);
    if (res.type === 'ok') {
      addToast(`Correo enviado a ${student.NOMBRE || student.CORREO_INSTITUCIONAL}.`, 'success');
    } else {
      addToast(res.message || 'No se pudo enviar el correo.', 'error');
    }
  };

  /**
   * Espera `ms` mostrando la cuenta regresiva. Respeta Pausar (el reloj se
   * detiene) y Detener (sale de inmediato).
   */
  const waitWithCountdown = async (ms: number, phase: SendRunState['phase']) => {
    let remaining = ms;
    let last = Date.now();
    setRunState((prev) => ({ ...prev, phase, countdownSec: Math.ceil(remaining / 1000) }));
    while (remaining > 0 && !stopSignalRef.current) {
      await sleep(250);
      const now = Date.now();
      if (!pauseSignalRef.current) remaining -= now - last;
      last = now;
      setRunState((prev) => ({
        ...prev,
        phase: pauseSignalRef.current ? 'paused' : phase,
        countdownSec: Math.ceil(Math.max(0, remaining) / 1000),
      }));
    }
  };

  const waitWhilePaused = async () => {
    while (pauseSignalRef.current && !stopSignalRef.current) {
      setRunState((prev) => (prev.phase === 'paused' ? prev : { ...prev, phase: 'paused', countdownSec: 0 }));
      await sleep(300);
    }
  };

  /** Envío masivo original por Apps Script: una pausa fija entre correos. */
  const handleSendSelectedLegacy = async () => {
    const queue = students
      .map((_, index) => index)
      .filter((index) => selected.has(index) && statuses[index]?.type !== 'ok');

    if (!queue.length) {
      addToast('No hay destinatarios pendientes seleccionados.', 'error');
      return;
    }
    if (!assetsVerified) {
      addToast('Verifica las imágenes antes de iniciar el envío masivo.', 'error');
      return;
    }
    if (!window.confirm(`Se enviarán ${queue.length} correos desde tu cuenta de Google. ¿Continuar?`)) {
      return;
    }

    stopSignalRef.current = false;
    setSending(true);
    setProgressMax(queue.length);
    setProgressValue(0);

    for (let i = 0; i < queue.length; i++) {
      if (stopSignalRef.current) break;
      const idx = queue[i];
      setStatuses((prev) => ({ ...prev, [idx]: { type: 'wait' } }));
      const res = await sendToStudent(students[idx], '', true);
      setStatuses((prev) => ({ ...prev, [idx]: res }));
      setProgressValue(i + 1);
      setProgressText(`${i + 1} / ${queue.length}`);
      if (!stopSignalRef.current && i < queue.length - 1) {
        await sleep(BATCH_DELAY_MS);
      }
    }

    const stopped = stopSignalRef.current;
    setSending(false);
    setProgressText(stopped ? 'Detenido' : 'Completado');
    addToast(stopped ? 'Envío masivo detenido.' : 'Proceso de envío finalizado.', 'success');
  };

  const handleSendSelected = async () => {
    if (!isEst) {
      await handleSendSelectedLegacy();
      return;
    }
    let queue = students
      .map((_, index) => index)
      .filter((index) => selected.has(index) && statuses[index]?.type !== 'ok');

    if (!queue.length) {
      addToast('No hay destinatarios pendientes seleccionados.', 'error');
      return;
    }
    if (!hasContent) {
      addToast('Escribe el asunto y el mensaje antes de enviar.', 'error');
      return;
    }
    if (channelProblem) {
      addToast(channelProblem, 'error');
      return;
    }
    if (!assetsVerified) {
      addToast('Verifica las imágenes antes de iniciar el envío masivo.', 'error');
      return;
    }

    // Anti-cruce: alumnos a los que alguien del equipo ya escribió hace poco
    if (batchSettings.checkRecentHours > 0) {
      setProgressText('Consultando envíos recientes en el Panel…');
      const recent = await checkRecentSends(
        queue.map((idx) => students[idx].CORREO_INSTITUCIONAL),
        batchSettings.checkRecentHours
      );
      setProgressText('Listo');
      if (recent.length > 0) {
        const byEmail = new Map(recent.map((r) => [r.email, r]));
        const sample = recent
          .slice(0, 4)
          .map((r) => `• ${r.email} (${r.userName || 'otro usuario'}, ${new Date(r.lastSentAt).toLocaleString('es-PE')})`)
          .join('\n');
        const skip = window.confirm(
          `${recent.length} alumno(s) ya recibieron un correo en las últimas ${batchSettings.checkRecentHours} h:\n${sample}${
            recent.length > 4 ? '\n…' : ''
          }\n\nAceptar: omitirlos de este envío.\nCancelar: incluirlos igual.`
        );
        setStatuses((prev) => {
          const next = { ...prev };
          queue.forEach((idx) => {
            const hit = byEmail.get(students[idx].CORREO_INSTITUCIONAL.toLowerCase());
            if (hit && skip) next[idx] = { type: 'error', message: `Omitido: ya lo envió ${hit.userName || 'otro usuario'}.`, recentBy: hit.userName };
          });
          return next;
        });
        if (skip) {
          queue = queue.filter((idx) => !byEmail.has(students[idx].CORREO_INSTITUCIONAL.toLowerCase()));
          if (!queue.length) {
            addToast('Todos los seleccionados ya recibieron correo recientemente.', 'info');
            return;
          }
        }
      }
    }

    if (!testOk) {
      const seguir = window.confirm(
        testedSignature
          ? 'Cambiaste el correo desde tu última prueba y no la has vuelto a enviar.\n\n' +
              'Te recomendamos enviarte una prueba y revisarla en tu bandeja antes de escribir a los alumnos.\n\n¿Enviar igual sin probar?'
          : 'Aún no te has enviado una prueba de este correo.\n\n' +
              'Te recomendamos enviarte una prueba y revisarla en tu bandeja antes de escribir a los alumnos.\n\n¿Enviar igual sin probar?'
      );
      if (!seguir) return;
    }

    const alreadyToday = getSentToday(sendingAccount);
    const remainingToday = Math.max(0, batchSettings.dailyLimit - alreadyToday);
    if (remainingToday === 0) {
      addToast(`Llegaste al tope diario de ${batchSettings.dailyLimit} correos para ${sendingAccount}.`, 'error');
      return;
    }
    if (queue.length > remainingToday) {
      if (
        !window.confirm(
          `Hoy quedan ${remainingToday} envío(s) dentro de tu tope de ${batchSettings.dailyLimit}. Se enviarán solo los primeros ${remainingToday}. ¿Continuar?`
        )
      ) {
        return;
      }
      queue = queue.slice(0, remainingToday);
    }

    const batchCount = Math.ceil(queue.length / batchSettings.batchSize);
    const from = channel === 'gmail_api' ? gmailToken?.email : 'la cuenta de Apps Script';
    const duracion = estimateRunMinutes(queue.length);
    const minutosToken =
      channel === 'gmail_api' && gmailToken ? Math.floor((gmailToken.expiresAt - Date.now()) / 60_000) : null;
    const avisoToken =
      minutosToken !== null && duracion > minutosToken
        ? `\n\n⚠ Tu token vence en ~${minutosToken} min y el envío tomará ~${duracion} min: se pausará para que lo renueves.`
        : '';
    if (
      !window.confirm(
        `Verifica antes de continuar:\n\n` +
          `• Remitente: ${from}\n` +
          `• Destinatarios: ${queue.length} (revisa que sea el grupo correcto)\n` +
          `• Asunto: ${renderedPreview.subject}\n` +
          `• Campaña: ${campaign.trim() || '(sin nombre)'}\n` +
          `• ${batchCount} lote(s) de ${batchSettings.batchSize}, ${batchSettings.delayMinSec}–${batchSettings.delayMaxSec} s entre correos y ${batchSettings.batchPauseMin} min entre lotes (~${duracion} min)` +
          avisoToken +
          `\n\n¿Todo correcto? Se enviarán los correos.`
      )
    ) {
      return;
    }

    stopSignalRef.current = false;
    pauseSignalRef.current = false;
    setSending(true);
    setProgressMax(queue.length);
    setProgressValue(0);
    setRunState({ phase: 'sending', countdownSec: 0, batchIndex: 1, batchCount });

    let sentInRun = 0;
    for (let i = 0; i < queue.length; i++) {
      await waitWhilePaused();
      if (stopSignalRef.current) break;

      if (getSentToday(sendingAccount) >= batchSettings.dailyLimit) {
        addToast(`Se alcanzó el tope diario de ${batchSettings.dailyLimit}. Envío detenido.`, 'error');
        break;
      }

      // Token de Google por vencer: se pausa para renovarlo sin perder la cola
      const token = gmailTokenRef.current;
      if (channel === 'gmail_api' && (!token || token.expiresAt - Date.now() < 90_000)) {
        pauseSignalRef.current = true;
        addToast('El token de Google vence. Ve a «Cuenta de Gmail y firma» → Renovar token y luego pulsa Reanudar.', 'error');
        await waitWhilePaused();
        if (stopSignalRef.current) break;
      }

      const idx = queue[i];
      setRunState((prev) => ({ ...prev, phase: 'sending', countdownSec: 0, batchIndex: Math.floor(i / batchSettings.batchSize) + 1 }));
      setStatuses((prev) => ({ ...prev, [idx]: { type: 'wait' } }));
      const res = await sendToStudent(students[idx], '', true);
      setStatuses((prev) => ({ ...prev, [idx]: res }));
      afterSend(students[idx], '', res, false, idx);
      if (res.type === 'ok') sentInRun++;
      setProgressValue(i + 1);
      setProgressText(`${i + 1} / ${queue.length}`);

      if (res.type === 'error' && channel === 'gmail_api' && !readStoredToken()) {
        // No salió: tras renovar el token se reintenta este mismo alumno
        pauseSignalRef.current = true;
        addToast('Google cerró la sesión. Renueva el token en Configuración y pulsa Reanudar.', 'error');
        await waitWhilePaused();
        if (stopSignalRef.current) break;
        i--;
        continue;
      }
      if (res.type === 'error' && /limitó el envío/.test(res.message || '')) {
        addToast(`${res.message} Se reintenta en 5 minutos.`, 'error');
        await waitWithCountdown(5 * 60_000, 'between-batches');
        if (stopSignalRef.current) break;
        i--;
        continue;
      }

      if (stopSignalRef.current || i === queue.length - 1) continue;
      const endOfBatch = (i + 1) % batchSettings.batchSize === 0;
      if (endOfBatch && batchSettings.batchPauseMin > 0) {
        await waitWithCountdown(batchSettings.batchPauseMin * 60_000, 'between-batches');
      } else {
        const spanMs = (batchSettings.delayMaxSec - batchSettings.delayMinSec) * 1000;
        const delayMs = batchSettings.delayMinSec * 1000 + Math.random() * spanMs;
        if (delayMs > 0) await waitWithCountdown(delayMs, 'between-emails');
      }
    }

    const stopped = stopSignalRef.current;
    pauseSignalRef.current = false;
    setSending(false);
    setRunState(IDLE_RUN);
    setProgressText(stopped ? `Detenido · ${sentInRun} enviados` : `Completado · ${sentInRun} enviados`);
    addToast(stopped ? 'Envío masivo detenido.' : `Envío finalizado: ${sentInRun} correo(s).`, 'success');
    if (sentInRun > 0) {
      addToast(
        channel === 'gmail_api'
          ? 'Verifica: revisa la columna Estado por errores y, en unas horas, pulsa «Verificar respuestas» para ver quién respondió o envió comprobante.'
          : 'Verifica: revisa la columna Estado por errores y exporta el reporte CSV.',
        'info',
        12_000
      );
    }
  };

  const handleSendTest = async () => {
    const dest = testEmail.trim();
    if (!isValidEmail(dest)) {
      setTestStatus('Escribe un correo electrónico válido para enviar la prueba.');
      return;
    }
    if (channelProblem) {
      setTestStatus(channelProblem);
      return;
    }
    if (isEst && !hasContent) {
      setTestStatus('Escribe el asunto y el mensaje antes de enviar la prueba.');
      return;
    }
    setTestStatus('Enviando correo de prueba…');
    const result = await sendToStudent(previewStudent, dest, false);
    afterSend(previewStudent, dest, result, true);
    if (result.type === 'ok' && !isEst) {
      setTestStatus(result.message || 'Correo de prueba enviado correctamente.');
      addToast('Prueba enviada. Revisa tu bandeja.', 'success');
      return;
    }
    if (result.type === 'ok') {
      setTestedSignature(contentSignature);
      addToast(
        `Prueba enviada a ${dest}. Ábrela y verifica imágenes, enlaces, datos del alumno y firma antes del envío masivo.`,
        'success',
        9000
      );
      setTestStatus(result.message || 'Correo de prueba enviado correctamente.');
      return;
    }
    setTestStatus(`No se pudo enviar: ${result.message}`);
    addToast(result.message || 'Error al enviar prueba.', 'error');
  };

  // Cualquier cambio en lo que sale (texto, imágenes, firma, canal) pide una prueba nueva
  const contentSignature = useMemo(() => {
    const raw = JSON.stringify([
      channel,
      subject,
      bodyHtml,
      customPlainText,
      examVariables.map((v) => [v.key, v.value]),
      assets.map((a) => [a.id, a.cid, a.name, a.placement, a.sizeBytes, a.editedDataUrl?.length ?? 0]),
      { ...signature, logoDataUrl: signature.logoDataUrl?.length ?? 0 },
    ]);
    let hash = 0;
    for (let i = 0; i < raw.length; i++) hash = (Math.imul(31, hash) + raw.charCodeAt(i)) | 0;
    return `${raw.length}:${hash}`;
  }, [channel, subject, bodyHtml, customPlainText, examVariables, assets, signature]);
  const testOk = testedSignature === contentSignature;

  const tokenMinutesLeft =
    channel === 'gmail_api' && gmailToken ? Math.max(0, Math.floor((gmailToken.expiresAt - nowTick) / 60_000)) : null;

  /** Minutos aproximados que tomará enviar `count` correos con los lotes configurados. */
  const estimateRunMinutes = useCallback(
    (count: number) => {
      if (count <= 0) return 0;
      const perEmailSec = (batchSettings.delayMinSec + batchSettings.delayMaxSec) / 2 + 1.5;
      const pauses = Math.max(0, Math.ceil(count / batchSettings.batchSize) - 1) * batchSettings.batchPauseMin;
      return Math.ceil((count * perEmailSec) / 60 + pauses);
    },
    [batchSettings]
  );

  const pendingForChecklist = [...selected].filter((idx) => statuses[idx]?.type !== 'ok').length;
  const estimatedRunMin = estimateRunMinutes(pendingForChecklist);
  const remainingToday = Math.max(0, batchSettings.dailyLimit - sentToday);

  const hasContent = subject.trim() !== '' && bodyHtml.replace(/<[^>]*>|&nbsp;/g, '').trim() !== '';

  const checklist = useMemo(() => {
    const items: { id: string; state: 'ok' | 'warn' | 'error'; label: string; detail?: string }[] = [];
    if (channel === 'gmail_api') {
      items.push(
        !gmailToken
          ? { id: 'cuenta', state: 'error', label: 'Conecta tu cuenta de Google', detail: 'Cuenta de Gmail y firma → Conectar.' }
          : channelProblem
            ? { id: 'cuenta', state: 'error', label: 'La cuenta de Google no es la de tu sesión', detail: channelProblem }
            : { id: 'cuenta', state: 'ok', label: `Sale desde ${gmailToken.email}` }
      );
      if (gmailToken && tokenMinutesLeft !== null) {
        const corto = tokenMinutesLeft <= 10 || (pendingForChecklist > 0 && estimatedRunMin > tokenMinutesLeft);
        items.push({
          id: 'token',
          state: tokenMinutesLeft <= 3 ? 'error' : corto ? 'warn' : 'ok',
          label: `Token válido ~${tokenMinutesLeft} min`,
          detail: corto
            ? pendingForChecklist > 0 && estimatedRunMin > tokenMinutesLeft
              ? `El envío tomará ~${estimatedRunMin} min: se pausará para que renueves el token.`
              : 'Renuévalo en «Cuenta de Gmail y firma» antes de un envío largo.'
            : undefined,
        });
      }
    }
    if (!hasContent) {
      items.push({ id: 'contenido', state: 'error', label: 'Escribe el asunto y el mensaje', detail: 'Pestaña «Redactar mensaje».' });
    }
    items.push(
      assetsVerified
        ? { id: 'imagenes', state: 'ok', label: 'Imágenes verificadas' }
        : { id: 'imagenes', state: 'error', label: 'Verifica las imágenes', detail: 'Paso 1, sin enviar nada.' }
    );
    items.push(
      testOk
        ? { id: 'prueba', state: 'ok', label: 'Prueba enviada con esta versión', detail: '¿La abriste y revisaste en tu bandeja?' }
        : {
            id: 'prueba',
            state: 'warn',
            label: 'Envía una prueba a tu correo',
            detail: testedSignature ? 'Cambiaste el correo desde la última prueba.' : 'Revisa imágenes, enlaces, datos y firma.',
          }
    );
    items.push(
      pendingForChecklist > 0
        ? {
            id: 'destinatarios',
            state: 'ok',
            label: `${pendingForChecklist} destinatario(s) seleccionado(s)`,
            detail: 'Confirma que sean la pestaña y el grupo correctos.',
          }
        : { id: 'destinatarios', state: 'warn', label: 'No hay destinatarios seleccionados' }
    );
    if (!campaign.trim()) {
      items.push({ id: 'campania', state: 'warn', label: 'Ponle nombre a la campaña', detail: 'Así se agrupa en la auditoría.' });
    }
    if (pendingForChecklist > remainingToday) {
      items.push({
        id: 'tope',
        state: remainingToday === 0 ? 'error' : 'warn',
        label: `Hoy te quedan ${remainingToday} envío(s)`,
        detail: `Tope diario: ${batchSettings.dailyLimit}.`,
      });
    }
    return items;
  }, [
    channel,
    gmailToken,
    channelProblem,
    tokenMinutesLeft,
    pendingForChecklist,
    estimatedRunMin,
    assetsVerified,
    testOk,
    testedSignature,
    campaign,
    remainingToday,
    batchSettings.dailyLimit,
    hasContent,
  ]);

  // Avisos del token: a los 10 y a los 3 minutos de vencer
  const tokenWarnedRef = useRef<{ exp: number; at: Set<number> }>({ exp: 0, at: new Set() });
  useEffect(() => {
    if (!gmailToken || tokenMinutesLeft === null) return;
    const warned = tokenWarnedRef.current;
    if (warned.exp !== gmailToken.expiresAt) {
      tokenWarnedRef.current = { exp: gmailToken.expiresAt, at: new Set() };
    }
    for (const limit of [10, 3]) {
      if (tokenMinutesLeft <= limit && !tokenWarnedRef.current.at.has(limit)) {
        tokenWarnedRef.current.at.add(limit);
        addToast(
          `Tu token de Google vence en ~${tokenMinutesLeft} min. Renuévalo en «Cuenta de Gmail y firma».`,
          'error',
          10_000
        );
        break;
      }
    }
  }, [gmailToken, tokenMinutesLeft, addToast]);

  const replyStats = useMemo(() => {
    const tracked = Object.values(statuses).filter((st) => st.gmailThreadId);
    return {
      tracked: tracked.length,
      replied: tracked.filter((st) => st.replied).length,
      withAttachment: tracked.filter((st) => st.hasReplyAttachment).length,
    };
  }, [statuses]);

  const handleVerifyReplies = async () => {
    const token = gmailTokenRef.current;
    if (!token) {
      addToast('Conecta tu cuenta de Google para revisar respuestas.', 'error');
      return;
    }
    const pending = Object.entries(statuses)
      .filter(([, st]) => st.gmailThreadId)
      .map(([idx, st]) => ({ idx: Number(idx), st }));
    if (!pending.length) return;

    setVerifyingReplies(true);
    let newReplies = 0;
    try {
      // De 4 en 4: Gmail tolera bien ese paralelismo con gmail.readonly
      for (let i = 0; i < pending.length; i += 4) {
        const slice = pending.slice(i, i + 4);
        const results = await Promise.all(
          slice.map(async ({ idx, st }) => ({ idx, st, info: await getThreadReplyInfo(token, st.gmailThreadId!) }))
        );
        setStatuses((prev) => {
          const next = { ...prev };
          for (const { idx, info } of results) {
            if (!next[idx]) continue;
            next[idx] = {
              ...next[idx],
              replied: info.replied,
              hasReplyAttachment: info.hasReplyAttachment,
              repliedAt: info.repliedAt,
            };
          }
          return next;
        });
        for (const { st, info } of results) {
          const changed = info.replied !== Boolean(st.replied) || info.hasReplyAttachment !== Boolean(st.hasReplyAttachment);
          if (info.replied && !st.replied) newReplies++;
          if (changed && st.logId) {
            void reportReply(st.logId, {
              replied: info.replied,
              hasReplyAttachment: info.hasReplyAttachment,
              repliedAt: info.repliedAt,
            });
          }
        }
      }
      addToast(
        newReplies > 0 ? `${newReplies} respuesta(s) nueva(s) detectada(s).` : 'Sin respuestas nuevas por ahora.',
        newReplies > 0 ? 'success' : 'info'
      );
    } catch (error) {
      if (error instanceof GmailAuthError) setGmailToken(null);
      addToast(error instanceof Error ? error.message : 'No se pudieron revisar los hilos.', 'error');
    } finally {
      setVerifyingReplies(false);
    }
  };

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      addToast('Texto copiado al portapapeles.', 'success');
    } catch {
      addToast('No se pudo copiar automáticamente.', 'error');
    }
  };

  const editingAsset = assets.find((item) => item.id === editingAssetId) || null;
  const inlineCount = assets.filter((a) => a.placement === 'inline').length;
  const attachmentCount = assets.filter((a) => a.placement === 'attachment').length;
  const pendingSelectedCount = useMemo(
    () => [...selected].filter((idx) => statuses[idx]?.type !== 'ok').length,
    [selected, statuses]
  );
  const activeModuleDef = MODULE_DEF[activeModule];
  const activeSubDef =
    (SUBMODULES[activeModule] || []).find((sub) => sub.key === activeSubmodule) ||
    SUBMODULES[activeModule][0];

  if (!session) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} />;
  }

  return (
    <div className={`admin-shell ${sidebarCollapsed ? 'is-sidebar-collapsed' : ''}`}>
      <AdminSidebar
        activeModule={activeModule}
        activeSubmodule={activeSubmodule}
        onSelectModule={handleSelectModule}
        onSelectSubmodule={handleSelectSubmodule}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={toggleSidebarCollapsed}
        specialistName={signature.name || session.user.name}
        specialistRole={signature.role || session.user.role}
        specialistEmail={signature.email || session.user.email}
        specialistAvatarUrl={session.user.avatarUrl}
        studentCount={students.length}
        onOpenSignatureConfig={() => {
          isEst ? handleSelectSubmodule('correos-estudiantes', 'estudiantes-config') : handleSelectSubmodule('correos-masivos', 'configuracion');
          setConfigTab('signature');
        }}
        onLogout={handleLogout}
      />

      <div className="admin-workspace">
        <TopBar
          moduleLabel={activeModuleDef.label}
          submoduleLabel={activeSubDef.label}
          sidebarCollapsed={sidebarCollapsed}
          onExpandSidebar={toggleSidebarCollapsed}
          onOpenMobileSidebar={() => setSidebarOpen(true)}
          onOpenCodeModal={() => setCodeModalOpen(true)}
          theme={theme}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          assetsVerified={assetsVerified}
          inlineCount={inlineCount}
          attachmentCount={attachmentCount}
          showMailActions={isStudioSubmodule(activeSubmodule)}
          showCodeGs={!isEst}
        />

        <main id="main-content" className="app-main">
          {isStudioSubmodule(activeSubmodule) ? (
            <>
              <div className="screen-tabs-bar" role="tablist" aria-label="Pestañas de Correos de suficiencia">
                <button
                  type="button"
                  role="tab"
                  aria-selected={studioTab === 'students'}
                  className={`screen-tab ${studioTab === 'students' ? 'is-active' : ''}`}
                  onClick={() => setStudioTab('students')}
                >
                  <Users size={15} aria-hidden="true" />
                  <span>Destinatarios</span>
                  <span className="tab-pill">{students.length}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={studioTab === 'compose'}
                  className={`screen-tab ${studioTab === 'compose' ? 'is-active' : ''}`}
                  onClick={() => setStudioTab('compose')}
                >
                  <Pencil size={15} aria-hidden="true" />
                  <span>Redactar mensaje</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={studioTab === 'media'}
                  className={`screen-tab ${studioTab === 'media' ? 'is-active' : ''}`}
                  onClick={() => setStudioTab('media')}
                >
                  <ImageIcon size={15} aria-hidden="true" />
                  <span>Imágenes y medios</span>
                  <span className="tab-pill">{inlineCount + attachmentCount}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={studioTab === 'preview'}
                  className={`screen-tab ${studioTab === 'preview' ? 'is-active' : ''}`}
                  onClick={() => setStudioTab('preview')}
                >
                  <Eye size={15} aria-hidden="true" />
                  <span>Vista previa y envío</span>
                  {pendingSelectedCount > 0 && (
                    <span className="tab-pill tab-pill-accent">{pendingSelectedCount}</span>
                  )}
                </button>
              </div>

              <div className="tab-stage">
                {studioTab === 'students' && (
                  <StudentPanel
                    allowSheet={!isEst}
                    students={students}
                    statuses={statuses}
                    selected={selected}
                    currentIndex={currentIndex}
                    sheetTabs={sheetTabs}
                    selectedSheetGid={selectedSheetGid}
                    loadingSheet={loadingSheet}
                    sending={sending}
                    sourceTitle={sourceTitle}
                    emptyMessage={emptyMessage}
                    progressValue={progressValue}
                    progressMax={progressMax}
                    progressText={progressText}
                    onSelectSheetGid={(gid) => {
                      setSelectedSheetGid(gid);
                      writeJsonStorage('sheetGid', gid);
                      loadStudentsForGid(connection, gid, false);
                    }}
                    onLoadSheet={() => {
                      if (sheetTabs.length === 0) {
                        connectSheetOptions(connection, false);
                      } else {
                        loadStudentsForGid(connection, selectedSheetGid, false);
                      }
                    }}
                    onUploadFile={handleUploadExcel}
                    onLoadDemoStudents={handleLoadDemoStudents}
                    onExportCsv={() => downloadStudentsCsvReport(students, statuses)}
                    onSelectCurrent={setCurrentIndex}
                    onToggleSelect={(index) => {
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (next.has(index)) next.delete(index);
                        else next.add(index);
                        return next;
                      });
                    }}
                    onSelectMany={(indices, mode) => {
                      setSelected((prev) => {
                        const next = mode === 'replace' ? new Set<number>() : new Set(prev);
                        indices.forEach((idx) => {
                          if (mode === 'remove') next.delete(idx);
                          else next.add(idx);
                        });
                        return next;
                      });
                    }}
                    onClearSelection={() => {
                      setSelected(new Set());
                      addToast('Selección limpiada.');
                    }}
                    onSendOne={handleSendOne}
                    onSendSelected={handleSendSelected}
                    onStopSending={() => {
                      stopSignalRef.current = true;
                      pauseSignalRef.current = false;
                    }}
                  />
                )}

                {(studioTab === 'compose' || studioTab === 'media' || studioTab === 'preview') && (
                  <EmailComposer
                    view={studioTab}
                    subject={subject}
                    bodyHtml={bodyHtml}
                    customPlainText={customPlainText}
                    examVariables={examVariables}
                    assets={assets}
                    totalEstimatedBytes={totalEstimatedBytes}
                    students={students}
                    currentIndex={currentIndex}
                    pendingSelectedCount={pendingSelectedCount}
                    sending={sending}
                    progressValue={progressValue}
                    progressMax={progressMax}
                    progressText={progressText}
                    previewStudent={previewStudent}
                    hasLoadedStudents={students.length > 0}
                    senderName={connection.senderName}
                    rendered={renderedPreview}
                    testEmail={testEmail}
                    testStatus={testStatus}
                    verifyingAssets={verifyingAssets}
                    assetsVerified={assetsVerified}
                    onSelectStudentIndex={setCurrentIndex}
                    onRequestView={(v) => setStudioTab(v)}
                    onChangeSubject={setSubject}
                    onChangeBodyHtml={setBodyHtml}
                    onChangeCustomPlainText={setCustomPlainText}
                    onResetTemplate={handleResetTemplateAndAssets}
                    onEditAsset={(asset) => setEditingAssetId(asset.id)}
                    onUpdateAsset={handleUpdateAsset}
                    onRemoveAsset={handleRemoveAsset}
                    onMoveAsset={handleMoveAsset}
                    onUploadFiles={handleUploadAssetFiles}
                    onReplaceAssetFile={handleReplaceAssetFile}
                    onRestoreAssetOriginal={handleRestoreAssetOriginal}
                    onAddPreset={handleAddPreset}
                    onChangeTestEmail={setTestEmail}
                    onSendTest={handleSendTest}
                    onSendSelected={handleSendSelected}
                    onStopSending={() => {
                      stopSignalRef.current = true;
                      pauseSignalRef.current = false;
                    }}
                    onVerifyAssets={handleVerifyAssets}
                    onCopyPlainText={handleCopyText}
                    channel={channel}
                    mode={workspace}
                    gmailEmail={channel === 'gmail_api' ? gmailToken?.email || null : sendingAccount}
                    channelProblem={channelProblem}
                    onOpenChannelConfig={() => {
                      isEst ? handleSelectSubmodule('correos-estudiantes', 'estudiantes-config') : handleSelectSubmodule('correos-masivos', 'configuracion');
                      setConfigTab('connection');
                    }}
                    batchSettings={batchSettings}
                    onChangeBatchSettings={(patch) => setBatchSettings((prev) => sanitizeBatchSettings({ ...prev, ...patch }))}
                    runState={runState}
                    onPauseSending={() => {
                      pauseSignalRef.current = true;
                      setRunState((prev) => ({ ...prev, phase: 'paused' }));
                    }}
                    onResumeSending={() => {
                      pauseSignalRef.current = false;
                      setRunState((prev) => ({ ...prev, phase: 'sending' }));
                    }}
                    sentToday={sentToday}
                    campaign={campaign}
                    onChangeCampaign={setCampaign}
                    replyStats={replyStats}
                    checklist={checklist}
                    verifyingReplies={verifyingReplies}
                    onVerifyReplies={handleVerifyReplies}
                  />
                )}
              </div>
            </>
          ) : isConfigSubmodule(activeSubmodule) ? (
            <div className="tab-stage">
              <ConfigDrawer
                mode={workspace}
                activeTab={configTab}
                onChangeTab={setConfigTab}
                connection={connection}
                onUpdateConnection={handleUpdateConnection}
                examVariables={examVariables}
                onUpdateVariable={handleUpdateVariable}
                onAddVariable={handleAddVariable}
                onRemoveVariable={handleRemoveVariable}
                onResetVariables={handleResetVariables}
                signature={signature}
                onUpdateSignature={handleUpdateSignature}
                onResetSignature={handleResetSignature}
                onOpenCodeModal={() => setCodeModalOpen(true)}
                sessionEmail={sessionEmail}
                gmailToken={gmailToken}
                gmailBusy={gmailBusy}
                envClientId={import.meta.env.PUBLIC_GOOGLE_CLIENT_ID || ''}
                sentToday={sentToday}
                onConnectGmail={handleConnectGmail}
                onDisconnectGmail={handleDisconnectGmail}
              />
            </div>
          ) : activeSubmodule === 'atributos' ? (
            <div className="tab-stage">
              <ExcelAtributosPanel onCopyText={handleCopyText} onError={(message) => addToast(message, 'error')} />
            </div>
          ) : (
            <div className="tab-stage">
              <CallScriptsPanel
                scripts={callScripts}
                student={previewStudent}
                hasLoadedStudents={students.length > 0}
                examVariables={examVariables}
                signature={signature}
                onUpdateScript={(id, body) =>
                  setCallScripts((prev) =>
                    prev.map((item) => (item.id === id ? { ...item, body } : item))
                  )
                }
                onResetScripts={() => {
                  setCallScripts(DEFAULT_CALL_SCRIPTS);
                  addToast('Guiones de llamada restaurados.', 'success');
                }}
                onCopyText={handleCopyText}
              />
            </div>
          )}
        </main>
      </div>

      {editingAsset && (
        <ImageEditorModal
          asset={editingAsset}
          onClose={() => setEditingAssetId(null)}
          onSave={handleSaveEditedAsset}
        />
      )}

      {codeModalOpen && (
        <CodeGsModal
          onClose={() => setCodeModalOpen(false)}
          onCopied={() => addToast('Code.gs copiado al portapapeles.', 'success')}
        />
      )}

      <div className="toast-wrap" aria-live="polite">
        {toasts.map((item) => (
          <div key={item.id} className={`toast toast-${item.type}`}>
            {item.message}
          </div>
        ))}
      </div>
    </div>
  );
};
