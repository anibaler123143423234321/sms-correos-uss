import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { confirmDialog } from '../../lib/confirmDialog';
import {
  DEFAULT_ASSETS,
  BATCH_DELAY_MS,
  DEFAULT_BATCH_SETTINGS,
  DEFAULT_CALL_SCRIPTS,
  DEFAULT_CONNECTION,
  DEFAULT_EXAM_VARIABLES,
  DEFAULT_SIGNATURE,
  DEFAULT_SUBJECT,
  EMAIL_TEMPLATES,
  type EmailTemplatePreset,
  SAMPLE_PREVIEW_STUDENT,
} from '../../lib/defaults';
import {
  fetchSheetTabs,
  fetchRepliesBySubject,
  fetchStudentsFromSheet,
  sendEmailViaAppsScript,
  validateEmailAssetsRemote,
} from '../../lib/appsScript';
import { extractEmail, isValidEmail, legacyMarkdownToHtml, renderEmail } from '../../lib/emailEngine';
import {
  connectGmail,
  disconnectGmail,
  getThreadReplyInfo,
  GmailAuthError,
  readStoredToken,
  resolveGoogleClientId,
  type GmailToken,
} from '../../lib/gmailApi';
import { sendEmailViaGmail, validateGmailPayload } from '../../lib/gmailSender';
import {
  checkRecentSends,
  getSentToday,
  incrementSentToday,
  logEmailSend,
  reportReply,
} from '../../lib/auditLog';
import { downloadStudentsCsvReport, parseStudentsFile } from '../../lib/excelParser';
import {
  estimateDataUrlBytes,
  readFileAsDataUrl,
  sanitizeCid,
  sanitizeFilename,
} from '../../lib/imageUtils';
import {
  deleteAssetBinary,
  loadAssetBinary,
  readJsonStorage,
  readLegacyString,
  saveAssetBinary,
  writeJsonStorage,
} from '../../lib/storage';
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
} from '../../lib/types';
import { authService, type AuthSession } from '../../lib/authService';
import type { Workspace } from '../../lib/navigation';
import {
  buildSendChecklist,
  buildSignatureFromUser,
  buildInstitutionalSignature,
  INSTITUTIONAL_SIGNATURE_KEY,
  computeContentSignature,
  DEMO_STUDENTS,
  estimateBatchRunMinutes,
  IDLE_RUN,
  sanitizeBatchSettings,
  SIGNATURE_LOGO_DB_KEY,
  sleep,
} from './workspaceHelpers';

export type StudioTabKey = 'students' | 'compose' | 'media' | 'preview';

export interface UseStudioWorkspaceOptions {
  workspace: Workspace;
  autoConnectSheet?: boolean;
}

export function useStudioWorkspace({ workspace, autoConnectSheet = false }: UseStudioWorkspaceOptions) {
  const isEst = workspace === 'estudiantes';
  const sk = useCallback((key: string) => (isEst ? `est_${key}` : key), [isEst]);

  const [session, setSession] = useState<AuthSession | null>(() => authService.getSession());
  const [hydrated, setHydrated] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>('light');

  const [connection, setConnection] = useState<ConnectionConfig>(DEFAULT_CONNECTION);
  const [signature, setSignature] = useState<SignatureConfig>(DEFAULT_SIGNATURE);
  const [examVariables, setExamVariables] = useState<ExamVariable[]>(DEFAULT_EXAM_VARIABLES);
  const [subject, setSubject] = useState(DEFAULT_SUBJECT);
  const [bodyHtml, setBodyHtml] = useState('');
  const [customPlainText, setCustomPlainText] = useState<string | null>(null);
  const [assets, setAssets] = useState<EmailAsset[]>([]);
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
    isEst ? 'Carga desde Excel o CSV' : 'Carga desde Google Sheets o Excel'
  );
  const [emptyMessage, setEmptyMessage] = useState(
    isEst
      ? 'Sin destinatarios todavía. Sube un archivo Excel/CSV con los estudiantes.'
      : 'Pulsa “Leer Sheet”, sube un archivo Excel/CSV o carga datos de ejemplo para probar.'
  );

  const [sending, setSending] = useState(false);
  const stopSignalRef = useRef(false);
  const [progressValue, setProgressValue] = useState(0);
  const [progressMax, setProgressMax] = useState(1);
  const [progressText, setProgressText] = useState('Listo');
  /** Filas del último envío masivo, en el orden en que se envían: alimenta el registro en vivo. */
  const [sendQueue, setSendQueue] = useState<number[]>([]);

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

  const [testedSignature, setTestedSignature] = useState<string | null>(null);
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

      const sigStorageKey = !isEst
        ? INSTITUTIONAL_SIGNATURE_KEY
        : activeSession
          ? `signature_${activeSession.user.id}`
          : 'signature';
      const savedSigPartial = readJsonStorage<Partial<SignatureConfig>>(sigStorageKey, {});
      const savedLogoBinary = await loadAssetBinary(SIGNATURE_LOGO_DB_KEY);
      const mergedSig: SignatureConfig = !isEst
        ? buildInstitutionalSignature(savedSigPartial, savedLogoBinary)
        : activeSession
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
        setExamVariables(readJsonStorage<ExamVariable[]>(sk('examVariables'), []));
        setSubject(readJsonStorage<string>(sk('subject'), ''));
        setBodyHtml(readJsonStorage<string>(sk('bodyHtml'), ''));
      } else {
        setExamVariables(readJsonStorage<ExamVariable[]>('examVariables', DEFAULT_EXAM_VARIABLES));
        const savedSubject = readJsonStorage<string>('subject', readLegacyString('subject') || DEFAULT_SUBJECT);
        setSubject(savedSubject || DEFAULT_SUBJECT);

        const savedRichHtml = readJsonStorage<string | null>('bodyHtml', null);
        if (savedRichHtml) {
          setBodyHtml(savedRichHtml);
        } else {
          const prevTemplate = readJsonStorage<string | null>('template', null);
          setBodyHtml(prevTemplate ? legacyMarkdownToHtml(prevTemplate) : '');
        }
      }

      setCustomPlainText(readJsonStorage<string | null>(sk('customPlainText'), null));
      setCallScripts(readJsonStorage<CallScriptItem[]>('callScripts', DEFAULT_CALL_SCRIPTS));
      setTestEmail(readJsonStorage<string>(sk('testEmail'), ''));

      // Sin imágenes por defecto: las de la galería que quedaron ocultas se descartan
      const defaultIds = new Set(DEFAULT_ASSETS.map((a) => a.id));
      const savedAssetsMeta = readJsonStorage<EmailAsset[]>(sk('assetsMeta'), []).filter(
        (item) => !(defaultIds.has(item.id) && item.placement === 'disabled')
      );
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
  }, [isEst, sk]);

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
    writeJsonStorage('connection', connection);
  }, [hydrated, connection]);

  useEffect(() => {
    if (!hydrated || !session) return;
    const { logoDataUrl: _omitLogo, ...sigMeta } = signature;
    writeJsonStorage(isEst ? `signature_${session.user.id}` : INSTITUTIONAL_SIGNATURE_KEY, sigMeta);
    if (signature.logoDataUrl) {
      saveAssetBinary(SIGNATURE_LOGO_DB_KEY, signature.logoDataUrl);
    } else {
      deleteAssetBinary(SIGNATURE_LOGO_DB_KEY);
    }
  }, [hydrated, session, signature, isEst]);

  useEffect(() => {
    if (!hydrated) return;
    writeJsonStorage(sk('examVariables'), examVariables);
  }, [hydrated, examVariables, sk]);

  useEffect(() => {
    if (!hydrated) return;
    writeJsonStorage(sk('subject'), subject);
    writeJsonStorage(sk('bodyHtml'), bodyHtml);
    writeJsonStorage(sk('customPlainText'), customPlainText);
  }, [hydrated, subject, bodyHtml, customPlainText, sk]);

  useEffect(() => {
    if (!hydrated) return;
    const metadataOnly = assets.map(({ editedDataUrl: _omit, ...rest }) => rest);
    writeJsonStorage(sk('assetsMeta'), metadataOnly);
  }, [hydrated, assets, sk]);

  useEffect(() => {
    if (!hydrated) return;
    writeJsonStorage('callScripts', callScripts);
  }, [hydrated, callScripts]);

  useEffect(() => {
    if (!hydrated) return;
    writeJsonStorage(sk('testEmail'), testEmail);
  }, [hydrated, testEmail, sk]);

  useEffect(() => {
    if (!hydrated) return;
    writeJsonStorage(sk('batchSettings'), batchSettings);
  }, [hydrated, batchSettings, sk]);

  useEffect(() => {
    if (!hydrated) return;
    writeJsonStorage(sk('campaign'), campaign);
  }, [hydrated, campaign, sk]);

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
    if (!autoConnectSheet || isEst || !hydrated || !session || didAutoConnectRef.current) return;
    didAutoConnectRef.current = true;
    connectSheetOptions(connection, true);
  }, [autoConnectSheet, isEst, hydrated, session, connection, connectSheetOptions]);

  const handleLoginSuccess = async (nextSession: AuthSession) => {
    setSession(nextSession);
    didAutoConnectRef.current = false;
    const savedLogoBinary = await loadAssetBinary(SIGNATURE_LOGO_DB_KEY);
    const savedForUser = readJsonStorage<Partial<SignatureConfig>>(
      isEst ? `signature_${nextSession.user.id}` : INSTITUTIONAL_SIGNATURE_KEY,
      {}
    );
    setSignature(
      isEst
        ? buildSignatureFromUser(nextSession.user, savedForUser, savedLogoBinary)
        : buildInstitutionalSignature(savedForUser, savedLogoBinary)
    );
    addToast(`Bienvenido, ${nextSession.user.name}.`, 'success');
  };

  const handleLogout = () => {
    authService.logout();
    setSession(null);
    didAutoConnectRef.current = false;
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
    const resetSig = !isEst
      ? buildInstitutionalSignature()
      : session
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

  const handleApplyTemplate = (templateId: EmailTemplatePreset['id']) => {
    const preset = EMAIL_TEMPLATES.find((t) => t.id === templateId);
    if (!preset) return;
    setSubject(preset.subject);
    setBodyHtml(preset.bodyHtml);
    setCustomPlainText(null);

    const suficienciaIds = new Set(DEFAULT_ASSETS.map((a) => a.id));
    if (templateId === 'suficiencia') {
      // Restaura la guía visual en el cuerpo y el afiche adjunto del examen de suficiencia
      setAssets((prev) => {
        const personalizados = prev.filter((a) => !suficienciaIds.has(a.id));
        return [...DEFAULT_ASSETS.map((a) => ({ ...a })), ...personalizados];
      });
    } else {
      // Para GEX quita los recursos propios de Suficiencia y conserva cualquier imagen personalizada
      setAssets((prev) => prev.filter((a) => !suficienciaIds.has(a.id)));
    }

    invalidateVerification(`Plantilla «${preset.label}» aplicada.`);
    addToast(
      templateId === 'suficiencia'
        ? `Plantilla «${preset.label}» cargada con guía visual en el cuerpo y afiche adjunto.`
        : `Plantilla «${preset.label}» cargada.`,
      'success'
    );
  };

  const handleResetTemplateAndAssets = async () => {
    // Restaurar deja el módulo vacío: sin mensaje ni imágenes por defecto
    await Promise.all(assets.map((a) => deleteAssetBinary(a.id)));
    setSubject('');
    setBodyHtml('');
    setCustomPlainText(null);
    setAssets([]);
    invalidateVerification('Contenido vaciado.');
    addToast('Asunto, cuerpo e imágenes de este módulo vaciados.', 'success');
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

  /** Toma el correo de otra columna del Excel subido (p. ej. «Correo_Institucional», columna S). */
  const handleUseEmailColumn = (columna: string) => {
    setStudents((prev) =>
      prev.map((s) => (s.EXTRA ? { ...s, CORREO_INSTITUCIONAL: extractEmail(s.EXTRA[columna] || '') } : s))
    );
    setStatuses({});
    setSelected(new Set());
    addToast(`Correo tomado de la columna «${columna}».`, 'success');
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

  const verifyAssetsRef = useRef<() => Promise<void>>(async () => undefined);
  const lastAutoVerifyRef = useRef('');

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
  verifyAssetsRef.current = handleVerifyAssets;

  // Verifica las imágenes en Apps Script sola, sin enviar, cada vez que cambian
  const activeAssetsKey = useMemo(
    () =>
      JSON.stringify([
        connection.webAppUrl,
        connection.sendKey,
        signature.showLogo ? signature.logoDataUrl?.length || 0 : 0,
        assets.filter((a) => a.placement !== 'disabled').map((a) => [a.id, a.placement, a.sizeBytes || 0]),
      ]),
    [assets, connection.webAppUrl, connection.sendKey, signature.showLogo, signature.logoDataUrl]
  );
  useEffect(() => {
    if (!hydrated || isEst || assetsVerified || verifyingAssets) return;
    if (!connection.webAppUrl.trim() || !connection.sendKey.trim()) return;
    if (lastAutoVerifyRef.current === activeAssetsKey) return;
    const timer = window.setTimeout(() => {
      lastAutoVerifyRef.current = activeAssetsKey;
      verifyAssetsRef.current();
    }, 800);
    return () => window.clearTimeout(timer);
  }, [hydrated, isEst, assetsVerified, verifyingAssets, activeAssetsKey, connection.webAppUrl, connection.sendKey]);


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

  const afterSend = useCallback(
    (student: Student, destination: string, result: StudentStatus, isTest: boolean, index?: number) => {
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

  const contentSignature = useMemo(
    () =>
      computeContentSignature({
        channel,
        subject,
        bodyHtml,
        customPlainText,
        examVariables,
        assets,
        signature,
      }),
    [channel, subject, bodyHtml, customPlainText, examVariables, assets, signature]
  );

  const testOk = testedSignature === contentSignature;

  const tokenMinutesLeft =
    channel === 'gmail_api' && gmailToken ? Math.max(0, Math.floor((gmailToken.expiresAt - nowTick) / 60_000)) : null;

  const estimateRunMinutes = useCallback(
    (count: number) => estimateBatchRunMinutes(count, batchSettings),
    [batchSettings]
  );

  const pendingForChecklist = [...selected].filter((idx) => statuses[idx]?.type !== 'ok').length;
  const estimatedRunMin = estimateRunMinutes(pendingForChecklist);
  const remainingToday = Math.max(0, batchSettings.dailyLimit - sentToday);
  const hasContent = subject.trim() !== '' && bodyHtml.replace(/<[^>]*>|&nbsp;/g, '').trim() !== '';

  const checklist = useMemo(
    () =>
      buildSendChecklist({
        channel,
        gmailToken,
        channelProblem,
        tokenMinutesLeft,
        pendingCount: pendingForChecklist,
        estimatedRunMin,
        assetsVerified,
        testOk,
        testedSignature,
        campaign,
        remainingToday,
        dailyLimit: batchSettings.dailyLimit,
        hasContent,
      }),
    [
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
    ]
  );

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
      !await confirmDialog(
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
    if (!await confirmDialog(`Se enviarán ${queue.length} correos desde tu cuenta de Google. ¿Continuar?`)) {
      return;
    }

    stopSignalRef.current = false;
    setSending(true);
    setProgressMax(queue.length);
    setProgressValue(0);
    setSendQueue(queue);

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
        const skip = await confirmDialog(
          `${recent.length} alumno(s) ya recibieron un correo en las últimas ${batchSettings.checkRecentHours} h:\n${sample}${
            recent.length > 4 ? '\n…' : ''
          }`,
          { title: 'Ya recibieron un correo', okLabel: 'Omitirlos', cancelLabel: 'Incluirlos igual' }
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
      const seguir = await confirmDialog(
        testedSignature
          ? 'Cambiaste el correo desde tu última prueba y no la has vuelto a enviar.\n\n' +
              'Te recomendamos enviarte una prueba y revisarla en tu bandeja antes de escribir a los alumnos.\n\n¿Enviar igual sin probar?'
          : 'Aún no te has enviado una prueba de este correo.\n\n' +
              'Te recomendamos enviarte una prueba y revisarla en tu bandeja antes de escribir a los alumnos.\n\n¿Enviar igual sin probar?'
      );
      if (!seguir) return;
    }

    const alreadyToday = getSentToday(sendingAccount);
    const remToday = Math.max(0, batchSettings.dailyLimit - alreadyToday);
    if (remToday === 0) {
      addToast(`Llegaste al tope diario de ${batchSettings.dailyLimit} correos para ${sendingAccount}.`, 'error');
      return;
    }
    if (queue.length > remToday) {
      if (
        !await confirmDialog(
          `Hoy quedan ${remToday} envío(s) dentro de tu tope de ${batchSettings.dailyLimit}. Se enviarán solo los primeros ${remToday}. ¿Continuar?`
        )
      ) {
        return;
      }
      queue = queue.slice(0, remToday);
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
      !await confirmDialog(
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
    setSendQueue(queue);
    setRunState({ phase: 'sending', countdownSec: 0, batchIndex: 1, batchCount });

    let sentInRun = 0;
    for (let i = 0; i < queue.length; i++) {
      await waitWhilePaused();
      if (stopSignalRef.current) break;

      if (getSentToday(sendingAccount) >= batchSettings.dailyLimit) {
        addToast(`Se alcanzó el tope diario de ${batchSettings.dailyLimit}. Envío detenido.`, 'error');
        break;
      }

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

  const sendLog = useMemo(
    () =>
      sendQueue
        .filter((idx) => students[idx])
        .map((idx) => ({
          idx,
          nombre: students[idx].NOMBRE,
          correo: students[idx].CORREO_INSTITUCIONAL,
          status: statuses[idx],
        })),
    [sendQueue, students, statuses]
  );

  const replyStats = useMemo(() => {
    const tracked = Object.values(statuses).filter((st) => (isEst ? st.gmailThreadId : st.type === 'ok'));
    return {
      bounced: Object.values(statuses).filter((st) => st.bounced).length,
      tracked: tracked.length,
      replied: tracked.filter((st) => st.replied).length,
      withAttachment: tracked.filter((st) => st.hasReplyAttachment).length,
    };
  }, [statuses, isEst]);

  /** Masivos: Apps Script busca en "Enviados" del correo del script los hilos con este asunto. */
  const verifyRepliesAppsScript = async () => {
    const asunto = subject.trim();
    if (!asunto) {
      addToast('Escribe el asunto con el que se envió el correo.', 'error');
      return;
    }
    if (!students.length) {
      addToast('Carga primero la lista de destinatarios.', 'error');
      return;
    }
    setVerifyingReplies(true);
    try {
      const { items, bounced } = await fetchRepliesBySubject(connection, asunto);
      // Por correo: la conversación más favorable (respondió > enviado)
      const porCorreo = new Map<string, (typeof items)[number]>();
      for (const item of items) {
        for (const correo of item.to) {
          const previo = porCorreo.get(correo);
          if (!previo || (item.replied && !previo.replied)) porCorreo.set(correo, item);
        }
      }
      const rebotados = new Set(bounced);
      let respondieron = 0;
      let conAdjunto = 0;
      let noEntregados = 0;
      let nuevas = 0;
      const next = { ...statuses };
      students.forEach((student, idx) => {
        const correo = extractEmail(student.CORREO_INSTITUCIONAL).toLowerCase();
        if (!correo) return;
        const previo = next[idx];
        if (rebotados.has(correo)) {
          noEntregados++;
          next[idx] = { ...previo, type: 'error', bounced: true, message: 'No entregado: la dirección rebotó.', channel: 'apps_script' };
          return;
        }
        const hilo = porCorreo.get(correo);
        if (!hilo) return;
        if (hilo.replied) {
          respondieron++;
          if (hilo.hasAttachment) conAdjunto++;
          if (!previo?.replied) nuevas++;
        }
        next[idx] = {
          ...previo,
          type: 'ok',
          channel: 'apps_script',
          bounced: false,
          replied: hilo.replied,
          hasReplyAttachment: hilo.hasAttachment,
          repliedAt: hilo.repliedAt || undefined,
        };
      });
      setStatuses(next);
      addToast(
        `${respondieron} respondieron (${conAdjunto} con adjunto) · ${noEntregados} no entregados · ${nuevas} nuevas.`,
        respondieron > 0 ? 'success' : 'info'
      );
    } catch (error) {
      addToast(error instanceof Error ? error.message : 'No se pudieron revisar las respuestas.', 'error');
    } finally {
      setVerifyingReplies(false);
    }
  };

  const handleVerifyReplies = async () => {
    if (!isEst) {
      await verifyRepliesAppsScript();
      return;
    }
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

  return {
    workspace,
    isEst,
    session,
    hydrated,
    theme,
    setTheme,
    connection,
    signature,
    examVariables,
    subject,
    setSubject,
    bodyHtml,
    setBodyHtml,
    customPlainText,
    setCustomPlainText,
    assets,
    callScripts,
    setCallScripts,
    editingAsset,
    setEditingAssetId,
    sheetTabs,
    selectedSheetGid,
    setSelectedSheetGid,
    loadingSheet,
    students,
    statuses,
    selected,
    setSelected,
    currentIndex,
    setCurrentIndex,
    sourceTitle,
    emptyMessage,
    sending,
    progressValue,
    progressMax,
    progressText,
    sendLog,
    assetsVerified,
    verifyingAssets,
    testEmail,
    setTestEmail,
    testStatus,
    toasts,
    addToast,
    gmailToken,
    gmailBusy,
    batchSettings,
    setBatchSettings: (patch: Partial<BatchSettings>) =>
      setBatchSettings((prev) => sanitizeBatchSettings({ ...prev, ...patch })),
    runState,
    campaign,
    setCampaign,
    sentToday,
    verifyingReplies,
    previewStudent,
    renderedPreview,
    totalEstimatedBytes,
    sessionEmail,
    channel,
    sendingAccount,
    channelProblem,
    inlineCount,
    attachmentCount,
    pendingSelectedCount,
    checklist,
    replyStats,
    handleLoginSuccess,
    handleLogout,
    connectSheetOptions,
    loadStudentsForGid,
    handleUpdateConnection,
    handleUpdateSignature,
    handleResetSignature,
    handleUpdateVariable,
    handleAddVariable,
    handleRemoveVariable,
    handleResetVariables,
    handleUpdateAsset,
    handleSaveEditedAsset,
    handleUploadAssetFiles,
    handleReplaceAssetFile,
    handleRestoreAssetOriginal,
    handleRemoveAsset,
    handleMoveAsset,
    handleAddPreset,
    handleApplyTemplate,
    handleResetTemplateAndAssets,
    handleUploadExcel,
    handleLoadDemoStudents,
    exportCsv: () => downloadStudentsCsvReport(students, statuses),
    handleConnectGmail,
    handleDisconnectGmail,
    handleVerifyAssets,
    handleSendOne,
    handleSendSelected,
    handleSendTest,
    handleUseEmailColumn,
    handleVerifyReplies,
    handleCopyText,
    stopSending: () => {
      stopSignalRef.current = true;
      pauseSignalRef.current = false;
    },
    pauseSending: () => {
      pauseSignalRef.current = true;
      setRunState((prev) => ({ ...prev, phase: 'paused' }));
    },
    resumeSending: () => {
      pauseSignalRef.current = false;
      setRunState((prev) => ({ ...prev, phase: 'sending' }));
    },
  };
}

export type StudioWorkspaceState = ReturnType<typeof useStudioWorkspace>;
