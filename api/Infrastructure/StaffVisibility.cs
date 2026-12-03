namespace HrCore.Infrastructure;

/// <summary>Keeps the hidden IT support account out of staff lists and people-based reports.</summary>
public static class StaffVisibility
{
    /// <summary>Staff without the hidden IT support account. Use for any list of people.</summary>
    public static IQueryable<Staff> Visible(this IQueryable<Staff> query) =>
        query.Where(s => !s.IsHidden);

    /// <summary>True when <paramref name="staff"/> is the hidden account and the caller is not that account.</summary>
    public static bool IsHiddenFrom(this Staff staff, Staff? actor) =>
        staff.IsHidden && actor?.IsHidden != true;
}
