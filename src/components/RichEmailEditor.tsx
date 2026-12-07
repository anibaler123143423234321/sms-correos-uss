import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Eraser,
  Highlighter,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Palette,
  Quote,
  Redo2,
  Smile,
  Strikethrough,
  Underline,
  Undo2,
} from 'lucide-react';
import { EMOJI_CATEGORIES } from '../lib/defaults';
import { escapeHtml } from '../lib/emailEngine';
import type { EmailAsset, ImageAlign } from '../lib/types';

export interface RichEmailEditorHandle {
  insertImageToken: (cid: string) => void;
  insertText: (text: string) => void;
}

interface RichEmailEditorProps {
  value: string;
  onChange: (html: string) => void;
  assets: EmailAsset[];
  variableKeys: string[];
  onEditAsset: (asset: EmailAsset) => void;
  onUpdateAsset: (id: string, patch: Partial<EmailAsset>) => void;
  onPasteImageFiles: (files: File[]) => void;
}

const TEXT_COLORS = [
  '#14201b',
  '#11372a',
  '#1d5b45',
  '#56655e',
  '#b43b3b',
  '#b45309',
  '#0369a1',
  '#0f766e',
];

const HIGHLIGHT_COLORS = [
  { label: 'Sin fondo', value: 'transparent' },
  { label: 'Amarillo suave', value: '#fef3c7' },
  { label: 'Verde menta', value: '#dcfce7' },
  { label: 'Lima USS', value: '#eef6d6' },
  { label: 'Celeste suave', value: '#e0f2fe' },
  { label: 'Rosa suave', value: '#ffe4e6' },
];

const FONT_SIZES = [
  { label: '12 px', cmd: '2' },
  { label: '14 px (Normal)', cmd: '3' },
  { label: '16 px', cmd: '4' },
  { label: '18 px', cmd: '5' },
  { label: '22 px', cmd: '6' },
];

const IMAGE_TOKEN_RE = /\[\[\s*IMG\s*:\s*([A-Za-z0-9_-]+)\s*\]\]/g;

function buildEditorImageBlockHtml(asset: EmailAsset): string {
  const src = escapeHtml(asset.editedDataUrl || asset.sourceUrl);
  const title = escapeHtml(asset.title);
  const cid = escapeHtml(asset.cid);
  const alt = escapeHtml(asset.alt || asset.title);
  const alignMargin =
    asset.align === 'center'
      ? 'margin:0 auto;'
      : asset.align === 'right'
        ? 'margin:0 0 0 auto;'
        : 'margin:0;';
  const radius = asset.rounded ? 'border-radius:8px;' : 'border-radius:2px;';
  const border = asset.border ? 'border:1px solid #cbd6ce;' : 'border:0;';

  return `<div class="word-img-node" contenteditable="false" data-img-cid="${cid}">
    <div class="word-img-bar">
      <span class="word-img-label"><strong>${title}</strong> <code>[[IMG:${cid}]]</code> · ${asset.widthPercent}%</span>
      <span class="word-img-btns">
        <button type="button" data-img-act="edit" data-cid="${cid}">Editar imagen</button>
        <button type="button" data-img-act="align-left" data-cid="${cid}" class="${asset.align === 'left' ? 'is-on' : ''}">Izq</button>
        <button type="button" data-img-act="align-center" data-cid="${cid}" class="${asset.align === 'center' ? 'is-on' : ''}">Centro</button>
        <button type="button" data-img-act="align-right" data-cid="${cid}" class="${asset.align === 'right' ? 'is-on' : ''}">Der</button>
        <button type="button" data-img-act="remove" data-cid="${cid}" title="Quitar imagen del texto">×</button>
      </span>
    </div>
    <div class="word-img-stage" style="text-align:${asset.align}">
      <img src="${src}" alt="${alt}" style="display:block;${alignMargin}width:${asset.widthPercent}%;max-width:100%;height:auto;${radius}${border}" />
    </div>
  </div>`;
}

function hydrateHtmlForEditor(html: string, assets: EmailAsset[]): string {
  const byCid = new Map(assets.map((a) => [a.cid, a]));
  return html
    .replace(/<p[^>]*>\s*\[\[\s*IMG\s*:\s*([A-Za-z0-9_-]+)\s*\]\]\s*<\/p>/gi, (_full, cid: string) => {
      const asset = byCid.get(cid);
      return asset ? buildEditorImageBlockHtml(asset) : '';
    })
    .replace(IMAGE_TOKEN_RE, (_full, cid: string) => {
      const asset = byCid.get(cid);
      return asset ? buildEditorImageBlockHtml(asset) : '';
    });
}

function serializeEditorHtml(editorEl: HTMLElement): string {
  const clone = editorEl.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('.word-img-node[data-img-cid]').forEach((node) => {
    const cid = node.getAttribute('data-img-cid') || '';
    const p = document.createElement('p');
    p.textContent = `[[IMG:${cid}]]`;
    node.replaceWith(p);
  });

  // Convert legacy <font size=".."> produced by execCommand('fontSize') to email-safe inline spans
  const sizeMap: Record<string, string> = {
    '1': '11px',
    '2': '12px',
    '3': '14px',
    '4': '16px',
    '5': '18px',
    '6': '22px',
    '7': '26px',
  };
  clone.querySelectorAll('font').forEach((fontEl) => {
    const span = document.createElement('span');
    const styles: string[] = [];
    const sizeAttr = fontEl.getAttribute('size');
    const colorAttr = fontEl.getAttribute('color');
    const faceAttr = fontEl.getAttribute('face');
    if (sizeAttr && sizeMap[sizeAttr]) styles.push(`font-size:${sizeMap[sizeAttr]}`);
    if (colorAttr) styles.push(`color:${colorAttr}`);
    if (faceAttr) styles.push(`font-family:${faceAttr}`);
    if (styles.length) span.setAttribute('style', styles.join(';'));
    span.innerHTML = fontEl.innerHTML;
    fontEl.replaceWith(span);
  });

  // Convert deprecated align="..." attributes to inline style text-align for Gmail/Outlook compatibility
  clone.querySelectorAll('[align]').forEach((el) => {
    const align = el.getAttribute('align');
    if (align && ['left', 'center', 'right', 'justify'].includes(align.toLowerCase())) {
      const htmlEl = el as HTMLElement;
      htmlEl.style.textAlign = align.toLowerCase();
      htmlEl.removeAttribute('align');
    }
  });

  return clone.innerHTML.trim();
}

export const RichEmailEditor = React.forwardRef<RichEmailEditorHandle, RichEmailEditorProps>(
  (
    { value, onChange, assets, variableKeys, onEditAsset, onUpdateAsset, onPasteImageFiles },
    ref
  ) => {
    const editorRef = useRef<HTMLDivElement>(null);
    const savedRangeRef = useRef<Range | null>(null);
    const lastSerializedRef = useRef<string>('');

    const [openPopover, setOpenPopover] = useState<'emoji' | 'color' | 'highlight' | 'link' | null>(
      null
    );
    const [emojiTab, setEmojiTab] = useState(EMOJI_CATEGORIES[0].id);
    const [linkUrl, setLinkUrl] = useState('https://campus.uss.edu.pe');
    const [linkText, setLinkText] = useState('');
    const [activeFormats, setActiveFormats] = useState({
      bold: false,
      italic: false,
      underline: false,
      strikeThrough: false,
      justifyLeft: false,
      justifyCenter: false,
      justifyRight: false,
      justifyFull: false,
      insertUnorderedList: false,
      insertOrderedList: false,
    });

    const activeInlineAssets = assets.filter((a) => a.placement === 'inline');

    const saveSelection = useCallback(() => {
      const sel = window.getSelection();
      const editor = editorRef.current;
      if (!sel || !editor || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (editor.contains(range.commonAncestorContainer)) {
        savedRangeRef.current = range.cloneRange();
      }
    }, []);

    const restoreSelection = useCallback(() => {
      const editor = editorRef.current;
      if (!editor) return;
      editor.focus();
      const sel = window.getSelection();
      if (!sel) return;
      if (savedRangeRef.current && editor.contains(savedRangeRef.current.commonAncestorContainer)) {
        sel.removeAllRanges();
        sel.addRange(savedRangeRef.current);
      } else {
        const range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }, []);

    const refreshActiveFormats = useCallback(() => {
      const editor = editorRef.current;
      const sel = window.getSelection();
      if (!editor || !sel || sel.rangeCount === 0) return;
      if (!editor.contains(sel.anchorNode)) return;
      saveSelection();
      try {
        setActiveFormats({
          bold: document.queryCommandState('bold'),
          italic: document.queryCommandState('italic'),
          underline: document.queryCommandState('underline'),
          strikeThrough: document.queryCommandState('strikeThrough'),
          justifyLeft: document.queryCommandState('justifyLeft'),
          justifyCenter: document.queryCommandState('justifyCenter'),
          justifyRight: document.queryCommandState('justifyRight'),
          justifyFull: document.queryCommandState('justifyFull'),
          insertUnorderedList: document.queryCommandState('insertUnorderedList'),
          insertOrderedList: document.queryCommandState('insertOrderedList'),
        });
      } catch {
        // Ignore browser commandState errors
      }
    }, [saveSelection]);

    useEffect(() => {
      document.addEventListener('selectionchange', refreshActiveFormats);
      return () => document.removeEventListener('selectionchange', refreshActiveFormats);
    }, [refreshActiveFormats]);

    const emitChange = useCallback(() => {
      const editor = editorRef.current;
      if (!editor) return;
      const serialized = serializeEditorHtml(editor);
      lastSerializedRef.current = serialized;
      onChange(serialized);
    }, [onChange]);

    // Hydrate external value changes (initial load, restore template, etc.)
    useEffect(() => {
      const editor = editorRef.current;
      if (!editor) return;
      if (value !== lastSerializedRef.current) {
        editor.innerHTML = hydrateHtmlForEditor(value, assets);
        lastSerializedRef.current = value;
      }
    }, [value, assets]);

    // Sync inline image widget visuals in-place when user edits an image in Canvas or changes align/width
    useEffect(() => {
      const editor = editorRef.current;
      if (!editor) return;
      const byCid = new Map(assets.map((a) => [a.cid, a]));
      editor.querySelectorAll('.word-img-node[data-img-cid]').forEach((node) => {
        const cid = node.getAttribute('data-img-cid') || '';
        const asset = byCid.get(cid);
        if (!asset || asset.placement !== 'inline') {
          node.remove();
          return;
        }
        const wrapper = document.createElement('div');
        wrapper.innerHTML = buildEditorImageBlockHtml(asset);
        const fresh = wrapper.firstElementChild;
        if (fresh) node.replaceWith(fresh);
      });
    }, [assets]);

    const exec = useCallback(
      (command: string, arg?: string) => {
        restoreSelection();
        try {
          document.execCommand('styleWithCSS', false, 'true');
        } catch {
          // Safari/Chrome fallback
        }
        document.execCommand(command, false, arg);
        emitChange();
        refreshActiveFormats();
      },
      [restoreSelection, emitChange, refreshActiveFormats]
    );

    const insertHtmlAtCursor = useCallback(
      (html: string) => {
        restoreSelection();
        document.execCommand('insertHTML', false, html);
        emitChange();
        refreshActiveFormats();
      },
      [restoreSelection, emitChange, refreshActiveFormats]
    );

    const insertPlainAtCursor = useCallback(
      (text: string) => {
        restoreSelection();
        document.execCommand('insertText', false, text);
        emitChange();
        refreshActiveFormats();
      },
      [restoreSelection, emitChange, refreshActiveFormats]
    );

    const insertImageByCid = useCallback(
      (cid: string) => {
        const asset = assets.find((a) => a.cid === cid);
        if (!asset) return;
        const blockHtml = `${buildEditorImageBlockHtml(asset)}<p><br></p>`;
        insertHtmlAtCursor(blockHtml);
      },
      [assets, insertHtmlAtCursor]
    );

    useImperativeHandle(
      ref,
      () => ({
        insertImageToken: insertImageByCid,
        insertText: insertPlainAtCursor,
      }),
      [insertImageByCid, insertPlainAtCursor]
    );

    const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement;
      const actionBtn = target.closest<HTMLButtonElement>('[data-img-act]');
      if (!actionBtn) return;

      e.preventDefault();
      e.stopPropagation();

      const act = actionBtn.dataset.imgAct;
      const cid = actionBtn.dataset.cid || '';
      const asset = assets.find((a) => a.cid === cid);
      const imgNode = actionBtn.closest('.word-img-node');

      if (act === 'edit' && asset) {
        onEditAsset(asset);
      } else if (act === 'align-left' && asset) {
        onUpdateAsset(asset.id, { align: 'left' as ImageAlign });
      } else if (act === 'align-center' && asset) {
        onUpdateAsset(asset.id, { align: 'center' as ImageAlign });
      } else if (act === 'align-right' && asset) {
        onUpdateAsset(asset.id, { align: 'right' as ImageAlign });
      } else if (act === 'remove' && imgNode) {
        imgNode.remove();
        emitChange();
        if (asset) {
          onUpdateAsset(asset.id, { placement: 'disabled' });
        }
      }
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
      const items = Array.from(e.clipboardData?.items || []);
      const imgFiles = items
        .filter((i) => i.type.startsWith('image/'))
        .map((i) => i.getAsFile())
        .filter((f): f is File => Boolean(f));
      if (imgFiles.length > 0) {
        e.preventDefault();
        onPasteImageFiles(imgFiles);
      }
    };

    const handleInsertLink = (e: React.FormEvent) => {
      e.preventDefault();
      const url = linkUrl.trim();
      if (!url) return;
      const label = linkText.trim() || url;
      insertHtmlAtCursor(
        `<a href="${escapeHtml(url)}" target="_blank" rel="noopener" style="color:#1d5b45;text-decoration:underline">${escapeHtml(label)}</a>&nbsp;`
      );
      setOpenPopover(null);
      setLinkText('');
    };

    const currentEmojiGroup =
      EMOJI_CATEGORIES.find((cat) => cat.id === emojiTab) || EMOJI_CATEGORIES[0];

    return (
      <div className="word-editor-wrap">
        <div className="word-ribbon" role="toolbar" aria-label="Barra de formato tipo Word">
          <div className="ribbon-group">
            <button
              type="button"
              className="ribbon-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('undo')}
              title="Deshacer (Ctrl+Z)"
              aria-label="Deshacer"
            >
              <Undo2 size={14} />
            </button>
            <button
              type="button"
              className="ribbon-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('redo')}
              title="Rehacer (Ctrl+Y)"
              aria-label="Rehacer"
            >
              <Redo2 size={14} />
            </button>
          </div>

          <div className="ribbon-sep" />

          <div className="ribbon-group">
            <select
              id="wordBlockStyle"
              name="wordBlockStyle"
              className="ribbon-select"
              aria-label="Estilo de bloque"
              defaultValue="P"
              onChange={(e) => {
                exec('formatBlock', e.target.value);
                e.target.value = 'P';
              }}
            >
              <option value="P">Párrafo</option>
              <option value="H2">Título</option>
              <option value="H3">Subtítulo</option>
              <option value="BLOCKQUOTE">Recuadro / Cita</option>
            </select>

            <select
              id="wordFontSize"
              name="wordFontSize"
              className="ribbon-select ribbon-select-sm"
              aria-label="Tamaño de letra"
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) exec('fontSize', e.target.value);
                e.target.value = '';
              }}
            >
              <option value="" disabled>
                Tamaño
              </option>
              {FONT_SIZES.map((fs) => (
                <option key={fs.cmd} value={fs.cmd}>
                  {fs.label}
                </option>
              ))}
            </select>
          </div>

          <div className="ribbon-sep" />

          <div className="ribbon-group">
            <button
              type="button"
              className={`ribbon-btn ${activeFormats.bold ? 'is-active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('bold')}
              title="Negrita (Ctrl+B)"
              aria-label="Negrita"
              aria-pressed={activeFormats.bold}
            >
              <Bold size={14} />
            </button>
            <button
              type="button"
              className={`ribbon-btn ${activeFormats.italic ? 'is-active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('italic')}
              title="Cursiva (Ctrl+I)"
              aria-label="Cursiva"
              aria-pressed={activeFormats.italic}
            >
              <Italic size={14} />
            </button>
            <button
              type="button"
              className={`ribbon-btn ${activeFormats.underline ? 'is-active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('underline')}
              title="Subrayado (Ctrl+U)"
              aria-label="Subrayado"
              aria-pressed={activeFormats.underline}
            >
              <Underline size={14} />
            </button>
            <button
              type="button"
              className={`ribbon-btn ${activeFormats.strikeThrough ? 'is-active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('strikeThrough')}
              title="Tachado"
              aria-label="Tachado"
              aria-pressed={activeFormats.strikeThrough}
            >
              <Strikethrough size={14} />
            </button>
          </div>

          <div className="ribbon-sep" />

          <div className="ribbon-group">
            <button
              type="button"
              className={`ribbon-btn ${activeFormats.justifyLeft ? 'is-active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('justifyLeft')}
              title="Alinear a la izquierda"
              aria-label="Alinear a la izquierda"
            >
              <AlignLeft size={14} />
            </button>
            <button
              type="button"
              className={`ribbon-btn ${activeFormats.justifyCenter ? 'is-active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('justifyCenter')}
              title="Centrar"
              aria-label="Centrar"
            >
              <AlignCenter size={14} />
            </button>
            <button
              type="button"
              className={`ribbon-btn ${activeFormats.justifyRight ? 'is-active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('justifyRight')}
              title="Alinear a la derecha"
              aria-label="Alinear a la derecha"
            >
              <AlignRight size={14} />
            </button>
            <button
              type="button"
              className={`ribbon-btn ${activeFormats.justifyFull ? 'is-active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('justifyFull')}
              title="Justificar texto"
              aria-label="Justificar texto"
            >
              <AlignJustify size={14} />
            </button>
          </div>

          <div className="ribbon-sep" />

          <div className="ribbon-group">
            <button
              type="button"
              className={`ribbon-btn ${activeFormats.insertUnorderedList ? 'is-active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('insertUnorderedList')}
              title="Lista con viñetas"
              aria-label="Lista con viñetas"
            >
              <List size={14} />
            </button>
            <button
              type="button"
              className={`ribbon-btn ${activeFormats.insertOrderedList ? 'is-active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('insertOrderedList')}
              title="Lista numerada"
              aria-label="Lista numerada"
            >
              <ListOrdered size={14} />
            </button>
            <button
              type="button"
              className="ribbon-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('formatBlock', 'BLOCKQUOTE')}
              title="Recuadro destacado / Cita"
              aria-label="Recuadro destacado"
            >
              <Quote size={14} />
            </button>
            <button
              type="button"
              className="ribbon-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('insertHorizontalRule')}
              title="Insertar línea separadora"
              aria-label="Línea separadora"
            >
              <Minus size={14} />
            </button>
          </div>

          <div className="ribbon-sep" />

          <div className="ribbon-group ribbon-popovers">
            <button
              type="button"
              className={`ribbon-btn ${openPopover === 'color' ? 'is-active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelection();
              }}
              onClick={() => setOpenPopover((p) => (p === 'color' ? null : 'color'))}
              title="Color de texto"
              aria-label="Color de texto"
            >
              <Palette size={14} />
            </button>

            <button
              type="button"
              className={`ribbon-btn ${openPopover === 'highlight' ? 'is-active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelection();
              }}
              onClick={() => setOpenPopover((p) => (p === 'highlight' ? null : 'highlight'))}
              title="Resaltar texto"
              aria-label="Resaltar texto"
            >
              <Highlighter size={14} />
            </button>

            <button
              type="button"
              className={`ribbon-btn ${openPopover === 'link' ? 'is-active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelection();
              }}
              onClick={() => setOpenPopover((p) => (p === 'link' ? null : 'link'))}
              title="Insertar enlace"
              aria-label="Insertar enlace"
            >
              <Link2 size={14} />
            </button>

            <button
              type="button"
              className={`ribbon-btn ribbon-btn-emoji ${openPopover === 'emoji' ? 'is-active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelection();
              }}
              onClick={() => setOpenPopover((p) => (p === 'emoji' ? null : 'emoji'))}
              title="Insertar emoji"
            >
              <Smile size={14} />
              <span>Emojis</span>
            </button>

            <button
              type="button"
              className="ribbon-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('removeFormat')}
              title="Limpiar formato de la selección"
              aria-label="Limpiar formato"
            >
              <Eraser size={14} />
            </button>
          </div>
        </div>

        {openPopover === 'color' && (
          <div className="ribbon-drawer">
            <span className="ribbon-drawer-label">Color de texto:</span>
            <div className="swatch-row">
              {TEXT_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className="swatch-btn"
                  style={{ backgroundColor: hex }}
                  aria-label={`Color ${hex}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    exec('foreColor', hex);
                    setOpenPopover(null);
                  }}
                />
              ))}
              <input
                type="color"
                className="color-native"
                aria-label="Color personalizado de texto"
                onChange={(e) => exec('foreColor', e.target.value)}
              />
            </div>
          </div>
        )}

        {openPopover === 'highlight' && (
          <div className="ribbon-drawer">
            <span className="ribbon-drawer-label">Resaltado de texto:</span>
            <div className="swatch-row">
              {HIGHLIGHT_COLORS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className="btn-xs btn-quiet"
                  style={{
                    backgroundColor: item.value === 'transparent' ? undefined : item.value,
                    color: '#14201b',
                  }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    exec('hiliteColor', item.value);
                    setOpenPopover(null);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {openPopover === 'link' && (
          <form className="ribbon-drawer ribbon-link-form" onSubmit={handleInsertLink}>
            <input
              type="text"
              value={linkText}
              onChange={(e) => setLinkText(e.target.value)}
              placeholder="Texto visible (ej. Campus USS)"
              aria-label="Texto del enlace"
            />
            <input
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://..."
              aria-label="URL del enlace"
            />
            <button type="submit" className="btn-xs btn-primary">
              Insertar enlace
            </button>
            <button
              type="button"
              className="btn-xs btn-quiet"
              onClick={() => setOpenPopover(null)}
            >
              Cerrar
            </button>
          </form>
        )}

        {openPopover === 'emoji' && (
          <div className="emoji-drawer">
            <div className="emoji-tabs">
              {EMOJI_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className={`btn-xs ${emojiTab === cat.id ? 'btn-primary' : 'btn-quiet'}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setEmojiTab(cat.id)}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            <div className="emoji-grid">
              {currentEmojiGroup.emojis.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="emoji-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertPlainAtCursor(emoji)}
                  title={`Insertar ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="word-insert-strip">
          <div className="variable-chips" aria-label="Insertar variable dinámica">
            {variableKeys.map((key) => (
              <button
                key={key}
                type="button"
                className="var-chip"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertPlainAtCursor(`{${key}}`)}
              >
                {`{${key}}`}
              </button>
            ))}
          </div>

          {activeInlineAssets.length > 0 && (
            <div className="word-img-insert-row">
              {activeInlineAssets.map((img) => (
                <button
                  key={img.id}
                  type="button"
                  className="format-btn format-btn-img"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertImageByCid(img.cid)}
                  title={`Insertar imagen "${img.title}" en el cursor`}
                >
                  <ImageIcon size={12} aria-hidden="true" />
                  <span>+ Imagen: {img.cid}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div
          ref={editorRef}
          className="word-canvas"
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="Editor visual del mensaje"
          onInput={emitChange}
          onBlur={saveSelection}
          onKeyUp={refreshActiveFormats}
          onMouseUp={refreshActiveFormats}
          onClick={handleEditorClick}
          onPaste={handlePaste}
        />

        <div className="word-statusbar">
          <span>Editor visual activo · Ves negrita, justificado, listas, emojis e imágenes reales</span>
          <span>Ctrl+V pega capturas directo en el texto</span>
        </div>
      </div>
    );
  }
);

RichEmailEditor.displayName = 'RichEmailEditor';
