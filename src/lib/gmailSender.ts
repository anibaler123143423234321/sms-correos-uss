import type { EmailAsset, RenderedEmail, StudentStatus } from './types';
import { prepareAllPayloads } from './imageUtils';
import { buildMimeMessage, GmailAuthError, sendGmailMessage, type GmailToken } from './gmailApi';

/** Envío de un correo por Gmail API con la misma forma de resultado que Apps Script. */
export async function sendEmailViaGmail(params: {
  token: GmailToken;
  senderName: string;
  destination: string;
  rendered: RenderedEmail;
  assets: EmailAsset[];
  signatureLogo?: { dataUrl?: string; showLogo?: boolean };
}): Promise<StudentStatus> {
  const { token, senderName, destination, rendered, assets, signatureLogo } = params;
  try {
    const { attachments, inlineImages } = await prepareAllPayloads(assets, signatureLogo);
    const mime = buildMimeMessage({
      fromName: senderName,
      fromEmail: token.email,
      to: destination,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      inlineImages,
      attachments,
    });
    const sent = await sendGmailMessage(token, mime);
    return {
      type: 'ok',
      channel: 'gmail_api',
      attachmentsVerified: true,
      gmailMessageId: sent.id,
      gmailThreadId: sent.threadId,
      message: `Enviado por Gmail API con ${inlineImages.length} imagen(es) en el cuerpo y ${attachments.length} adjunto(s).`,
    };
  } catch (error) {
    return {
      type: 'error',
      channel: 'gmail_api',
      message: error instanceof Error ? error.message : 'No se pudo enviar por Gmail API.',
      ...(error instanceof GmailAuthError ? { attachmentsVerified: false } : {}),
    };
  }
}

/** Arma el MIME sin enviarlo: sirve para «Verificar imágenes» en modo Gmail. */
export async function validateGmailPayload(params: {
  senderName: string;
  fromEmail: string;
  rendered: RenderedEmail;
  assets: EmailAsset[];
  signatureLogo?: { dataUrl?: string; showLogo?: boolean };
}): Promise<{ message: string; bytes: number }> {
  const { attachments, inlineImages } = await prepareAllPayloads(params.assets, params.signatureLogo);
  const usedCids = new Set(Array.from(params.rendered.html.matchAll(/src="cid:([^"]+)"/g), (m) => m[1]));
  const missing = [...usedCids].filter((cid) => !inlineImages.some((img) => img.cid === cid));
  if (missing.length) {
    throw new Error(`El HTML usa imágenes sin archivo: ${missing.join(', ')}.`);
  }
  const mime = buildMimeMessage({
    fromName: params.senderName,
    fromEmail: params.fromEmail || 'remitente@uss.edu.pe',
    to: 'verificacion@uss.edu.pe',
    subject: params.rendered.subject,
    text: params.rendered.text,
    html: params.rendered.html,
    inlineImages,
    attachments,
  });
  const bytes = mime.length;
  if (bytes > 34 * 1024 * 1024) {
    throw new Error('El correo supera los 35 MB que admite Gmail. Reduce o comprime las imágenes.');
  }
  return {
    bytes,
    message: `MIME listo (${(bytes / 1024 / 1024).toFixed(2)} MB): ${inlineImages.length} imagen(es) con Content-ID y ${attachments.length} adjunto(s). No se envió ningún correo.`,
  };
}
