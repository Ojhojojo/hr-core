using Microsoft.EntityFrameworkCore;
using Xunit;

namespace HrCore.Tests;

/// <summary>The staff / allowed-shops lookup cache: hit, miss, off switch, and clearing on a save.</summary>
public class HrLookupCacheTests
{
    private static HrLookupCache NewCache(bool enabled = true) =>
        new(new HrCoreOptions { CacheLookups = enabled });

    [Fact]
    public async Task Second_read_comes_from_memory()
    {
        using var cache = NewCache();
        var loads = 0;
        Task<string?> Load() { loads++; return Task.FromResult<string?>("row"); }

        Assert.Equal("row", await cache.GetOrLoadAsync("k", Load));
        Assert.Equal("row", await cache.GetOrLoadAsync("k", Load));
        Assert.Equal(1, loads);
    }

    [Fact]
    public async Task Off_switch_reads_every_time()
    {
        using var cache = NewCache(enabled: false);
        var loads = 0;
        Task<string?> Load() { loads++; return Task.FromResult<string?>("row"); }

        await cache.GetOrLoadAsync("k", Load);
        await cache.GetOrLoadAsync("k", Load);
        Assert.Equal(2, loads);
    }

    [Fact]
    public async Task A_missing_row_is_never_cached()
    {
        using var cache = NewCache();
        var loads = 0;
        Task<string?> Load() { loads++; return Task.FromResult<string?>(null); }

        await cache.GetOrLoadAsync("k", Load);
        await cache.GetOrLoadAsync("k", Load);
        Assert.Equal(2, loads);
    }

    [Fact]
    public async Task Clear_drops_every_entry()
    {
        using var cache = NewCache();
        var loads = 0;
        Task<string?> Load() { loads++; return Task.FromResult<string?>("row"); }

        await cache.GetOrLoadAsync("a", Load);
        await cache.GetOrLoadAsync("b", Load);
        cache.Clear();
        await cache.GetOrLoadAsync("a", Load);
        await cache.GetOrLoadAsync("b", Load);
        Assert.Equal(4, loads);
    }

    [Fact]
    public async Task A_clear_during_a_load_leaves_nothing_stale()
    {
        using var cache = NewCache();
        var loads = 0;
        await cache.GetOrLoadAsync("k", () => { cache.Clear(); loads++; return Task.FromResult<string?>("old"); });
        await cache.GetOrLoadAsync("k", () => { loads++; return Task.FromResult<string?>("new"); });
        Assert.Equal(2, loads);
    }

    [Fact]
    public async Task Saving_a_branch_clears_the_cache_but_an_unrelated_save_does_not()
    {
        using var cache = NewCache();
        var interceptor = new HrLookupCacheInterceptor(cache);
        var options = new DbContextOptionsBuilder<ProbeDb>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString())
            .AddInterceptors(interceptor)
            .Options;
        await using var db = new ProbeDb(options);
        var loads = 0;
        Task<string?> Load() { loads++; return Task.FromResult<string?>("row"); }

        await cache.GetOrLoadAsync("k", Load);
        db.Organizations.Add(new Organization { Id = Guid.NewGuid(), LegalName = "Org" });
        await db.SaveChangesAsync();
        await cache.GetOrLoadAsync("k", Load);
        Assert.Equal(1, loads);

        db.Branches.Add(new Branch { Id = Guid.NewGuid(), Name = "Shop", Code = "shop" });
        await db.SaveChangesAsync();
        await cache.GetOrLoadAsync("k", Load);
        Assert.Equal(2, loads);
    }

    private sealed class ProbeDb(DbContextOptions<ProbeDb> options) : DbContext(options)
    {
        public DbSet<Organization> Organizations => Set<Organization>();
        public DbSet<Branch> Branches => Set<Branch>();

        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<Organization>().HasKey(o => o.Id);
            modelBuilder.Entity<Organization>().Ignore(o => o.Branches);
            modelBuilder.Entity<Branch>().HasKey(b => b.Id);
            modelBuilder.Entity<Branch>().Ignore(b => b.Organization);
        }
    }
}
