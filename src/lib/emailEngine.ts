import type {
  EmailAsset,
  ExamVariable,
  RenderedEmail,
  SignatureConfig,
  Student,
} from './types';

export const SIGNATURE_LOGO_CID = 'firma_logo';

export function normalizeText(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#039;';
      default:
        return char;
    }
  });
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}

export function extractEmail(value: unknown): string {
  const emails = String(value ?? '')
    .replace(/mailto:/gi, '')
    .replace(/[<>()"']/g, ' ')
    .split(/[;,\s]+/)
    .map((item) => item.trim())
    .filter(isValidEmail);
  return emails.find((item) => /@uss\.edu\.pe$/i.test(item)) || emails[0] || '';
}

/**
 * Detecta automáticamente qué curso de Computación le corresponde rendir por
 * examen de suficiencia según el padrón (COMPUTACION_I/II/III o TRADICIONAL).
 * - TRADICIONAL = 1 (o COMPUTACION_II = 0) -> Computación II
 * - TRADICIONAL = 2 (o COMPUTACION_III = 0) -> Computación III
 */
export function detectarCursoSuficiencia(student: Student): string {
  const extra = student.EXTRA || {};
  const valor = (clave: string): string => {
    const target = normalizeText(clave);
    for (const [k, v] of Object.entries(extra)) {
      if (normalizeText(k) === target) return String(v ?? '').trim();
    }
    return '';
  };

  const c1 = valor('COMPUTACION_I');
  const c2 = valor('COMPUTACION_II');
  const c3 = valor('COMPUTACION_III');
  const trad = valor('TRADICIONAL');

  if (c1 === '0') return 'Computación I';
  if (c2 === '0' || trad === '1') return 'Computación II';
  if (c3 === '0' || trad === '2') return 'Computación III';

  const cursoExplicito = valor('CURSO');
  if (cursoExplicito) return cursoExplicito;

  return 'Computación III';
}

export function buildVariableMap(
  student: Student,
  examVariables: ExamVariable[],
  signature: SignatureConfig
): Record<string, string> {
  const map: Record<string, string> = {
    NOMBRE: student.NOMBRE || '',
    CODIGO: student.CODIGO || '',
    ESCUELA: student.ESCUELA || '',
    CORREO_INSTITUCIONAL: student.CORREO_INSTITUCIONAL || '',
    EMAIL: student.CORREO_INSTITUCIONAL || '',
    CORREO: student.CORREO_INSTITUCIONAL || '',
    CURSO: detectarCursoSuficiencia(student),
    FIRMA: signature.name || '',
  };
  for (const item of examVariables) {
    const key = item.key.trim().toUpperCase();
    if (key) map[key] = item.value;
  }
  return map;
}

export function fillVariables(
  text: string,
  student: Student,
  examVariables: ExamVariable[],
  signature: SignatureConfig
): string {
  const variableMap = buildVariableMap(student, examVariables, signature);
  return String(text || '').replace(/\{\s*([A-Za-z0-9_]+)\s*\}/g, (match, rawKey) => {
    const key = String(rawKey).toUpperCase();
    return Object.prototype.hasOwnProperty.call(variableMap, key) ? variableMap[key] : match;
  });
}

export function legacyMarkdownToHtml(markdown: string): string {
  const paragraphs = String(markdown || '')
    .trim()
    .split(/\n{2,}/);
  return paragraphs
    .map((block) => {
      const lines = block.split('\n');
      const allBullets = lines.every((l) => /^\s*[•*-]\s+/.test(l));
      const allOrdered = lines.every((l) => /^\s*\d+\.\s+/.test(l));
      const fmt = (s: string) =>
        escapeHtml(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

      if (allBullets) {
        return `<ul>${lines
          .map((l) => `<li>${fmt(l.replace(/^\s*[•*-]\s+/, ''))}</li>`)
          .join('')}</ul>`;
      }
      if (allOrdered) {
        return `<ol>${lines
          .map((l) => `<li>${fmt(l.replace(/^\s*\d+\.\s+/, ''))}</li>`)
          .join('')}</ol>`;
      }
      return `<p>${lines.map(fmt).join('<br>')}</p>`;
    })
    .join('\n');
}

export function renderSignatureText(sig: SignatureConfig): string {
  const phonePrefix = sig.phoneLabel.trim() ? `${sig.phoneLabel.trim()} ` : '';
  const lines = [
    sig.name.trim(),
    sig.role.trim(),
    sig.department.trim(),
    sig.phone.trim() ? `${phonePrefix}${sig.phone.trim()}` : '',
    sig.email.trim(),
    sig.extraLine.trim(),
    sig.institution.trim(),
    sig.website.trim(),
  ].filter(Boolean);

  if (sig.showSocials && sig.socials?.length) {
    sig.socials
      .filter((item) => item.enabled && item.url.trim())
      .forEach((item) => {
        lines.push(`${item.label.trim() || 'Enlace'}: ${item.url.trim()}`);
      });
  }

  if (sig.showLegalNotice) {
    const es = sig.legalTextEs.trim();
    const en = sig.legalTextEn.trim();
    if (es) lines.push('', `AVISO LEGAL: ${es}`);
    if (en) lines.push('', `DISCLAIMER: ${en}`);
  }

  return lines.join('\n');
}

export function renderSignatureHtml(sig: SignatureConfig, preview = false): string {
  const name = escapeHtml(sig.name.trim());
  const role = escapeHtml(sig.role.trim());
  const department = escapeHtml(sig.department.trim());
  const phoneLabel = escapeHtml(sig.phoneLabel.trim());
  const phone = sig.phone.trim();
  const email = sig.email.trim();
  const extraLine = escapeHtml(sig.extraLine.trim());
  const institution = escapeHtml(sig.institution.trim());
  const website = sig.website.trim();
  const accentColor = /^#[0-9a-f]{3,8}$/i.test(sig.accentColor) ? sig.accentColor : '#1d5b45';
  const nameColor = /^#[0-9a-f]{3,8}$/i.test(sig.nameColor) ? sig.nameColor : '#14201b';
  const nameFontFamily =
    sig.nameFont === 'sans'
      ? "Arial,Helvetica,sans-serif"
      : "Georgia,'Times New Roman',serif";
  const nameSize = Math.min(34, Math.max(16, Number(sig.nameSize) || 24));
  const logoSize = Math.min(180, Math.max(48, Number(sig.logoSize) || 112));

  const emailLine = isValidEmail(email)
    ? `<a href="mailto:${escapeHtml(email)}" style="color:${accentColor};text-decoration:none">${escapeHtml(email)}</a>`
    : escapeHtml(email);

  const phoneLine = phone
    ? `<div>${phoneLabel ? `${phoneLabel} ` : ''}<a href="tel:${escapeHtml(phone.replace(/\s+/g, ''))}" style="color:#333;text-decoration:none">${escapeHtml(phone)}</a></div>`
    : '';

  const websiteLine =
    sig.showWebsiteLine && website
      ? `<div><a href="${escapeHtml(website)}" target="_blank" rel="noopener" style="color:${accentColor};text-decoration:none">${escapeHtml(website.replace(/^https?:\/\//i, ''))}</a></div>`
      : '';

  const effectiveLogoSrc = sig.logoDataUrl
    ? preview
      ? sig.logoDataUrl
      : `cid:${SIGNATURE_LOGO_CID}`
    : sig.logoUrl.trim();

  const hasLogo = sig.showLogo && Boolean(effectiveLogoSrc);
  const logoColWidth = logoSize + 24;

  const logoCell = hasLogo
    ? `<td width="${logoColWidth}" valign="top" style="width:${logoColWidth}px;padding:0 18px 0 0">
         ${website ? `<a href="${escapeHtml(website)}" style="text-decoration:none">` : ''}
           <img src="${escapeHtml(effectiveLogoSrc)}" alt="${institution || 'Logo'}" width="${logoSize}" style="display:block;width:${logoSize}px;max-width:${logoSize}px;height:auto;border:0;border-radius:6px">
         ${website ? '</a>' : ''}
       </td>`
    : '';

  const spacerCell = hasLogo ? '<td></td>' : '';

  const activeSocials = (sig.socials || []).filter((item) => item.enabled && item.url.trim());
  const socialsRow =
    sig.showSocials && activeSocials.length > 0
      ? `<tr>
           ${spacerCell}
           <td style="padding:14px 0 10px">
             ${activeSocials
               .map((item) => {
                 const safeUrl = escapeHtml(item.url.trim());
                 const safeLabel = escapeHtml(item.label.trim() || 'Red social');
                 const safeIcon = item.iconUrl.trim();
                 if (safeIcon) {
                   return `<a href="${safeUrl}" target="_blank" rel="noopener" style="text-decoration:none;display:inline-block;margin-right:8px"><img src="${escapeHtml(safeIcon)}" alt="${safeLabel}" width="30" height="30" style="border:0;vertical-align:middle;border-radius:4px"></a>`;
                 }
                 return `<a href="${safeUrl}" target="_blank" rel="noopener" style="display:inline-block;margin-right:8px;padding:4px 9px;border-radius:5px;border:1px solid #d5ded7;color:${accentColor};font-size:12px;font-weight:700;text-decoration:none">${safeLabel}</a>`;
               })
               .join('')}
           </td>
         </tr>`
      : '';

  const legalEs = sig.legalTextEs.trim();
  const legalEn = sig.legalTextEn.trim();
  const legalRow =
    sig.showLegalNotice && (legalEs || legalEn)
      ? `<tr>
           ${spacerCell}
           <td style="padding:8px 0 0;color:#62626c;font-size:11px;line-height:16px;text-align:justify">
             ${legalEs ? `<strong>AVISO LEGAL:</strong> ${escapeHtml(legalEs)}` : ''}
             ${legalEs && legalEn ? '<br><br>' : ''}
             ${legalEn ? `<strong>DISCLAIMER:</strong> ${escapeHtml(legalEn)}` : ''}
           </td>
         </tr>`
      : '';

  const dividerStyle = sig.showDivider
    ? 'margin-top:22px;padding-top:18px;border-top:1px solid #dce4de;'
    : 'margin-top:20px;';

  return `<div style="${dividerStyle}"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="font-family:Arial,Helvetica,sans-serif;color:#2b332f">
    <tr>
      ${logoCell}
      <td valign="middle" style="font-size:14.5px;line-height:21px">
        ${institution ? `<div style="font-size:11px;line-height:15px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#4a5850">${institution}</div>` : ''}
        <div style="font-family:${nameFontFamily};font-size:${nameSize}px;line-height:${Math.round(nameSize * 1.18)}px;font-weight:700;color:${nameColor};margin:2px 0">${name}</div>
        ${role ? `<div style="font-weight:700;color:${accentColor}">${role}</div>` : ''}
        ${department ? `<div>${department}</div>` : ''}
        ${phoneLine}
        ${emailLine ? `<div>${emailLine}</div>` : ''}
        ${websiteLine}
        ${extraLine ? `<div style="color:#55645c;font-size:13px;margin-top:2px">${extraLine}</div>` : ''}
      </td>
    </tr>
    ${socialsRow}
    ${legalRow}
  </table></div>`;
}

function buildInlineImageHtml(asset: EmailAsset, preview: boolean): string {
  const src = preview ? asset.editedDataUrl || asset.sourceUrl : `cid:${asset.cid}`;
  const alignMargin =
    asset.align === 'center'
      ? 'margin:16px auto;'
      : asset.align === 'right'
        ? 'margin:16px 0 16px auto;'
        : 'margin:16px 0;';
  const borderRadius = asset.rounded ? 'border-radius:10px;' : 'border-radius:0;';
  const border = asset.border ? 'border:1px solid #d5ded7;' : 'border:0;';

  return `<div style="margin:16px 0;text-align:${asset.align}">
    <img src="${escapeHtml(src)}" alt="${escapeHtml(asset.alt || asset.title)}" style="display:block;${alignMargin}width:${asset.widthPercent}%;max-width:${asset.maxWidthPx}px;height:auto;${borderRadius}${border}">
  </div>`;
}

const IMAGE_TOKEN_REGEX = /\[\[\s*IMG\s*:\s*([A-Za-z0-9_-]+)\s*\]\]/g;

function extractPlainTextFromHtml(html: string): string {
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return '';

    const walk = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) {
        return node.textContent || '';
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return '';
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();

      if (tag === 'br') return '\n';
      if (tag === 'hr') return '\n────────────────────────\n';

      if (tag === 'ul') {
        const items = Array.from(el.children)
          .filter((c) => c.tagName.toLowerCase() === 'li')
          .map((li) => `• ${walkChildren(li).trim()}`);
        return `\n${items.join('\n')}\n\n`;
      }

      if (tag === 'ol') {
        const items = Array.from(el.children)
          .filter((c) => c.tagName.toLowerCase() === 'li')
          .map((li, idx) => `${idx + 1}. ${walkChildren(li).trim()}`);
        return `\n${items.join('\n')}\n\n`;
      }

      if (tag === 'blockquote') {
        const text = walkChildren(el).trim();
        return text ? `\n> ${text.replace(/\n/g, '\n> ')}\n\n` : '';
      }

      if (['p', 'div', 'h1', 'h2', 'h3', 'h4'].includes(tag)) {
        const content = walkChildren(el).trim();
        return content ? `${content}\n\n` : '\n';
      }

      if (tag === 'a') {
        const href = el.getAttribute('href') || '';
        const text = walkChildren(el).trim();
        if (href && text && !text.includes(href) && /^https?:\/\//i.test(href)) {
          return `${text} (${href})`;
        }
        return text || href;
      }

      return walkChildren(el);
    };

    const walkChildren = (parent: Node): string =>
      Array.from(parent.childNodes).map(walk).join('');

    return walkChildren(root)
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  // SSR fallback without DOMParser
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h1|h2|h3|h4|li|blockquote)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeEmailSafeHtml(rawHtml: string): string {
  // Ensure basic email styling on lists, paragraphs, headings, blockquotes, links
  return rawHtml
    .replace(/<p(\s|>)/gi, (m, after) =>
      after === '>' ? '<p style="margin:0 0 12px;line-height:1.6;">' : '<p '
    )
    .replace(/<h2(\s|>)/gi, (m, after) =>
      after === '>'
        ? '<h2 style="margin:18px 0 8px;font-size:19px;line-height:1.3;color:#11372a;">'
        : '<h2 '
    )
    .replace(/<h3(\s|>)/gi, (m, after) =>
      after === '>'
        ? '<h3 style="margin:14px 0 6px;font-size:16px;line-height:1.35;color:#1d5b45;">'
        : '<h3 '
    )
    .replace(/<ul(\s|>)/gi, (m, after) =>
      after === '>' ? '<ul style="margin:0 0 14px;padding-left:22px;line-height:1.6;">' : '<ul '
    )
    .replace(/<ol(\s|>)/gi, (m, after) =>
      after === '>' ? '<ol style="margin:0 0 14px;padding-left:22px;line-height:1.6;">' : '<ol '
    )
    .replace(/<li(\s|>)/gi, (m, after) =>
      after === '>' ? '<li style="margin:0 0 6px;">' : '<li '
    )
    .replace(/<blockquote(\s|>)/gi, (m, after) =>
      after === '>'
        ? '<blockquote style="margin:12px 0;padding:10px 14px;border-left:4px solid #1d5b45;background:#f4f8f5;color:#1f3028;">'
        : '<blockquote '
    )
    .replace(/<hr\s*\/?>/gi, '<hr style="border:0;border-top:1px solid #d5ded7;margin:16px 0;">');
}

export interface RenderOptions {
  subject: string;
  bodyHtml: string;
  student: Student;
  examVariables: ExamVariable[];
  signature: SignatureConfig;
  assets: EmailAsset[];
  preview?: boolean;
  customPlainTextOverride?: string | null;
}

export function renderEmail(options: RenderOptions): RenderedEmail {
  const {
    subject,
    bodyHtml,
    student,
    examVariables,
    signature,
    assets,
    preview = false,
    customPlainTextOverride = null,
  } = options;

  const activeInlineAssets = assets.filter((item) => item.placement === 'inline');
  const activeAttachmentAssets = assets.filter((item) => item.placement === 'attachment');
  const inlineByCid = new Map(activeInlineAssets.map((item) => [item.cid, item]));

  // Interpolate variables inside HTML safely
  let workingHtml = fillVariables(bodyHtml, student, examVariables, signature);

  // Track explicitly placed [[IMG:cid]] tokens
  const placedCids = new Set<string>();
  let match: RegExpExecArray | null;
  IMAGE_TOKEN_REGEX.lastIndex = 0;
  while ((match = IMAGE_TOKEN_REGEX.exec(workingHtml)) !== null) {
    if (inlineByCid.has(match[1])) {
      placedCids.add(match[1]);
    }
  }

  const unplacedInlineAssets = activeInlineAssets.filter((item) => !placedCids.has(item.cid));
  if (unplacedInlineAssets.length > 0) {
    const autoBlocks = unplacedInlineAssets.map((item) => `<p>[[IMG:${item.cid}]]</p>`).join('');
    const signoffRegex = /(<p[^>]*>\s*Saludos,?\s*<\/p>\s*)$/i;
    if (signoffRegex.test(workingHtml)) {
      workingHtml = workingHtml.replace(signoffRegex, `${autoBlocks}$1`);
    } else {
      workingHtml = `${workingHtml}${autoBlocks}`;
    }
  }

  // Generate plain text with image labels substituted right in place
  const htmlForPlain = workingHtml.replace(IMAGE_TOKEN_REGEX, (_full, cid: string) => {
    const asset = inlineByCid.get(cid);
    if (!asset) return '';
    const label = asset.plainTextLabel.trim();
    return label ? `\n${escapeHtml(label)}\n` : '';
  });

  const plainBody = extractPlainTextFromHtml(htmlForPlain);
  const signaturePlain = renderSignatureText(signature);
  const generatedPlain = signaturePlain ? `${plainBody}\n\n${signaturePlain}` : plainBody;

  const finalPlainText =
    customPlainTextOverride !== null && customPlainTextOverride.trim().length > 0
      ? fillVariables(customPlainTextOverride, student, examVariables, signature)
      : generatedPlain;

  // Generate final HTML with inline images replaced cleanly (stripping wrapping <p> if token is solo)
  const emailBodyHtml = normalizeEmailSafeHtml(
    workingHtml
      .replace(/<p[^>]*>\s*\[\[\s*IMG\s*:\s*([A-Za-z0-9_-]+)\s*\]\]\s*<\/p>/gi, (_full, cid: string) => {
        const asset = inlineByCid.get(cid);
        return asset ? buildInlineImageHtml(asset, preview) : '';
      })
      .replace(IMAGE_TOKEN_REGEX, (_full, cid: string) => {
        const asset = inlineByCid.get(cid);
        return asset ? buildInlineImageHtml(asset, preview) : '';
      })
  );

  const signatureHtml = renderSignatureHtml(signature, preview);
  const fullHtml = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#222c27;max-width:1000px">${emailBodyHtml}${signatureHtml}</div>`;

  return {
    subject: fillVariables(subject, student, examVariables, signature),
    text: finalPlainText,
    html: fullHtml,
    activeInlineAssets,
    activeAttachmentAssets,
    unplacedInlineCids: unplacedInlineAssets.map((item) => item.cid),
  };
}
