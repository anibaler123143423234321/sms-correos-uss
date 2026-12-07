import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Crop,
  Download,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  MousePointer2,
  Pipette,
  Redo2,
  RotateCcw,
  RotateCw,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { estimateDataUrlBytes, formatBytes } from '../lib/imageUtils';
import type { CanvasAnnotation, CanvasTool, EmailAsset, ImageAdjustments } from '../lib/types';
import { useModalA11y } from '../hooks/useModalA11y';

interface ImageEditorModalProps {
  asset: EmailAsset;
  onClose: () => void;
  onSave: (assetId: string, editedDataUrl: string, mimeType: string, sizeBytes: number) => void;
}

const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  rotation: 0,
  flipH: false,
  flipV: false,
  maxExportWidth: 1200,
  exportFormat: 'image/png',
  jpegQuality: 0.88,
};

const COLOR_SWATCHES = [
  '#12372a',
  '#1d5b45',
  '#ffffff',
  '#14201b',
  '#dc2626',
  '#d97706',
  '#0284c7',
  '#75ad35',
  '#f4f7f4',
];

interface EditorSnapshot {
  baseSrc: string;
  annotations: CanvasAnnotation[];
  adjustments: ImageAdjustments;
}

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  strokeWidth: number
) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(14, strokeWidth * 4);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
  ctx.stroke();
}

function drawAnnotation(
  ctx: CanvasRenderingContext2D,
  ann: CanvasAnnotation,
  isSelected: boolean
) {
  ctx.save();
  if (ann.type === 'cover') {
    const x = Math.min(ann.x, ann.x + (ann.w || 0));
    const y = Math.min(ann.y, ann.y + (ann.h || 0));
    const w = Math.abs(ann.w || 0);
    const h = Math.abs(ann.h || 0);
    ctx.fillStyle = ann.bgColor || ann.color || '#ffffff';
    ctx.fillRect(x, y, w, h);
    if (isSelected) {
      ctx.strokeStyle = '#1d5b45';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(x - 2, y - 2, w + 4, h + 4);
    }
  } else if (ann.type === 'rect') {
    const x = Math.min(ann.x, ann.x + (ann.w || 0));
    const y = Math.min(ann.y, ann.y + (ann.h || 0));
    const w = Math.abs(ann.w || 0);
    const h = Math.abs(ann.h || 0);
    ctx.strokeStyle = ann.color;
    ctx.lineWidth = ann.strokeWidth || 4;
    ctx.strokeRect(x, y, w, h);
    if (isSelected) {
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(x - 4, y - 4, w + 8, h + 8);
    }
  } else if (ann.type === 'arrow') {
    const x2 = ann.x2 ?? ann.x + 80;
    const y2 = ann.y2 ?? ann.y;
    const sw = ann.strokeWidth || 5;
    ctx.strokeStyle = ann.color;
    ctx.lineWidth = sw;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ann.x, ann.y);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    drawArrowHead(ctx, ann.x, ann.y, x2, y2, sw);
    if (isSelected) {
      ctx.fillStyle = '#0284c7';
      ctx.beginPath();
      ctx.arc(ann.x, ann.y, 6, 0, Math.PI * 2);
      ctx.arc(x2, y2, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (ann.type === 'text') {
    const fontSize = ann.fontSize || 28;
    const lines = String(ann.text || 'Texto').split('\n');
    ctx.font = `700 ${fontSize}px Inter, Arial, sans-serif`;
    ctx.textBaseline = 'top';
    const lineHeight = fontSize * 1.24;
    const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width), 40);
    const totalH = lines.length * lineHeight;
    const padX = Math.round(fontSize * 0.42);
    const padY = Math.round(fontSize * 0.25);

    if (ann.bgColor && ann.bgColor !== 'transparent') {
      ctx.fillStyle = ann.bgColor;
      const rx = ann.x - padX;
      const ry = ann.y - padY;
      const rw = maxLineW + padX * 2;
      const rh = totalH + padY * 2;
      const radius = 8;
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, radius);
      ctx.fill();
    }

    ctx.fillStyle = ann.color;
    lines.forEach((line, idx) => {
      ctx.fillText(line, ann.x, ann.y + idx * lineHeight);
    });

    if (isSelected) {
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(ann.x - padX - 3, ann.y - padY - 3, maxLineW + padX * 2 + 6, totalH + padY * 2 + 6);
    }
  }
  ctx.restore();
}

function hitTestAnnotation(
  ctx: CanvasRenderingContext2D,
  ann: CanvasAnnotation,
  px: number,
  py: number
): boolean {
  if (ann.type === 'cover' || ann.type === 'rect') {
    const x = Math.min(ann.x, ann.x + (ann.w || 0)) - 10;
    const y = Math.min(ann.y, ann.y + (ann.h || 0)) - 10;
    const w = Math.abs(ann.w || 0) + 20;
    const h = Math.abs(ann.h || 0) + 20;
    return px >= x && px <= x + w && py >= y && py <= y + h;
  }
  if (ann.type === 'arrow') {
    const x1 = ann.x;
    const y1 = ann.y;
    const x2 = ann.x2 ?? x1;
    const y2 = ann.y2 ?? y1;
    const minX = Math.min(x1, x2) - 16;
    const maxX = Math.max(x1, x2) + 16;
    const minY = Math.min(y1, y2) - 16;
    const maxY = Math.max(y1, y2) + 16;
    return px >= minX && px <= maxX && py >= minY && py <= maxY;
  }
  if (ann.type === 'text') {
    const fontSize = ann.fontSize || 28;
    const lines = String(ann.text || 'Texto').split('\n');
    ctx.save();
    ctx.font = `700 ${fontSize}px Inter, Arial, sans-serif`;
    const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width), 40);
    ctx.restore();
    const totalH = lines.length * fontSize * 1.24;
    const padX = Math.round(fontSize * 0.5);
    const padY = Math.round(fontSize * 0.35);
    return (
      px >= ann.x - padX &&
      px <= ann.x + maxLineW + padX &&
      py >= ann.y - padY &&
      py <= ann.y + totalH + padY
    );
  }
  return false;
}

export const ImageEditorModal: React.FC<ImageEditorModalProps> = ({
  asset,
  onClose,
  onSave,
}) => {
  const initialSrc = asset.editedDataUrl || asset.sourceUrl;
  const [baseSrc, setBaseSrc] = useState(initialSrc);
  const [loadedImage, setLoadedImage] = useState<HTMLImageElement | null>(null);
  const [tool, setTool] = useState<CanvasTool>('text');
  const [eyedropperActive, setEyedropperActive] = useState(false);

  const [color, setColor] = useState('#12372a');
  const [bgColor, setBgColor] = useState('#ffffff');
  const [useTextBg, setUseTextBg] = useState(true);
  const [fontSize, setFontSize] = useState(28);
  const [strokeWidth, setStrokeWidth] = useState(5);
  const [draftText, setDraftText] = useState('13 o 14 de enero');

  const [adjustments, setAdjustments] = useState<ImageAdjustments>(DEFAULT_ADJUSTMENTS);
  const [annotations, setAnnotations] = useState<CanvasAnnotation[]>([]);
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [cropRect, setCropRect] = useState<{ x: number; y: number; w: number; h: number } | null>(
    null
  );

  const [history, setHistory] = useState<EditorSnapshot[]>([
    { baseSrc: initialSrc, annotations: [], adjustments: DEFAULT_ADJUSTMENTS },
  ]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [estimatedSize, setEstimatedSize] = useState<{ bytes: number; w: number; h: number }>({
    bytes: 0,
    w: 0,
    h: 0,
  });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragStateRef = useRef<{
    active: boolean;
    mode: 'draw' | 'move' | 'crop';
    startX: number;
    startY: number;
    draftId?: string;
    origX?: number;
    origY?: number;
    origX2?: number;
    origY2?: number;
  }>({ active: false, mode: 'draw', startX: 0, startY: 0 });

  const pushHistory = useCallback(
    (next: EditorSnapshot) => {
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIndex + 1);
        return [...sliced.slice(-24), next];
      });
      setHistoryIndex((prev) => Math.min(prev + 1, 24));
    },
    [historyIndex]
  );

  const handleUndo = () => {
    if (historyIndex <= 0) return;
    const prev = history[historyIndex - 1];
    setHistoryIndex(historyIndex - 1);
    setBaseSrc(prev.baseSrc);
    setAnnotations(prev.annotations);
    setAdjustments(prev.adjustments);
    setSelectedAnnId(null);
    setCropRect(null);
  };

  const handleRedo = () => {
    if (historyIndex >= history.length - 1) return;
    const next = history[historyIndex + 1];
    setHistoryIndex(historyIndex + 1);
    setBaseSrc(next.baseSrc);
    setAnnotations(next.annotations);
    setAdjustments(next.adjustments);
    setSelectedAnnId(null);
    setCropRect(null);
  };

  const handleResetOriginal = () => {
    const original = asset.sourceUrl || initialSrc;
    const snap: EditorSnapshot = {
      baseSrc: original,
      annotations: [],
      adjustments: DEFAULT_ADJUSTMENTS,
    };
    setBaseSrc(original);
    setAnnotations([]);
    setAdjustments(DEFAULT_ADJUSTMENTS);
    setSelectedAnnId(null);
    setCropRect(null);
    pushHistory(snap);
  };

  // Load image whenever baseSrc changes
  useEffect(() => {
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (active) setLoadedImage(img);
    };
    img.src = baseSrc;
    return () => {
      active = false;
    };
  }, [baseSrc]);

  const canvasDims = useMemo(() => {
    if (!loadedImage) return { width: 960, height: 540 };
    const rotated = adjustments.rotation === 90 || adjustments.rotation === 270;
    return {
      width: rotated ? loadedImage.naturalHeight : loadedImage.naturalWidth,
      height: rotated ? loadedImage.naturalWidth : loadedImage.naturalHeight,
    };
  }, [loadedImage, adjustments.rotation]);

  const renderCanvas = useCallback(
    (
      targetCanvas: HTMLCanvasElement,
      includeOverlays: boolean,
      scaleFactor = 1
    ) => {
      if (!loadedImage) return;
      const ctx = targetCanvas.getContext('2d');
      if (!ctx) return;

      const outW = Math.max(1, Math.round(canvasDims.width * scaleFactor));
      const outH = Math.max(1, Math.round(canvasDims.height * scaleFactor));
      targetCanvas.width = outW;
      targetCanvas.height = outH;

      ctx.save();
      ctx.clearRect(0, 0, outW, outH);
      ctx.filter = `brightness(${adjustments.brightness}%) contrast(${adjustments.contrast}%) saturate(${adjustments.saturation}%)`;
      ctx.translate(outW / 2, outH / 2);
      ctx.rotate((adjustments.rotation * Math.PI) / 180);
      ctx.scale(adjustments.flipH ? -1 : 1, adjustments.flipV ? -1 : 1);
      ctx.drawImage(
        loadedImage,
        (-loadedImage.naturalWidth * scaleFactor) / 2,
        (-loadedImage.naturalHeight * scaleFactor) / 2,
        loadedImage.naturalWidth * scaleFactor,
        loadedImage.naturalHeight * scaleFactor
      );
      ctx.restore();

      ctx.save();
      ctx.scale(scaleFactor, scaleFactor);
      for (const ann of annotations) {
        drawAnnotation(ctx, ann, includeOverlays && ann.id === selectedAnnId);
      }

      if (includeOverlays && cropRect && Math.abs(cropRect.w) > 4 && Math.abs(cropRect.h) > 4) {
        const cx = Math.min(cropRect.x, cropRect.x + cropRect.w);
        const cy = Math.min(cropRect.y, cropRect.y + cropRect.h);
        const cw = Math.abs(cropRect.w);
        const ch = Math.abs(cropRect.h);
        ctx.fillStyle = 'rgba(12, 24, 18, 0.45)';
        ctx.fillRect(0, 0, canvasDims.width, cy);
        ctx.fillRect(0, cy + ch, canvasDims.width, canvasDims.height - (cy + ch));
        ctx.fillRect(0, cy, cx, ch);
        ctx.fillRect(cx + cw, cy, canvasDims.width - (cx + cw), ch);

        ctx.strokeStyle = '#a7c957';
        ctx.lineWidth = Math.max(2, canvasDims.width / 350);
        ctx.setLineDash([8, 6]);
        ctx.strokeRect(cx, cy, cw, ch);
      }
      ctx.restore();
    },
    [loadedImage, canvasDims, adjustments, annotations, selectedAnnId, cropRect]
  );

  // Redraw preview canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !loadedImage) return;
    renderCanvas(canvas, true, 1);
  }, [renderCanvas, loadedImage]);

  const buildExportDataUrl = useCallback((): {
    dataUrl: string;
    mimeType: string;
    bytes: number;
    width: number;
    height: number;
  } | null => {
    if (!loadedImage) return null;
    const offscreen = document.createElement('canvas');
    const maxW = adjustments.maxExportWidth;
    const scale = maxW > 0 && canvasDims.width > maxW ? maxW / canvasDims.width : 1;
    renderCanvas(offscreen, false, scale);
    const mimeType = adjustments.exportFormat;
    const dataUrl =
      mimeType === 'image/jpeg'
        ? offscreen.toDataURL('image/jpeg', adjustments.jpegQuality)
        : offscreen.toDataURL('image/png');
    return {
      dataUrl,
      mimeType,
      bytes: estimateDataUrlBytes(dataUrl),
      width: offscreen.width,
      height: offscreen.height,
    };
  }, [loadedImage, adjustments, canvasDims.width, renderCanvas]);

  // Estimate export size debounced
  useEffect(() => {
    if (!loadedImage) return;
    const timer = window.setTimeout(() => {
      const exported = buildExportDataUrl();
      if (exported) {
        setEstimatedSize({
          bytes: exported.bytes,
          w: exported.width,
          h: exported.height,
        });
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadedImage, buildExportDataUrl]);

  // Keyboard shortcuts inside modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      const inInput = target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if (inInput) return;

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedAnnId) {
        e.preventDefault();
        const next = annotations.filter((a) => a.id !== selectedAnnId);
        setAnnotations(next);
        setSelectedAnnId(null);
        pushHistory({ baseSrc, annotations: next, adjustments });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, selectedAnnId, annotations, baseSrc, adjustments, pushHistory]);

  const getCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !loadedImage) return;
    const { x, y } = getCanvasCoords(e);

    // Eyedropper picks exact pixel color from canvas
    if (eyedropperActive) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const pixel = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
        const hex =
          '#' +
          [pixel[0], pixel[1], pixel[2]]
            .map((c) => c.toString(16).padStart(2, '0'))
            .join('');
        if (tool === 'cover') {
          setBgColor(hex);
          setColor(hex);
        } else {
          setColor(hex);
        }
      }
      setEyedropperActive(false);
      return;
    }

    canvas.setPointerCapture(e.pointerId);

    if (tool === 'crop') {
      setCropRect({ x, y, w: 0, h: 0 });
      dragStateRef.current = { active: true, mode: 'crop', startX: x, startY: y };
      return;
    }

    if (tool === 'select') {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const hit = [...annotations].reverse().find((ann) => hitTestAnnotation(ctx, ann, x, y));
      if (hit) {
        setSelectedAnnId(hit.id);
        dragStateRef.current = {
          active: true,
          mode: 'move',
          startX: x,
          startY: y,
          draftId: hit.id,
          origX: hit.x,
          origY: hit.y,
          origX2: hit.x2,
          origY2: hit.y2,
        };
      } else {
        setSelectedAnnId(null);
      }
      return;
    }

    if (tool === 'text') {
      const newAnn: CanvasAnnotation = {
        id: `ann_${Date.now()}`,
        type: 'text',
        x,
        y,
        text: draftText.trim() || 'Nuevo texto',
        color,
        bgColor: useTextBg ? bgColor : 'transparent',
        fontSize,
      };
      const next = [...annotations, newAnn];
      setAnnotations(next);
      setSelectedAnnId(newAnn.id);
      setTool('select');
      pushHistory({ baseSrc, annotations: next, adjustments });
      return;
    }

    // Draw rect, cover, or arrow
    const id = `ann_${Date.now()}`;
    const newAnn: CanvasAnnotation =
      tool === 'arrow'
        ? { id, type: 'arrow', x, y, x2: x, y2: y, color, strokeWidth }
        : tool === 'cover'
          ? { id, type: 'cover', x, y, w: 0, h: 0, color: bgColor, bgColor }
          : { id, type: 'rect', x, y, w: 0, h: 0, color, strokeWidth };

    setAnnotations((prev) => [...prev, newAnn]);
    setSelectedAnnId(id);
    dragStateRef.current = { active: true, mode: 'draw', startX: x, startY: y, draftId: id };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (!drag.active) return;
    const { x, y } = getCanvasCoords(e);

    if (drag.mode === 'crop') {
      setCropRect({ x: drag.startX, y: drag.startY, w: x - drag.startX, h: y - drag.startY });
      return;
    }

    if (drag.mode === 'move' && drag.draftId) {
      const dx = x - drag.startX;
      const dy = y - drag.startY;
      setAnnotations((prev) =>
        prev.map((ann) => {
          if (ann.id !== drag.draftId) return ann;
          if (ann.type === 'arrow') {
            return {
              ...ann,
              x: (drag.origX ?? ann.x) + dx,
              y: (drag.origY ?? ann.y) + dy,
              x2: (drag.origX2 ?? ann.x2 ?? ann.x) + dx,
              y2: (drag.origY2 ?? ann.y2 ?? ann.y) + dy,
            };
          }
          return {
            ...ann,
            x: (drag.origX ?? ann.x) + dx,
            y: (drag.origY ?? ann.y) + dy,
          };
        })
      );
      return;
    }

    if (drag.mode === 'draw' && drag.draftId) {
      setAnnotations((prev) =>
        prev.map((ann) => {
          if (ann.id !== drag.draftId) return ann;
          if (ann.type === 'arrow') {
            return { ...ann, x2: x, y2: y };
          }
          return { ...ann, w: x - drag.startX, h: y - drag.startY };
        })
      );
    }
  };

  const handlePointerUp = () => {
    const drag = dragStateRef.current;
    if (!drag.active) return;
    dragStateRef.current.active = false;
    if (drag.mode === 'draw' || drag.mode === 'move') {
      pushHistory({ baseSrc, annotations, adjustments });
    }
  };

  const applyCrop = () => {
    if (!cropRect || !loadedImage) return;
    const cx = Math.max(0, Math.round(Math.min(cropRect.x, cropRect.x + cropRect.w)));
    const cy = Math.max(0, Math.round(Math.min(cropRect.y, cropRect.y + cropRect.h)));
    const cw = Math.round(Math.abs(cropRect.w));
    const ch = Math.round(Math.abs(cropRect.h));
    if (cw < 20 || ch < 20) return;

    const fullCanvas = document.createElement('canvas');
    renderCanvas(fullCanvas, false, 1);

    const croppedCanvas = document.createElement('canvas');
    croppedCanvas.width = cw;
    croppedCanvas.height = ch;
    const ctx = croppedCanvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(fullCanvas, cx, cy, cw, ch, 0, 0, cw, ch);

    const croppedDataUrl = croppedCanvas.toDataURL('image/png');
    const nextAdj = { ...DEFAULT_ADJUSTMENTS, maxExportWidth: adjustments.maxExportWidth, exportFormat: adjustments.exportFormat };
    setBaseSrc(croppedDataUrl);
    setAnnotations([]);
    setAdjustments(nextAdj);
    setCropRect(null);
    setSelectedAnnId(null);
    setTool('select');
    pushHistory({ baseSrc: croppedDataUrl, annotations: [], adjustments: nextAdj });
  };

  const selectedAnnotation = annotations.find((a) => a.id === selectedAnnId) || null;

  const updateSelectedAnnotation = (patch: Partial<CanvasAnnotation>) => {
    if (!selectedAnnId) return;
    setAnnotations((prev) =>
      prev.map((ann) => (ann.id === selectedAnnId ? { ...ann, ...patch } : ann))
    );
  };

  const handleApplyAndSave = () => {
    const exported = buildExportDataUrl();
    if (!exported) return;
    onSave(asset.id, exported.dataUrl, exported.mimeType, exported.bytes);
    onClose();
  };

  const handleDownload = () => {
    const exported = buildExportDataUrl();
    if (!exported) return;
    const link = document.createElement('a');
    link.href = exported.dataUrl;
    const ext = exported.mimeType === 'image/jpeg' ? 'jpg' : 'png';
    link.download = asset.name.replace(/\.[^.]+$/, '') + `-editada.${ext}`;
    link.click();
  };

  useModalA11y(onClose);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="image-editor-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="editor-modal">
        <header className="editor-modal-header">
          <div className="editor-modal-title">
            <span className="eyebrow">Estudio visual interactivo</span>
            <h2 id="image-editor-modal-title">{asset.title}</h2>
          </div>

          <div className="editor-modal-history">
            <button
              type="button"
              className="btn-small btn-quiet"
              onClick={handleUndo}
              disabled={historyIndex <= 0}
              title="Deshacer"
            >
              <Undo2 size={14} aria-hidden="true" />
              <span>Deshacer</span>
            </button>
            <button
              type="button"
              className="btn-small btn-quiet"
              onClick={handleRedo}
              disabled={historyIndex >= history.length - 1}
              title="Rehacer"
            >
              <Redo2 size={14} aria-hidden="true" />
              <span>Rehacer</span>
            </button>
            <button
              type="button"
              className="btn-small btn-quiet"
              onClick={handleResetOriginal}
              title="Volver a la imagen original sin cambios"
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>Original</span>
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              aria-label="Cerrar editor"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="editor-modal-body">
          <aside className="editor-tools-rail" aria-label="Herramientas de dibujo">
            {[
              { id: 'select', label: 'Mover', icon: MousePointer2 },
              { id: 'text', label: 'Texto', icon: Type },
              { id: 'cover', label: 'Tapar', icon: Eraser },
              { id: 'rect', label: 'Recuadro', icon: Square },
              { id: 'arrow', label: 'Flecha', icon: ArrowUpRight },
              { id: 'crop', label: 'Recortar', icon: Crop },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`tool-btn ${tool === item.id && !eyedropperActive ? 'is-active' : ''}`}
                  onClick={() => {
                    setTool(item.id as CanvasTool);
                    setEyedropperActive(false);
                    if (item.id !== 'crop') setCropRect(null);
                  }}
                >
                  <Icon size={17} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}

            <div className="tool-divider" />

            <button
              type="button"
              className={`tool-btn ${eyedropperActive ? 'is-active' : ''}`}
              onClick={() => setEyedropperActive((prev) => !prev)}
              title="Tomar un color exacto de la imagen (útil para tapar texto anterior)"
            >
              <Pipette size={17} aria-hidden="true" />
              <span>Gotero</span>
            </button>
          </aside>

          <div className="editor-canvas-stage">
            <div className="canvas-hint-bar">
              <span>
                {eyedropperActive
                  ? 'Haz clic sobre cualquier píxel de la imagen para copiar su color.'
                  : tool === 'text'
                    ? 'Haz clic sobre la imagen donde quieras colocar el texto.'
                    : tool === 'cover'
                      ? 'Arrastra para tapar fechas o textos anteriores (usa el Gotero para igualar el fondo).'
                      : tool === 'crop'
                        ? 'Arrastra el área que deseas conservar y pulsa “Aplicar recorte”.'
                        : tool === 'select'
                          ? 'Haz clic en una anotación para seleccionarla y arrastrarla.'
                          : 'Arrastra sobre la imagen para dibujar.'}
              </span>
              {cropRect && Math.abs(cropRect.w) > 20 && Math.abs(cropRect.h) > 20 && (
                <button type="button" className="btn-xs btn-primary" onClick={applyCrop}>
                  <Check size={13} aria-hidden="true" />
                  <span>Aplicar recorte</span>
                </button>
              )}
            </div>

            <div className="canvas-scroll-area">
              <canvas
                ref={canvasRef}
                className={`editor-canvas ${eyedropperActive ? 'cursor-crosshair' : tool === 'select' ? 'cursor-grab' : 'cursor-crosshair'}`}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
              />
            </div>
          </div>

          <aside className="editor-inspector">
            {(tool === 'text' || selectedAnnotation?.type === 'text') && (
              <div className="inspector-block">
                <h3>Texto en imagen</h3>
                <div className="field">
                  <label htmlFor="canvasTextValue">Contenido</label>
                  <textarea
                    id="canvasTextValue"
                    rows={2}
                    value={selectedAnnotation?.type === 'text' ? selectedAnnotation.text || '' : draftText}
                    onChange={(e) => {
                      if (selectedAnnotation?.type === 'text') {
                        updateSelectedAnnotation({ text: e.target.value });
                      } else {
                        setDraftText(e.target.value);
                      }
                    }}
                  />
                </div>
                <div className="field">
                  <label htmlFor="canvasFontSize">
                    Tamaño: <strong>{selectedAnnotation?.fontSize || fontSize}px</strong>
                  </label>
                  <input
                    id="canvasFontSize"
                    type="range"
                    min={14}
                    max={72}
                    value={selectedAnnotation?.fontSize || fontSize}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setFontSize(val);
                      if (selectedAnnotation?.type === 'text') {
                        updateSelectedAnnotation({ fontSize: val });
                      }
                    }}
                  />
                </div>
                <label className="check-inline">
                  <input
                    type="checkbox"
                    checked={
                      selectedAnnotation?.type === 'text'
                        ? Boolean(selectedAnnotation.bgColor && selectedAnnotation.bgColor !== 'transparent')
                        : useTextBg
                    }
                    onChange={(e) => {
                      setUseTextBg(e.target.checked);
                      if (selectedAnnotation?.type === 'text') {
                        updateSelectedAnnotation({
                          bgColor: e.target.checked ? bgColor : 'transparent',
                        });
                      }
                    }}
                  />
                  <span>Fondo sólido detrás del texto</span>
                </label>
              </div>
            )}

            <div className="inspector-block">
              <h3>{tool === 'cover' ? 'Color para tapar fondo' : 'Colores y trazo'}</h3>
              <div className="swatch-row">
                {COLOR_SWATCHES.map((hex) => {
                  const activeHex = tool === 'cover' ? bgColor : color;
                  return (
                    <button
                      key={hex}
                      type="button"
                      className={`swatch-btn ${activeHex === hex ? 'is-active' : ''}`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Color ${hex}`}
                      onClick={() => {
                        if (tool === 'cover') {
                          setBgColor(hex);
                          if (selectedAnnotation?.type === 'cover') {
                            updateSelectedAnnotation({ bgColor: hex, color: hex });
                          }
                        } else {
                          setColor(hex);
                          if (selectedAnnotation && selectedAnnotation.type !== 'cover') {
                            updateSelectedAnnotation({ color: hex });
                          }
                        }
                      }}
                    />
                  );
                })}
                <input
                  type="color"
                  className="color-native"
                  value={tool === 'cover' ? bgColor : color}
                  aria-label="Selector de color personalizado"
                  onChange={(e) => {
                    const hex = e.target.value;
                    if (tool === 'cover') {
                      setBgColor(hex);
                      if (selectedAnnotation?.type === 'cover') {
                        updateSelectedAnnotation({ bgColor: hex, color: hex });
                      }
                    } else {
                      setColor(hex);
                      if (selectedAnnotation && selectedAnnotation.type !== 'cover') {
                        updateSelectedAnnotation({ color: hex });
                      }
                    }
                  }}
                />
              </div>

              {(tool === 'text' || selectedAnnotation?.type === 'text') && (
                <div className="field" style={{ marginTop: 10 }}>
                  <label htmlFor="textBgNative">Color de fondo del texto</label>
                  <div className="inline-color-row">
                    <input
                      id="textBgNative"
                      type="color"
                      className="color-native"
                      value={
                        selectedAnnotation?.type === 'text' &&
                        selectedAnnotation.bgColor &&
                        selectedAnnotation.bgColor !== 'transparent'
                          ? selectedAnnotation.bgColor
                          : bgColor
                      }
                      onChange={(e) => {
                        setBgColor(e.target.value);
                        if (selectedAnnotation?.type === 'text') {
                          updateSelectedAnnotation({ bgColor: e.target.value });
                        }
                      }}
                    />
                    <span className="text-muted">{bgColor}</span>
                  </div>
                </div>
              )}

              {(tool === 'rect' || tool === 'arrow') && (
                <div className="field" style={{ marginTop: 10 }}>
                  <label htmlFor="strokeSlider">Grosor: {strokeWidth}px</label>
                  <input
                    id="strokeSlider"
                    type="range"
                    min={2}
                    max={14}
                    value={strokeWidth}
                    onChange={(e) => setStrokeWidth(Number(e.target.value))}
                  />
                </div>
              )}

              {selectedAnnotation && (
                <button
                  type="button"
                  className="btn-xs btn-danger"
                  style={{ marginTop: 10, width: '100%' }}
                  onClick={() => {
                    const next = annotations.filter((a) => a.id !== selectedAnnotation.id);
                    setAnnotations(next);
                    setSelectedAnnId(null);
                    pushHistory({ baseSrc, annotations: next, adjustments });
                  }}
                >
                  <Trash2 size={13} aria-hidden="true" />
                  <span>Eliminar elemento seleccionado</span>
                </button>
              )}
            </div>

            <div className="inspector-block">
              <h3>Transformar y luz</h3>
              <div className="transform-row">
                <button
                  type="button"
                  className="btn-xs btn-quiet"
                  onClick={() => {
                    const nextAdj = { ...adjustments, rotation: (adjustments.rotation + 270) % 360 };
                    setAdjustments(nextAdj);
                    pushHistory({ baseSrc, annotations, adjustments: nextAdj });
                  }}
                  title="Girar 90° izquierda"
                >
                  <RotateCcw size={13} />
                </button>
                <button
                  type="button"
                  className="btn-xs btn-quiet"
                  onClick={() => {
                    const nextAdj = { ...adjustments, rotation: (adjustments.rotation + 90) % 360 };
                    setAdjustments(nextAdj);
                    pushHistory({ baseSrc, annotations, adjustments: nextAdj });
                  }}
                  title="Girar 90° derecha"
                >
                  <RotateCw size={13} />
                </button>
                <button
                  type="button"
                  className="btn-xs btn-quiet"
                  onClick={() => {
                    const nextAdj = { ...adjustments, flipH: !adjustments.flipH };
                    setAdjustments(nextAdj);
                    pushHistory({ baseSrc, annotations, adjustments: nextAdj });
                  }}
                  title="Voltear horizontal"
                >
                  <FlipHorizontal2 size={13} />
                </button>
                <button
                  type="button"
                  className="btn-xs btn-quiet"
                  onClick={() => {
                    const nextAdj = { ...adjustments, flipV: !adjustments.flipV };
                    setAdjustments(nextAdj);
                    pushHistory({ baseSrc, annotations, adjustments: nextAdj });
                  }}
                  title="Voltear vertical"
                >
                  <FlipVertical2 size={13} />
                </button>
              </div>

              <div className="slider-stack">
                <label>
                  <span>Brillo</span>
                  <strong>{adjustments.brightness}%</strong>
                  <input
                    type="range"
                    min={60}
                    max={140}
                    value={adjustments.brightness}
                    onChange={(e) =>
                      setAdjustments((prev) => ({ ...prev, brightness: Number(e.target.value) }))
                    }
                  />
                </label>
                <label>
                  <span>Contraste</span>
                  <strong>{adjustments.contrast}%</strong>
                  <input
                    type="range"
                    min={60}
                    max={150}
                    value={adjustments.contrast}
                    onChange={(e) =>
                      setAdjustments((prev) => ({ ...prev, contrast: Number(e.target.value) }))
                    }
                  />
                </label>
                <label>
                  <span>Saturación</span>
                  <strong>{adjustments.saturation}%</strong>
                  <input
                    type="range"
                    min={0}
                    max={180}
                    value={adjustments.saturation}
                    onChange={(e) =>
                      setAdjustments((prev) => ({ ...prev, saturation: Number(e.target.value) }))
                    }
                  />
                </label>
              </div>
            </div>

            <div className="inspector-block">
              <h3>Optimización para correo</h3>
              <div className="field">
                <label htmlFor="maxWidthSelect">Ancho máximo de salida</label>
                <select
                  id="maxWidthSelect"
                  value={adjustments.maxExportWidth}
                  onChange={(e) =>
                    setAdjustments((prev) => ({ ...prev, maxExportWidth: Number(e.target.value) }))
                  }
                >
                  <option value={0}>Tamaño original ({canvasDims.width}px)</option>
                  <option value={1400}>1400 px (Alta definición)</option>
                  <option value={1200}>1200 px (Recomendado correo)</option>
                  <option value={960}>960 px (Ligero y nítido)</option>
                  <option value={720}>720 px (Ultra liviano)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="exportFormatSelect">Formato</label>
                <select
                  id="exportFormatSelect"
                  value={adjustments.exportFormat}
                  onChange={(e) =>
                    setAdjustments((prev) => ({
                      ...prev,
                      exportFormat: e.target.value as 'image/png' | 'image/jpeg',
                    }))
                  }
                >
                  <option value="image/png">PNG (máxima nitidez y compatible v2/v3)</option>
                  <option value="image/jpeg">JPEG (menor peso · requiere Code.gs v3)</option>
                </select>
              </div>
              <div className="export-meta-pill">
                <span>
                  Salida: <strong>{estimatedSize.w} × {estimatedSize.h}px</strong>
                </span>
                <strong>{formatBytes(estimatedSize.bytes)}</strong>
              </div>
            </div>
          </aside>
        </div>

        <footer className="editor-modal-footer">
          <button type="button" className="btn-quiet" onClick={handleDownload}>
            <Download size={15} aria-hidden="true" />
            <span>Descargar archivo</span>
          </button>

          <div className="editor-footer-right">
            <button type="button" className="btn-quiet" onClick={onClose}>
              Cancelar
            </button>
            <button type="button" className="btn-primary" onClick={handleApplyAndSave}>
              <Check size={15} aria-hidden="true" />
              <span>Aplicar al correo</span>
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
