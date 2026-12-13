import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShopInfo } from '@hr-host';
import { HR_PRINT_LETTERHEAD, clearLetterheadLogoCache } from '../print-letterhead';
import {
  EmploymentLetterDialog,
  buildEmploymentLetterPdf,
  emptyLetterDraft,
  employmentLetterPdfFile,
  letterFileName,
  formatLetterRate,
  letterParagraphs,
} from './employment-letter';

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
import { EmployeeCard } from './employee-directory.api';

const shop: ShopInfo = {
  tradingName: 'Rakkii Cars',
  legalName: 'RAKKII CARS OPC',
  address: '249 Roosevelt',
  phone: '(02) 7001-9011',
  facebook: '',
  email: '',
};

const person: EmployeeCard = {
  id: 'p-1',
  role: 'sales',
  displayName: 'Int QA Sales',
  email: 'sales@rakkiicars.ph',
  mobile: null,
  hireDate: '2026-10-10',
  active: true,
  emergencyContactName: null,
  emergencyContactPhone: null,
  position: 'sales',
  payBasis: 'daily',
  ratePhp: 750,
};

describe('employment letter PDF helpers', () => {
  it('builds a PDF blob and names the file with a .pdf suffix', async () => {
    const draft = emptyLetterDraft({
      kind: 'coe',
      person,
      shop: { ...shop, email: 'hr@example.com' },
      payBasis: 'daily',
      ratePhp: 750,
    });
    expect(draft.email).toBe('hr@example.com');
    expect(letterFileName(draft)).toBe('coe-int-qa-sales.pdf');
    expect(letterParagraphs(draft).join(' ')).toContain('Int QA Sales');
    expect(letterParagraphs(draft).join(' ')).toContain('PHP 750');

    const blob = buildEmploymentLetterPdf(draft);
    expect(blob.type).toBe('application/pdf');
    expect(blob.size).toBeGreaterThan(100);

    const brandedBlob = buildEmploymentLetterPdf(draft, TINY_PNG_DATA_URL);
    expect(brandedBlob.type).toBe('application/pdf');
    expect(brandedBlob.size).toBeGreaterThan(blob.size);
    const brandedText = new TextDecoder('latin1').decode(await brandedBlob.arrayBuffer());
    expect(brandedText).toContain('/Subtype /Image');

    const file = employmentLetterPdfFile(draft);
    expect(file.name).toBe('coe-int-qa-sales.pdf');
    expect(file.type).toBe('application/pdf');
    const header = new TextDecoder().decode(await file.slice(0, 4).arrayBuffer());
    expect(header).toBe('%PDF');
  });
});

describe('EmploymentLetterDialog', () => {
  afterEach(() => {
    clearLetterheadLogoCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    TestBed.inject(HttpTestingController).verify();
    TestBed.resetTestingModule();
    document.querySelectorAll('.cdk-overlay-container').forEach((el) => el.remove());
  });

  it('saves a PDF to employment docs and has no Download button', async () => {
    const close = vi.fn();
    await TestBed.configureTestingModule({
      imports: [EmploymentLetterDialog],
      providers: [
        provideZonelessChangeDetection(),
        provideNoopAnimations(),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: HR_PRINT_LETTERHEAD,
          useValue: { logoUrl: null, logoAlt: null, shortAddress: null },
        },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            kind: 'coe',
            person,
            shop,
            payBasis: 'daily',
            ratePhp: 750,
          },
        },
        { provide: MatDialogRef, useValue: { close } },
      ],
    }).compileComponents();

    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(EmploymentLetterDialog);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(document.body.querySelector('button[name="downloadLetter"]')).toBeNull();
    expect(document.body.querySelector('button[name="printLetter"]')).toBeTruthy();

    (document.body.querySelector('button[name="saveLetter"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    const save = http.expectOne(
      (req) => req.method === 'POST' && req.url === '/api/employee-directory/p-1/documents',
    );
    const body = save.request.body as FormData;
    expect(body.get('docType')).toBe('other');
    expect(body.get('note')).toBe('Certificate of employment');
    const file = body.get('file') as File;
    expect(file.name).toBe('coe-int-qa-sales.pdf');
    expect(file.type).toBe('application/pdf');
    save.flush({ id: 'doc-1' });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(close).toHaveBeenCalledWith(true);
  });

  it('shows the MM/DD/YYYY error for a typed start date that is not a real day', async () => {
    await TestBed.configureTestingModule({
      imports: [EmploymentLetterDialog],
      providers: [
        provideZonelessChangeDetection(),
        provideNoopAnimations(),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: HR_PRINT_LETTERHEAD,
          useValue: { logoUrl: null, logoAlt: null, shortAddress: null },
        },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            kind: 'coe',
            person,
            shop,
            payBasis: 'daily',
            ratePhp: 750,
          },
        },
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(EmploymentLetterDialog);
    fixture.detectChanges();
    await fixture.whenStable();

    const start = document.body.querySelector('input[name="letterStart"]') as HTMLInputElement;
    start.value = '13/25/2026';
    start.dispatchEvent(new Event('input'));
    start.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(document.body.textContent).toContain('Enter a date as MM/DD/YYYY.');
  });

  it('renders logo-rail letterhead when config is supplied and falls back to text-only on error', async () => {
    await TestBed.configureTestingModule({
      imports: [EmploymentLetterDialog],
      providers: [
        provideZonelessChangeDetection(),
        provideNoopAnimations(),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: HR_PRINT_LETTERHEAD,
          useValue: {
            logoUrl: TINY_PNG_DATA_URL,
            logoAlt: 'Shop Badge',
            shortAddress: () => '249 Short St.',
          },
        },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            kind: 'offer',
            person,
            shop: { ...shop, email: 'hr@example.com' },
            payBasis: 'daily',
            ratePhp: 750,
          },
        },
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(EmploymentLetterDialog);
    fixture.detectChanges();
    await fixture.whenStable();

    const letterhead = document.body.querySelector(
      'header.letter-letterhead.hr-letterhead-branded',
    );
    expect(letterhead).not.toBeNull();
    const img = letterhead?.querySelector('img.hr-letterhead-badge') as HTMLImageElement | null;
    expect(img).not.toBeNull();
    expect(letterhead?.textContent).toContain('249 Short St.');
    expect(letterhead?.textContent).toContain('(02) 7001-9011 | hr@example.com');

    img?.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(
      document.body.querySelector('header.letter-letterhead.hr-letterhead-branded'),
    ).toBeNull();
    expect(document.body.querySelector('header.letter-letterhead h1')?.textContent).toContain(
      'Rakkii Cars',
    );
    clearLetterheadLogoCache();
  });

  it('preloads logoUrl and embeds the badge when saving a branded letter PDF', async () => {
    const pngBytes = Uint8Array.from(atob(TINY_PNG_DATA_URL.split(',')[1]), (c) => c.charCodeAt(0));
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        headers: new Headers({ 'content-type': 'image/png' }),
        arrayBuffer: async () => pngBytes.buffer,
      }),
    );

    const close = vi.fn();
    await TestBed.configureTestingModule({
      imports: [EmploymentLetterDialog],
      providers: [
        provideZonelessChangeDetection(),
        provideNoopAnimations(),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: HR_PRINT_LETTERHEAD,
          useValue: {
            logoUrl: '/brand-badge.png',
            logoAlt: 'Shop Badge',
            shortAddress: () => '249 Short St.',
          },
        },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            kind: 'coe',
            person,
            shop: { ...shop, email: 'hr@example.com' },
            payBasis: 'daily',
            ratePhp: 750,
          },
        },
        { provide: MatDialogRef, useValue: { close } },
      ],
    }).compileComponents();

    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(EmploymentLetterDialog);
    fixture.detectChanges();
    await fixture.whenStable();

    (document.body.querySelector('button[name="saveLetter"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    let saveReq: ReturnType<HttpTestingController['expectOne']> | undefined;
    await vi.waitFor(() => {
      const matches = http.match(
        (req) => req.method === 'POST' && req.url === '/api/employee-directory/p-1/documents',
      );
      expect(matches).toHaveLength(1);
      saveReq = matches[0];
    });
    const file = (saveReq!.request.body as FormData).get('file') as File;
    const pdfContent = new TextDecoder('latin1').decode(await file.arrayBuffer());
    expect(pdfContent).toContain('/Subtype /Image');

    saveReq!.flush({ id: 'doc-branded' });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(close).toHaveBeenCalledWith(true);
  });
});

describe('formatLetterRate', () => {
  it('prints a typed number as money and anything else as typed', () => {
    expect(formatLetterRate('22000')).toBe('22,000.00');
    expect(formatLetterRate(' 1,500.5 ')).toBe('1,500.50');
    expect(formatLetterRate('to be agreed')).toBe('to be agreed');
    expect(formatLetterRate('')).toBe('');
  });
});
