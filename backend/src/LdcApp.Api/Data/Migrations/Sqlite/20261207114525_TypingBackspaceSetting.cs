using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LdcApp.Api.Data.Migrations.Sqlite
{
    /// <inheritdoc />
    public partial class TypingBackspaceSetting : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Backspace",
                table: "TypingAttempts",
                type: "TEXT",
                maxLength: 8,
                nullable: false,
                defaultValue: "word"); // earlier attempts kept the RSSB rule
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Backspace",
                table: "TypingAttempts");
        }
    }
}
