import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  ImagePlus,
  ListChecks,
  Monitor,
  PencilLine,
  Plus,
  Smartphone,
  User,
  Users,
  XCircle,
} from 'lucide-react';
import { isValidEmail, renderEmail } from '../lib/emailEngine';
import {
  estimateDataUrlBytes,
  readFileAsDataUrl,
  sanitizeCid,
  sanitizeFilename,
} from '../lib/imageUtils';
import type { Atributo } from '../lib/excelAtributos';
import { combinar, revisarPlantilla, type Destinatario, type ModoEnvio } from '../lib/plantillaExcel';
import {
  deleteAssetBinary,
  loadAssetBinary,
  readJsonStorage,
  saveAssetBinary,
  writeJsonStorage,
} from '../lib/storage';
import type { ConnectionConfig, EmailAsset, SignatureConfig, Student } from '../lib/types';
import { ExcelEnvio } from './ExcelEnvio';
import { RichEmailEditor, type RichEmailEditorHandle } from './RichEmailEditor';

interface ExcelPlantillaProps {
  atributos: Atributo[];
  destinatarios: Destinatario[];
  /** Filas seleccionadas que no tienen un correo válido. */
  sinCorreo: number;
  modo: ModoEnvio;
  onCambiarModo: (modo: ModoEnvio) => void;
  columnaCorreo: string;
  signature: SignatureConfig;
  senderName: string;
  senderEmail: string;
  connection: ConnectionConfig;
  onVolver: () => void;
  onCopyText: (text: string) => void;
  onToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

const MAX_LISTA = 200;
const ASSETS_KEY = 'xl_assets';

/** Imágenes guardadas sin su contenido (que va en IndexedDB). */
type AssetGuardado = Omit<EmailAsset, 'editedDataUrl'>;

const usaImagen = (html: string, cid: string) => html.includes(`[[IMG:${cid}]]`);

const ESTUDIANTE_VACIO: Student = {
  SOURCE_ROW: 0,
  SHEET_ROW: null,
  NOMBRE: '',
  CODIGO: '',
  ESCUELA: '',
  CORREO_INSTITUCIONAL: '',
};

/**
 * Paso 2: el mensaje con los campos del Excel y su vista previa, llenada con
 * los datos de cada destinatario seleccionado en la hoja.
 */
export const ExcelPlantilla: React.FC<ExcelPlantillaProps> = ({
  atributos,
  destinatarios,
  sinCorreo,
  modo,
  onCambiarModo,
  columnaCorreo,
  signature,
  senderName,
  senderEmail,
  connection,
  onVolver,
  onCopyText,
  onToast,
}) => {
  const [asunto, setAsunto] = useState(() => readJsonStorage<string>('xl_asunto', ''));
  const [cuerpoHtml, setCuerpoHtml] = useState(() => readJsonStorage<string>('xl_cuerpoHtml', ''));
  const [indice, setIndice] = useState(0);
  const [pantalla, setPantalla] = useState<'editar' | 'vista'>('editar');
  const [dispositivo, setDispositivo] = useState<'escritorio' | 'movil'>('escritorio');
  const [menuCampos, setMenuCampos] = useState(false);
  const asuntoRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<RichEmailEditorHandle>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const imagenInputRef = useRef<HTMLInputElement>(null);
  const [assets, setAssets] = useState<EmailAsset[]>([]);
  const [assetsListos, setAssetsListos] = useState(false);
  const porInsertarRef = useRef<string[]>([]);

  // Recupera las imágenes guardadas y descarta las que ya no están en el mensaje.
  useEffect(() => {
    let activo = true;
    (async () => {
      const guardados = readJsonStorage<AssetGuardado[]>(ASSETS_KEY, []);
      const html = readJsonStorage<string>('xl_cuerpoHtml', '');
      const vigentes: EmailAsset[] = [];
      for (const a of guardados) {
        const dataUrl = usaImagen(html, a.cid) ? await loadAssetBinary(a.id) : undefined;
        if (dataUrl) vigentes.push({ ...a, editedDataUrl: dataUrl });
        else deleteAssetBinary(a.id);
      }
      if (!activo) return;
      setAssets(vigentes);
      setAssetsListos(true);
    })();
    return () => {
      activo = false;
    };
  }, []);

  useEffect(() => {
    if (!assetsListos) return;
    writeJsonStorage(
      ASSETS_KEY,
      assets.map(({ editedDataUrl: _omitir, ...resto }) => resto)
    );
  }, [assets, assetsListos]);

  // Inserta en el cursor las imágenes recién agregadas, cuando el editor ya las conoce.
  useEffect(() => {
    if (!porInsertarRef.current.length) return;
    const cids = porInsertarRef.current;
    porInsertarRef.current = [];
    cids.forEach((cid) => editorRef.current?.insertImageToken(cid));
  }, [assets]);

  const agregarImagenes = async (archivos: FileList | File[]) => {
    const lista = Array.from(archivos).filter((f) => f.type.startsWith('image/'));
    if (!lista.length) {
      onToast('Elige una imagen PNG, JPG, WEBP o GIF.', 'error');
      return;
    }
    const cids = new Set(assets.map((a) => a.cid));
    const nuevas: EmailAsset[] = [];
    for (const archivo of lista) {
      try {
        const dataUrl = await readFileAsDataUrl(archivo);
        const base = archivo.name.replace(/\.[^.]+$/, '') || 'imagen';
        const cid = sanitizeCid(base, cids);
        cids.add(cid);
        const id = `xl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await saveAssetBinary(id, dataUrl);
        nuevas.push({
          id,
          cid,
          name: sanitizeFilename(archivo.name, 'png'),
          title: base.replace(/[-_]+/g, ' '),
          placement: 'inline',
          sourceUrl: '',
          editedDataUrl: dataUrl,
          mimeType: archivo.type || 'image/png',
          alt: base.replace(/[-_]+/g, ' '),
          plainTextLabel: `[Imagen: ${base}]`,
          widthPercent: 100,
          maxWidthPx: 640,
          align: 'center',
          rounded: false,
          border: false,
          sizeBytes: estimateDataUrlBytes(dataUrl),
        });
      } catch (error) {
        onToast(error instanceof Error ? error.message : 'No se pudo leer la imagen.', 'error');
      }
    }
    if (!nuevas.length) return;
    porInsertarRef.current = nuevas.map((a) => a.cid);
    setAssets((prev) => [...prev, ...nuevas]);
  };

  const actualizarAsset = (id: string, cambios: Partial<EmailAsset>) =>
    setAssets((prev) => prev.map((a) => (a.id === id ? { ...a, ...cambios } : a)));

  /** Solo viajan las imágenes que siguen en el mensaje (borrarlas del texto las quita). */
  const assetsUsados = useMemo(
    () => assets.filter((a) => a.placement === 'inline' && usaImagen(cuerpoHtml, a.cid)),
    [assets, cuerpoHtml]
  );

  useEffect(() => writeJsonStorage('xl_asunto', asunto), [asunto]);
  useEffect(() => writeJsonStorage('xl_cuerpoHtml', cuerpoHtml), [cuerpoHtml]);
  useEffect(() => setIndice((i) => Math.min(i, Math.max(0, destinatarios.length - 1))), [destinatarios.length]);

  useEffect(() => {
    if (!menuCampos) return;
    const fuera = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuCampos(false);
    };
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && setMenuCampos(false);
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('mousedown', fuera);
      document.removeEventListener('keydown', tecla);
    };
  }, [menuCampos]);

  const claves = useMemo(() => new Set(atributos.map((a) => a.clave)), [atributos]);
  const unicos = useMemo(() => [...new Set(destinatarios.map((d) => d.correo))], [destinatarios]);
  const actual = modo === 'individual' ? destinatarios[indice] || null : null;

  const vista = useMemo(() => {
    const opciones = { firma: signature.name };
    const cuerpo = combinar(cuerpoHtml, actual, claves, { html: true, marcar: true, ...opciones });
    return {
      asunto: combinar(asunto, actual, claves, { html: false, ...opciones }),
      html: renderEmail({
        subject: '',
        bodyHtml: cuerpo,
        student: { ...ESTUDIANTE_VACIO, CORREO_INSTITUCIONAL: actual?.correo || '' },
        examVariables: [],
        signature,
        assets: assetsUsados,
        preview: true,
      }).html,
    };
  }, [asunto, cuerpoHtml, actual, claves, signature, assetsUsados]);

  /** El correo que de verdad se envía a una fila: sin las marcas de la vista previa. */
  const construirCorreo = (d: Destinatario | null) => {
    const opciones = { firma: signature.name };
    return renderEmail({
      subject: combinar(asunto, d, claves, { html: false, ...opciones }),
      bodyHtml: combinar(cuerpoHtml, d, claves, { html: true, ...opciones }),
      student: { ...ESTUDIANTE_VACIO, CORREO_INSTITUCIONAL: d?.correo || '' },
      examVariables: [],
      signature,
      assets: assetsUsados,
      preview: false,
    });
  };

  const contenidoClave = useMemo(
    () => JSON.stringify([asunto, cuerpoHtml, assetsUsados.map((a) => [a.id, a.widthPercent, a.align])]),
    [asunto, cuerpoHtml, assetsUsados]
  );

  const revision = useMemo(
    () =>
      revisarPlantilla({
        asunto,
        cuerpoHtml,
        atributos,
        destinatarios,
        sinCorreo,
        modo,
        firmaLista: Boolean(signature.name.trim()) && isValidEmail(signature.email),
      }),
    [asunto, cuerpoHtml, atributos, destinatarios, sinCorreo, modo, signature.name, signature.email]
  );
  const pendientes = revision.filter((r) => r.estado !== 'ok').length;
  const bloqueado = revision.some((r) => r.estado === 'error');

  const insertarEnAsunto = (clave: string) => {
    const input = asuntoRef.current;
    const token = `{${clave}}`;
    const inicio = input?.selectionStart ?? asunto.length;
    const fin = input?.selectionEnd ?? asunto.length;
    setAsunto(asunto.slice(0, inicio) + token + asunto.slice(fin));
    setMenuCampos(false);
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(inicio + token.length, inicio + token.length);
    });
  };

  const de = senderName.trim() || 'Centro de Informática USS';

  return (
    <div className="xl-plantilla">
      <div className="xl-plantilla-cab">
        <button type="button" className="btn-small btn-quiet" onClick={onVolver}>
          <ArrowLeft size={14} aria-hidden="true" />
          <span>Volver a la hoja</span>
        </button>

        <ol className="xl-pasos" aria-label="Pasos">
          <li className="is-hecho">
            <span className="xl-paso-num" aria-hidden="true">
              <Check size={12} />
            </span>
            <span>Destinatarios</span>
          </li>
          <li className="is-actual" aria-current="step">
            <span className="xl-paso-num" aria-hidden="true">
              2
            </span>
            <span>Plantilla</span>
          </li>
        </ol>

        <div className="xl-modo" role="radiogroup" aria-label="Tipo de envío">
          <button
            type="button"
            role="radio"
            aria-checked={modo === 'individual'}
            className={modo === 'individual' ? 'is-active' : ''}
            onClick={() => onCambiarModo('individual')}
          >
            <User size={14} aria-hidden="true" />
            <span>Individual</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={modo === 'grupal'}
            className={modo === 'grupal' ? 'is-active' : ''}
            onClick={() => onCambiarModo('grupal')}
          >
            <Users size={14} aria-hidden="true" />
            <span>Grupal</span>
          </button>
        </div>
      </div>

      <div className="xl-plantilla-movil" role="tablist" aria-label="Plantilla">
        <button
          type="button"
          role="tab"
          aria-selected={pantalla === 'editar'}
          className={pantalla === 'editar' ? 'is-active' : ''}
          onClick={() => setPantalla('editar')}
        >
          <PencilLine size={14} aria-hidden="true" />
          <span>Mensaje</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={pantalla === 'vista'}
          className={pantalla === 'vista' ? 'is-active' : ''}
          onClick={() => setPantalla('vista')}
        >
          <Eye size={14} aria-hidden="true" />
          <span>Vista previa</span>
          {pendientes > 0 && <em className="xl-aviso-num">{pendientes}</em>}
        </button>
      </div>

      <div className="xl-plantilla-cuerpo" data-pantalla={pantalla}>
        <section className="xl-plantilla-editor" aria-label="Mensaje">
          <label className="xl-campo" htmlFor="xlAsunto">
            <span>Asunto</span>
          </label>
          <div className="xl-asunto" ref={menuRef}>
            <input
              ref={asuntoRef}
              id="xlAsunto"
              name="xlAsunto"
              type="text"
              value={asunto}
              placeholder="Ej.: {APELLIDOS_Y_NOMBRES}, tu pago vence el {FECHA_DE_PAGO}"
              onChange={(e) => setAsunto(e.target.value)}
            />
            <button
              type="button"
              className="btn-small btn-quiet"
              aria-haspopup="menu"
              aria-expanded={menuCampos}
              onClick={() => setMenuCampos((v) => !v)}
            >
              <Plus size={14} aria-hidden="true" />
              <span>Campo</span>
            </button>
            {menuCampos && (
              <div className="xl-menu-lista xl-campos-lista" role="menu">
                {atributos.map((a) => (
                  <button key={a.clave} type="button" role="menuitem" onClick={() => insertarEnAsunto(a.clave)}>
                    <span className="atributo-letra">{a.letra}</span>
                    <span>
                      <strong>{`{${a.clave}}`}</strong>
                      <small>{a.columna}</small>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="xl-campo">
            <span>Mensaje</span>
            <small>Pulsa un campo para escribirlo donde está el cursor. Pega o sube imágenes y van dentro del correo.</small>
            <button
              type="button"
              className="btn-xs btn-quiet"
              onClick={() => imagenInputRef.current?.click()}
            >
              <ImagePlus size={13} aria-hidden="true" />
              <span>Imagen</span>
            </button>
            <input
              ref={imagenInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              className="sr-only"
              onChange={(e) => {
                if (e.target.files?.length) agregarImagenes(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
          <div className="xl-editor">
            <RichEmailEditor
              ref={editorRef}
              value={cuerpoHtml}
              onChange={setCuerpoHtml}
              assets={assets}
              variableKeys={atributos.map((a) => a.clave)}
              onEditAsset={() => undefined}
              onUpdateAsset={actualizarAsset}
              onPasteImageFiles={agregarImagenes}
            />
          </div>
        </section>

        <aside className="xl-plantilla-lado" aria-label="Vista previa y revisión">
          <div className="xl-vista">
            <div className="xl-vista-cab">
              <strong>Vista previa</strong>
              {modo === 'individual' && destinatarios.length > 0 && (
                <div className="xl-vista-nav">
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={indice <= 0}
                    onClick={() => setIndice((i) => Math.max(0, i - 1))}
                    aria-label="Destinatario anterior"
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <span>
                    {indice + 1} de {destinatarios.length}
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={indice >= destinatarios.length - 1}
                    onClick={() => setIndice((i) => Math.min(destinatarios.length - 1, i + 1))}
                    aria-label="Destinatario siguiente"
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              )}
              <div className="viewport-toggle">
                <button
                  type="button"
                  className={`btn-xs ${dispositivo === 'escritorio' ? 'btn-primary' : 'btn-quiet'}`}
                  onClick={() => setDispositivo('escritorio')}
                  aria-label="Vista de escritorio"
                >
                  <Monitor size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={`btn-xs ${dispositivo === 'movil' ? 'btn-primary' : 'btn-quiet'}`}
                  onClick={() => setDispositivo('movil')}
                  aria-label="Vista de celular"
                >
                  <Smartphone size={13} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className={`preview-envelope ${dispositivo === 'movil' ? 'is-mobile' : ''}`}>
              <div className="preview-meta">
                <div>
                  <strong>De</strong>
                  <span>
                    {de} &lt;{senderEmail || 'tu correo'}&gt;
                  </span>
                </div>
                {modo === 'individual' ? (
                  <div>
                    <strong>Para</strong>
                    <span>{actual ? `${actual.correo} · fila ${actual.fila}` : 'Sin destinatarios'}</span>
                  </div>
                ) : (
                  <>
                    <div>
                      <strong>Para</strong>
                      <span>{senderEmail || 'tu correo'}</span>
                    </div>
                    <div>
                      <strong>CCO</strong>
                      <span>
                        {unicos.length} destinatario{unicos.length === 1 ? '' : 's'}
                        {unicos.length > 0 && ` · ${unicos.slice(0, 2).join(', ')}${unicos.length > 2 ? '…' : ''}`}
                      </span>
                    </div>
                  </>
                )}
                <div>
                  <strong>Asunto</strong>
                  <span className={vista.asunto.trim() ? '' : 'xl-vista-falta'}>{vista.asunto.trim() || 'Sin asunto'}</span>
                </div>
              </div>
              <div className="preview-html-body xl-vista-cuerpo" dangerouslySetInnerHTML={{ __html: vista.html }} />
            </div>
          </div>

          <div
            className={`side-box verify-checklist ${pendientes === 0 ? 'is-ready' : bloqueado ? 'is-blocked' : 'is-pending'}`}
          >
            <div className="verify-checklist-head">
              <ListChecks size={15} aria-hidden="true" />
              <strong>Antes de enviar</strong>
              <span className="verify-checklist-count">
                {pendientes === 0 ? 'Todo listo' : `${pendientes} por revisar`}
              </span>
            </div>
            <ul>
              {revision.map((item) => (
                <li key={item.id} className={`verify-item verify-${item.estado}`}>
                  {item.estado === 'ok' ? (
                    <CheckCircle2 size={14} aria-hidden="true" />
                  ) : item.estado === 'warn' ? (
                    <AlertTriangle size={14} aria-hidden="true" />
                  ) : (
                    <XCircle size={14} aria-hidden="true" />
                  )}
                  <span>
                    <span className="verify-item-label">{item.texto}</span>
                    {item.detalle && <span className="verify-item-detail">{item.detalle}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <ExcelEnvio
            modo={modo}
            destinatarios={destinatarios}
            construirCorreo={construirCorreo}
            muestra={actual || destinatarios[0] || null}
            asunto={asunto}
            contenidoClave={contenidoClave}
            bloqueado={bloqueado}
            assets={assetsUsados}
            signature={signature}
            connection={connection}
            onToast={onToast}
          />

          <div className="side-box xl-destinos">
            <div className="xl-destinos-cab">
              <span className="eyebrow">
                {modo === 'individual' ? 'Un correo por fila' : 'Un correo para todos'}
              </span>
              {modo === 'grupal' && (
                <button
                  type="button"
                  className="btn-xs btn-quiet"
                  disabled={!unicos.length}
                  onClick={() => onCopyText(unicos.join('; '))}
                >
                  <Copy size={12} aria-hidden="true" />
                  <span>Copiar correos</span>
                </button>
              )}
            </div>
            <p className="xl-destinos-nota">Correo tomado de la columna «{columnaCorreo}».</p>
            {modo === 'individual' ? (
              <ul className="xl-destinos-lista">
                {destinatarios.slice(0, MAX_LISTA).map((d, i) => (
                  <li key={d.fila}>
                    <button
                      type="button"
                      className={i === indice ? 'is-actual' : ''}
                      onClick={() => {
                        setIndice(i);
                        setPantalla('vista');
                      }}
                    >
                      <span className="col-mono">{d.fila}</span>
                      <span>{d.correo}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="xl-destinos-chips">
                {unicos.slice(0, MAX_LISTA).map((correo) => (
                  <li key={correo}>{correo}</li>
                ))}
              </ul>
            )}
            {(modo === 'individual' ? destinatarios.length : unicos.length) > MAX_LISTA && (
              <p className="xl-destinos-nota">
                y {(modo === 'individual' ? destinatarios.length : unicos.length) - MAX_LISTA} más.
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
