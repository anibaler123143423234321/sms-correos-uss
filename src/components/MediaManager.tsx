import React, { useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  EyeOff,
  Image as ImageIcon,
  Layers,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import { MEDIA_PRESETS } from '../lib/defaults';
import { formatBytes, sanitizeFilename } from '../lib/imageUtils';
import type { AssetPlacement, EmailAsset, ImageAlign, MediaPreset } from '../lib/types';

interface MediaManagerProps {
  assets: EmailAsset[];
  templateText: string;
  totalEstimatedBytes: number;
  onEditAsset: (asset: EmailAsset) => void;
  onUpdateAsset: (id: string, patch: Partial<EmailAsset>) => void;
  onRemoveAsset: (id: string) => void;
  onMoveAsset: (id: string, direction: 'up' | 'down') => void;
  onUploadFiles: (files: FileList | File[], placement: AssetPlacement) => void;
  onReplaceAssetFile: (id: string, file: File) => void;
  onRestoreAssetOriginal: (id: string) => void;
  onAddPreset: (preset: MediaPreset) => void;
  onInsertTokenInTemplate: (cid: string) => void;
}

const MAX_RECOMMENDED_BYTES = 10 * 1024 * 1024;

export const MediaManager: React.FC<MediaManagerProps> = ({
  assets,
  templateText,
  totalEstimatedBytes,
  onEditAsset,
  onUpdateAsset,
  onRemoveAsset,
  onMoveAsset,
  onUploadFiles,
  onReplaceAssetFile,
  onRestoreAssetOriginal,
  onAddPreset,
  onInsertTokenInTemplate,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const [replacingId, setReplacingId] = useState<string | null>(null);

  const existingSourceUrls = useMemo(
    () => new Set(assets.map((item) => item.sourceUrl)),
    [assets]
  );

  const tokenPresence = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const asset of assets) {
      const pattern = new RegExp(`\\[\\[\\s*IMG\\s*:\\s*${asset.cid}\\s*\\]\\]`);
      map.set(asset.id, pattern.test(templateText));
    }
    return map;
  }, [assets, templateText]);

  const usagePercent = Math.min(100, Math.round((totalEstimatedBytes / MAX_RECOMMENDED_BYTES) * 100));
  const isOverWarn = totalEstimatedBytes > 5 * 1024 * 1024;

  const triggerReplace = (id: string) => {
    setReplacingId(id);
    replaceInputRef.current?.click();
  };

  return (
    <div
      className={`media-manager ${dragActive ? 'is-dragover' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        const files = Array.from(e.dataTransfer.files || []).filter((f) =>
          f.type.startsWith('image/')
        );
        if (files.length) onUploadFiles(files, 'inline');
      }}
    >
      <div className="media-header">
        <div>
          <span className="eyebrow">Imágenes y adjuntos</span>
          <h3>Medios del correo</h3>
        </div>

        <div className="media-header-actions">
          <button
            type="button"
            className="btn-small btn-quiet"
            onClick={() => setGalleryOpen((prev) => !prev)}
            aria-expanded={galleryOpen}
          >
            <Layers size={14} aria-hidden="true" />
            <span>Galería USS</span>
          </button>

          <button
            type="button"
            className="btn-small btn-secondary"
            onClick={() => uploadInputRef.current?.click()}
          >
            <Upload size={14} aria-hidden="true" />
            <span>Subir imagen</span>
          </button>

          <input
            ref={uploadInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            className="sr-only"
            onChange={(e) => {
              if (e.target.files?.length) {
                onUploadFiles(e.target.files, 'inline');
              }
              e.target.value = '';
            }}
          />
          <input
            ref={replaceInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file && replacingId) {
                onReplaceAssetFile(replacingId, file);
              }
              setReplacingId(null);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      <div className="payload-meter">
        <div className="payload-meter-head">
          <span>
            Peso activo estimado: <strong>{formatBytes(totalEstimatedBytes)}</strong>
          </span>
          <span className={isOverWarn ? 'text-warning' : 'text-muted'}>
            {isOverWarn ? 'Recomendado comprimir en el editor (< 5 MB)' : 'Límite seguro Apps Script: 10 MB'}
          </span>
        </div>
        <div className="payload-bar">
          <div
            className={`payload-bar-fill ${isOverWarn ? 'is-warn' : ''}`}
            style={{ width: `${Math.max(4, usagePercent)}%` }}
          />
        </div>
      </div>

      {galleryOpen && (
        <div className="gallery-drawer">
          <div className="gallery-head">
            <span>Recursos disponibles del Centro de Informática</span>
            <span className="text-muted">Haz clic para agregar al correo</span>
          </div>
          <div className="gallery-grid">
            {MEDIA_PRESETS.map((preset) => {
              const alreadyAdded = existingSourceUrls.has(preset.sourceUrl);
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`gallery-item ${alreadyAdded ? 'is-added' : ''}`}
                  onClick={() => onAddPreset(preset)}
                >
                  <div className="gallery-thumb">
                    <img src={preset.sourceUrl} alt={preset.title} loading="lazy" />
                  </div>
                  <div className="gallery-meta">
                    <span className="gallery-cat">{preset.category}</span>
                    <strong>{preset.title}</strong>
                    <span className="gallery-cta">
                      <Plus size={12} aria-hidden="true" />
                      {alreadyAdded ? 'Agregar copia' : 'Agregar al correo'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {assets.length === 0 ? (
        <div className="media-empty">
          <ImageIcon size={20} aria-hidden="true" />
          <p>No hay imágenes configuradas. Arrastra una imagen aquí, pégala con Ctrl+V o abre la Galería USS.</p>
        </div>
      ) : (
        <div className="asset-list">
          {assets.map((asset, index) => {
            const previewSrc = asset.editedDataUrl || asset.sourceUrl;
            const isExpanded = expandedId === asset.id;
            const isInTemplate = tokenPresence.get(asset.id);
            const isEdited = Boolean(asset.editedDataUrl);

            return (
              <article
                key={asset.id}
                className={`asset-card ${asset.placement === 'disabled' ? 'is-disabled' : ''}`}
              >
                <div className="asset-main">
                  <button
                    type="button"
                    className="asset-thumb-btn"
                    onClick={() => onEditAsset(asset)}
                    title="Abrir en el editor interactivo de imágenes"
                  >
                    <img src={previewSrc} alt={asset.alt || asset.title} />
                    <span className="asset-thumb-badge">
                      <Pencil size={11} aria-hidden="true" />
                      Editar
                    </span>
                  </button>

                  <div className="asset-info">
                    <div className="asset-title-row">
                      <strong className="asset-title">{asset.title}</strong>
                      {isEdited && <span className="mini-tag mini-tag-accent">Editada</span>}
                      {asset.sizeBytes ? (
                        <span className="mini-tag">{formatBytes(asset.sizeBytes)}</span>
                      ) : null}
                    </div>

                    <div className="asset-sub-row">
                      <code className="asset-code">{asset.name}</code>
                      {asset.placement === 'inline' && (
                        <span className={`token-status ${isInTemplate ? 'is-placed' : ''}`}>
                          {isInTemplate
                            ? `Ubicada en texto [[IMG:${asset.cid}]]`
                            : 'Se insertará antes de “Saludos,”'}
                        </span>
                      )}
                    </div>

                    <div className="asset-controls-row">
                      <div className="placement-group" role="group" aria-label="Modo de envío">
                        <button
                          type="button"
                          className={`place-btn ${asset.placement === 'inline' ? 'is-active' : ''}`}
                          onClick={() => onUpdateAsset(asset.id, { placement: 'inline' })}
                          title="Mostrar dentro del cuerpo del correo"
                        >
                          <ImageIcon size={12} aria-hidden="true" />
                          <span>En cuerpo</span>
                        </button>
                        <button
                          type="button"
                          className={`place-btn ${asset.placement === 'attachment' ? 'is-active' : ''}`}
                          onClick={() => onUpdateAsset(asset.id, { placement: 'attachment' })}
                          title="Enviar como archivo adjunto"
                        >
                          <Paperclip size={12} aria-hidden="true" />
                          <span>Adjunto</span>
                        </button>
                        <button
                          type="button"
                          className={`place-btn ${asset.placement === 'disabled' ? 'is-active' : ''}`}
                          onClick={() => onUpdateAsset(asset.id, { placement: 'disabled' })}
                          title="No incluir en este envío"
                        >
                          <EyeOff size={12} aria-hidden="true" />
                          <span>Oculta</span>
                        </button>
                      </div>

                      <div className="asset-quick-actions">
                        <button
                          type="button"
                          className="btn-xs btn-primary"
                          onClick={() => onEditAsset(asset)}
                        >
                          <Pencil size={12} aria-hidden="true" />
                          <span>Editar imagen</span>
                        </button>

                        {asset.placement === 'inline' && (
                          <button
                            type="button"
                            className="btn-xs btn-quiet"
                            onClick={() => onInsertTokenInTemplate(asset.cid)}
                            title="Insertar etiqueta [[IMG:cid]] en la posición actual del cursor"
                          >
                            <Type size={12} aria-hidden="true" />
                            <span>{isInTemplate ? 'Reinsertar tag' : 'Ubicar en texto'}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => setExpandedId(isExpanded ? null : asset.id)}
                          aria-expanded={isExpanded}
                          title="Opciones de texto plano, tamaño y archivo"
                        >
                          {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {isExpanded && (
                  <div className="asset-details">
                    <div className="asset-details-grid">
                      <div className="field field-wide">
                        <label htmlFor={`plain-${asset.id}`}>
                          Texto equivalente en versión plana (text/plain)
                        </label>
                        <input
                          id={`plain-${asset.id}`}
                          type="text"
                          value={asset.plainTextLabel}
                          onChange={(e) =>
                            onUpdateAsset(asset.id, { plainTextLabel: e.target.value })
                          }
                          placeholder="[Descripción de la imagen en texto plano]"
                        />
                      </div>

                      <div className="field">
                        <label htmlFor={`name-${asset.id}`}>Nombre de archivo enviado</label>
                        <input
                          id={`name-${asset.id}`}
                          type="text"
                          value={asset.name}
                          onChange={(e) =>
                            onUpdateAsset(asset.id, { name: e.target.value })
                          }
                          onBlur={(e) =>
                            onUpdateAsset(asset.id, {
                              name: sanitizeFilename(e.target.value, 'png'),
                            })
                          }
                        />
                      </div>

                      <div className="field">
                        <label htmlFor={`alt-${asset.id}`}>Texto alternativo (alt)</label>
                        <input
                          id={`alt-${asset.id}`}
                          type="text"
                          value={asset.alt}
                          onChange={(e) => onUpdateAsset(asset.id, { alt: e.target.value })}
                        />
                      </div>

                      {asset.placement === 'inline' && (
                        <>
                          <div className="field">
                            <label htmlFor={`width-${asset.id}`}>
                              Ancho en correo: <strong>{asset.widthPercent}%</strong>
                            </label>
                            <input
                              id={`width-${asset.id}`}
                              type="range"
                              min={40}
                              max={100}
                              step={2}
                              value={asset.widthPercent}
                              onChange={(e) =>
                                onUpdateAsset(asset.id, {
                                  widthPercent: Number(e.target.value),
                                })
                              }
                            />
                          </div>

                          <div className="field">
                            <label>Alineación y marco</label>
                            <div className="align-controls">
                              {(['left', 'center', 'right'] as ImageAlign[]).map((align) => (
                                <button
                                  key={align}
                                  type="button"
                                  className={`icon-btn ${asset.align === align ? 'is-active' : ''}`}
                                  onClick={() => onUpdateAsset(asset.id, { align })}
                                  title={`Alinear ${align}`}
                                >
                                  {align === 'left' && <AlignLeft size={14} />}
                                  {align === 'center' && <AlignCenter size={14} />}
                                  {align === 'right' && <AlignRight size={14} />}
                                </button>
                              ))}
                              <label className="check-inline">
                                <input
                                  type="checkbox"
                                  checked={asset.rounded}
                                  onChange={(e) =>
                                    onUpdateAsset(asset.id, { rounded: e.target.checked })
                                  }
                                />
                                <span>Redondeado</span>
                              </label>
                              <label className="check-inline">
                                <input
                                  type="checkbox"
                                  checked={asset.border}
                                  onChange={(e) =>
                                    onUpdateAsset(asset.id, { border: e.target.checked })
                                  }
                                />
                                <span>Borde</span>
                              </label>
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="asset-details-footer">
                      <div className="asset-order-btns">
                        <button
                          type="button"
                          className="btn-xs btn-quiet"
                          disabled={index === 0}
                          onClick={() => onMoveAsset(asset.id, 'up')}
                        >
                          <ArrowUp size={12} aria-hidden="true" />
                          <span>Subir</span>
                        </button>
                        <button
                          type="button"
                          className="btn-xs btn-quiet"
                          disabled={index === assets.length - 1}
                          onClick={() => onMoveAsset(asset.id, 'down')}
                        >
                          <ArrowDown size={12} aria-hidden="true" />
                          <span>Bajar</span>
                        </button>
                        <button
                          type="button"
                          className="btn-xs btn-quiet"
                          onClick={() => triggerReplace(asset.id)}
                        >
                          <Upload size={12} aria-hidden="true" />
                          <span>Reemplazar archivo</span>
                        </button>
                        {isEdited && asset.sourceUrl && (
                          <button
                            type="button"
                            className="btn-xs btn-quiet"
                            onClick={() => onRestoreAssetOriginal(asset.id)}
                          >
                            <RotateCcw size={12} aria-hidden="true" />
                            <span>Restaurar original</span>
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        className="btn-xs btn-danger"
                        onClick={() => onRemoveAsset(asset.id)}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                        <span>Quitar</span>
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
