using HrCore.Features.Attendance;
using HrCore.Features.HrChangeLog;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Xunit;

namespace HrCore.Tests;

/// <summary>Nightly auto clock-out: who is closed, at what time, and what is recorded.</summary>
public sealed class AutoClockOutTests
{
    private static DateTime Manila(int day, int hour, int minute = 0) =>
        DateTime.SpecifyKind(new DateTime(2026, 12, day, hour, minute, 0).AddHours(-8), DateTimeKind.Utc);

    private static async Task<(FakeHrDb db, AttendanceService service, Staff staff, Branch branch)> SetupAsync()
    {
        var db = new FakeHrDb();
        var branch = new Branch
        {
            Id = Guid.NewGuid(),
            OrganizationId = PlatformIds.OrganizationId,
            Code = "SHOP-A",
            Name = "Shop A",
            IsLive = true
        };
        var staff = new Staff
        {
            Id = Guid.NewGuid(),
            ProfileId = Guid.NewGuid(),
            BranchId = branch.Id,
            Role = StaffRole.Admin,
            Active = true,
            CreatedAtUtc = DateTime.UtcNow
        };
        db.Branches.Add(branch);
        db.Staff.Add(staff);
        await db.SaveChangesAsync();
        var service = new AttendanceService(db, new NoopFileStore(), new OvertimeService(db, new HrChangeLogService(db)));
        return (db, service, staff, branch);
    }

    private static AttendancePunch Open(Staff staff, Branch branch, DateTime inAtUtc) => new()
    {
        Id = Guid.NewGuid(),
        StaffId = staff.Id,
        BranchId = branch.Id,
        InAtUtc = inAtUtc,
        Source = AttendancePunch.SourceSelf
    };

    [Fact]
    public async Task Open_punch_after_cutoff_closes_at_shift_end_and_is_logged_without_an_actor()
    {
        var (db, service, staff, branch) = await SetupAsync();
        await using var _ = db;
        var punch = Open(staff, branch, Manila(1, 8));
        db.AttendancePunches.Add(punch);
        await db.SaveChangesAsync();

        var closed = await service.AutoCloseOpenPunchesAsync(Manila(1, 22, 10), CancellationToken.None);

        Assert.Equal(1, closed);
        var saved = await db.AttendancePunches.SingleAsync();
        Assert.Equal(Manila(1, 17), saved.OutAtUtc);
        Assert.Contains("Auto clock-out", saved.CloseReason);
        var log = await db.HrChangeLogs.SingleAsync();
        Assert.Null(log.ActorStaffId);
        Assert.Equal(staff.Id, log.SubjectStaffId);
        Assert.Equal(HrChangeField.AttendancePunchClose, log.Field);
        Assert.Equal(punch.Id, log.RefId);
    }

    [Fact]
    public async Task Clock_in_after_shift_end_closes_at_the_cutoff()
    {
        var (db, service, staff, branch) = await SetupAsync();
        await using var _ = db;
        db.AttendancePunches.Add(Open(staff, branch, Manila(1, 19)));
        await db.SaveChangesAsync();

        await service.AutoCloseOpenPunchesAsync(Manila(1, 22, 1), CancellationToken.None);

        Assert.Equal(Manila(1, 22), (await db.AttendancePunches.SingleAsync()).OutAtUtc);
    }

    [Fact]
    public async Task Punch_before_the_cutoff_stays_open()
    {
        var (db, service, staff, branch) = await SetupAsync();
        await using var _ = db;
        db.AttendancePunches.Add(Open(staff, branch, Manila(1, 8)));
        await db.SaveChangesAsync();

        var closed = await service.AutoCloseOpenPunchesAsync(Manila(1, 21, 59), CancellationToken.None);

        Assert.Equal(0, closed);
        Assert.Null((await db.AttendancePunches.SingleAsync()).OutAtUtc);
        Assert.Empty(db.HrChangeLogs);
    }

    [Fact]
    public async Task Forgotten_punch_from_an_earlier_day_is_closed_and_already_closed_punches_are_untouched()
    {
        var (db, service, staff, branch) = await SetupAsync();
        await using var _ = db;
        var other = new Staff
        {
            Id = Guid.NewGuid(),
            ProfileId = Guid.NewGuid(),
            BranchId = branch.Id,
            Role = StaffRole.Admin,
            Active = true,
            CreatedAtUtc = DateTime.UtcNow
        };
        db.Staff.Add(other);
        var done = Open(other, branch, Manila(1, 8));
        done.OutAtUtc = Manila(1, 12);
        db.AttendancePunches.AddRange(Open(staff, branch, Manila(1, 8)), done);
        await db.SaveChangesAsync();

        var closed = await service.AutoCloseOpenPunchesAsync(Manila(3, 9), CancellationToken.None);

        Assert.Equal(1, closed);
        Assert.Equal(Manila(1, 12), (await db.AttendancePunches.SingleAsync(p => p.StaffId == other.Id)).OutAtUtc);
        Assert.Equal(Manila(1, 17), (await db.AttendancePunches.SingleAsync(p => p.StaffId == staff.Id)).OutAtUtc);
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
