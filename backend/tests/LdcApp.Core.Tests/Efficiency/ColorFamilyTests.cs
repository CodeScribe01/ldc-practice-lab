using LdcApp.Core.Efficiency;

namespace LdcApp.Core.Tests.Efficiency;

/// <summary>"Make it orange" must accept the colour that Word's and Excel's palettes call Orange, and only that family.</summary>
public class ColorFamilyTests
{
    [Theory]
    // Office 2013 standard colours, as named in both simulators' palettes.
    [InlineData("#C00000", "red")]
    [InlineData("#FF0000", "red")]
    [InlineData("#FFC000", "orange")]
    [InlineData("#FFFF00", "yellow")]
    [InlineData("#92D050", "green")]
    [InlineData("#00B050", "green")]
    [InlineData("#00B0F0", "blue")]
    [InlineData("#0070C0", "blue")]
    [InlineData("#7030A0", "purple")]
    // Highlighter colours.
    [InlineData("#00FF00", "green")]
    [InlineData("#808000", "yellow")]
    public void Office_standard_colours_belong_to_their_named_family(string hex, string family)
    {
        Assert.True(ColorFamily.Is(hex, family));
        foreach (string other in new[] { "red", "orange", "yellow", "green", "blue", "purple" }.Where(f => f != family))
        {
            Assert.False(ColorFamily.Is(hex, other), $"{hex} should not count as {other}");
        }
    }
}
