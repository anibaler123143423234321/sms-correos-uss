/**
 * Automatización de correos — Examen de suficiencia
 * Pegar en Extensiones > Apps Script de la hoja autorizada.
 *
 * Inicio recomendado: completa CONFIG y ejecuta preflightCompIII().
 */
const CONFIG = {
  // Deja vacío si el proyecto está vinculado a la hoja. Si no lo está, pega el ID.
  SPREADSHEET_ID: '1N9phL1MydbjofThEsxQ87xGbC4DUZqNw',
  // GID de la pestaña compartida. Déjalo vacío si solo hay una pestaña.
  SHEET_GID: '1506327089',
  // Debe coincidir con la clave escrita en el panel web.
  WEB_APP_KEY: 'ESCRIBE_AQUI_LA_CLAVE',
  // Obligatorio si el libro tiene más de una pestaña.
  SHEET_NAME: '',
  HEADER_ROW: 1,

  // DRY_RUN no modifica nada. DRAFT crea borradores. SEND requiere la doble confirmación.
  MODE: 'DRY_RUN',
  SEND_CONFIRMATION: '', // Escribe exactamente ENVIAR solo después de revisar el lote.
  MAX_PER_RUN: 25,

  // Usa títulos exactos de tu hoja si los aliases no los detectan.
  HEADERS: {
    course: '',
    studentName: '',
    institutionalEmail: 'Correo_Institucional',
    personalEmail1: 'Correo_Personal_1',
    personalEmail2: 'Correo_Personal_2',
    emailStatus: 'CORREO'
  },
  AUDIT_HEADER: 'Auditoría_correo_suficiencia',
  PENDING_STATUSES: ['PENDIENTE DE CONTACTAR', 'PENDIENTE'],

  // No tomes estos datos de un afiche de un ciclo anterior: completa los datos vigentes.
  EXAM: {
    cost: '',
    paymentDeadline: '',
    availableDates: '',
    morningHours: '',
    afternoonHours: '',
    modality: 'Virtual (mediante Zoom)',
    signature: 'Centro de Informática USS'
  },
  ATTACHMENT_FILE_IDS: [], // Opcional: IDs de los afiches actuales en Drive.
  SENDER_NAME: 'Centro de Informática USS'
};
const ATTACHMENTS_API_VERSION = 'email-assets-dynamic-3';

function preflightCompII() { return runBatch_('DRY_RUN', 'COMPUTACIÓN II'); }
function createDraftsCompII() { return runBatch_('DRAFT', 'COMPUTACIÓN II'); }
function sendCompII() { return runBatch_('SEND', 'COMPUTACIÓN II'); }
function preflightCompIII() { return runBatch_('DRY_RUN', 'COMPUTACIÓN III'); }
function createDraftsCompIII() { return runBatch_('DRAFT', 'COMPUTACIÓN III'); }
function sendCompIII() { return runBatch_('SEND', 'COMPUTACIÓN III'); }

function doGet(e) {
  const params = e && e.parameter ? e.parameter : {};
  const callback = String(params.callback || '');
  if (!/^[A-Za-z_$][\w$]{0,80}$/.test(callback)) {
    return ContentService.createTextOutput('Callback GET no válido.')
      .setMimeType(ContentService.MimeType.TEXT);
  }

  try {
    if (!CONFIG.WEB_APP_KEY) throw new Error('Configura WEB_APP_KEY en Code.gs.');
    if (params.key !== CONFIG.WEB_APP_KEY) throw new Error('La clave de acceso no es válida.');
    if (params.action === 'sheets') {
      const spreadsheet = getSpreadsheet_();
      const sheets = spreadsheet.getSheets();
      if (!sheets.length) throw new Error('El libro no contiene pestañas.');
      const configuredSheet = CONFIG.SHEET_GID
        ? sheets.find(function (item) { return String(item.getSheetId()) === String(CONFIG.SHEET_GID); })
        : CONFIG.SHEET_NAME ? spreadsheet.getSheetByName(CONFIG.SHEET_NAME) : sheets[0];
      return jsonpResponse_(callback, {
        ok: true,
        sheets: sheets.map(function (item) {
          return { name: item.getName(), gid: String(item.getSheetId()) };
        }),
        selectedSheetGid: String((configuredSheet || sheets[0]).getSheetId())
      });
    }
    if (params.action === 'replies') {
      return jsonpResponse_(callback, getReplies_(params));
    }
    if (params.action !== 'students') throw new Error('Acción GET no válida.');
    const sheet = getSheetForGid_(params.sheetGid);
    return jsonpResponse_(callback, {
      ok: true,
      apiVersion: ATTACHMENTS_API_VERSION,
      sheetName: sheet.getName(),
      sheetGid: String(sheet.getSheetId()),
      students: readStudents_(sheet)
    });
  } catch (error) {
    return jsonpResponse_(callback, {
      ok: false,
      error: error && error.message ? error.message : 'No se pudo leer la hoja.'
    });
  }
}

function doPost(e) {
  let sheetLock;
  let lockAcquired = false;
  let rowContext;
  let markedSending = false;
  let emailSent = false;
  try {
    const payload = JSON.parse(e.postData && e.postData.contents ? e.postData.contents : '{}');
    if (!CONFIG.WEB_APP_KEY) {
      return jsonResponse_({ ok: false, error: 'Configura WEB_APP_KEY en Code.gs.' });
    }
    if (!payload.key || payload.key !== CONFIG.WEB_APP_KEY) {
      return jsonResponse_({ ok: false, error: 'La clave de envío no es válida.' });
    }
    if (payload.action === 'validateAttachments') {
      const emailAssets = decodeEmailAssets_(payload.attachments, payload.inlineImages);
      return jsonResponse_({
        ok: true,
        apiVersion: ATTACHMENTS_API_VERSION,
        attachments: emailAssets.attachmentDetails,
        inlineImages: emailAssets.inlineImageDetails
      });
    }
    const recipient = String(payload.to || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      return jsonResponse_({ ok: false, error: 'El destinatario no tiene un correo válido.' });
    }

    if (payload.sheetRow !== null && payload.sheetRow !== undefined && payload.sheetRow !== '') {
      const sheetRow = Number(payload.sheetRow);
      if (!Number.isSafeInteger(sheetRow)) throw new Error('La fila del estudiante no es válida.');
      sheetLock = LockService.getScriptLock();
      lockAcquired = sheetLock.tryLock(5000);
      if (!lockAcquired) throw new Error('Hay otro envío en curso. Espera unos segundos e inténtalo nuevamente.');
      rowContext = getPendingSheetRow_(sheetRow, recipient, payload.sheetGid);
      rowContext.sheet.getRange(sheetRow, rowContext.statusColumn + 1).setValue('ENVIANDO');
      markedSending = true;
    }

    const subject = String(payload.subject || 'Examen de suficiencia – Computación III').slice(0, 180);
    const text = String(payload.text || '').slice(0, 50000);
    const html = String(payload.html || '').slice(0, 100000);
    const emailAssets = decodeEmailAssets_(payload.attachments, payload.inlineImages);
    const options = {};
    if (html) options.htmlBody = html;
    if (payload.senderName) options.name = String(payload.senderName).slice(0, 100);
    if (emailAssets.attachments.length) options.attachments = emailAssets.attachments;
    if (Object.keys(emailAssets.inlineImages).length) options.inlineImages = emailAssets.inlineImages;

    GmailApp.sendEmail(recipient, subject, text, options);
    emailSent = true;
    if (rowContext) {
      const auditColumn = getOrCreateAuditColumn_(rowContext.sheet);
      rowContext.sheet.getRange(rowContext.rowNumber, rowContext.statusColumn + 1).setValue('ENVIADO');
      rowContext.sheet.getRange(rowContext.rowNumber, auditColumn + 1)
        .setValue('PANEL · COMPUTACIÓN III · ' + timestamp_());
      SpreadsheetApp.flush();
    }
    return jsonResponse_({
      ok: true,
      apiVersion: ATTACHMENTS_API_VERSION,
      attachments: emailAssets.attachmentDetails.map(function (image) { return image.name; }),
      inlineImages: emailAssets.inlineImageDetails.map(function (image) { return image.cid; })
    });
  } catch (error) {
    let message = error && error.message ? error.message : 'Error al enviar el correo.';
    if (rowContext && markedSending && !emailSent) {
      try {
        rowContext.sheet.getRange(rowContext.rowNumber, rowContext.statusColumn + 1)
          .setValue(rowContext.originalStatus);
      } catch (restoreError) {
        message += ' No se pudo restaurar el estado pendiente: ' +
          (restoreError && restoreError.message ? restoreError.message : 'error desconocido') + '.';
      }
    } else if (rowContext && markedSending && emailSent) {
      message = 'El correo sí se envió, pero no se pudo confirmar su estado en la hoja. Revisa la fila antes de reintentar. ' + message;
    }
    return jsonResponse_({ ok: false, error: message });
  } finally {
    if (lockAcquired) sheetLock.releaseLock();
  }
}

function decodeEmailAssets_(attachmentItems, inlineItems) {
  const safeAttachments = Array.isArray(attachmentItems) ? attachmentItems : [];
  const safeInline = Array.isArray(inlineItems) ? inlineItems : [];

  if (safeAttachments.length > 8) {
    throw new Error('Se permiten como máximo 8 archivos adjuntos por correo.');
  }
  if (safeInline.length > 8) {
    throw new Error('Se permiten como máximo 8 imágenes incrustadas en el mensaje.');
  }

  let totalEncodedSize = 0;
  let totalDecodedSize = 0;
  const attachmentBlobs = [];
  const attachmentDetails = [];
  const inlineImages = {};
  const inlineImageDetails = [];
  const seenCids = {};

  safeAttachments.forEach(function (item, index) {
    const decoded = decodeAssetItem_(item, false, index);
    totalEncodedSize += decoded.encodedSize;
    totalDecodedSize += decoded.decodedSize;
    attachmentBlobs.push(decoded.blob);
    attachmentDetails.push({
      name: decoded.name,
      mimeType: decoded.mimeType,
      size: decoded.decodedSize
    });
  });

  safeInline.forEach(function (item, index) {
    const decoded = decodeAssetItem_(item, true, index);
    if (seenCids[decoded.cid]) {
      throw new Error('Hay un identificador CID duplicado en las imágenes del cuerpo: ' + decoded.cid);
    }
    seenCids[decoded.cid] = true;
    totalEncodedSize += decoded.encodedSize;
    totalDecodedSize += decoded.decodedSize;
    inlineImages[decoded.cid] = decoded.blob;
    inlineImageDetails.push({
      cid: decoded.cid,
      name: decoded.name,
      mimeType: decoded.mimeType,
      size: decoded.decodedSize
    });
  });

  if (totalEncodedSize > 14000000 || totalDecodedSize > 10000000) {
    throw new Error('El peso total de las imágenes y adjuntos supera el límite seguro de 10 MB.');
  }

  return {
    attachments: attachmentBlobs,
    inlineImages: inlineImages,
    attachmentDetails: attachmentDetails,
    inlineImageDetails: inlineImageDetails
  };
}

function decodeAssetItem_(item, isInline, index) {
  const allowedInlineMimes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  const allowedAttachmentMimes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'];
  const rawName = String(item && item.name || ('archivo-' + (index + 1) + '.png')).trim();
  const name = rawName.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || ('archivo-' + (index + 1) + '.png');
  const mimeType = String(item && item.mimeType || '').trim().toLowerCase();
  const data = String(item && item.data || '').replace(/\s+/g, '');
  const cid = String(item && item.cid || '').trim();

  const allowedMimes = isInline ? allowedInlineMimes : allowedAttachmentMimes;
  if (allowedMimes.indexOf(mimeType) < 0) {
    throw new Error('Tipo de archivo no permitido para "' + name + '": ' + mimeType);
  }
  if (isInline && !/^[A-Za-z0-9_-]{1,64}$/.test(cid)) {
    throw new Error('La imagen en línea "' + name + '" necesita un CID válido (letras, números, _ o -).');
  }
  if (!data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length > 7000000) {
    throw new Error('El contenido base64 de "' + name + '" no es válido o supera el tamaño permitido.');
  }
  const bytes = Utilities.base64Decode(data);
  if (!bytes.length || bytes.length > 5200000) {
    throw new Error('El archivo "' + name + '" está vacío o supera el máximo de 5 MB por archivo.');
  }
  return {
    blob: Utilities.newBlob(bytes, mimeType, name),
    name: name,
    mimeType: mimeType,
    cid: cid,
    encodedSize: data.length,
    decodedSize: bytes.length
  };
}

function getPendingSheetRow_(rowNumber, recipient, sheetGid) {
  const sheet = getSheetForGid_(sheetGid);
  if (rowNumber <= CONFIG.HEADER_ROW || rowNumber > sheet.getLastRow()) {
    throw new Error('La fila indicada no existe en la hoja.');
  }
  if (sheet.isRowHiddenByFilter(rowNumber)) {
    throw new Error('La fila ya no cumple los filtros activos de la hoja. Vuelve a cargar los datos.');
  }
  const width = sheet.getLastColumn();
  const headers = sheet.getRange(CONFIG.HEADER_ROW, 1, 1, width).getDisplayValues()[0];
  const courseColumn = findColumn_(headers, '', ['COMPUTACIÓN III'], true);
  const columns = {
    institutionalEmail: findColumn_(headers, CONFIG.HEADERS.institutionalEmail,
      ['CORREO INSTITUCIONAL', 'EMAIL INSTITUCIONAL'], false),
    personalEmail1: findColumn_(headers, CONFIG.HEADERS.personalEmail1,
      ['CORREO PERSONAL 1', 'EMAIL PERSONAL 1', 'CORREO PERSONAL'], false),
    personalEmail2: findColumn_(headers, CONFIG.HEADERS.personalEmail2,
      ['CORREO PERSONAL 2', 'EMAIL PERSONAL 2'], false),
    statusColumn: findColumn_(headers, CONFIG.HEADERS.emailStatus,
      ['ESTADO CORREO', 'CORREO ESTADO'], true)
  };
  const row = sheet.getRange(rowNumber, 1, 1, width).getDisplayValues()[0];
  if (!isZeroCourseFlag_(row[courseColumn])) throw new Error('El estudiante ya no califica para Computación III.');
  const originalStatus = row[columns.statusColumn];
  if (!isPending_(originalStatus)) throw new Error('El estado del estudiante ya no está pendiente.');
  const rowEmail = firstValidEmail_(row, columns);
  if (!rowEmail || rowEmail.toLowerCase() !== recipient.toLowerCase()) {
    throw new Error('El correo no coincide con el estudiante de esa fila.');
  }
  return {
    sheet: sheet,
    rowNumber: rowNumber,
    statusColumn: columns.statusColumn,
    originalStatus: originalStatus
  };
}

const REPLIES_API_VERSION = 'replies-1';

/**
 * Solo lectura: revisa en el Gmail de esta cuenta las conversaciones enviadas
 * con un asunto y dice, por destinatario, si respondió, si la respuesta trae
 * adjunto y si el correo rebotó. Va por páginas para no pasar el límite de tiempo.
 */
function getReplies_(params) {
  const subject = String(params.subject || '').replace(/["\\]/g, ' ').trim();
  if (!subject) throw new Error('Falta el asunto para buscar respuestas.');
  const start = Math.max(0, parseInt(params.start, 10) || 0);
  const size = Math.min(100, Math.max(1, parseInt(params.size, 10) || 100));
  const me = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  const esMio = function (message) {
    return me && String(message.getFrom() || '').toLowerCase().indexOf(me) >= 0;
  };
  const esRebote = function (message) {
    return /mailer-daemon|postmaster/i.test(String(message.getFrom() || ''));
  };

  const threads = GmailApp.search('in:sent subject:"' + subject + '"', start, size);
  const messagesByThread = threads.length ? GmailApp.getMessagesForThreads(threads) : [];
  const items = [];

  threads.forEach(function (thread, i) {
    const messages = messagesByThread[i] || [];
    const enviado = messages.filter(esMio)[0];
    if (!enviado) return;
    const destinatarios = extractEmails_(enviado.getTo());
    if (!destinatarios.length) return;
    const respuestas = messages.filter(function (m) { return !esMio(m) && !esRebote(m); });
    const ultima = respuestas[respuestas.length - 1];
    const conAdjunto = respuestas.some(function (m) {
      return m.getAttachments({ includeInlineImages: false }).length > 0;
    });
    items.push({
      to: destinatarios,
      threadId: thread.getId(),
      sentAt: enviado.getDate().toISOString(),
      replied: respuestas.length > 0,
      repliedAt: ultima ? ultima.getDate().toISOString() : '',
      replyFrom: ultima ? (extractEmails_(ultima.getFrom())[0] || '') : '',
      hasAttachment: conAdjunto,
      bounced: messages.some(esRebote)
    });
  });

  // Rebotes que llegaron en una conversación aparte (solo en la primera página)
  let bounced = [];
  if (start === 0) {
    const avisos = GmailApp.search('from:(mailer-daemon OR postmaster) newer_than:30d', 0, 100);
    const vistos = {};
    GmailApp.getMessagesForThreads(avisos).forEach(function (lista) {
      lista.forEach(function (m) {
        extractEmails_(m.getPlainBody()).forEach(function (correo) {
          if (correo !== me && !/mailer-daemon|postmaster|googlemail\.com$/.test(correo)) vistos[correo] = true;
        });
      });
    });
    bounced = Object.keys(vistos);
  }

  return {
    ok: true,
    apiVersion: REPLIES_API_VERSION,
    account: me,
    items: items,
    bounced: bounced,
    nextStart: threads.length === size ? start + size : null
  };
}

function extractEmails_(text) {
  const found = String(text || '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || [];
  return found.filter(function (correo, i) { return found.indexOf(correo) === i; });
}

function jsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function jsonpResponse_(callback, payload) {
  const json = JSON.stringify(payload).replace(/</g, '\\u003c');
  return ContentService.createTextOutput(callback + '(' + json + ');')
    .setMimeType(ContentService.MimeType.JAVASCRIPT);
}

function readStudents_(sheet) {
  sheet = sheet || getConfiguredSheet_();
  if (sheet.getLastRow() <= CONFIG.HEADER_ROW) return [];

  const width = sheet.getLastColumn();
  const headers = sheet.getRange(CONFIG.HEADER_ROW, 1, 1, width).getDisplayValues()[0];
  const courseColumn = findColumn_(headers, '', ['COMPUTACIÓN III'], false);
  if (courseColumn < 0) throw new Error('No se encontró la columna COMPUTACION_III.');
  const columns = {
    name: findColumn_(headers, CONFIG.HEADERS.studentName,
      ['NOMBRES', 'NOMBRE', 'NOMBRE COMPLETO', 'ESTUDIANTE', 'ALUMNO', 'APELLIDOS Y NOMBRES'], false),
    code: findColumn_(headers, '', ['CÓDIGO', 'CODIGO', 'CÓDIGO UNIVERSITARIO', 'CODUNIV'], false),
    school: findColumn_(headers, '', ['ESCUELA', 'ESCUELA PROFESIONAL', 'CARRERA', 'PROGRAMA'], false),
    institutionalEmail: findColumn_(headers, CONFIG.HEADERS.institutionalEmail,
      ['CORREO INSTITUCIONAL', 'EMAIL INSTITUCIONAL'], false),
    personalEmail1: findColumn_(headers, CONFIG.HEADERS.personalEmail1,
      ['CORREO PERSONAL 1', 'EMAIL PERSONAL 1', 'CORREO PERSONAL'], false),
    personalEmail2: findColumn_(headers, CONFIG.HEADERS.personalEmail2,
      ['CORREO PERSONAL 2', 'EMAIL PERSONAL 2'], false),
    emailStatus: findColumn_(headers, CONFIG.HEADERS.emailStatus,
      ['ESTADO CORREO', 'CORREO ESTADO'], true)
  };
  if ([columns.institutionalEmail, columns.personalEmail1, columns.personalEmail2]
    .every(function (column) { return column < 0; })) {
    throw new Error('No se encontró ninguna columna de correo. Revisa CONFIG.HEADERS.');
  }
  const rows = sheet.getRange(CONFIG.HEADER_ROW + 1, 1, sheet.getLastRow() - CONFIG.HEADER_ROW, width)
    .getDisplayValues();
  const seen = {};
  const students = [];
  rows.forEach(function (row, index) {
    if (!isZeroCourseFlag_(row[courseColumn]) || !isPending_(row[columns.emailStatus])) return;
    const email = firstValidEmail_(row, columns);
    if (!email) return;
    const sheetRow = CONFIG.HEADER_ROW + 1 + index;
    if (sheet.isRowHiddenByFilter(sheetRow)) return;
    const emailKey = email.toLowerCase();
    if (seen[emailKey]) return;
    seen[emailKey] = true;
    students.push({
      SHEET_ROW: sheetRow,
      NOMBRE: columns.name >= 0 ? row[columns.name].trim() : '',
      CODIGO: columns.code >= 0 ? row[columns.code].trim() : '',
      ESCUELA: columns.school >= 0 ? row[columns.school].trim() : '',
      CORREO_INSTITUCIONAL: email
    });
  });
  return students;
}

function getSpreadsheet_() {
  const spreadsheet = CONFIG.SPREADSHEET_ID
    ? SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID)
    : SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error('No se pudo abrir la hoja de cálculo configurada.');
  return spreadsheet;
}

function getSheetForGid_(sheetGid) {
  if (!sheetGid) return getConfiguredSheet_();
  const spreadsheet = getSpreadsheet_();
  const sheet = spreadsheet.getSheets().find(function (item) {
    return String(item.getSheetId()) === String(sheetGid);
  });
  if (!sheet) throw new Error('La pestaña seleccionada no pertenece a esta hoja de cálculo.');
  return sheet;
}

function getConfiguredSheet_() {
  const spreadsheet = getSpreadsheet_();
  const sheets = spreadsheet.getSheets();
  const sheet = CONFIG.SHEET_GID
    ? sheets.find(function (item) { return String(item.getSheetId()) === String(CONFIG.SHEET_GID); })
    : CONFIG.SHEET_NAME
      ? spreadsheet.getSheetByName(CONFIG.SHEET_NAME)
      : sheets.length === 1 ? sheets[0] : null;
  if (!sheet) throw new Error('No se encontró la pestaña configurada. Revisa SHEET_GID o SHEET_NAME.');
  return sheet;
}

function runBatch_(action, course) {
  assertActionAllowed_(action);
  if (action !== 'DRY_RUN') assertExamConfigured_();
  const lock = LockService.getDocumentLock() || LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error('Hay otro lote en ejecución. Intenta nuevamente en unos segundos.');

  try {
    const context = getContext_(course);
    const candidates = context.candidates;
    const report = {
      action: action,
      course: course,
      candidates: candidates.length,
      excluded: context.excluded,
      sample: candidates.slice(0, 5).map(function (r) {
        return { row: r.rowNumber, recipient: maskEmail_(r.email) };
      })
    };

    if (action === 'DRY_RUN') {
      Logger.log(JSON.stringify(report, null, 2));
      return report;
    }
    if (!candidates.length) {
      Logger.log(JSON.stringify(report, null, 2));
      return report;
    }
    if (candidates.length > CONFIG.MAX_PER_RUN) {
      throw new Error('El lote tiene ' + candidates.length + ' filas y supera MAX_PER_RUN (' + CONFIG.MAX_PER_RUN + '). Revísalo antes de ampliarlo.');
    }
    if (action === 'SEND' && candidates.length > MailApp.getRemainingDailyQuota()) {
      throw new Error('La cuota diaria disponible no alcanza para este lote. No se enviaron correos.');
    }

    const attachments = getAttachments_();
    const auditColumn = getOrCreateAuditColumn_(context.sheet);
    let completed = 0;
    let failed = 0;

    candidates.forEach(function (recipient) {
      try {
        const subject = buildSubject_(course);
        const plainBody = buildPlainText_(recipient.name, course);
        const htmlBody = buildSufficiencyEmailHtml_(recipient.name, course);
        const options = { htmlBody: htmlBody };
        if (CONFIG.SENDER_NAME) options.name = CONFIG.SENDER_NAME;
        if (attachments.length) options.attachments = attachments;

        if (action === 'DRAFT') {
          GmailApp.createDraft(recipient.email, subject, plainBody, options);
        } else {
          GmailApp.sendEmail(recipient.email, subject, plainBody, options);
        }

        const stamp = timestamp_();
        context.sheet.getRange(recipient.rowNumber, context.columns.emailStatus + 1)
          .setValue(action === 'DRAFT' ? 'BORRADOR CREADO' : 'ENVIADO');
        context.sheet.getRange(recipient.rowNumber, auditColumn + 1)
          .setValue(action + ' · ' + course + ' · ' + stamp);
        completed++;
      } catch (error) {
        failed++;
        Logger.log('Fila ' + recipient.rowNumber + ': ' + error.message);
      }
    });
    SpreadsheetApp.flush();
    report.completed = completed;
    report.failed = failed;
    Logger.log(JSON.stringify(report, null, 2));
    return report;
  } finally {
    lock.releaseLock();
  }
}

function assertActionAllowed_(action) {
  if (action === 'DRY_RUN') return;
  if (CONFIG.MODE !== action) {
    throw new Error('CONFIG.MODE debe ser ' + action + ' para ejecutar esta función. El modo actual es ' + CONFIG.MODE + '.');
  }
  if (action === 'SEND' && CONFIG.SEND_CONFIRMATION !== 'ENVIAR') {
    throw new Error('Para enviar, escribe ENVIAR en CONFIG.SEND_CONFIRMATION después de revisar el preflight.');
  }
}

function assertExamConfigured_() {
  const required = ['cost', 'paymentDeadline', 'availableDates', 'morningHours', 'afternoonHours', 'modality', 'signature'];
  const missing = required.filter(function (key) { return !String(CONFIG.EXAM[key] || '').trim(); });
  if (missing.length) throw new Error('Completa los datos vigentes en CONFIG.EXAM: ' + missing.join(', ') + '.');
}

function getContext_(course) {
  const sheet = getConfiguredSheet_();
  if (sheet.getLastRow() <= CONFIG.HEADER_ROW) throw new Error('La hoja no contiene filas de datos.');

  const width = sheet.getLastColumn();
  const headers = sheet.getRange(CONFIG.HEADER_ROW, 1, 1, width).getDisplayValues()[0];
  const courseFlagColumn = findColumn_(headers, '', [course], false);
  const columns = {
    course: findColumn_(headers, CONFIG.HEADERS.course, ['CURSO', 'ASIGNATURA', 'CURSO SOLICITADO', 'NOMBRE DEL CURSO'], false),
    studentName: findColumn_(headers, CONFIG.HEADERS.studentName, ['NOMBRES', 'NOMBRE COMPLETO', 'ESTUDIANTE', 'ALUMNO', 'APELLIDOS Y NOMBRES'], false),
    institutionalEmail: findColumn_(headers, CONFIG.HEADERS.institutionalEmail, ['CORREO INSTITUCIONAL', 'EMAIL INSTITUCIONAL'], false),
    personalEmail1: findColumn_(headers, CONFIG.HEADERS.personalEmail1, ['CORREO PERSONAL 1', 'EMAIL PERSONAL 1', 'CORREO PERSONAL'], false),
    personalEmail2: findColumn_(headers, CONFIG.HEADERS.personalEmail2, ['CORREO PERSONAL 2', 'EMAIL PERSONAL 2'], false),
    emailStatus: findColumn_(headers, CONFIG.HEADERS.emailStatus, ['ESTADO CORREO', 'CORREO ESTADO'], true)
  };
  if (courseFlagColumn < 0 && columns.course < 0) {
    throw new Error('No se encontró una columna para filtrar el curso ' + course + '.');
  }
  if ([columns.institutionalEmail, columns.personalEmail1, columns.personalEmail2].every(function (column) { return column < 0; })) {
    throw new Error('No se encontró ninguna columna de correo. Completa CONFIG.HEADERS.');
  }

  const rows = sheet.getRange(CONFIG.HEADER_ROW + 1, 1, sheet.getLastRow() - CONFIG.HEADER_ROW, width).getDisplayValues();
  const seen = {};
  const candidates = [];
  const excluded = { course: 0, status: 0, noEmail: 0, duplicate: 0 };
  rows.forEach(function (row, index) {
    const matchesCourse = courseFlagColumn >= 0
      ? isZeroCourseFlag_(row[courseFlagColumn])
      : courseMatches_(row[columns.course], course);
    if (!matchesCourse) { excluded.course++; return; }
    if (!isPending_(row[columns.emailStatus])) { excluded.status++; return; }
    const email = firstValidEmail_(row, columns);
    if (!email) { excluded.noEmail++; return; }
    const emailKey = email.toLowerCase();
    if (seen[emailKey]) { excluded.duplicate++; return; }
    seen[emailKey] = true;
    candidates.push({
      rowNumber: CONFIG.HEADER_ROW + 1 + index,
      name: columns.studentName >= 0 ? row[columns.studentName].trim() : '',
      email: email
    });
  });
  return { sheet: sheet, columns: columns, candidates: candidates, excluded: excluded };
}

function findColumn_(headers, configuredName, aliases, required) {
  const normalizedHeaders = headers.map(normalize_);
  const names = [configuredName].concat(aliases).filter(function (name) { return String(name || '').trim(); });
  for (let i = 0; i < names.length; i++) {
    const index = normalizedHeaders.indexOf(normalize_(names[i]));
    if (index >= 0) return index;
  }
  if (required) throw new Error('No se encontró el encabezado requerido: ' + names.join(' / ') + '.');
  return -1;
}

function isPending_(value) {
  const status = normalize_(value);
  return CONFIG.PENDING_STATUSES.some(function (pending) { return status === normalize_(pending); });
}

function courseMatches_(value, course) {
  const haystack = normalize_(value);
  const needle = normalize_(course);
  const start = haystack.indexOf(needle);
  if (start < 0) return false;
  const before = start === 0 ? '' : haystack.charAt(start - 1);
  const after = haystack.charAt(start + needle.length);
  return !/[A-Z0-9]/.test(before) && !/[A-Z0-9]/.test(after);
}

function isZeroCourseFlag_(value) {
  return /^[-+]?0+(?:[.,]0+)?$/.test(String(value == null ? '' : value).trim());
}

function firstValidEmail_(row, columns) {
  const order = [columns.institutionalEmail, columns.personalEmail1, columns.personalEmail2];
  for (let i = 0; i < order.length; i++) {
    const email = order[i] >= 0 ? String(row[order[i]] || '').trim() : '';
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return email;
  }
  return '';
}

function getOrCreateAuditColumn_(sheet) {
  const headers = sheet.getRange(CONFIG.HEADER_ROW, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
  const index = headers.map(normalize_).indexOf(normalize_(CONFIG.AUDIT_HEADER));
  if (index >= 0) return index;
  const newColumn = sheet.getLastColumn() + 1;
  sheet.getRange(CONFIG.HEADER_ROW, newColumn).setValue(CONFIG.AUDIT_HEADER);
  return newColumn - 1;
}

function getAttachments_() {
  return CONFIG.ATTACHMENT_FILE_IDS.filter(String).map(function (fileId) {
    return DriveApp.getFileById(fileId).getBlob();
  });
}

function buildSubject_(course) {
  if (normalize_(course) === 'COMPUTACION III') return 'EXAMEN DE SUFICIENCIA — COMPUTACIÓN III';
  return 'INFORMACIÓN Y PROCEDIMIENTO PARA EL EXAMEN DE SUFICIENCIA — ' + course;
}

function buildPlainText_(studentName, course) {
  const greeting = studentName ? 'Hola, ' + studentName + ':' : 'Hola:';
  const exam = CONFIG.EXAM;
  return [
    greeting,
    '',
    courseIntroductionPlain_(course),
    '',
    'INFORMACIÓN DEL EXAMEN',
    'Costo: ' + exam.cost,
    'Fecha máxima de pago: ' + exam.paymentDeadline,
    'Modalidad: ' + exam.modality,
    'Fechas disponibles: ' + exam.availableDates,
    'Turno mañana: ' + exam.morningHours,
    'Turno tarde: ' + exam.afternoonHours,
    '',
    'Luego de programar y efectuar el pago en Campus USS, responda a este correo adjuntando el comprobante e indicando la fecha y el horario elegidos.',
    'Tras validar el comprobante, recibirá contenidos, enlace de Zoom e indicaciones para rendir el examen.',
    '',
    'Saludos,',
    buildEmailSignaturePlain_(exam.signature)
  ].join('\n');
}

function buildSufficiencyEmailHtml_(studentName, course) {
  const exam = CONFIG.EXAM;
  const greeting = studentName ? 'Hola, ' + escapeHtml_(studentName) + ':' : 'Hola:';
  const field = function (label, value) {
    return '<tr><td style="padding:7px 0;color:#51605a;font-size:14px;line-height:20px;">' + escapeHtml_(label) + '</td><td style="padding:7px 0;text-align:right;color:#14231d;font-size:14px;font-weight:700;line-height:20px;">' + escapeHtml_(value) + '</td></tr>';
  };
  return [
    '<!doctype html><html lang="es"><body style="margin:0;padding:0;background:#edf2ef;font-family:Arial,Helvetica,sans-serif;color:#1b2521;">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#edf2ef;"><tr><td align="center" style="padding:28px 12px;">',
    '<table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden;">',
    '<tr><td style="padding:28px 34px;background:#0b4736;color:#ffffff;"><div style="font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#b9de57;">Centro de Informática USS</div><h1 style="margin:10px 0 0;font-size:27px;line-height:34px;font-weight:700;">Examen de suficiencia</h1><p style="margin:8px 0 0;font-size:15px;line-height:22px;color:#e1eee8;">Información y procedimiento de inscripción</p></td></tr>',
    '<tr><td style="padding:30px 34px 10px;"><p style="margin:0 0 16px;font-size:16px;line-height:24px;">' + greeting + '</p>',
    '<p style="margin:0 0 24px;font-size:16px;line-height:24px;">' + courseIntroductionHtml_(course) + '</p>',
    '<h2 style="margin:0 0 12px;color:#0b4736;font-size:20px;line-height:26px;">1. Información del examen</h2>',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 22px;padding:14px 18px;background:#f2f7f0;border:1px solid #d5e6d6;border-radius:10px;">' +
      field('Costo', exam.cost) + field('Fecha máxima de pago', exam.paymentDeadline) + field('Modalidad', exam.modality) + field('Fechas disponibles', exam.availableDates) + '</table>',
    '<h2 style="margin:0 0 12px;color:#0b4736;font-size:20px;line-height:26px;">2. Horarios disponibles</h2>',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 22px;"><tr><td width="50%" style="padding:15px 14px;background:#eff7fa;border:1px solid #cce5ed;border-radius:10px;vertical-align:top;"><strong style="color:#075c77;font-size:15px;">Turno mañana</strong><br><span style="font-size:14px;line-height:22px;">' + escapeHtml_(exam.morningHours) + '</span></td><td style="width:12px;"></td><td width="50%" style="padding:15px 14px;background:#f5f1e9;border:1px solid #e8dcc1;border-radius:10px;vertical-align:top;"><strong style="color:#725312;font-size:15px;">Turno tarde</strong><br><span style="font-size:14px;line-height:22px;">' + escapeHtml_(exam.afternoonHours) + '</span></td></tr></table>',
    '<h2 style="margin:0 0 12px;color:#0b4736;font-size:20px;line-height:26px;">3. Procedimiento para la inscripción</h2>',
    '<ol style="margin:0 0 22px;padding-left:21px;font-size:16px;line-height:24px;"><li style="margin-bottom:9px;">Ingrese a su <strong>Campus USS</strong> y programe el pago correspondiente al examen de suficiencia.</li><li style="margin-bottom:9px;">Efectúe el pago y descargue su comprobante.</li><li>Responda a este correo adjuntando el <strong>comprobante de pago</strong> e indicando la fecha y horario elegidos.</li></ol>',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 22px;background:#fff8de;border-left:4px solid #75ad35;"><tr><td style="padding:16px 18px;"><strong style="font-size:15px;color:#385d13;">Después de validar el pago</strong><p style="margin:7px 0 0;font-size:15px;line-height:22px;">Recibirá los contenidos del examen, el enlace de Zoom y las indicaciones necesarias para rendirlo.</p></td></tr></table>',
    '<p style="margin:0 0 24px;font-size:16px;line-height:24px;">Agradeceremos realizar el procedimiento dentro de las fechas establecidas para asegurar su programación.</p><p style="margin:0;font-size:16px;line-height:24px;">Saludos,</p></td></tr>',
    '<tr><td style="padding:0 34px 24px;">' + buildEmailSignatureHtml_(exam.signature) + '</td></tr>',
    '<tr><td style="padding:16px 34px;background:#f3f6f4;color:#61716a;font-size:12px;line-height:18px;">Este correo contiene información del proceso de inscripción al examen de suficiencia.</td></tr>',
    '</table></td></tr></table></body></html>'
  ].join('');
}

function buildEmailSignaturePlain_(department) {
  return [
    'Ing. Dagner Anibal Chumán Lluen',
    'Especialista CIS',
    department || 'Centro de Informática',
    'Cel: 986724506',
    'clluendagnerani@uss.edu.pe',
    'Universidad Señor de Sipán',
    'https://www.uss.edu.pe/',
    'Facebook: https://www.facebook.com/ussipan',
    'Instagram: https://www.instagram.com/ussipan/',
    'X / Twitter: https://x.com/ussipan',
    'LinkedIn: https://www.linkedin.com/school/ussipan',
    '',
    'AVISO LEGAL: Este correo electrónico (incluidos los archivos adjuntos) puede contener información confidencial, privada y privilegiada, por lo que queda prohibida su divulgación o uso no autorizados. Si ha recibido este correo electrónico por error, notifíquelo al remitente y elimínelo de su sistema.',
    '',
    'DISCLAIMER: This email (including any attachments) may contain confidential, proprietary and privileged information, and unauthorized disclosure or use is prohibited. If you received this email in error, please notify the sender and delete this email from your system.'
  ].join('\n');
}

function buildEmailSignatureHtml_(department) {
  return [
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:22px;font-family:Arial,Helvetica,sans-serif;color:#333;">',
    '<tr><td width="156" valign="top" style="width:156px;padding:0 18px 0 0;"><a href="https://www.uss.edu.pe/"><img src="https://transformatumundo.pe/firmauss/logo-firma.png" alt="Logo USS" width="112" height="112" style="display:block;width:112px;height:112px;border:0;"></a></td>',
    '<td valign="middle" style="font-size:16px;line-height:20px;"><div style="font-size:12px;line-height:16px;font-weight:700;text-transform:uppercase;color:#383838;">Universidad Señor de Sipán</div><div style="font-family:Georgia,\'Times New Roman\',serif;font-size:28px;line-height:30px;font-weight:700;color:#202020;">Ing. Dagner Anibal Chumán Lluen</div><div style="font-weight:700;">Especialista CIS</div><div>' + escapeHtml_(department || 'Centro de Informática') + '</div><div>Cel: <a href="tel:986724506" style="color:#333;text-decoration:none;">986724506</a></div><div><a href="mailto:clluendagnerani@uss.edu.pe" style="color:#06c;">clluendagnerani@uss.edu.pe</a></div></td></tr>',
    '<tr><td></td><td style="padding:16px 0 12px;"><a href="https://www.facebook.com/ussipan"><img src="https://transformatumundo.pe/firmauss/fb.jpg" alt="Facebook" width="36" height="36" style="border:0;margin-right:10px;"></a><a href="https://www.instagram.com/ussipan/"><img src="https://transformatumundo.pe/firmauss/ig.jpg" alt="Instagram" width="36" height="36" style="border:0;margin-right:10px;"></a><a href="https://x.com/ussipan"><img src="https://transformatumundo.pe/firmauss/x.jpg" alt="X / Twitter" width="36" height="36" style="border:0;margin-right:10px;"></a><a href="https://www.linkedin.com/school/ussipan"><img src="https://transformatumundo.pe/firmauss/in.jpg" alt="LinkedIn" width="36" height="36" style="border:0;"></a></td></tr>',
    '<tr><td></td><td style="padding:6px 0 0;color:#62626c;font-size:11px;line-height:16px;"><strong>AVISO LEGAL:</strong> Este correo electrónico (incluidos los archivos adjuntos) puede contener información confidencial, privada y privilegiada, por lo que queda prohibida su divulgación o uso no autorizados. Si ha recibido este correo electrónico por error, notifíquelo al remitente y elimínelo de su sistema.<br><br><strong>DISCLAIMER:</strong> This email (including any attachments) may contain confidential, proprietary and privileged information, and unauthorized disclosure or use is prohibited. If you received this email in error, please notify the sender and delete this email from your system.</td></tr>',
    '</table>'
  ].join('');
}

function courseIntroductionPlain_(course) {
  if (normalize_(course) === 'COMPUTACION III') {
    return 'Somos del Centro de Informática de la Universidad Señor de Sipán. Le compartimos la información del examen de suficiencia de Computación III, una opción para rendirlo en lugar de llevar el curso completo.';
  }
  return 'Somos del Centro de Informática de la Universidad Señor de Sipán. Le compartimos la información del examen de suficiencia de ' + course + '.';
}

function courseIntroductionHtml_(course) {
  if (normalize_(course) === 'COMPUTACION III') {
    return 'Somos del Centro de Informática de la Universidad Señor de Sipán. Le compartimos la información del <strong>examen de suficiencia de Computación III</strong>, una opción para rendirlo en lugar de llevar el curso completo.';
  }
  return 'Somos del Centro de Informática de la Universidad Señor de Sipán. Le compartimos la información del examen de suficiencia de <strong>' + escapeHtml_(course) + '</strong>.';
}

function normalize_(value) {
  return String(value || '').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
}
function escapeHtml_(value) {
  return String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}
function maskEmail_(email) {
  const parts = String(email).split('@');
  return parts.length === 2 ? parts[0].slice(0, 1) + '***@' + parts[1] : 'correo no válido';
}
function timestamp_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
}
