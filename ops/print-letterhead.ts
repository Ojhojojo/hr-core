import {
  Component,
  InjectionToken,
  ViewEncapsulation,
  computed,
  input,
  output,
} from '@angular/core';
import { jsPDF } from 'jspdf';
import * as hrHost from '@hr-host';
import { pdfText } from './pdf-text';

/**
 * Optional branding config provided by the host app (either via `@hr-host` export
 * `printLetterhead` or Angular DI token `HR_PRINT_LETTERHEAD`).
 */
export interface HrPrintLetterheadConfig {
  logoUrl?: string | null;
  logoAlt?: string | null;
  shortAddress?: ((address: string) => string) | null;
}

export const HR_PRINT_LETTERHEAD = new InjectionToken<HrPrintLetterheadConfig>(
  'HR_PRINT_LETTERHEAD',
);

export interface PrintLetterheadSource {
  tradingName?: string | null;
  legalName?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  logoUrl?: string | null;
  logoAlt?: string | null;
}

export interface PrintLetterhead {
  title: string;
  legal: string;
  address: string;
  phone: string;
  email: string;
  phoneEmail: string;
  contact: string;
  logoUrl: string | null;
  logoAlt: string;
}

const logoDataUrlCache = new Map<string, string>();
const logoLoadPromises = new Map<string, Promise<string | null>>();

export function clearLetterheadLogoCache(): void {
  logoDataUrlCache.clear();
  logoLoadPromises.clear();
}

export function resolvePrintLetterheadConfig(
  injectedConfig?: HrPrintLetterheadConfig | null,
): HrPrintLetterheadConfig {
  if (injectedConfig != null) {
    return {
      logoUrl: injectedConfig.logoUrl ?? null,
      logoAlt: injectedConfig.logoAlt ?? null,
      shortAddress: injectedConfig.shortAddress ?? null,
    };
  }
  const hostModule = hrHost as { printLetterhead?: HrPrintLetterheadConfig };
  const hostConfig = hostModule.printLetterhead;
  return {
    logoUrl: hostConfig?.logoUrl ?? null,
    logoAlt: hostConfig?.logoAlt ?? null,
    shortAddress: hostConfig?.shortAddress ?? null,
  };
}

export function buildPrintLetterhead(
  shop: PrintLetterheadSource | null | undefined,
  config?: HrPrintLetterheadConfig | null,
): PrintLetterhead {
  const resolved = resolvePrintLetterheadConfig(config);
  const title = shop?.tradingName?.trim() || shop?.legalName?.trim() || '';
  const legal = shop?.legalName?.trim() || title;
  const rawAddress = shop?.address?.trim() ?? '';
  const address =
    rawAddress && resolved.shortAddress ? resolved.shortAddress(rawAddress).trim() : rawAddress;
  const phone = shop?.phone?.trim() ?? '';
  const email = shop?.email?.trim() ?? '';
  const phoneEmail = [phone, email].filter(Boolean).join(' | ');
  const contact = [address, phone, email].filter(Boolean).join(' · ');
  const logoUrl = (shop?.logoUrl ?? resolved.logoUrl ?? '').trim() || null;
  const logoAlt = (shop?.logoAlt ?? resolved.logoAlt ?? '').trim() || title;
  return {
    title,
    legal,
    address,
    phone,
    email,
    phoneEmail,
    contact,
    logoUrl,
    logoAlt,
  };
}

export function getCachedLetterheadLogo(logoUrl: string | null | undefined): string | null {
  const url = logoUrl?.trim();
  if (!url) {
    return null;
  }
  if (url.startsWith('data:image/')) {
    return url;
  }
  return logoDataUrlCache.get(url) ?? null;
}

export function preloadLetterheadLogo(logoUrl: string | null | undefined): Promise<string | null> {
  const url = logoUrl?.trim();
  if (!url) {
    return Promise.resolve(null);
  }
  if (url.startsWith('data:image/')) {
    return Promise.resolve(url);
  }
  const cached = logoDataUrlCache.get(url);
  if (cached) {
    return Promise.resolve(cached);
  }
  const inflight = logoLoadPromises.get(url);
  if (inflight) {
    return inflight;
  }
  if (typeof fetch !== 'function') {
    return Promise.resolve(null);
  }

  const promise = (async (): Promise<string | null> => {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        return null;
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length === 0) {
        return null;
      }
      const rawMime = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
      const mime = rawMime && rawMime.startsWith('image/') ? rawMime : 'image/png';
      let binary = '';
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const dataUrl = `data:${mime};base64,${btoa(binary)}`;
      logoDataUrlCache.set(url, dataUrl);
      return dataUrl;
    } catch {
      return null;
    } finally {
      logoLoadPromises.delete(url);
    }
  })();

  logoLoadPromises.set(url, promise);
  return promise;
}

function pdfImageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
  if (/^data:image\/jpe?g/i.test(dataUrl)) {
    return 'JPEG';
  }
  if (/^data:image\/webp/i.test(dataUrl)) {
    return 'WEBP';
  }
  return 'PNG';
}

/**
 * Draws either the branded logo-rail header (when `logoDataUrl` is supplied and valid)
 * or the plain text-only header (`title`, `legal`, `contact`). Returns the next `y` position.
 */
export function drawPdfLetterhead(
  doc: jsPDF,
  head: PrintLetterhead,
  options: { margin: number; lineGap?: number; logoDataUrl?: string | null },
): number {
  const margin = options.margin;
  const lineGap = options.lineGap ?? 5.2;
  const pageWidth = doc.internal.pageSize.getWidth();
  const maxWidth = pageWidth - margin * 2;
  const dataUrl = options.logoDataUrl?.trim();

  if (dataUrl) {
    try {
      const badgeSize = 20;
      const topY = margin;
      doc.setFillColor(0, 0, 0);
      doc.rect(margin, topY, badgeSize, badgeSize, 'F');
      doc.addImage(dataUrl, pdfImageFormat(dataUrl), margin, topY, badgeSize, badgeSize);

      const railWidth = Math.max(40, maxWidth - badgeSize - 6);
      const contactLines: string[] = [];
      if (head.address) {
        contactLines.push(...(doc.splitTextToSize(pdfText(head.address), railWidth) as string[]));
      }
      if (head.phoneEmail) {
        contactLines.push(
          ...(doc.splitTextToSize(pdfText(head.phoneEmail), railWidth) as string[]),
        );
      }

      const railGap = 4.8;
      const textSpan = contactLines.length > 0 ? (contactLines.length - 1) * railGap : 0;
      let textY = topY + Math.max(4.5, (badgeSize - textSpan) / 2 + 1.5);
      doc.setFont('times', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(68, 68, 68);
      for (const line of contactLines) {
        doc.text(line, pageWidth - margin, textY, { align: 'right' });
        textY += railGap;
      }
      doc.setTextColor(26, 26, 26);

      const lastBaseline = contactLines.length > 0 ? textY - railGap + 2 : topY + badgeSize;
      const ruleY = Math.max(topY + badgeSize, lastBaseline) + 3;
      doc.setDrawColor(17, 17, 17);
      doc.setLineWidth(0.7);
      doc.line(margin, ruleY, pageWidth - margin, ruleY);
      doc.setLineWidth(0.2);
      return ruleY + 2;
    } catch {
      // Fall back cleanly to the text-only letterhead if the image cannot be decoded.
    }
  }

  let y = margin;
  const writeWrapped = (text: string, fontSize: number, style: 'normal' | 'bold' = 'normal') => {
    doc.setFont('times', style);
    doc.setFontSize(fontSize);
    const lines = doc.splitTextToSize(pdfText(text), maxWidth) as string[];
    doc.text(lines, margin, y);
    y += lines.length * lineGap;
  };

  if (head.title) {
    writeWrapped(head.title, 16, 'bold');
    y += 1;
  }
  if (head.legal && head.legal !== head.title) {
    writeWrapped(head.legal, 11);
  }
  if (head.contact) {
    writeWrapped(head.contact, 11);
  }
  return y;
}

@Component({
  selector: 'hr-print-letterhead',
  encapsulation: ViewEncapsulation.None,
  template: `
    <header [class]="headerClass()" [class.hr-letterhead-branded]="showLogo()">
      @if (showLogo()) {
        <div class="hr-letterhead-rail">
          <img
            class="hr-letterhead-badge"
            [src]="letterhead().logoUrl!"
            [alt]="letterhead().logoAlt"
            width="76"
            height="76"
            (error)="logoError.emit()"
          />
          <div class="hr-letterhead-contact">
            @if (letterhead().address) {
              <p>{{ letterhead().address }}</p>
            }
            @if (letterhead().phoneEmail) {
              <p>{{ letterhead().phoneEmail }}</p>
            }
          </div>
        </div>
      } @else {
        @if (letterhead().title) {
          <h1>{{ letterhead().title }}</h1>
        }
        @if (letterhead().legal && letterhead().legal !== letterhead().title) {
          <p
            class="hr-letterhead-legal"
            [class.payslip-legal]="headerClass() === 'payslip-letterhead'"
          >
            {{ letterhead().legal }}
          </p>
        }
        @if (letterhead().contact) {
          <p>{{ letterhead().contact }}</p>
        }
      }
    </header>
  `,
  styles: `
    .hr-letterhead-branded {
      border-bottom: 2px solid #111;
      padding-bottom: 12px;
      margin-bottom: 16px;
    }

    .hr-letterhead-rail {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }

    .hr-letterhead-badge {
      width: 76px;
      height: 76px;
      flex: 0 0 76px;
      object-fit: contain;
      background: #000;
      display: block;
    }

    .hr-letterhead-contact {
      flex: 1 1 auto;
      min-width: 0;
      text-align: right;
    }

    .hr-letterhead-branded .hr-letterhead-contact p {
      margin: 2px 0;
      color: #333;
      font-size: 0.95rem;
      line-height: 1.35;
    }
  `,
})
export class HrPrintLetterheadComponent {
  readonly letterhead = input.required<PrintLetterhead>();
  readonly headerClass = input<string>('hr-letterhead');
  readonly logoFailed = input<boolean>(false);
  readonly logoError = output<void>();
  protected readonly showLogo = computed(() => !!this.letterhead().logoUrl && !this.logoFailed());
}
