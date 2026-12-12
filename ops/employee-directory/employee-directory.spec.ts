import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthMe, AuthService, OpsConfirmService } from '@hr-host';
import { EmployeeCard } from './employee-directory.api';
import { DirectoryPersonDialog } from './employee-directory.dialogs';
import { EmployeeDirectoryPage } from './employee-directory';

const activePerson: EmployeeCard = {
  id: 'p-active',
  role: 'technician',
  displayName: 'Ana Active',
  email: 'ana.active@rakkiicars.ph',
  mobile: '09170000001',
  hireDate: '2024-02-01',
  active: true,
  emergencyContactName: 'Jose',
  emergencyContactPhone: '09180000001',
  position: 'Lead painter',
  subrole: 'workshop_board',
  status: 'active',
  branchId: 'branch-1',
  canCanvassAndPaySuppliers: false,
  canOpenLoaPdf: true,
  canSeeLoaPesos: false,
  mustClock: true,
  payBasis: 'daily',
  ratePhp: 800,
};

const inactivePerson: EmployeeCard = {
  id: 'p-inactive',
  role: 'sales',
  displayName: 'Ida Away',
  email: 'ida.away@rakkiicars.ph',
  mobile: null,
  hireDate: '2022-08-12',
  active: false,
  emergencyContactName: null,
  emergencyContactPhone: null,
};

function me(role: AuthMe['staffRole'], subrole?: string | null): AuthMe {
  return {
    authUserId: role ?? 'staff',
    email: `${role}@rakkiicars.ph`,
    profileKind: 'staff',
    staffRole: role,
    // Directory desk mounts need General Manager Access (#885).
    subrole: subrole ?? (role === 'admin' ? 'general_manager' : null),
    branchId: 'branch-1',
    branchCode: 'main-roosevelt',
    isStaff: true,
    displayName: 'Tester',
  };
}

async function mount(
  role: AuthMe['staffRole'],
  people: EmployeeCard[] = [activePerson, inactivePerson],
  healthIssues: any[] = [],
  beforeFlush?: (host: HTMLElement) => void,
  subrole?: string | null,
) {
  const routerSpy = {
    navigate: vi.fn(),
  };

  await TestBed.configureTestingModule({
    imports: [EmployeeDirectoryPage],
    providers: [
      provideZonelessChangeDetection(),
      provideNoopAnimations(),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: { me: signal(me(role, subrole)) } },
      { provide: Router, useValue: routerSpy },
    ],
  }).compileComponents();

  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(EmployeeDirectoryPage);
  fixture.detectChanges();
  const initial = http.expectOne(
    (req) => req.url.includes('/api/employee-directory') && !req.url.includes('/documents'),
  );
  expect(initial.request.method).toBe('GET');
  expect(initial.request.params.get('includeInactive')).toBe('false');
  expect(initial.request.params.has('search')).toBe(false);
  beforeFlush?.(fixture.nativeElement as HTMLElement);
  initial.flush({
    headcount: people.filter((p) => p.active).length,
    items: structuredClone(people),
    configHealth: healthIssues,
  });

  fixture.detectChanges();
  await fixture.whenStable();
  return { http, fixture, host: fixture.nativeElement as HTMLElement, router: routerSpy };
}

describe('Employee directory', () => {
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.resetTestingModule();
  });

  it('shows Loading in the subtitle until the list arrives, never 0 active', async () => {
    let early = '';
    const { host } = await mount('owner', [activePerson], [], (el) => {
      early = el.querySelector('ops-page-header')?.textContent ?? '';
    });
    expect(early).toContain('Loading');
    expect(early).not.toContain('0 active');
    expect(host.querySelector('ops-page-header')?.textContent).toContain('1 active');
  });

  it('shows Access in the Role column and Position in its own column', async () => {
    const { host } = await mount('technician');
    const cells = Array.from(host.querySelectorAll('tr.mat-mdc-row td')).map((c) =>
      (c.textContent ?? '').trim(),
    );
    expect(cells).toContain('Lead painter');
    expect(cells).toContain('Workshop board');
  });

  it('hides inactive people until include inactive is on', async () => {
    const { http, fixture, host } = await mount('technician');
    expect(host.textContent).toContain('Include inactive');
    expect(host.textContent).toContain('Ana Active');
    expect(host.textContent).toContain('Active');
    expect(host.textContent).toContain('1 active');
    expect(host.textContent).toContain('Position');
    expect(host.textContent).toContain('Lead painter');
    expect(host.textContent).not.toContain('Ida Away');

    const box = host.querySelector(
      'mat-checkbox[name="includeInactive"] input',
    ) as HTMLInputElement;
    box.click();
    fixture.detectChanges();

    const again = http.expectOne(
      (req) =>
        req.url.includes('/api/employee-directory') && req.params.get('includeInactive') === 'true',
    );
    again.flush({
      headcount: 1,
      items: structuredClone([activePerson, inactivePerson]),
      configHealth: [],
    });
    fixture.detectChanges();
    await fixture.whenStable();

    expect(host.textContent).toContain('Ida Away');
    expect(host.textContent).toContain('Inactive');
  });

  it('technician sees their row and template has no edit or add button', async () => {
    const techPerson: EmployeeCard = {
      ...activePerson,
      displayName: 'Tech Worker',
    };
    const { host } = await mount('technician', [techPerson]);
    expect(host.querySelector('button[name="edit"]')).toBeNull();
    expect(host.querySelector('button[name="deactivate"]')).toBeNull();
    expect(host.textContent).not.toContain('Add person');
    expect(host.textContent).toContain('Tech Worker');
  });

  it('admin edit shows Access read-only and sends no role', async () => {
    const { http, fixture, host } = await mount('admin');
    (host.querySelector('button[name="rowMenu"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    (document.body.querySelector('button[name="edit"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(document.body.querySelector('mat-select[name="role"]')).toBeNull();
    expect(document.body.querySelector('mat-select[name="access"]')).toBeNull();
    const accessInput = document.body.querySelector(
      'input[name="accessReadonly"]',
    ) as HTMLInputElement;
    expect(accessInput.value).toBe('Workshop board');
    expect(accessInput.disabled).toBe(true);

    const form = document.body.querySelector('form#directory-person') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();
    const patch = http.expectOne(
      (req) => req.method === 'PATCH' && req.url.includes('/api/employee-directory/p-active'),
    );
    expect(patch.request.body.role).toBeUndefined();
    expect(patch.request.body.position).toBe('Lead painter');
    patch.flush(activePerson);
    fixture.detectChanges();
    await fixture.whenStable();

    const reload = http.expectOne(
      (req) => req.url.includes('/api/employee-directory') && !req.url.includes('/documents'),
    );
    reload.flush({ headcount: 1, items: [activePerson], configHealth: [] });
  });

  it('owner edit prefills pay and permissions and omits clear flags when untouched', async () => {
    const { http, fixture, host } = await mount('owner');
    (host.querySelector('button[name="rowMenu"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    (document.body.querySelector('button[name="edit"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    // A shop-scoped owner works one shop only, so no live-shop list is fetched for the picker.
    http.expectNone((req) => req.url.includes('/api/settings/branches'));
    fixture.detectChanges();
    await fixture.whenStable();

    expect(document.body.querySelector('mat-select[name="role"]')).toBeNull();
    expect(document.body.querySelector('mat-select[name="access"]')).toBeTruthy();
    expect(document.body.textContent).toContain('Pay rate');
    expect(document.body.textContent).toContain('May canvass & pay suppliers');
    expect(document.body.textContent).toContain('Uses time clock');

    const rateInput = document.body.querySelector('input[name="ratePhp"]') as HTMLInputElement;
    expect(rateInput.value).toBe('800');
    const canvass = document.body.querySelector(
      'mat-checkbox[name="canCanvassAndPaySuppliers"] input',
    ) as HTMLInputElement;
    expect(canvass.checked).toBe(false);

    const form = document.body.querySelector('form#directory-person') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();
    const patch = http.expectOne(
      (req) => req.method === 'PATCH' && req.url.includes('/api/employee-directory/p-active'),
    );
    expect(patch.request.body.role).toBe('technician');
    expect(patch.request.body.clearPayBasis).toBeUndefined();
    expect(patch.request.body.clearRate).toBeUndefined();
    expect(patch.request.body.payBasis).toBeUndefined();
    expect(patch.request.body.ratePhp).toBeUndefined();
    expect(patch.request.body.canCanvassAndPaySuppliers).toBeUndefined();
    patch.flush(activePerson);
    fixture.detectChanges();
    await fixture.whenStable();

    const reload = http.expectOne(
      (req) => req.url.includes('/api/employee-directory') && !req.url.includes('/documents'),
    );
    reload.flush({ headcount: 1, items: [activePerson], configHealth: [] });
  });

  it('owner add hides Role, requires Access, and never offers Default or Bare Admin', async () => {
    const { http, fixture, host } = await mount('owner');
    const add = Array.from(host.querySelectorAll('button')).find((button) =>
      (button.textContent ?? '').includes('Add person'),
    ) as HTMLButtonElement;
    add.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(document.body.querySelector('mat-select[name="role"]')).toBeNull();
    expect(document.body.querySelector('mat-select[name="access"]')).toBeTruthy();
    expect(document.body.textContent).not.toContain('Default (standard');

    const name = document.body.querySelector('input[name="displayName"]') as HTMLInputElement;
    name.value = 'New Tech';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const form = document.body.querySelector('form#directory-person') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(document.body.textContent).toContain('Access is required.');
    http.expectNone((req) => req.method === 'POST');
  });

  it('owner row has no edit button for admin, but has edit button for owner', async () => {
    const ownerPerson: EmployeeCard = {
      ...activePerson,
      id: 'p-owner',
      role: 'owner',
      displayName: 'Boss Owner',
    };
    const { fixture: adminFix, host: adminHost } = await mount('admin', [ownerPerson]);
    (adminHost.querySelector('button[name="rowMenu"]') as HTMLButtonElement).click();
    adminFix.detectChanges();
    await adminFix.whenStable();
    expect(document.body.querySelector('button[name="edit"]')).toBeNull();

    TestBed.resetTestingModule();

    const { fixture: ownerFix, host: ownerHost } = await mount('owner', [ownerPerson]);
    (ownerHost.querySelector('button[name="rowMenu"]') as HTMLButtonElement).click();
    ownerFix.detectChanges();
    await ownerFix.whenStable();
    expect(document.body.querySelector('button[name="edit"]')).not.toBeNull();
  });

  it('owner edit stops a typed separation date that is not a real day and sends no PATCH', async () => {
    const { http, fixture, host } = await mount('owner');
    (host.querySelector('button[name="rowMenu"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    (document.body.querySelector('button[name="edit"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();

    const separation = document.body.querySelector(
      'input[name="separationDate"]',
    ) as HTMLInputElement;
    separation.value = '13/25/2026';
    separation.dispatchEvent(new Event('input'));
    separation.dispatchEvent(new Event('blur'));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(document.body.textContent).toContain('Enter a date as MM/DD/YYYY.');

    const form = document.body.querySelector('form#directory-person') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();
    http.expectNone((req) => req.method === 'PATCH');
  });

  it('deduplicates missing_pay_rate when must_clock_no_rate is also present for the same person', async () => {
    const { host } = await mount(
      'owner',
      [activePerson],
      [
        {
          staffId: 'p-active',
          displayName: 'Ana Active',
          issues: ['missing_pay_rate', 'must_clock_no_rate', 'missing_hire_date'],
        },
      ],
    );
    const rows = Array.from(host.querySelectorAll('.dir-health-row')).map((el) =>
      (el.textContent ?? '').trim(),
    );
    expect(rows.some((text) => text.includes('Uses clock, missing pay rate'))).toBe(true);
    expect(rows.some((text) => text.includes('· Missing pay rate'))).toBe(false);
    expect(rows.some((text) => text.includes('Missing hire date'))).toBe(true);
  });

  it('sorts owner rows to the top while keeping relative order', async () => {
    const ownerOne: EmployeeCard = {
      ...activePerson,
      id: 'p-owner-1',
      role: 'owner',
      displayName: 'Zara Owner',
      branchId: null,
    };
    const ownerTwo: EmployeeCard = {
      ...activePerson,
      id: 'p-owner-2',
      role: 'owner',
      displayName: 'Abe Owner',
      branchId: null,
    };
    const { fixture } = await mount('owner', [activePerson, ownerOne, ownerTwo]);
    const component = fixture.componentInstance as unknown as {
      visible: () => EmployeeCard[];
    };
    expect(component.visible().map((p) => p.id)).toEqual(['p-owner-1', 'p-owner-2', 'p-active']);
  });

  it('owner add for Owner hides employee-only sections and saves without hireDate', async () => {
    const { http, fixture } = await mount('owner', [activePerson]);
    const confirm = TestBed.inject(OpsConfirmService);
    vi.spyOn(confirm, 'confirm').mockReturnValue(of({ confirmed: true, checked: false }));

    const dialog = TestBed.inject(MatDialog);
    dialog.open(DirectoryPersonDialog, {
      data: {
        mode: 'add',
        isOwner: true,
        shops: [{ id: 'branch-1', name: 'Roosevelt Main', kind: 'owned' }],
        presetRole: 'owner',
      },
    });
    fixture.detectChanges();
    await fixture.whenStable();

    expect(document.body.querySelector('input[name="employeeNo"]')).toBeNull();
    expect(document.body.querySelector('input[name="tin"]')).toBeNull();
    expect(document.body.querySelector('input[name="sss"]')).toBeNull();
    expect(document.body.querySelector('input[name="hireDate"]')).toBeNull();
    expect(document.body.querySelector('input[name="position"]')).toBeNull();
    expect(document.body.querySelector('input[name="department"]')).toBeNull();
    expect(document.body.querySelector('input[name="philHealth"]')).toBeNull();
    expect(document.body.querySelector('input[name="pagIbig"]')).toBeNull();
    expect(document.body.querySelector('input[name="emergencyContactName"]')).toBeNull();
    expect(document.body.querySelector('mat-select[name="payBasis"]')).toBeNull();
    expect(
      document.body.querySelector('mat-checkbox[name="canCanvassAndPaySuppliers"]'),
    ).toBeNull();
    expect(document.body.querySelector('mat-checkbox[name="canOpenLoaPdf"]')).toBeNull();
    expect(document.body.querySelector('mat-checkbox[name="canSeeLoaPesos"]')).toBeNull();
    expect(document.body.querySelector('input[name="mobile"]')).toBeTruthy();

    const name = document.body.querySelector('input[name="displayName"]') as HTMLInputElement;
    name.value = 'Co Owner';
    name.dispatchEvent(new Event('input'));
    const email = document.body.querySelector('input[name="email"]') as HTMLInputElement;
    email.value = 'co.owner@rakkiicars.ph';
    email.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const form = document.body.querySelector('form#directory-person') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();

    const post = http.expectOne(
      (req) => req.method === 'POST' && req.url.includes('/api/employee-directory'),
    );
    expect(post.request.body).toEqual(
      expect.objectContaining({
        email: 'co.owner@rakkiicars.ph',
        displayName: 'Co Owner',
        role: 'owner',
        hireDate: null,
        allShops: true,
        canCanvassAndPaySuppliers: true,
        canOpenLoaPdf: true,
        canSeeLoaPesos: true,
        mustClock: false,
      }),
    );
    expect(post.request.body.payBasis).toBeUndefined();
    post.flush({
      ...activePerson,
      id: 'p-owner-new',
      role: 'owner',
      displayName: 'Co Owner',
      email: 'co.owner@rakkiicars.ph',
      hireDate: null,
      branchId: null,
    });
  });

  it('does not open edit dialog for an owner via ?edit=<id> when viewer is admin', async () => {
    const ownerPerson: EmployeeCard = {
      ...activePerson,
      id: 'p-owner',
      role: 'owner',
      displayName: 'Boss Owner',
      branchId: null,
    };

    await TestBed.configureTestingModule({
      imports: [EmployeeDirectoryPage],
      providers: [
        provideZonelessChangeDetection(),
        provideNoopAnimations(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { me: signal(me('admin')) } },
        { provide: Router, useValue: { navigate: vi.fn() } },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap: convertToParamMap({ edit: 'p-owner' }) },
          },
        },
      ],
    }).compileComponents();

    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(EmployeeDirectoryPage);
    fixture.detectChanges();

    http
      .expectOne((req) => req.url.includes('/api/employee-directory'))
      .flush({ headcount: 0, items: [ownerPerson], configHealth: [] });
    fixture.detectChanges();
    await fixture.whenStable();

    expect(document.body.querySelector('form#directory-person')).toBeNull();
    const page = fixture.componentInstance as unknown as {
      canEditPerson: (p: EmployeeCard) => boolean;
      canDeactivatePerson: (p: EmployeeCard) => boolean;
    };
    expect(page.canEditPerson(ownerPerson)).toBe(false);
    expect(page.canDeactivatePerson(ownerPerson)).toBe(false);
  });

  it('opens the ?edit=<id> person once, clears the param, and does not reopen on reload', async () => {
    const navigate = vi.fn();
    await TestBed.configureTestingModule({
      imports: [EmployeeDirectoryPage],
      providers: [
        provideZonelessChangeDetection(),
        provideNoopAnimations(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { me: signal(me('owner')) } },
        { provide: Router, useValue: { navigate } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap({ edit: activePerson.id }) } },
        },
      ],
    }).compileComponents();

    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(EmployeeDirectoryPage);
    fixture.detectChanges();
    http
      .expectOne((req) => req.url.includes('/api/employee-directory'))
      .flush({ headcount: 1, items: [activePerson], configHealth: [] });
    fixture.detectChanges();
    await fixture.whenStable();

    expect(navigate).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ queryParams: { edit: null }, replaceUrl: true }),
    );
    expect(document.body.querySelector('form#directory-person')).not.toBeNull();
    TestBed.inject(MatDialog).closeAll();
    fixture.detectChanges();
    await fixture.whenStable();

    (fixture.componentInstance as unknown as { reload: () => void }).reload();
    http
      .expectOne((req) => req.url.includes('/api/employee-directory'))
      .flush({ headcount: 1, items: [activePerson], configHealth: [] });
    fixture.detectChanges();
    await fixture.whenStable();

    expect(document.body.querySelector('form#directory-person')).toBeNull();
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('prevents shop-scoped owner from editing or deactivating an All-shops owner', async () => {
    const allShopsOwner: EmployeeCard = {
      ...activePerson,
      id: 'p-hq-owner',
      role: 'owner',
      displayName: 'HQ Owner',
      branchId: null,
    };
    const { fixture } = await mount('owner', [allShopsOwner]);
    const page = fixture.componentInstance as unknown as {
      canEditPerson: (p: EmployeeCard) => boolean;
      canDeactivatePerson: (p: EmployeeCard) => boolean;
    };
    expect(page.canEditPerson(allShopsOwner)).toBe(false);
    expect(page.canDeactivatePerson(allShopsOwner)).toBe(false);
  });

  it('DirectoryPersonDialog hides Owner access choice when data.isOwner is false', async () => {
    const { fixture } = await mount('admin', [activePerson]);
    const dialog = TestBed.inject(MatDialog);
    const ref = dialog.open(DirectoryPersonDialog, {
      data: {
        mode: 'edit',
        person: activePerson,
        isOwner: false,
        shops: [{ id: 'branch-1', name: 'Roosevelt Main', kind: 'owned' }],
      },
    });
    fixture.detectChanges();
    await fixture.whenStable();

    const dlg = ref.componentInstance as unknown as {
      accessOptions: () => readonly { role: string }[];
    };
    expect(dlg.accessOptions().some((opt) => opt.role === 'owner')).toBe(false);
  });
});
