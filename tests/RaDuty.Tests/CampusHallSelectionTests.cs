using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using RaDuty.Application;
using RaDuty.Domain;
using RaDuty.Infrastructure;

namespace RaDuty.Tests;

public sealed class CampusHallSelectionTests
{
    [Theory]
    [InlineData(HallRole.Admin)]
    [InlineData(HallRole.DeanOfStudents)]
    [InlineData(HallRole.AssistantDirectorOfResidenceLife)]
    public async Task Campus_roles_choose_a_hall_without_membership(HallRole role)
    {
        var options = new DbContextOptionsBuilder<RaDutyDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        await using var db = new RaDutyDbContext(options);
        var hall = new ResidenceHall { Name = "Eltse Hall" };
        var user = new User { SchoolEmail = "leader@wmpenn.edu", FirstName = "Campus", LastName = "Leader", Role = role };
        db.AddRange(hall, user, new ApplicationAccount
        {
            Id = user.Id, UserId = user.Id, User = user, UserName = user.SchoolEmail,
            Email = user.SchoolEmail, SecurityStamp = "stamp"
        });
        await db.SaveChangesAsync();
        var context = new HttpContextAccessor { HttpContext = new DefaultHttpContext() };
        var service = new CurrentUserService(db, new Identity(user.Id), context);

        var unselected = await service.GetSelectionAsync(CancellationToken.None);
        Assert.Equal(Guid.Empty, unselected.ResidenceHallId);
        Assert.Empty(unselected.ResidenceHallName);
        var required = await Assert.ThrowsAsync<AppException>(() => service.GetAsync(CancellationToken.None));
        Assert.Equal("HALL_SELECTION_REQUIRED", required.Code);

        context.HttpContext!.Request.Headers["X-Active-Residence-Hall"] = hall.Id.ToString();
        var selected = await service.GetAsync(CancellationToken.None);
        Assert.Equal(hall.Id, selected.ResidenceHallId);
        Assert.Equal("Eltse Hall", selected.ResidenceHallName);
        Assert.Empty(user.HallMemberships);
    }

    [Fact]
    public async Task Hall_staff_still_need_an_active_membership()
    {
        var options = new DbContextOptionsBuilder<RaDutyDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        await using var db = new RaDutyDbContext(options);
        var user = new User { SchoolEmail = "ra@wmpenn.edu", FirstName = "Resident", LastName = "Assistant", Role = HallRole.ResidentAssistant };
        db.AddRange(user, new ApplicationAccount
        {
            Id = user.Id, UserId = user.Id, User = user, UserName = user.SchoolEmail,
            Email = user.SchoolEmail, SecurityStamp = "stamp"
        });
        await db.SaveChangesAsync();
        var service = new CurrentUserService(db, new Identity(user.Id));

        var error = await Assert.ThrowsAsync<AppException>(() => service.GetSelectionAsync(CancellationToken.None));
        Assert.Equal("NO_ACTIVE_MEMBERSHIP", error.Code);
    }

    private sealed class Identity(Guid userId) : ICurrentIdentityAccessor
    {
        public CurrentIdentity GetRequired() => new(userId);
    }
}
