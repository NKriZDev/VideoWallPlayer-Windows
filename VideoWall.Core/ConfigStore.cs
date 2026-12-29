using System;
using System.IO;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace VideoWall.Core;

public static class ConfigPaths
{
    public static string ConfigurationDirectory =>
        Environment.GetEnvironmentVariable("VIDEOWALL_CONFIG_DIR") is { Length: > 0 } directory
            ? Path.GetFullPath(directory)
            : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VideoWallPlayer");
    public static string ConfigPath => Path.Combine(ConfigurationDirectory, "VideoWallPlayer.json");
    public static string LogPath => Path.Combine(ConfigurationDirectory, "VideoWallPlayer.log");
    public static string DeviceAgentConfigPath => Path.Combine(ConfigurationDirectory, "DeviceAgent.json");
    public static string DeviceAgentStatePath => Path.Combine(ConfigurationDirectory, "DeviceAgentState.json");
    public const string DefaultVideosRoot = @"C:\videos";
}

public static class ConfigStore
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
        WriteIndented = true,
        Converters =
        {
            new JsonStringEnumConverter(),
        },
    };

    public static VideoWallConfig LoadOrDefault(ILogger logger)
    {
        try
        {
            if (!File.Exists(ConfigPaths.ConfigPath))
            {
                var fresh = new VideoWallConfig();
                if (!TrySaveAtomic(fresh, logger, out var error))
                {
                    logger.Warn($"Failed to create default config: {error}");
                }
                return fresh;
            }

            var json = File.ReadAllText(ConfigPaths.ConfigPath);
            var config = JsonSerializer.Deserialize<VideoWallConfig>(json, JsonOptions);
            return Normalize(config);
        }
        catch (Exception ex)
        {
            logger.Warn($"Failed to read config, using defaults: {ex.Message}");
            return new VideoWallConfig();
        }
    }

    public static bool TrySaveAtomic(VideoWallConfig config, ILogger logger, out string? error)
    {
        try
        {
            EnsureConfigDirectory();
            var json = JsonSerializer.Serialize(Normalize(config), JsonOptions);
            var tempPath = ConfigPaths.ConfigPath + ".tmp";
            File.WriteAllText(tempPath, json);

            if (File.Exists(ConfigPaths.ConfigPath))
            {
                File.Replace(tempPath, ConfigPaths.ConfigPath, null);
            }
            else
            {
                File.Move(tempPath, ConfigPaths.ConfigPath);
            }

            error = null;
            return true;
        }
        catch (Exception ex)
        {
            logger.Error($"Failed to write config: {ex.Message}");
            error = ex.Message;
            return false;
        }
    }

    private static void EnsureConfigDirectory()
    {
        var directory = Path.GetDirectoryName(ConfigPaths.ConfigPath);
        if (!string.IsNullOrWhiteSpace(directory))
        {
            Directory.CreateDirectory(directory);
        }
    }

    private static VideoWallConfig Normalize(VideoWallConfig? config)
    {
        var normalized = config ?? new VideoWallConfig();
        normalized.Schedules ??= new();
        normalized.Events ??= new();
        normalized.FallbackVideoIds ??= new();
        foreach (var rule in normalized.Schedules)
        {
            rule.VideoIds ??= new();
        }
        foreach (var rule in normalized.Events)
        {
            rule.VideoIds ??= new();
        }
        if (string.IsNullOrWhiteSpace(normalized.DefaultVideosRoot))
        {
            normalized.DefaultVideosRoot = ConfigPaths.DefaultVideosRoot;
        }

        if (string.IsNullOrWhiteSpace(normalized.FallbackFolder))
        {
            normalized.FallbackFolder = Path.Combine(normalized.DefaultVideosRoot, "fallback");
        }

        return normalized;
    }
}
