using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Primitives;

namespace HrCore.Infrastructure;

/// <summary>
/// Short-lived in-memory cache for the two lookups every ops request repeats: the signed-in staff row and
/// the shops a person may work in. Off unless the host sets <see cref="HrCoreOptions.CacheLookups"/>.
/// Anything that saves a Staff, Profile or Branch row clears the whole cache (see
/// <see cref="HrLookupCacheInterceptor"/>), and entries expire after <see cref="Lifetime"/> in any case,
/// so a change made on another instance is seen within that time.
/// Cached rows are shared between requests: treat them as read-only.
/// </summary>
public sealed class HrLookupCache(HrCoreOptions options) : IDisposable
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromSeconds(30);

    private readonly MemoryCache _cache = new(new MemoryCacheOptions());
    private CancellationTokenSource _generation = new();

    public bool Enabled => options.CacheLookups;

    /// <summary>Returns the cached value, or runs <paramref name="load"/> and keeps a non-null result.</summary>
    public async Task<T?> GetOrLoadAsync<T>(string key, Func<Task<T?>> load) where T : class
    {
        if (!Enabled)
        {
            return await load();
        }

        if (_cache.TryGetValue(key, out T? hit))
        {
            return hit;
        }

        // Take the token before loading: a clear that lands while we read makes this entry expire at once.
        var token = new CancellationChangeToken(Volatile.Read(ref _generation).Token);
        var value = await load();
        if (value is not null)
        {
            _cache.Set(key, value, new MemoryCacheEntryOptions { AbsoluteExpirationRelativeToNow = Lifetime }
                .AddExpirationToken(token));
        }

        return value;
    }

    /// <summary>Drops every cached lookup.</summary>
    public void Clear()
    {
        var old = Interlocked.Exchange(ref _generation, new CancellationTokenSource());
        old.Cancel();
        old.Dispose();
    }

    public void Dispose()
    {
        _cache.Dispose();
        _generation.Dispose();
    }
}
