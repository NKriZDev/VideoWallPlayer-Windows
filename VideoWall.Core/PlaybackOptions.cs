namespace VideoWall.Core;

public static class PlaybackOptions
{
    public static bool IsOffline { get; } =
        Environment.GetCommandLineArgs().Any(argument => argument.Equals("--offline", StringComparison.OrdinalIgnoreCase)) ||
        Environment.GetEnvironmentVariable("VIDEOWALL_OFFLINE") is "1" or "true";
}
