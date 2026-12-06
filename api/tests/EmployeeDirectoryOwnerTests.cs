using HrCore.Domain;
using HrCore.Features.EmployeeDirectory;
using Xunit;

namespace HrCore.Tests;

/// <summary>
/// Visibility, headcount exclusion, config-health, and access rules for company-wide ("All shops")
/// Owners in HR Directory.
/// </summary>
public sealed class EmployeeDirectoryOwnerTests
{
    [Fact]
    public void CanAccessInDirectoryBranch_allows_unscoped_owner_only_for_company_owner_and_blocks_hidden()
    {
        var shopA = Guid.NewGuid();
        var shopB = Guid.NewGuid();

        var companyOwnerActor = new Staff { Id = Guid.NewGuid(), Role = StaffRole.Owner, BranchId = null };
        var shopOwnerActor = new Staff { Id = Guid.NewGuid(), Role = StaffRole.Owner, BranchId = shopB };
        var adminActor = new Staff { Id = Guid.NewGuid(), Role = StaffRole.Admin, BranchId = shopA };

        var allShopsOwner = new Staff { Id = Guid.NewGuid(), Role = StaffRole.Owner, BranchId = null };
        var hiddenOwner = new Staff { Id = Guid.NewGuid(), Role = StaffRole.Owner, BranchId = null, IsHidden = true };
        var shopTech = new Staff { Id = Guid.NewGuid(), Role = StaffRole.Worker, BranchId = shopA };

        Assert.True(EmployeeDirectoryEndpoints.IsCompanyOwnerOrSystem(companyOwnerActor));
        Assert.True(EmployeeDirectoryEndpoints.IsCompanyOwnerOrSystem(null));
        Assert.False(EmployeeDirectoryEndpoints.IsCompanyOwnerOrSystem(shopOwnerActor));
        Assert.False(EmployeeDirectoryEndpoints.IsCompanyOwnerOrSystem(adminActor));

        Assert.True(EmployeeDirectoryEndpoints.CanAccessInDirectoryBranch(allShopsOwner, companyOwnerActor, shopA));
        Assert.True(EmployeeDirectoryEndpoints.CanAccessInDirectoryBranch(allShopsOwner, null, shopA));
        Assert.False(EmployeeDirectoryEndpoints.CanAccessInDirectoryBranch(allShopsOwner, shopOwnerActor, shopA));
        Assert.False(EmployeeDirectoryEndpoints.CanAccessInDirectoryBranch(allShopsOwner, adminActor, shopA));

        Assert.False(EmployeeDirectoryEndpoints.CanAccessInDirectoryBranch(hiddenOwner, companyOwnerActor, shopA));
        Assert.True(EmployeeDirectoryEndpoints.CanAccessInDirectoryBranch(shopTech, adminActor, shopA));
        Assert.False(EmployeeDirectoryEndpoints.CanAccessInDirectoryBranch(shopTech, companyOwnerActor, shopB));
    }

    [Fact]
    public void BuildConfigHealth_skips_owner_without_hire_date_pay_rate_or_statutory_ids()
    {
        var owner = new Staff
        {
            Id = Guid.NewGuid(),
            Role = StaffRole.Owner,
            BranchId = null,
            Active = true,
            HireDate = null,
            RatePhp = null,
            Profile = new Profile { DisplayName = "All Shops Owner" }
        };
        var worker = new Staff
        {
            Id = Guid.NewGuid(),
            Role = StaffRole.Worker,
            BranchId = Guid.NewGuid(),
            Active = true,
            HireDate = null,
            RatePhp = null,
            Profile = new Profile { DisplayName = "Incomplete Tech" }
        };

        var issues = EmployeeDirectoryEndpoints.BuildConfigHealth(
            [owner, worker],
            minimumDailyWage: 645m,
            silAllotted: new HashSet<Guid>(),
            today: new DateOnly(2026, 12, 7));

        var issue = Assert.Single(issues);
        Assert.Equal(worker.Id, issue.StaffId);
        Assert.DoesNotContain(issues, i => i.StaffId == owner.Id);
    }
}
