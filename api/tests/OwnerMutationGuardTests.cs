using HrCore.Features.Attendance;
using HrCore.Features.HrChangeLog;
using HrCore.Features.Payroll;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Xunit;

namespace HrCore.Tests;

/// <summary>
/// Ensures non-Owners (such as General Manager / Admin) cannot mutate an Owner record across
/// Payroll, Attendance, and Overtime services.
/// </summary>
public sealed class OwnerMutationGuardTests
{
    [Fact]
    public async Task Payroll_mutations_reject_non_owner_on_shop_owner_and_allow_owner()
    {
        await using var db = new FakeHrDb();
        var branch = new Branch
        {
            Id = Guid.NewGuid(),
            OrganizationId = PlatformIds.OrganizationId,
            Code = "SHOP-A",
            Name = "Shop A",
            IsLive = true
        };
        var shopOwner = new Staff
        {
            Id = Guid.NewGuid(),
            ProfileId = Guid.NewGuid(),
            BranchId = branch.Id,
            Role = StaffRole.Owner,
            Active = true,
            RatePhp = 1000m,
            PayBasis = PayBasis.Daily,
            CreatedAtUtc = DateTime.UtcNow,
            Profile = new Profile { Id = Guid.NewGuid(), DisplayName = "Shop Owner" }
        };
        shopOwner.ProfileId = shopOwner.Profile.Id;
        var allowance = new StaffAllowance
        {
            Id = Guid.NewGuid(),
            StaffId = shopOwner.Id,
            Name = "Meal",
            Amount = 500m,
            Per = AllowancePer.Period,
            CreatedAtUtc = DateTime.UtcNow
        };
        var loan = new StaffLoan
        {
            Id = Guid.NewGuid(),
            StaffId = shopOwner.Id,
            Kind = "Cash advance",
            Principal = 2000m,
            PerPeriodAmount = 500m,
            StartPeriod = new DateOnly(2026, 12, 1),
            CreatedAtUtc = DateTime.UtcNow
        };
        db.Branches.Add(branch);
        db.Staff.Add(shopOwner);
        db.StaffAllowances.Add(allowance);
        db.StaffLoans.Add(loan);
        await db.SaveChangesAsync();

        var service = new PayrollService(db);
        Branch[] shops = [branch];
        var from = new DateOnly(2026, 12, 1);
        var to = new DateOnly(2026, 12, 15);

        var deductions = await service.SaveDeductionsAsync(
            shops,
            new SavePayrollDeductionsRequest(shopOwner.Id, from, to, 100m, 0m, 0m, 0m, 0m),
            includeUnscopedOwners: false,
            actorStaffId: Guid.NewGuid(),
            CancellationToken.None,
            StaffRole.Admin);
        Assert.Equal(StatusCodes.Status403Forbidden, deductions.Status);

        var thirteenthSave = await service.SaveThirteenthOverrideAsync(
            shops, shopOwner.Id, 2026, 10000m, Guid.NewGuid(), includeUnscopedOwners: false,
            CancellationToken.None, StaffRole.Admin);
        Assert.Equal(StatusCodes.Status403Forbidden, thirteenthSave.Status);

        var thirteenthClear = await service.ClearThirteenthOverrideAsync(
            shops, shopOwner.Id, 2026, includeUnscopedOwners: false, CancellationToken.None, StaffRole.Admin);
        Assert.Equal(StatusCodes.Status403Forbidden, thirteenthClear.Status);

        var payslip = await service.IssuePayslipAsync(
            shops,
            new IssuePayslipRequest(shopOwner.Id, from, to),
            Guid.NewGuid(),
            includeUnscopedOwners: false,
            CancellationToken.None,
            StaffRole.Admin);
        Assert.Equal(StatusCodes.Status403Forbidden, payslip.Status);

        var amountOverride = await service.SaveOverrideAsync(
            shops,
            new SavePayrollOverrideRequest
            {
                StaffId = shopOwner.Id,
                From = from,
                To = to,
                Key = "premium",
                Amount = 100m,
                Reason = "test"
            },
            includeUnscopedOwners: false,
            actorStaffId: Guid.NewGuid(),
            CancellationToken.None,
            StaffRole.Admin);
        Assert.Equal(StatusCodes.Status403Forbidden, amountOverride.ErrorStatus);

        var dayOverride = await service.SaveDayPayOverrideAsync(
            shops,
            new SavePayrollDayPayOverrideRequest
            {
                StaffId = shopOwner.Id,
                WorkDate = from,
                Mode = PayrollDayPayMode.Full,
                Reason = "test"
            },
            includeUnscopedOwners: false,
            actorStaffId: Guid.NewGuid(),
            StaffRole.Admin,
            "general_manager",
            CancellationToken.None);
        Assert.Equal(StatusCodes.Status403Forbidden, dayOverride.ErrorStatus);

        var createAllowance = await service.CreateAllowanceAsync(
            shops,
            new SaveStaffAllowanceRequest(shopOwner.Id, "Transport", 300m, AllowancePer.Period),
            includeUnscopedOwners: false,
            actorStaffId: Guid.NewGuid(),
            CancellationToken.None,
            StaffRole.Admin);
        Assert.Equal(StatusCodes.Status403Forbidden, createAllowance.Status);

        var updateAllowance = await service.UpdateAllowanceAsync(
            shops,
            allowance.Id,
            new UpdateStaffAllowanceRequest("Meal", 600m, AllowancePer.Period),
            includeUnscopedOwners: false,
            actorStaffId: Guid.NewGuid(),
            CancellationToken.None,
            StaffRole.Admin);
        Assert.Equal(StatusCodes.Status403Forbidden, updateAllowance.Status);

        var deleteAllowance = await service.DeleteAllowanceAsync(
            shops, allowance.Id, includeUnscopedOwners: false, Guid.NewGuid(), CancellationToken.None, StaffRole.Admin);
        Assert.Equal(StatusCodes.Status403Forbidden, deleteAllowance.Status);

        var createLoan = await service.CreateLoanAsync(
            shops,
            new SaveStaffLoanRequest(shopOwner.Id, "Cash advance", 1000m, 250m, from),
            includeUnscopedOwners: false,
            actorStaffId: Guid.NewGuid(),
            CancellationToken.None,
            StaffRole.Admin);
        Assert.Equal(StatusCodes.Status403Forbidden, createLoan.Status);

        var updateLoan = await service.UpdateLoanAsync(
            shops,
            loan.Id,
            new UpdateStaffLoanRequest("Cash advance", 600m, from),
            includeUnscopedOwners: false,
            actorStaffId: Guid.NewGuid(),
            CancellationToken.None,
            StaffRole.Admin);
        Assert.Equal(StatusCodes.Status403Forbidden, updateLoan.Status);

        var cancelLoan = await service.CancelLoanAsync(
            shops,
            loan.Id,
            new CancelStaffLoanRequest("stopped"),
            includeUnscopedOwners: false,
            actorStaffId: Guid.NewGuid(),
            CancellationToken.None,
            StaffRole.Admin);
        Assert.Equal(StatusCodes.Status403Forbidden, cancelLoan.Status);

        var deleteLoan = await service.DeleteLoanAsync(
            shops, loan.Id, includeUnscopedOwners: false, Guid.NewGuid(), CancellationToken.None, StaffRole.Admin);
        Assert.Equal(StatusCodes.Status403Forbidden, deleteLoan.Status);

        var ownerSave = await service.SaveDeductionsAsync(
            shops,
            new SavePayrollDeductionsRequest(shopOwner.Id, from, to, 100m, 0m, 0m, 0m, 0m),
            includeUnscopedOwners: false,
            actorStaffId: Guid.NewGuid(),
            CancellationToken.None,
            StaffRole.Owner);
        Assert.Equal(StatusCodes.Status200OK, ownerSave.Status);
    }

    [Fact]
    public async Task Attendance_and_overtime_mutations_reject_non_owner_on_owner_rows()
    {
        await using var db = new FakeHrDb();
        var branch = new Branch
        {
            Id = Guid.NewGuid(),
            OrganizationId = PlatformIds.OrganizationId,
            Code = "SHOP-A",
            Name = "Shop A",
            IsLive = true,
            AdminsCanApproveOt = true
        };
        var shopOwner = new Staff
        {
            Id = Guid.NewGuid(),
            ProfileId = Guid.NewGuid(),
            BranchId = branch.Id,
            Role = StaffRole.Owner,
            Active = true,
            CreatedAtUtc = DateTime.UtcNow,
            Profile = new Profile { Id = Guid.NewGuid(), DisplayName = "Shop Owner" }
        };
        shopOwner.ProfileId = shopOwner.Profile.Id;
        var admin = new Staff
        {
            Id = Guid.NewGuid(),
            ProfileId = Guid.NewGuid(),
            BranchId = branch.Id,
            Role = StaffRole.Admin,
            Active = true,
            CreatedAtUtc = DateTime.UtcNow
        };
        var openPunch = new AttendancePunch
        {
            Id = Guid.NewGuid(),
            StaffId = shopOwner.Id,
            BranchId = branch.Id,
            InAtUtc = new DateTime(2026, 12, 1, 1, 0, 0, DateTimeKind.Utc),
            Source = AttendancePunch.SourceKiosk,
            ApprovalStatus = PunchApprovalStatus.Pending
        };
        var overtimeEntry = new OvertimeEntry
        {
            Id = Guid.NewGuid(),
            StaffId = shopOwner.Id,
            BranchId = branch.Id,
            WorkDate = new DateOnly(2026, 12, 1),
            Kind = OvertimeKind.Request,
            ClaimedHours = 2m,
            Status = OvertimeStatus.Pending,
            CreatedAtUtc = DateTime.UtcNow
        };
        db.Branches.Add(branch);
        db.Staff.AddRange(shopOwner, admin);
        db.AttendancePunches.Add(openPunch);
        db.OvertimeEntries.Add(overtimeEntry);
        await db.SaveChangesAsync();

        var overtime = new OvertimeService(db, new HrChangeLogService(db));
        var attendance = new AttendanceService(db, new NoopFileStore(), overtime);

        await Assert.ThrowsAsync<AttendanceForbiddenException>(() =>
            attendance.CloseAsync(
                admin,
                branch.Id,
                openPunch.Id,
                new ClosePunchRequest
                {
                    OutAtUtc = new DateTime(2026, 12, 1, 9, 0, 0, DateTimeKind.Utc),
                    Reason = "forgot"
                },
                CancellationToken.None));

        await Assert.ThrowsAsync<AttendanceForbiddenException>(() =>
            attendance.ReviewAsync(
                admin,
                branch.Id,
                openPunch.Id,
                PunchApprovalStatus.Approved,
                "ok",
                CancellationToken.None));

        await Assert.ThrowsAsync<AttendanceForbiddenException>(() =>
            overtime.DecideAsync(
                admin,
                [branch],
                overtimeEntry.Id,
                OvertimeStatus.Approved,
                new DecideOvertimeRequest { Hours = 1m },
                CancellationToken.None));
    }

    private sealed class NoopFileStore : IFileStore
    {
        public Task<string> SaveAsync(string storagePath, Stream content, string contentType, CancellationToken cancellationToken) =>
            Task.FromResult(storagePath);

        public Task<Stream?> OpenAsync(string storagePath, CancellationToken cancellationToken) =>
            Task.FromResult<Stream?>(null);
    }

    private sealed class FakeHrDb : DbContext, IHrDb
    {
        public FakeHrDb()
            : base(new DbContextOptionsBuilder<FakeHrDb>().UseInMemoryDatabase(Guid.NewGuid().ToString()).Options)
        {
        }

        public DbSet<Organization> Organizations => Set<Organization>();
        public DbSet<Branch> Branches => Set<Branch>();
        public DbSet<Profile> Profiles => Set<Profile>();
        public DbSet<Staff> Staff => Set<Staff>();
        public DbSet<EmploymentDocument> EmploymentDocuments => Set<EmploymentDocument>();
        public DbSet<LeaveAllotment> LeaveAllotments => Set<LeaveAllotment>();
        public DbSet<LeaveRequest> LeaveRequests => Set<LeaveRequest>();
        public DbSet<AttendancePunch> AttendancePunches => Set<AttendancePunch>();
        public DbSet<OvertimeEntry> OvertimeEntries => Set<OvertimeEntry>();
        public DbSet<PayrollDeduction> PayrollDeductions => Set<PayrollDeduction>();
        public DbSet<PayrollThirteenthOverride> PayrollThirteenthOverrides => Set<PayrollThirteenthOverride>();
        public DbSet<PayrollRun> PayrollRuns => Set<PayrollRun>();
        public DbSet<PayrollRunLine> PayrollRunLines => Set<PayrollRunLine>();
        public DbSet<ShopHoliday> ShopHolidays => Set<ShopHoliday>();
        public DbSet<PayrollAmountOverride> PayrollAmountOverrides => Set<PayrollAmountOverride>();
        public DbSet<PayrollDayPayOverride> PayrollDayPayOverrides => Set<PayrollDayPayOverride>();
        public DbSet<StaffAllowance> StaffAllowances => Set<StaffAllowance>();
        public DbSet<StaffLoan> StaffLoans => Set<StaffLoan>();
        public DbSet<StaffLoanPayment> StaffLoanPayments => Set<StaffLoanPayment>();
        public DbSet<PayrollRunLineItem> PayrollRunLineItems => Set<PayrollRunLineItem>();
        public DbSet<StaffPayRate> StaffPayRates => Set<StaffPayRate>();
        public DbSet<HrChangeLog> HrChangeLogs => Set<HrChangeLog>();
        public DbSet<SettingsChangeLog> SettingsChangeLogs => Set<SettingsChangeLog>();
        public DbSet<Announcement> Announcements => Set<Announcement>();
        public DbSet<IncentiveBonus> IncentiveBonuses => Set<IncentiveBonus>();

        DatabaseFacade IHrDb.Database => Database;

        EntityEntry<TEntity> IHrDb.Entry<TEntity>(TEntity entity) => Entry(entity);
    }
}
