using System.Runtime.CompilerServices;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

namespace HrCore.Infrastructure;

/// <summary>
/// Clears <see cref="HrLookupCache"/> after a save that changed a Staff, Profile or Branch row.
/// Add it to the app's DbContext options: <c>options.AddInterceptors(sp.GetRequiredService&lt;HrLookupCacheInterceptor&gt;())</c>.
/// </summary>
public sealed class HrLookupCacheInterceptor(HrLookupCache cache) : SaveChangesInterceptor
{
    private readonly ConditionalWeakTable<DbContext, object> _touched = new();

    public override InterceptionResult<int> SavingChanges(DbContextEventData eventData, InterceptionResult<int> result)
    {
        Mark(eventData.Context);
        return result;
    }

    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
        DbContextEventData eventData,
        InterceptionResult<int> result,
        CancellationToken cancellationToken = default)
    {
        Mark(eventData.Context);
        return ValueTask.FromResult(result);
    }

    public override int SavedChanges(SaveChangesCompletedEventData eventData, int result)
    {
        Clear(eventData.Context);
        return result;
    }

    public override ValueTask<int> SavedChangesAsync(
        SaveChangesCompletedEventData eventData,
        int result,
        CancellationToken cancellationToken = default)
    {
        Clear(eventData.Context);
        return ValueTask.FromResult(result);
    }

    public override void SaveChangesFailed(DbContextErrorEventData eventData) => Forget(eventData.Context);

    public override Task SaveChangesFailedAsync(
        DbContextErrorEventData eventData,
        CancellationToken cancellationToken = default)
    {
        Forget(eventData.Context);
        return Task.CompletedTask;
    }

    private void Mark(DbContext? context)
    {
        if (context is null || !cache.Enabled)
        {
            return;
        }

        var changed = context.ChangeTracker.Entries().Any(e =>
            e.State != EntityState.Unchanged
            && e.State != EntityState.Detached
            && e.Entity is Staff or Profile or Branch);
        if (changed)
        {
            _touched.AddOrUpdate(context, true);
        }
    }

    private void Clear(DbContext? context)
    {
        if (context is not null && _touched.Remove(context))
        {
            cache.Clear();
        }
    }

    private void Forget(DbContext? context)
    {
        if (context is not null)
        {
            _touched.Remove(context);
        }
    }
}
