namespace HrCore.Infrastructure;

/// <param name="Queued">True when the invite was accepted but is waiting for a later send (for example the daily email limit is used up).</param>
public sealed record StaffInviteResult(bool Ok, string? AuthUserId, bool EmailSent, string? Note, bool Queued = false);

/// <summary>Creates the login for a new staff member and sends the invite. The host app implements it.</summary>
public interface IStaffInvite
{
    Task<StaffInviteResult> InviteAsync(
        string staffEmail,
        string displayName,
        CancellationToken cancellationToken);

    /// <summary>
    /// Moves an existing login to a new email: the Auth user's email is changed in place (same password and
    /// user id) and any invite or recovery link sent to the old address stops working.
    /// Ok is false when the login could not be changed; the caller then keeps the old email.
    /// </summary>
    Task<StaffInviteResult> ChangeEmailAsync(
        string authUserId,
        string newEmail,
        CancellationToken cancellationToken);
}
