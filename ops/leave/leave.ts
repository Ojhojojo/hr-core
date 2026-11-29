import { Component, computed, inject, signal } from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import {
  OpsBreakpoints,
  fitDialogToHandset,
  AuthService,
  apiErrorMessage,
  BannerComponent,
  canManageShopHr,
  displayStaffRoleLabel,
  MetricStripComponent,
  OpsConfirmService,
  OpsToastService,
  PageHeaderComponent,
  SkeletonComponent,
  StatCardComponent,
  StatusBadgeComponent,
  StatusBadgeTone,
  StaffAvailabilityApi,
} from '@hr-host';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatOption, MatSelect } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { RouterLink } from '@angular/router';
import {
  LEAVE_TYPE_LABELS,
  LeaveApi,
  LeaveBalance,
  LeaveHalfDay,
  LeavePerson,
  LeaveRequestRow,
  LeaveType,
  leaveHasDayLimit,
  StaffLeaveBalances,
} from './leave.api';
import {
  AddLeaveDialog,
  ApproveLeaveDialog,
  ApproveLeaveDialogData,
  ApproveLeaveDialogResult,
  CancelLeaveDialog,
  CancelLeaveDialogData,
  RequestLeaveDialog,
  SetAllotmentDialog,
} from './leave.dialogs';
import { describeLeaveExpiry, teamExpirySubtext } from './leave-expiry';
import { pendingHeldLabel } from './leave-pending';
import { formatDayRange } from '../hr-dates';

@Component({
  selector: 'app-leave',
  imports: [
    MatButton,
    MatIconButton,
    MatFormField,
    MatLabel,
    MatSelect,
    MatOption,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    MatPaginatorModule,
    MatTableModule,
    RouterLink,
    PageHeaderComponent,
    BannerComponent,
    SkeletonComponent,
    MetricStripComponent,
    StatCardComponent,
    StatusBadgeComponent,
  ],
  templateUrl: './leave.html',
  styles: [
    `
      td.mat-column-role {
        text-transform: capitalize;
      }
      .mat-column-vacation,
      .mat-column-sick,
      .mat-column-unpaid,
      .mat-column-service_incentive,
      .mat-column-days {
        text-align: center;
      }
      .mat-column-actions {
        text-align: right;
      }
      th.mat-column-vacation,
      th.mat-column-sick,
      th.mat-column-unpaid,
      th.mat-column-service_incentive,
      th.mat-column-days {
        text-align: center !important;
      }
      /* Column widths apply to the real table only; below 900px rows collapse to cards. */
      @media (min-width: 900.02px) {
        .mat-column-staff {
          width: 26%;
          min-width: 140px;
        }
        .mat-column-role {
          width: 16%;
          min-width: 90px;
        }
        .mat-column-vacation,
        .mat-column-sick,
        .mat-column-unpaid,
        .mat-column-service_incentive {
          width: 14%;
          min-width: 80px;
        }
        .mat-column-dates {
          min-width: 130px;
        }
        .mat-column-type {
          min-width: 90px;
        }
        .mat-column-days {
          min-width: 60px;
        }
        .mat-column-status {
          min-width: 100px;
        }
        .mat-column-actions {
          min-width: 110px;
        }
      }
      .ops-table th:first-child,
      .ops-table td:first-child {
        padding-left: var(--space-4);
      }
      .ops-table th:last-child,
      .ops-table td:last-child {
        padding-right: var(--space-4);
      }
      .leave-balance-key {
        margin: 0 var(--space-4) var(--space-2);
        font-size: 0.85rem;
      }
      .leave-actions-cell {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        flex-wrap: wrap;
        gap: var(--space-2);
      }
      .ops-balance-cell {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-1);
      }
      .leave-expiry-warn {
        color: var(--ops-warn, #b45309);
      }
      .leave-empty-msg {
        padding: var(--space-4);
      }
      .leave-history-header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-3);
        margin-bottom: var(--space-3);
      }
      .leave-history-header h2 {
        margin: 0;
      }
      .leave-history-year {
        width: 110px;
      }
    `,
  ],
})
export class LeavePage {
  protected readonly formatDayRange = formatDayRange;
  private readonly api = inject(LeaveApi);
  private readonly availabilityApi = inject(StaffAvailabilityApi);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  private readonly breakpoints = inject(OpsBreakpoints);
  private readonly confirm = inject(OpsConfirmService);
  private readonly toast = inject(OpsToastService);

  protected readonly year = new Date().getFullYear();
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  /** True while an approve, reject or cancel is open or saving, so a second tap does nothing. */
  protected readonly acting = signal(false);
  /** Signed-in user's own rows (`mine=true`). Empty for the owner, who has no personal leave. */
  protected readonly ownRequests = signal<LeaveRequestRow[]>([]);
  /** Pending shop requests across calendar years for the decision list. Owner and admin only. */
  protected readonly pendingRequests = signal<LeaveRequestRow[]>([]);
  /** Decided shop requests for the selected history year. Owner and admin only. */
  protected readonly historyYear = signal(this.year);
  protected readonly historyYearOptions = [this.year - 1, this.year, this.year + 1];
  protected readonly historyRequests = signal<LeaveRequestRow[]>([]);
  protected readonly balances = signal<LeaveBalance[]>([]);
  protected readonly teamBalances = signal<StaffLeaveBalances[]>([]);
  protected readonly people = signal<LeavePerson[]>([]);

  /**
   * Balances load in parallel with the request list, so `loading` cannot gate them:
   * it clears when the request list lands, not when the balances do. These flags keep
   * a card at '—' until its own request answers, so a real 0 is never faked.
   */
  protected readonly balancesLoaded = signal(false);
  protected readonly teamBalancesLoaded = signal(false);

  protected readonly isOwner = computed(() => this.auth.me()?.staffRole === 'owner');
  /** Team balances + approve/reject: Owner or General Manager only (#885). */
  protected readonly canDecide = computed(() => {
    const me = this.auth.me();
    return canManageShopHr(me?.staffRole, me?.subrole);
  });

  protected memberAccessLabel(member: StaffLeaveBalances): string {
    return displayStaffRoleLabel(member.role, member.subrole, member.position);
  }

  protected readonly currentStaffId = computed(() => {
    const me = this.auth.me();
    if (!me) return null;

    const directStaffId = (me as { staffId?: string }).staffId;
    if (directStaffId) return directStaffId;

    if (me.displayName) {
      const match = this.teamBalances().find(
        (t) =>
          t.displayName.toLowerCase() === me.displayName?.toLowerCase() &&
          (!me.staffRole || t.role === me.staffRole),
      );
      if (match) return match.staffId;
    }

    if (me.displayName) {
      const matchPerson = this.people().find(
        (p) =>
          p.displayName.toLowerCase() === me.displayName?.toLowerCase() &&
          (!me.staffRole || p.role === me.staffRole),
      );
      if (matchPerson) return matchPerson.id;
    }

    return me.authUserId;
  });

  protected isOwnRequest(row: LeaveRequestRow): boolean {
    const myStaffId = this.currentStaffId();
    if (myStaffId && row.staffId === myStaffId) {
      return true;
    }
    const authId = this.auth.me()?.authUserId;
    if (authId && row.staffId === authId) {
      return true;
    }
    return false;
  }

  protected readonly teamRows = computed(() => {
    const team = this.teamBalances().filter((t) => !!t.staffId && !!t.displayName);
    if (team.length > 0) {
      return team;
    }
    // Fallback: If shopBalances is empty or loading, show all active non-owner employees from directory
    return this.people().map((p) => ({
      staffId: p.id,
      displayName: p.displayName,
      role: p.role ?? 'staff',
      balances: [
        { leaveType: 'vacation' as LeaveType, allotment: 0, used: 0, pending: 0, remaining: 0 },
        { leaveType: 'sick' as LeaveType, allotment: 0, used: 0, pending: 0, remaining: 0 },
        { leaveType: 'unpaid' as LeaveType, allotment: 0, used: 0, pending: 0, remaining: 0 },
      ],
    }));
  });

  protected readonly eligiblePeople = computed(() => {
    if (this.people().length > 0) {
      return this.people();
    }
    return this.teamBalances()
      .filter((t) => !!t.staffId && !!t.displayName)
      .map((t) => ({
        id: t.staffId,
        displayName: t.displayName,
        role: t.role,
      }));
  });

  // Table columns
  /** My requests: every row is the signed-in person, so no Staff column (it pushed Actions off-screen). */
  protected readonly employeeColumns = ['dates', 'type', 'days', 'status', 'note', 'actions'];
  protected readonly pendingColumns = ['staff', 'dates', 'type', 'days', 'note', 'actions'];
  protected readonly teamColumns = [
    'staff',
    'role',
    'vacation',
    'sick',
    'unpaid',
    'service_incentive',
  ];
  protected readonly historyColumns = [
    'staff',
    'dates',
    'type',
    'days',
    'status',
    'note',
    'actions',
  ];

  // Pagination
  protected readonly historyPageIndex = signal(0);
  protected readonly historyPageSize = signal(10);
  protected readonly historyPageSizeOptions = [5, 10, 25];
  protected readonly pagedHistoryRequests = computed(() => {
    const items = this.historyRequests();
    const size = this.historyPageSize();
    const maxPage = Math.max(0, Math.ceil(items.length / size) - 1);
    const page = Math.min(this.historyPageIndex(), maxPage);
    const start = page * size;
    return items.slice(start, start + size);
  });

  protected readonly myRequestsPageIndex = signal(0);
  protected readonly myRequestsPageSize = signal(10);
  protected readonly myRequestsPageSizeOptions = [5, 10, 25];
  protected readonly pagedMyRequests = computed(() => {
    const items = this.ownRequests();
    const size = this.myRequestsPageSize();
    const maxPage = Math.max(0, Math.ceil(items.length / size) - 1);
    const page = Math.min(this.myRequestsPageIndex(), maxPage);
    const start = page * size;
    return items.slice(start, start + size);
  });

  onHistoryYearChange(year: number): void {
    this.historyYear.set(year);
    this.historyPageIndex.set(0);
    this.loadHistory();
  }

  onHistoryPage(event: PageEvent): void {
    this.historyPageIndex.set(event.pageIndex);
    this.historyPageSize.set(event.pageSize);
  }

  onMyRequestsPage(event: PageEvent): void {
    this.myRequestsPageIndex.set(event.pageIndex);
    this.myRequestsPageSize.set(event.pageSize);
  }

  constructor() {
    this.reload(true);
    if (this.isOwner()) {
      this.api.listPeople().subscribe({
        next: (people) => {
          const employees = people.filter((person) => person.role !== 'owner');
          this.people.set(employees);
        },
        error: (err) => this.error.set(apiErrorMessage(err)),
      });
    }
  }

  protected typeLabel(type: LeaveType): string {
    return LEAVE_TYPE_LABELS[type] ?? type;
  }

  protected halfDayLabel(halfDay: LeaveHalfDay | null): string {
    if (halfDay === 'am') return ' (AM)';
    if (halfDay === 'pm') return ' (PM)';
    return '';
  }

  /** The requester can cancel their own pending leave. Owner and admin can also cancel pending or approved leave on the shop. */
  protected canCancel(row: LeaveRequestRow): boolean {
    if (this.isOwnRequest(row)) {
      return row.status === 'pending';
    }
    return this.canDecide() && (row.status === 'pending' || row.status === 'approved');
  }

  protected cancelRequest(row: LeaveRequestRow): void {
    if (this.acting()) return;
    this.acting.set(true);
    const approved = row.status === 'approved';
    const data: CancelLeaveDialogData = {
      title: approved ? 'Cancel approved leave?' : 'Cancel leave request?',
      message: approved
        ? `This releases ${row.days} day(s) back to ${row.displayName}'s balance. Say why it is being cancelled.`
        : 'The request will be withdrawn and no longer count against the balance.',
      reasonRequired: approved,
    };
    const ref = this.dialog.open(
      CancelLeaveDialog,
      fitDialogToHandset(
        { width: 'min(32rem, 78vw)', maxWidth: 'calc(100vw - 32px)', data },
        this.breakpoints.isHandset(),
      ),
    );
    ref.afterClosed().subscribe((reason) => {
      if (reason === undefined) {
        this.acting.set(false);
        return;
      }
      this.error.set('');
      this.api.cancel(row.id, reason || undefined).subscribe({
        next: () => {
          this.acting.set(false);
          this.toast.success('Leave cancelled.');
          this.reload(false);
        },
        error: (err) => {
          this.acting.set(false);
          const message = apiErrorMessage(err);
          this.error.set(message);
          this.toast.error(message);
        },
      });
    });
  }

  protected remaining(type: LeaveType): number {
    return this.balance(type).remaining;
  }

  protected balance(type: LeaveType): LeaveBalance {
    return (
      this.balances().find((row) => row.leaveType === type) ?? {
        leaveType: type,
        allotment: 0,
        used: 0,
        pending: 0,
        remaining: 0,
      }
    );
  }

  protected memberBalance(member: StaffLeaveBalances, type: LeaveType): LeaveBalance {
    return (
      member.balances?.find((row) => row.leaveType === type) ?? {
        leaveType: type,
        allotment: 0,
        used: 0,
        pending: 0,
        remaining: 0,
      }
    );
  }

  /** Placeholder until the balance request answers, so the card never shows a fake 0. */
  protected balanceValue(type: LeaveType): string | number {
    if (!this.balancesLoaded()) {
      return '—';
    }
    const row = this.balance(type);
    return leaveHasDayLimit(type) ? row.remaining : row.used;
  }

  protected balanceSubtext(type: LeaveType): string {
    if (!this.balancesLoaded()) {
      return '';
    }
    const row = this.balance(type);
    if (!leaveHasDayLimit(type)) {
      return `No limit · Pending: ${row.pending}`;
    }
    const base = `Allotted: ${row.allotment} · Used: ${row.used} · Pending: ${row.pending}`;
    const expiry = describeLeaveExpiry(row).label;
    return expiry ? `${base}\n${expiry}` : base;
  }

  protected balanceTone(type: LeaveType): 'default' | 'warn' {
    if (!this.balancesLoaded() || !leaveHasDayLimit(type)) {
      return 'default';
    }
    const info = describeLeaveExpiry(this.balance(type));
    return info.expiringSoon || info.hasExpired ? 'warn' : 'default';
  }

  /** Same placeholder rule for the owner team table, which falls back to zero-filled rows. */
  protected memberRemaining(member: StaffLeaveBalances, type: LeaveType): string | number {
    return this.teamBalancesLoaded() ? this.memberBalance(member, type).remaining : '—';
  }

  /** #681: days a pending request is holding, so the days-left number makes sense beside it. */
  protected memberPendingLabel(member: StaffLeaveBalances, type: LeaveType): string | null {
    return this.teamBalancesLoaded()
      ? pendingHeldLabel(this.memberBalance(member, type).pending)
      : null;
  }

  protected memberExpiryLabel(member: StaffLeaveBalances, type: LeaveType): string | null {
    return this.teamBalancesLoaded() ? teamExpirySubtext(this.memberBalance(member, type)) : null;
  }

  protected memberExpiryWarn(member: StaffLeaveBalances, type: LeaveType): boolean {
    if (!this.teamBalancesLoaded()) {
      return false;
    }
    const info = describeLeaveExpiry(this.memberBalance(member, type));
    return info.expiringSoon || info.hasExpired;
  }

  protected memberUsed(member: StaffLeaveBalances, type: LeaveType): string | number {
    return this.teamBalancesLoaded() ? this.memberBalance(member, type).used : '—';
  }

  protected memberAllotment(member: StaffLeaveBalances, type: LeaveType): string | number {
    return this.teamBalancesLoaded() ? this.memberBalance(member, type).allotment : '—';
  }

  protected statusLabel(status: string): string {
    return status.charAt(0).toUpperCase() + status.slice(1);
  }

  protected statusTone(status: string): StatusBadgeTone {
    if (status === 'approved') return 'ok';
    if (status === 'rejected') return 'danger';
    if (status === 'cancelled') return 'neutral';
    return 'warn';
  }

  protected openRequestLeave(): void {
    const usesHireAnniversary = this.balances().some((row) => row.usesHireAnniversary);
    const ref = this.dialog.open(
      RequestLeaveDialog,
      fitDialogToHandset(
        {
          width: 'min(32rem, 78vw)',
          maxWidth: 'calc(100vw - 32px)',
          data: { usesHireAnniversary },
        },
        this.breakpoints.isHandset(),
      ),
    );
    ref.afterClosed().subscribe((saved) => {
      if (saved) {
        this.toast.success('Leave saved.');
        this.reload(false);
      }
    });
  }

  protected openAddLeave(): void {
    const ref = this.dialog.open(
      AddLeaveDialog,
      fitDialogToHandset(
        {
          width: 'min(32rem, 78vw)',
          maxWidth: 'calc(100vw - 32px)',
          data: { people: this.eligiblePeople(), teamRows: this.teamRows() },
        },
        this.breakpoints.isHandset(),
      ),
    );
    ref.afterClosed().subscribe((saved) => {
      if (saved) {
        this.toast.success('Leave saved.');
        this.reload(false);
      }
    });
  }

  protected openSetAllotment(): void {
    const ref = this.dialog.open(
      SetAllotmentDialog,
      fitDialogToHandset(
        {
          width: 'min(32rem, 78vw)',
          maxWidth: 'calc(100vw - 32px)',
          data: {
            people: this.eligiblePeople(),
            teamRows: this.teamRows(),
            year: this.year,
          },
        },
        this.breakpoints.isHandset(),
      ),
    );
    ref.afterClosed().subscribe((saved) => {
      if (saved) {
        this.toast.success('Leave saved.');
        this.reload(false);
      }
    });
  }

  protected decide(row: LeaveRequestRow, decision: 'approved' | 'rejected'): void {
    if (this.acting()) return;
    this.acting.set(true);
    if (decision === 'rejected') {
      this.confirm
        .confirm({
          title: 'Reject leave request?',
          message: 'The requested days will be released back to the employee balance.',
          confirmLabel: 'Reject',
          tone: 'danger',
        })
        .subscribe((res) => {
          if (!res.confirmed) {
            this.acting.set(false);
            return;
          }
          this.submitDecision(row.id, decision);
        });
    } else {
      this.approve(row);
    }
  }

  /** Approving first checks the jobs the person holds. If there are none, it approves as before. */
  private approve(row: LeaveRequestRow): void {
    this.error.set('');
    this.api.affectedJobs(row.id).subscribe({
      next: (jobs) => {
        if (jobs.length === 0) {
          this.confirmApprove(row);
          return;
        }
        this.availabilityApi.forDay().subscribe({
          next: (day) => this.openApproveDialog(row, jobs, day.staff),
          error: (err) => this.reportError(err),
        });
      },
      error: (err) => this.reportError(err),
    });
  }

  /** No affected jobs: a plain confirm so one tap cannot approve leave by mistake. */
  private confirmApprove(row: LeaveRequestRow): void {
    this.confirm
      .confirm({
        title: `Approve leave for ${row.displayName}?`,
        message: `${row.startDate} to ${row.endDate}, ${row.days} working day${row.days === 1 ? '' : 's'} from their balance.`,
        confirmLabel: 'Approve',
      })
      .subscribe((res) => {
        if (res.confirmed) {
          this.submitDecision(row.id, 'approved');
        } else {
          this.acting.set(false);
        }
      });
  }

  private openApproveDialog(
    row: LeaveRequestRow,
    jobs: ApproveLeaveDialogData['jobs'],
    staff: ApproveLeaveDialogData['staff'],
  ): void {
    const data: ApproveLeaveDialogData = {
      requesterId: row.staffId,
      requesterName: row.displayName,
      jobs,
      staff,
    };
    const ref = this.dialog.open<
      ApproveLeaveDialog,
      ApproveLeaveDialogData,
      ApproveLeaveDialogResult
    >(
      ApproveLeaveDialog,
      fitDialogToHandset(
        { width: 'min(48rem, 78vw)', maxWidth: 'calc(100vw - 32px)', data },
        this.breakpoints.isHandset(),
      ),
    );
    ref.afterClosed().subscribe((result) => {
      if (!result) {
        this.acting.set(false);
        return;
      }
      this.submitDecision(row.id, 'approved', result.reassignments);
    });
  }

  private submitDecision(
    id: string,
    decision: 'approved' | 'rejected',
    reassignments?: ApproveLeaveDialogResult['reassignments'],
  ): void {
    this.error.set('');
    this.api.decide(id, decision, reassignments).subscribe({
      next: () => {
        this.acting.set(false);
        this.toast.success(decision === 'approved' ? 'Leave approved.' : 'Leave rejected.');
        this.reload(false);
      },
      error: (err) => this.reportError(err),
    });
  }

  private reportError(err: unknown): void {
    this.acting.set(false);
    const message = apiErrorMessage(err);
    this.error.set(message);
    this.toast.error(message);
  }

  /** Loads decided history for the selected history year. `done` runs once it answers or fails. */
  private loadHistory(done?: () => void): void {
    this.api.list(this.historyYear(), false, 'decided').subscribe({
      next: (rows) => {
        this.historyRequests.set(rows);
        done?.();
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err));
        done?.();
      },
    });
  }

  private reload(initial: boolean): void {
    if (initial) {
      this.loading.set(true);
      this.historyPageIndex.set(0);
      this.myRequestsPageIndex.set(0);
    }

    const owner = this.isOwner();
    const decide = this.canDecide();
    let pendingLists = 0;
    const finishList = () => {
      pendingLists -= 1;
      if (pendingLists <= 0) {
        this.loading.set(false);
      }
    };

    if (decide) {
      this.teamBalancesLoaded.set(false);
      this.api.shopBalances().subscribe({
        next: (team) => {
          if (Array.isArray(team) && team.length > 0 && 'staffId' in team[0]) {
            this.teamBalances.set(team);
          }
          this.teamBalancesLoaded.set(true);
        },
        error: (err) => {
          this.error.set(apiErrorMessage(err));
          this.teamBalancesLoaded.set(true);
        },
      });
    }
    if (!owner) {
      this.balancesLoaded.set(false);
      this.api.balances().subscribe({
        next: (rows) => {
          this.balances.set(rows);
          this.balancesLoaded.set(true);
        },
        error: (err) => {
          this.error.set(apiErrorMessage(err));
          this.balancesLoaded.set(true);
        },
      });
    }

    if (decide) {
      pendingLists += 1;
      this.api.list(undefined, false, 'pending').subscribe({
        next: (rows) => {
          this.pendingRequests.set(rows);
          finishList();
        },
        error: (err) => {
          this.error.set(apiErrorMessage(err));
          finishList();
        },
      });
      pendingLists += 1;
      this.loadHistory(finishList);
    } else {
      this.pendingRequests.set([]);
      this.historyRequests.set([]);
    }

    if (!owner) {
      pendingLists += 1;
      this.api.list(undefined, true).subscribe({
        next: (rows) => {
          this.ownRequests.set(rows);
          finishList();
        },
        error: (err) => {
          this.error.set(apiErrorMessage(err));
          finishList();
        },
      });
    } else {
      this.ownRequests.set([]);
    }
  }
}
