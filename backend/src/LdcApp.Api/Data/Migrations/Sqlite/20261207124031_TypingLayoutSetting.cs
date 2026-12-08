using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LdcApp.Api.Data.Migrations.Sqlite
{
    /// <inheritdoc />
    public partial class TypingLayoutSetting : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Layout",
                table: "TypingAttempts",
                type: "TEXT",
                maxLength: 10,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Layout",
                table: "TypingAttempts");
        }
    }
}
