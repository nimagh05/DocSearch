using System.Runtime.CompilerServices;
using DocSearch.Application.Abstractions;
using DocSearch.Application.Options;
using DocSearch.Infrastructure.Ingestion;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace DocSearch.Infrastructure.Tests;

public sealed class IngestionWorkerTests
{
    [Fact]
    public async Task ExecuteAsync_WhenSkipStartupDbSeedingIsTrue_SkipsScopeAndDatabaseAccess()
    {
        var scopeFactory = new TrackingScopeFactory();
        var queue = new EmptyIngestionQueue();
        var options = Options.Create(new IngestionOptions { MaxConcurrentDocuments = 1, QueueCapacity = 10 });
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["SkipStartupDbSeeding"] = "true"
            })
            .Build();

        using var worker = new IngestionWorker(
            scopeFactory,
            queue,
            options,
            configuration,
            NullLogger<IngestionWorker>.Instance);

        await worker.StartAsync(CancellationToken.None);
        Assert.NotNull(worker.ExecuteTask);
        await worker.ExecuteTask;
        await worker.StopAsync(CancellationToken.None);

        Assert.Equal(0, scopeFactory.CreateScopeCallCount);
    }

    private sealed class TrackingScopeFactory : IServiceScopeFactory
    {
        private int _createScopeCallCount;

        public int CreateScopeCallCount => Volatile.Read(ref _createScopeCallCount);

        public IServiceScope CreateScope()
        {
            Interlocked.Increment(ref _createScopeCallCount);
            throw new InvalidOperationException("Database scope must not be created when SkipStartupDbSeeding is true.");
        }
    }

    private sealed class EmptyIngestionQueue : IIngestionQueue
    {
        public ValueTask EnqueueAsync(Guid documentId, CancellationToken ct) => ValueTask.CompletedTask;

        public async IAsyncEnumerable<Guid> DequeueAllAsync([EnumeratorCancellation] CancellationToken ct)
        {
            await Task.CompletedTask;
            yield break;
        }
    }
}
