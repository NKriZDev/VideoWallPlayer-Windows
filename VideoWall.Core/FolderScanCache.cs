using System;
using System.Collections.Generic;
using System.IO;

namespace VideoWall.Core;

public static class VideoFileScanner
{
    private static readonly HashSet<string> Extensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".mp4",
        ".mkv",
        ".mov",
        ".avi",
        ".wmv",
        ".webm",
    };

    public static string[] ScanFolder(string folderPath, ILogger logger)
    {
        if (string.IsNullOrWhiteSpace(folderPath))
        {
            return Array.Empty<string>();
        }

        try
        {
            if (!Directory.Exists(folderPath))
            {
                return Array.Empty<string>();
            }

            var files = new List<string>();
            foreach (var file in Directory.EnumerateFiles(folderPath))
            {
                var extension = Path.GetExtension(file);
                if (!string.IsNullOrEmpty(extension) && Extensions.Contains(extension))
                {
                    files.Add(file);
                }
            }

            return files.ToArray();
        }
        catch (Exception ex)
        {
            logger.Warn($"Failed to scan folder '{folderPath}': {ex.Message}");
            return Array.Empty<string>();
        }
    }
}

public sealed class FolderScanCache
{
    private sealed class CacheEntry
    {
        public DateTime LastScanUtc { get; set; }
        public string[] Files { get; set; } = Array.Empty<string>();
    }

    private readonly Dictionary<string, CacheEntry> _cache = new(StringComparer.OrdinalIgnoreCase);
    private readonly TimeSpan _refreshInterval;
    private readonly ILogger _logger;
    private readonly object _lock = new();

    public FolderScanCache(TimeSpan refreshInterval, ILogger logger)
    {
        _refreshInterval = refreshInterval;
        _logger = logger;
    }

    public string[] GetFiles(string folderPath, bool force = false)
    {
        if (string.IsNullOrWhiteSpace(folderPath))
        {
            return Array.Empty<string>();
        }

        lock (_lock)
        {
            if (!_cache.TryGetValue(folderPath, out var entry))
            {
                entry = new CacheEntry();
                _cache[folderPath] = entry;
            }

            var now = DateTime.UtcNow;
            if (!force && entry.LastScanUtc != default && now - entry.LastScanUtc < _refreshInterval)
            {
                return entry.Files;
            }

            var files = VideoFileScanner.ScanFolder(folderPath, _logger);
            entry.Files = files;
            entry.LastScanUtc = now;
            return files;
        }
    }

    public void Invalidate(string folderPath)
    {
        lock (_lock)
        {
            if (_cache.TryGetValue(folderPath, out var entry))
            {
                entry.LastScanUtc = default;
            }
        }
    }
}
