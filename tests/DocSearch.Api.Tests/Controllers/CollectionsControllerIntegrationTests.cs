using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DocSearch.Api.Tests.Fixtures;
using DocSearch.Application.Models;
using Xunit;

namespace DocSearch.Api.Tests.Controllers;

[Trait("Category", "Integration")]
[Collection(ApiTestCollection.Name)]
public sealed class CollectionsControllerIntegrationTests(ApiTestFixture fixture)
{
    private static readonly JsonSerializerOptions _jsonOptions = ApiTestFixture.JsonOptions;

    [Fact]
    public async Task List_Collections_Filters_By_Name_And_Description_CaseInsensitive_And_Escapes_Wildcards()
    {
        using var factory = fixture.CreateFactory();
        var userId = Guid.NewGuid().ToString();
        var userEmail = $"colsearch_{Guid.NewGuid():N}@test.local";
        await fixture.SeedUserAsync(userId, userEmail);
        using var client = factory.CreateAuthenticatedClient(userId, userEmail, "User");

        var createRequests = new[]
        {
            new CreateCollectionRequest("Physics_101", "Classical Mechanics"),
            new CreateCollectionRequest("PhysicsX101", "Quantum Field Notes"),
            new CreateCollectionRequest("University Regulations", "راهنمای 100% آموزشی")
        };

        foreach (var req in createRequests)
        {
            var createResp = await client.PostAsJsonAsync("/api/v1/collections", req);
            Assert.Equal(HttpStatusCode.Created, createResp.StatusCode);
        }

        // Underscore must be treated literally, not as a single-char wildcard
        var byUnderscoreResp = await client.GetAsync("/api/v1/collections?q=physics_101");
        Assert.Equal(HttpStatusCode.OK, byUnderscoreResp.StatusCode);
        var byUnderscore = await byUnderscoreResp.Content.ReadFromJsonAsync<PagedCollectionsResponse>(_jsonOptions);
        Assert.NotNull(byUnderscore);
        Assert.Equal(1, byUnderscore.Total);
        Assert.Equal("Physics_101", byUnderscore.Items[0].Name);

        // Matches description case-insensitively
        var byDescriptionResp = await client.GetAsync("/api/v1/collections?q=classical");
        Assert.Equal(HttpStatusCode.OK, byDescriptionResp.StatusCode);
        var byDescription = await byDescriptionResp.Content.ReadFromJsonAsync<PagedCollectionsResponse>(_jsonOptions);
        Assert.NotNull(byDescription);
        Assert.Equal(1, byDescription.Total);
        Assert.Equal("Physics_101", byDescription.Items[0].Name);

        // Percent sign must be treated literally, not as a wildcard
        var byPercentResp = await client.GetAsync($"/api/v1/collections?q={Uri.EscapeDataString("100%")}");
        Assert.Equal(HttpStatusCode.OK, byPercentResp.StatusCode);
        var byPercent = await byPercentResp.Content.ReadFromJsonAsync<PagedCollectionsResponse>(_jsonOptions);
        Assert.NotNull(byPercent);
        Assert.Equal(1, byPercent.Total);
        Assert.Equal("University Regulations", byPercent.Items[0].Name);

        // Without q, all collections are returned
        var allResp = await client.GetAsync("/api/v1/collections");
        Assert.Equal(HttpStatusCode.OK, allResp.StatusCode);
        var all = await allResp.Content.ReadFromJsonAsync<PagedCollectionsResponse>(_jsonOptions);
        Assert.NotNull(all);
        Assert.Equal(3, all.Total);
    }
}
