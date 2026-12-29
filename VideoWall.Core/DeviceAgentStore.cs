using System;
using System.IO;
using System.Text.Json;

namespace VideoWall.Core;

public static class DeviceAgentStore
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
    };

    public static DeviceAgentConfig LoadOrCreate(ILogger logger)
    {
        EnsureDirectory();
        if (!File.Exists(ConfigPaths.DeviceAgentConfigPath))
        {
            var fresh = new DeviceAgentConfig();
            TrySaveAtomic(fresh, logger, out _);
            return fresh;
        }

        try
        {
            var json = File.ReadAllText(ConfigPaths.DeviceAgentConfigPath);
            var config = JsonSerializer.Deserialize<DeviceAgentConfig>(json, JsonOptions);
            return Normalize(config);
        }
        catch (Exception ex)
        {
            logger.Warn($"Failed to read device agent config: {ex.Message}");
            return new DeviceAgentConfig();
        }
    }

    public static bool TrySaveAtomic(DeviceAgentConfig config, ILogger logger, out string? error)
    {
        try
        {
            EnsureDirectory();
            var json = JsonSerializer.Serialize(Normalize(config), JsonOptions);
            var tempPath = ConfigPaths.DeviceAgentConfigPath + ".tmp";
            File.WriteAllText(tempPath, json);
            if (File.Exists(ConfigPaths.DeviceAgentConfigPath))
            {
                File.Replace(tempPath, ConfigPaths.DeviceAgentConfigPath, null);
            }
            else
            {
                File.Move(tempPath, ConfigPaths.DeviceAgentConfigPath);
            }

            error = null;
            return true;
        }
        catch (Exception ex)
        {
            logger.Error($"Failed to write device agent config: {ex.Message}");
            error = ex.Message;
            return false;
        }
    }

    private static DeviceAgentConfig Normalize(DeviceAgentConfig? config)
    {
        var normalized = config ?? new DeviceAgentConfig();
        if (string.IsNullOrWhiteSpace(normalized.DownloadRoot))
        {
            normalized.DownloadRoot = ConfigPaths.DefaultVideosRoot;
        }

        if (normalized.SyncIntervalMinutes <= 0)
        {
            normalized.SyncIntervalMinutes = 60;
        }

        if (string.IsNullOrWhiteSpace(normalized.ApiBaseUrl))
        {
            normalized.ApiBaseUrl = string.Empty;
        }

        return normalized;
    }

    private static void EnsureDirectory()
    {
        var directory = Path.GetDirectoryName(ConfigPaths.DeviceAgentConfigPath);
        if (!string.IsNullOrWhiteSpace(directory))
        {
            Directory.CreateDirectory(directory);
        }
    }
}
