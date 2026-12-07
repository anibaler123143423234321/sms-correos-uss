import type { EmailAsset, SerializedImagePayload } from './types';

export function sanitizeCid(input: string, existingCids: Set<string>): string {
  const base =
    String(input || 'imagen')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || 'imagen';

  if (!existingCids.has(base)) return base;
  let counter = 2;
  while (existingCids.has(`${base}_${counter}`)) {
    counter++;
  }
  return `${base}_${counter}`;
}

export function sanitizeFilename(input: string, fallbackExt = 'png'): string {
  const cleaned = String(input || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 110);
  if (!cleaned) return `imagen.${fallbackExt}`;
  if (!/\.[A-Za-z0-9]{2,5}$/.test(cleaned)) {
    return `${cleaned}.${fallbackExt}`;
  }
  return cleaned;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function estimateDataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return 0;
  const base64 = dataUrl.slice(comma + 1);
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`No se pudo leer el archivo ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export async function fetchUrlAsDataUrl(url: string): Promise<{ dataUrl: string; mimeType: string; bytes: number }> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`No se pudo cargar la imagen desde ${url}.`);
  }
  const blob = await response.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`No se pudo leer los bytes de ${url}.`));
    reader.readAsDataURL(blob);
  });
  return {
    dataUrl,
    mimeType: blob.type || 'image/png',
    bytes: blob.size,
  };
}

export async function serializeAssetForAppsScript(
  asset: EmailAsset,
  includeCid: boolean
): Promise<SerializedImagePayload> {
  let dataUrl = asset.editedDataUrl;
  let mimeType = asset.mimeType || 'image/png';
  let decodedBytes = 0;

  if (dataUrl) {
    const mimeMatch = dataUrl.match(/^data:([^;]+);base64,/i);
    if (mimeMatch) {
      mimeType = mimeMatch[1].toLowerCase();
    }
    decodedBytes = estimateDataUrlBytes(dataUrl);
  } else {
    const fetched = await fetchUrlAsDataUrl(asset.sourceUrl);
    dataUrl = fetched.dataUrl;
    mimeType = fetched.mimeType;
    decodedBytes = fetched.bytes;
  }

  const base64Index = dataUrl.indexOf(',');
  if (base64Index < 0) {
    throw new Error(`El formato interno de "${asset.name}" no es válido.`);
  }
  const base64Data = dataUrl.slice(base64Index + 1);

  return {
    name: asset.name,
    mimeType,
    data: base64Data,
    decodedBytes,
    ...(includeCid ? { cid: asset.cid } : {}),
  };
}

export async function prepareAllPayloads(
  assets: EmailAsset[],
  signatureLogo?: { dataUrl?: string; showLogo?: boolean }
): Promise<{
  attachments: SerializedImagePayload[];
  inlineImages: SerializedImagePayload[];
  totalBytes: number;
}> {
  const inlineList = assets.filter((item) => item.placement === 'inline');
  const attachmentList = assets.filter((item) => item.placement === 'attachment');

  const [attachments, inlineImages] = await Promise.all([
    Promise.all(attachmentList.map((item) => serializeAssetForAppsScript(item, false))),
    Promise.all(inlineList.map((item) => serializeAssetForAppsScript(item, true))),
  ]);

  if (signatureLogo?.showLogo && signatureLogo.dataUrl) {
    const dataUrl = signatureLogo.dataUrl;
    const mimeMatch = dataUrl.match(/^data:([^;]+);base64,/i);
    const mimeType = mimeMatch ? mimeMatch[1].toLowerCase() : 'image/png';
    const comma = dataUrl.indexOf(',');
    if (comma >= 0) {
      inlineImages.push({
        name: `firma-logo.${mimeType === 'image/jpeg' ? 'jpg' : 'png'}`,
        mimeType,
        data: dataUrl.slice(comma + 1),
        cid: 'firma_logo',
        decodedBytes: estimateDataUrlBytes(dataUrl),
      });
    }
  }

  const totalBytes =
    attachments.reduce((acc, item) => acc + item.decodedBytes, 0) +
    inlineImages.reduce((acc, item) => acc + item.decodedBytes, 0);

  return { attachments, inlineImages, totalBytes };
}
