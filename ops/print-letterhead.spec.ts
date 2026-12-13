import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { jsPDF } from 'jspdf';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HrPrintLetterheadComponent,
  PrintLetterhead,
  buildPrintLetterhead,
  clearLetterheadLogoCache,
  drawPdfLetterhead,
  getCachedLetterheadLogo,
  preloadLetterheadLogo,
} from './print-letterhead';

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

@Component({
  imports: [HrPrintLetterheadComponent],
  template: `
    <hr-print-letterhead
      [letterhead]="head()"
      headerClass="payslip-letterhead"
      [logoFailed]="failed()"
      (logoError)="failed.set(true)"
    />
  `,
})
class LetterheadHost {
  readonly head = signal<PrintLetterhead>(
    buildPrintLetterhead(
      {
        tradingName: 'Harbor Lane',
        legalName: 'Harbor Lane Motors OPC',
        address: '1 Harbor Road',
        phone: '0917-111-2222',
        email: 'desk@example.com',
      },
      { logoUrl: null, logoAlt: null, shortAddress: null },
    ),
  );
  readonly failed = signal(false);
}

describe('print-letterhead', () => {
  afterEach(() => {
    clearLetterheadLogoCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('builds a text-only letterhead with no hard-coded branding when no config is supplied', () => {
    const empty = buildPrintLetterhead(null, {});
    expect(empty.title).toBe('');
    expect(empty.legal).toBe('');
    expect(empty.contact).toBe('');
    expect(empty.logoUrl).toBeNull();

    const head = buildPrintLetterhead(
      {
        tradingName: 'Harbor Lane',
        legalName: 'Harbor Lane Motors OPC',
        address: '1 Harbor Road, Pier 4',
        phone: '0917-111-2222',
        email: 'desk@example.com',
      },
      { logoUrl: null, logoAlt: null, shortAddress: null },
    );
    expect(head.title).toBe('Harbor Lane');
    expect(head.legal).toBe('Harbor Lane Motors OPC');
    expect(head.address).toBe('1 Harbor Road, Pier 4');
    expect(head.phoneEmail).toBe('0917-111-2222 | desk@example.com');
    expect(head.contact).toBe('1 Harbor Road, Pier 4 · 0917-111-2222 · desk@example.com');
    expect(head.logoUrl).toBeNull();
  });

  it('applies host logo config and shortAddress formatter when provided', () => {
    const head = buildPrintLetterhead(
      {
        tradingName: 'Harbor Lane',
        legalName: 'Harbor Lane Motors OPC',
        address: '1 Harbor Road, Pier 4, North District',
        phone: '0917-111-2222',
        email: 'desk@example.com',
      },
      {
        logoUrl: '/brand-badge.png',
        logoAlt: 'Harbor Lane Badge',
        shortAddress: (addr) => (addr.includes('Pier 4') ? '1 Harbor Road' : addr),
      },
    );
    expect(head.logoUrl).toBe('/brand-badge.png');
    expect(head.logoAlt).toBe('Harbor Lane Badge');
    expect(head.address).toBe('1 Harbor Road');
    expect(head.phoneEmail).toBe('0917-111-2222 | desk@example.com');
  });

  it('preloads and caches logo data URLs, falling back to null when fetch fails', async () => {
    expect(await preloadLetterheadLogo(null)).toBeNull();
    expect(await preloadLetterheadLogo(TINY_PNG_DATA_URL)).toBe(TINY_PNG_DATA_URL);

    const pngBytes = Uint8Array.from(atob(TINY_PNG_DATA_URL.split(',')[1]), (c) => c.charCodeAt(0));
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ 'content-type': 'image/png' }),
      arrayBuffer: async () => pngBytes.buffer,
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = await preloadLetterheadLogo('/brand-badge.png');
    const second = await preloadLetterheadLogo('/brand-badge.png');
    expect(first).toBe(TINY_PNG_DATA_URL);
    expect(second).toBe(TINY_PNG_DATA_URL);
    expect(getCachedLetterheadLogo('/brand-badge.png')).toBe(TINY_PNG_DATA_URL);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    clearLetterheadLogoCache();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await preloadLetterheadLogo('/missing.png')).toBeNull();
  });

  it('draws text-only PDF header when logoDataUrl is absent and logo-rail header when supplied', () => {
    const head = buildPrintLetterhead(
      {
        tradingName: 'Harbor Lane',
        legalName: 'Harbor Lane Motors OPC',
        address: '1 Harbor Road',
        phone: '0917-111-2222',
        email: 'desk@example.com',
      },
      { logoUrl: '/brand-badge.png', logoAlt: 'Harbor Lane' },
    );

    const textDoc = new jsPDF({ unit: 'mm', format: 'a4' });
    const textAddImage = vi.spyOn(textDoc, 'addImage');
    const textLine = vi.spyOn(textDoc, 'line');
    const textY = drawPdfLetterhead(textDoc, head, { margin: 16, logoDataUrl: null });
    expect(textAddImage).not.toHaveBeenCalled();
    expect(textLine).not.toHaveBeenCalled();
    expect(textY).toBeGreaterThan(16);

    const logoDoc = new jsPDF({ unit: 'mm', format: 'a4' });
    const addImageSpy = vi.spyOn(logoDoc, 'addImage');
    const textSpy = vi.spyOn(logoDoc, 'text');
    const lineSpy = vi.spyOn(logoDoc, 'line');
    const logoY = drawPdfLetterhead(logoDoc, head, {
      margin: 16,
      logoDataUrl: TINY_PNG_DATA_URL,
    });
    expect(addImageSpy).toHaveBeenCalledWith(TINY_PNG_DATA_URL, 'PNG', 16, 16, 20, 20);
    expect(textSpy).toHaveBeenCalledWith(
      '1 Harbor Road',
      expect.any(Number),
      expect.any(Number),
      expect.objectContaining({ align: 'right' }),
    );
    expect(textSpy).toHaveBeenCalledWith(
      '0917-111-2222 | desk@example.com',
      expect.any(Number),
      expect.any(Number),
      expect.objectContaining({ align: 'right' }),
    );
    expect(lineSpy).toHaveBeenCalledTimes(1);
    expect(logoY).toBeGreaterThanOrEqual(41);

    // Corrupt image data falls back cleanly to text-only header without throwing.
    const badDoc = new jsPDF({ unit: 'mm', format: 'a4' });
    vi.spyOn(badDoc, 'addImage').mockImplementation(() => {
      throw new Error('bad png');
    });
    const badTextSpy = vi.spyOn(badDoc, 'text');
    expect(() =>
      drawPdfLetterhead(badDoc, head, { margin: 16, logoDataUrl: 'data:image/png;base64,bad' }),
    ).not.toThrow();
    expect(badTextSpy).toHaveBeenCalled();
  });

  it('renders logo rail when logoUrl is present and falls back to text-only on image error', async () => {
    await TestBed.configureTestingModule({
      imports: [LetterheadHost],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();

    const fixture = TestBed.createComponent(LetterheadHost);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    // Default text-only header
    expect(host.querySelector('img.hr-letterhead-badge')).toBeNull();
    expect(host.querySelector('header.payslip-letterhead')?.textContent).toContain('Harbor Lane');
    expect(host.querySelector('header.payslip-letterhead')?.textContent).toContain(
      'Harbor Lane Motors OPC',
    );

    // Supply logoUrl
    fixture.componentInstance.head.set(
      buildPrintLetterhead(
        {
          tradingName: 'Harbor Lane',
          legalName: 'Harbor Lane Motors OPC',
          address: '1 Harbor Road',
          phone: '0917-111-2222',
          email: 'desk@example.com',
        },
        { logoUrl: '/brand-badge.png', logoAlt: 'Harbor Lane' },
      ),
    );
    fixture.detectChanges();

    const badge = host.querySelector('img.hr-letterhead-badge') as HTMLImageElement | null;
    expect(badge).not.toBeNull();
    expect(badge?.getAttribute('width')).toBe('76');
    expect(badge?.getAttribute('height')).toBe('76');
    expect(host.querySelector('header.payslip-letterhead.hr-letterhead-branded')).not.toBeNull();
    expect(host.querySelector('.hr-letterhead-contact')?.textContent).toContain('1 Harbor Road');
    expect(host.querySelector('.hr-letterhead-contact')?.textContent).toContain(
      '0917-111-2222 | desk@example.com',
    );

    // Image load error falls back to text-only header
    badge?.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(host.querySelector('img.hr-letterhead-badge')).toBeNull();
    expect(host.querySelector('header.payslip-letterhead.hr-letterhead-branded')).toBeNull();
    expect(host.querySelector('header.payslip-letterhead h1')?.textContent).toContain(
      'Harbor Lane',
    );
  });
});
