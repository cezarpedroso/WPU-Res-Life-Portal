using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RaDuty.Infrastructure.Migrations;

[DbContext(typeof(RaDutyDbContext))]
[Migration("20261203000000_UnassignCampusLeadersFromHalls")]
public partial class UnassignCampusLeadersFromHalls : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            UPDATE membership
            SET [IsActive] = CAST(0 AS bit)
            FROM [HallMemberships] AS membership
            INNER JOIN [Users] AS staff ON staff.Id = membership.UserId
            WHERE staff.Role IN (N'Admin', N'DeanOfStudents', N'AssistantDirectorOfResidenceLife');

            UPDATE account
            SET [SecurityStamp] = REPLACE(CONVERT(nvarchar(36), NEWID()), N'-', N'')
            FROM [AspNetUsers] AS account
            INNER JOIN [Users] AS staff ON staff.Id = account.UserId
            WHERE staff.Role IN (N'Admin', N'DeanOfStudents', N'AssistantDirectorOfResidenceLife');
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        // Previous hall assignments are intentionally not restored.
    }
}
