namespace VideoWall.Core;

public sealed class DeviceAgentConfig
{
    public string ApiBaseUrl { get; set; } = string.Empty;
    public string DeviceId { get; set; } = string.Empty;
    public string DeviceSecret { get; set; } = string.Empty;
    public bool OnlineSyncEnabled { get; set; } = true;
    public int SyncIntervalMinutes { get; set; } = 60;
    public string DownloadRoot { get; set; } = ConfigPaths.DefaultVideosRoot;
    public bool SyncDownloadRootWithConfig { get; set; } = true;
}
