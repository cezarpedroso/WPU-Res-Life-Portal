using ClosedXML.Excel;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using RaDuty.Application;
using RaDuty.Domain;
using RaDuty.Infrastructure;

namespace RaDuty.Tests;

public sealed class DormRosterImportTests
{
    [Fact]
    public async Task Ai_reads_unusual_columns_and_apply_uses_previewed_extraction()
    {
        await using var db = new RaDutyDbContext(new DbContextOptionsBuilder<RaDutyDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var hall = new ResidenceHall { Name = "Eltse Hall" };
        var director = new User { SchoolEmail = "director@example.edu", FirstName = "Marisol", LastName = "Reyes", Role = HallRole.HallDirector };
        var room = new DormRoom { ResidenceHall = hall, SuiteNumber = "01", RoomLetter = "A" };
        db.AddRange(hall, director, room);
        await db.SaveChangesAsync();
        var current = new CurrentUserDto(director.Id, director.SchoolEmail, director.FirstName,
            director.LastName, null, null, director.Role, true, hall.Id, hall.Name);
        var config = AiConfiguration();
        var handler = new StubOpenRouterHandler();
        using var client = new HttpClient(handler);
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var service = new DormRosterImportService(db, new StubCurrentUserService(current), config,
            new StubHttpClientFactory(client), cache);
        var workbookBytes = UnusualWorkbookBytes();

        await using var previewStream = new MemoryStream(workbookBytes);
        var preview = await service.PreviewAsync(new DormRosterWorkbookUpload("odd.xlsx", previewStream.Length, previewStream), CancellationToken.None);
        Assert.True(preview.CanApply);
        Assert.Equal(1, preview.ResidentCount);
        Assert.Equal(1, preview.IgnoredRows);
        Assert.Equal(1, preview.AddedResidents);

        await using var applyStream = new MemoryStream(workbookBytes);
        var applied = await service.ApplyAsync(new DormRosterWorkbookUpload("odd.xlsx", applyStream.Length, applyStream), CancellationToken.None);
        Assert.True(applied.CanApply);
        Assert.Equal(1, handler.CallCount);
        Assert.Contains(await db.DormResidents.ToListAsync(), resident => resident.FirstName == "Priya" &&
            resident.LastName == "Patel" && resident.DormRoomId == room.Id && resident.SportOrActivity == "Basketball");
    }

    [Fact]
    public async Task Director_can_preview_and_apply_room_moves_from_the_eltse_workbook()
    {
        await using var db = new RaDutyDbContext(new DbContextOptionsBuilder<RaDutyDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options);
        var hall = new ResidenceHall { Name = "Eltse Hall" };
        var director = new User
        {
            SchoolEmail = "director@example.edu", FirstName = "Marisol", LastName = "Reyes",
            Role = HallRole.HallDirector
        };
        var roomA = new DormRoom { ResidenceHall = hall, SuiteNumber = "01", RoomLetter = "A" };
        var roomB = new DormRoom { ResidenceHall = hall, SuiteNumber = "01", RoomLetter = "B" };
        var alex = new DormResident { DormRoom = roomA, FirstName = "Alex", LastName = "Lee", SportOrActivity = "Soccer" };
        var former = new DormResident { DormRoom = roomB, FirstName = "Former", LastName = "Resident" };
        db.AddRange(hall, director, roomA, roomB, alex, former);
        await db.SaveChangesAsync();
        var current = new CurrentUserDto(director.Id, director.SchoolEmail, director.FirstName,
            director.LastName, null, null, director.Role, true, hall.Id, hall.Name);
        const string extracted = """{"rows":[{"row":1,"kind":"ignore","firstName":null,"lastName":null,"room":null,"activity":null},{"row":2,"kind":"resident","firstName":"Alex","lastName":"Lee","room":"ELTS-01B","activity":"Soccer"},{"row":3,"kind":"resident","firstName":"Priya","lastName":"Patel","room":"ELTS-01A","activity":"Basketball"},{"row":4,"kind":"other_hall","firstName":null,"lastName":null,"room":null,"activity":null}]}""";
        var handler = new StubOpenRouterHandler(extracted);
        using var client = new HttpClient(handler);
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var service = new DormRosterImportService(db, new StubCurrentUserService(current), AiConfiguration(),
            new StubHttpClientFactory(client), cache);
        var workbookBytes = WorkbookBytes();

        await using var previewStream = new MemoryStream(workbookBytes);
        var preview = await service.PreviewAsync(new DormRosterWorkbookUpload("residents.xlsx", previewStream.Length, previewStream), CancellationToken.None);

        Assert.True(preview.CanApply);
        Assert.Equal(2, preview.ResidentCount);
        Assert.Equal(2, preview.OccupiedRooms);
        Assert.Equal(1, preview.AddedResidents);
        Assert.Equal(1, preview.RemovedResidents);
        Assert.Equal(1, preview.MovedResidents);
        Assert.Equal(1, preview.IgnoredRows);
        Assert.Contains(preview.Changes, change => change.Type == "Moved" && change.FirstName == "Alex" && change.FromRoom == "ELTS-01A" && change.ToRoom == "ELTS-01B");

        await using var applyStream = new MemoryStream(workbookBytes);
        var applied = await service.ApplyAsync(new DormRosterWorkbookUpload("residents.xlsx", applyStream.Length, applyStream), CancellationToken.None);
        var residents = await db.DormResidents.OrderBy(resident => resident.LastName).ToListAsync();

        Assert.True(applied.CanApply);
        Assert.Equal(2, residents.Count);
        Assert.Equal(roomB.Id, residents.Single(resident => resident.Id == alex.Id).DormRoomId);
        Assert.Contains(residents, resident => resident.FirstName == "Priya" && resident.LastName == "Patel" && resident.DormRoomId == roomA.Id);
        Assert.DoesNotContain(residents, resident => resident.Id == former.Id);
        Assert.Contains(await db.AuditLogs.ToListAsync(), audit => audit.Action == "DORM_ROSTER_IMPORTED" && audit.ActorUserId == director.Id);
    }

    private static byte[] WorkbookBytes()
    {
        using var workbook = new XLWorkbook();
        var sheet = workbook.Worksheets.Add("Residents");
        sheet.Cell("A1").Value = "LastName";
        sheet.Cell("B1").Value = "FirstName";
        sheet.Cell("C1").Value = "Room";
        sheet.Cell("D1").Value = "Sport/Activity";
        sheet.Cell("A2").Value = "Lee";
        sheet.Cell("B2").Value = "Alex";
        sheet.Cell("C2").Value = "ELTS-01B";
        sheet.Cell("D2").Value = "Soccer";
        sheet.Cell("A3").Value = "Patel";
        sheet.Cell("B3").Value = "Priya";
        sheet.Cell("C3").Value = "ELTS-01A";
        sheet.Cell("D3").Value = "Basketball";
        sheet.Cell("A4").Value = "Other";
        sheet.Cell("B4").Value = "Hall";
        sheet.Cell("C4").Value = "MARK-101A";
        using var stream = new MemoryStream();
        workbook.SaveAs(stream);
        return stream.ToArray();
    }

    private static byte[] UnusualWorkbookBytes()
    {
        using var workbook = new XLWorkbook();
        var sheet = workbook.Worksheets.Add("Housing");
        sheet.Cell("A1").Value = "Student";
        sheet.Cell("B1").Value = "Bed assignment";
        sheet.Cell("C1").Value = "Team";
        sheet.Cell("A2").Value = "Patel, Priya";
        sheet.Cell("B2").Value = "Eltse 1A";
        sheet.Cell("C2").Value = "Basketball";
        sheet.Cell("A3").Value = "Other, Hall";
        sheet.Cell("B3").Value = "MARK-101A";
        using var stream = new MemoryStream();
        workbook.SaveAs(stream);
        return stream.ToArray();
    }

    private static IConfiguration AiConfiguration() => new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
    {
        ["OpenRouter:ApiKey"] = "test-key",
        ["OpenRouter:Model"] = "openai/gpt-4o-mini"
    }).Build();

    private sealed class StubOpenRouterHandler(string? extractedRows = null) : HttpMessageHandler
    {
        public int CallCount { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            CallCount++;
            Assert.Equal("Bearer", request.Headers.Authorization?.Scheme);
            Assert.Equal("test-key", request.Headers.Authorization?.Parameter);
            var body = await request.Content!.ReadAsStringAsync(cancellationToken);
            Assert.Contains("Priya", body);
            Assert.DoesNotContain("test-key", body);
            using var requestJson = System.Text.Json.JsonDocument.Parse(body);
            using var sheetJson = System.Text.Json.JsonDocument.Parse(requestJson.RootElement.GetProperty("messages")[1].GetProperty("content").GetString()!);
            Assert.False(sheetJson.RootElement.GetProperty("context")[0].TryGetProperty("Row", out _));
            const string unusualRows = """{"rows":[{"row":1,"kind":"ignore","firstName":null,"lastName":null,"room":null,"activity":null},{"row":2,"kind":"resident","firstName":"Priya","lastName":"Patel","room":"ELTS-01A","activity":"Basketball"},{"row":3,"kind":"other_hall","firstName":null,"lastName":null,"room":null,"activity":null},{"row":999,"kind":"ignore","firstName":null,"lastName":null,"room":null,"activity":null}]}""";
            var extracted = extractedRows ?? unusualRows;
            var response = System.Text.Json.JsonSerializer.Serialize(new { choices = new[] { new { finish_reason = "stop", message = new { content = extracted } } } });
            return new HttpResponseMessage(System.Net.HttpStatusCode.OK) { Content = new StringContent(response) };
        }
    }

    private sealed class StubHttpClientFactory(HttpClient client) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => client;
    }

    private sealed class StubCurrentUserService(CurrentUserDto current) : ICurrentUserService
    {
        public Task<CurrentUserDto> GetAsync(CancellationToken cancellationToken) => Task.FromResult(current);
    }
}
