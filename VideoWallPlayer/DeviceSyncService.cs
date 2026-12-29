using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32;
using VideoWall.Core;

namespace VideoWallPlayer;

internal sealed class DeviceSyncService : IDisposable
{
    private readonly ILogger _logger;
    private readonly HttpClient _httpClient;
    private readonly CancellationTokenSource _cts = new();
    private readonly SemaphoreSlim _syncLock = new(1, 1);
    private Task? _loopTask;
    private DeviceAgentConfig? _config;
    private DeviceAgentState _state = new();
    private bool _initialized;

    public DeviceSyncService(ILogger logger)
    {
        _logger = logger;
        var handler = new SocketsHttpHandler
        {
            ConnectTimeout = TimeSpan.FromSeconds(5),
        };
        _httpClient = new HttpClient(handler);
    }

    public event Action<bool>? SyncingChanged;
    public event Action<DeviceSyncResult>? SyncCompleted;

    public bool IsConfigured => _config != null &&
        !PlaybackOptions.IsOffline &&
        _config.OnlineSyncEnabled &&
        !string.IsNullOrWhiteSpace(_config.DeviceId) &&
        !string.IsNullOrWhiteSpace(_config.DeviceSecret) &&
        !string.IsNullOrWhiteSpace(_config.ApiBaseUrl);

    public void Initialize()
    {
        if (_initialized)
        {
            return;
        }

        LoadConfig();
        LoadState();
        _initialized = true;
    }

    public void Start(bool immediate = true)
    {
        Initialize();
        _loopTask = Task.Run(() => RunLoopAsync(immediate, _cts.Token));
    }

    public void Dispose()
    {
        _cts.Cancel();
        try
        {
            _loopTask?.Wait(TimeSpan.FromSeconds(2));
        }
        catch
        {
            // Ignore shutdown errors.
        }
        _httpClient.Dispose();
    }

    private void LoadConfig()
    {
        _config = DeviceAgentStore.LoadOrCreate(_logger);
        if (string.IsNullOrWhiteSpace(_config.DeviceId) || string.IsNullOrWhiteSpace(_config.DeviceSecret))
        {
            _logger.Warn($"Device agent config needs DeviceId/DeviceSecret at {ConfigPaths.DeviceAgentConfigPath}.");
        }
    }

    private void LoadState()
    {
        EnsureConfigDirectory();
        if (!File.Exists(ConfigPaths.DeviceAgentStatePath))
        {
            _state = new DeviceAgentState();
            return;
        }

        try
        {
            var json = File.ReadAllText(ConfigPaths.DeviceAgentStatePath);
            var state = JsonSerializer.Deserialize<DeviceAgentState>(json, JsonOptions);
            _state = state ?? new DeviceAgentState();
        }
        catch (Exception ex)
        {
            _logger.Warn($"Failed to read device agent state: {ex.Message}");
            _state = new DeviceAgentState();
        }
    }

    private void SaveState()
    {
        try
        {
            var json = JsonSerializer.Serialize(_state, JsonOptions);
            var tempPath = ConfigPaths.DeviceAgentStatePath + ".tmp";
            File.WriteAllText(tempPath, json);
            if (File.Exists(ConfigPaths.DeviceAgentStatePath))
            {
                File.Replace(tempPath, ConfigPaths.DeviceAgentStatePath, null);
            }
            else
            {
                File.Move(tempPath, ConfigPaths.DeviceAgentStatePath);
            }
        }
        catch (Exception ex)
        {
            _logger.Warn($"Failed to write device agent state: {ex.Message}");
        }
    }

    public async Task<DeviceSyncResult> SyncOnceAsync(CancellationToken token)
    {
        Initialize();
        await _syncLock.WaitAsync(token);
        try
        {
            SyncingChanged?.Invoke(true);
        }
        catch (Exception ex)
        {
            _logger.Warn($"SyncingChanged handler failed: {ex.Message}");
        }
        try
        {
            var result = await SyncOnceCoreAsync(token);
            try
            {
                SyncCompleted?.Invoke(result);
            }
            catch (Exception ex)
            {
                _logger.Warn($"SyncCompleted handler failed: {ex.Message}");
            }
            return result;
        }
        finally
        {
            try
            {
                SyncingChanged?.Invoke(false);
            }
            catch (Exception ex)
            {
                _logger.Warn($"SyncingChanged handler failed: {ex.Message}");
            }
            _syncLock.Release();
        }
    }

    private async Task RunLoopAsync(bool immediate, CancellationToken token)
    {
        if (immediate)
        {
            try
            {
                await SyncOnceAsync(token);
            }
            catch (Exception ex)
            {
                _logger.Warn($"Device sync failed: {ex.Message}");
            }
        }

        while (!token.IsCancellationRequested)
        {
            var interval = TimeSpan.FromMinutes(_config?.SyncIntervalMinutes ?? 60);
            try
            {
                await Task.Delay(interval, token);
            }
            catch (TaskCanceledException)
            {
                return;
            }

            try
            {
                await SyncOnceAsync(token);
            }
            catch (Exception ex)
            {
                _logger.Warn($"Device sync failed: {ex.Message}");
            }
        }
    }

    private async Task<DeviceSyncResult> SyncOnceCoreAsync(CancellationToken token)
    {
        if (_config == null)
        {
            return DeviceSyncResult.Skipped("Config not loaded");
        }

        if (PlaybackOptions.IsOffline)
        {
            return DeviceSyncResult.Skipped("Offline mode");
        }

        if (!_config.OnlineSyncEnabled)
        {
            return DeviceSyncResult.Skipped("Online sync disabled");
        }

        if (string.IsNullOrWhiteSpace(_config.DeviceId) || string.IsNullOrWhiteSpace(_config.DeviceSecret))
        {
            _logger.Warn("Device agent not configured (missing DeviceId/DeviceSecret).");
            return DeviceSyncResult.Skipped("Missing DeviceId/DeviceSecret");
        }

        if (string.IsNullOrWhiteSpace(_config.ApiBaseUrl))
        {
            _logger.Warn("Device agent not configured (missing ApiBaseUrl).");
            return DeviceSyncResult.Skipped("Missing ApiBaseUrl");
        }

        var request = new DeviceSyncRequest
        {
            Hostname = Environment.MachineName,
            AppVersion = typeof(DeviceSyncService).Assembly.GetName().Version?.ToString() ?? "unknown",
            DiskFreeBytes = GetDiskFreeBytes(_config.DownloadRoot),
            CurrentlyStoredVideoIds = new List<string>(_state.Videos.Keys),
            LastAppliedConfigHash = _state.LastAppliedConfigHash,
            HardwareId = TryGetHardwareId(),
        };

        var url = $"{_config.ApiBaseUrl.TrimEnd('/')}/device/sync";
        using var message = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = JsonContent.Create(request),
        };
        message.Headers.Add("x-device-id", _config.DeviceId);
        message.Headers.Add("x-device-secret", _config.DeviceSecret);

        HttpResponseMessage response;
        try
        {
            response = await _httpClient.SendAsync(message, token);
        }
        catch (Exception ex)
        {
            _logger.Warn($"Device sync failed: {ex.Message}");
            return DeviceSyncResult.Failed(ex.Message);
        }

        using (response)
        {
            if (!response.IsSuccessStatusCode)
            {
                var messageText = $"HTTP {(int)response.StatusCode}";
                _logger.Warn($"Device sync returned {(int)response.StatusCode}.");
                return DeviceSyncResult.Failed(messageText);
            }

            var syncResponse = await response.Content.ReadFromJsonAsync<DeviceSyncResponse>(JsonOptions, token);
            if (syncResponse == null)
            {
                return DeviceSyncResult.Failed("Empty response");
            }

            var appliedConfig = false;
            if (syncResponse.DesiredConfigJson.HasValue &&
                syncResponse.DesiredConfigJson.Value.ValueKind != JsonValueKind.Null &&
                syncResponse.DesiredConfigJson.Value.ValueKind != JsonValueKind.Undefined)
            {
                var configText = syncResponse.DesiredConfigJson.Value.GetRawText();
                WriteConfigAtomic(configText);
                _state.LastAppliedConfigHash = syncResponse.ConfigHash;
                SaveState();
                ApplyDownloadRootFromConfig(syncResponse.DesiredConfigJson.Value);
                appliedConfig = true;
            }

            var downloadsAttempted = 0;
            var downloadsSucceeded = 0;
            var downloadFailures = new List<string>();
            if (syncResponse.Videos != null && syncResponse.Videos.Count > 0)
            {
                foreach (var video in syncResponse.Videos)
                {
                    downloadsAttempted++;
                    var ok = await DownloadVideoAsync(video, token);
                    if (ok)
                    {
                        downloadsSucceeded++;
                    }
                    else
                    {
                        downloadFailures.Add(video.VideoId);
                    }
                }
            }

            SyncFallbackVideos();
            return DeviceSyncResult.Succeeded(appliedConfig, downloadsAttempted, downloadsSucceeded, downloadFailures);
        }
    }

    private async Task<bool> DownloadVideoAsync(DeviceSyncVideo video, CancellationToken token)
    {
        var downloadRoot = _config?.DownloadRoot ?? ConfigPaths.DefaultVideosRoot;
        Directory.CreateDirectory(downloadRoot);

        var extension = Path.GetExtension(video.Filename);
        if (string.IsNullOrWhiteSpace(extension))
        {
            extension = ".mp4";
        }

        var finalPath = Path.Combine(downloadRoot, $"{video.VideoId}{extension}");
        var tempPath = finalPath + ".download";
        var completed = false;

        try
        {
            if (File.Exists(tempPath))
            {
                File.Delete(tempPath);
            }
        }
        catch (Exception ex)
        {
            _logger.Warn($"Failed to remove stale temp file for {video.VideoId}: {ex.Message}");
            tempPath = finalPath + "." + Guid.NewGuid().ToString("N") + ".download";
        }

        if (File.Exists(finalPath))
        {
            var hash = await ComputeFileHashAsync(finalPath, token);
            if (string.Equals(hash, video.Sha256, StringComparison.OrdinalIgnoreCase))
            {
                _state.Videos[video.VideoId] = new StoredVideo
                {
                    Path = finalPath,
                    Sha256 = hash,
                    SizeBytes = video.SizeBytes,
                };
                SaveState();
                return true;
            }
        }

        try
        {
            var request = new HttpRequestMessage(HttpMethod.Get, video.DownloadUrl);
            request.Headers.Add("x-device-id", _config!.DeviceId);
            request.Headers.Add("x-device-secret", _config!.DeviceSecret);

            using var response = await _httpClient.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token);
            if (!response.IsSuccessStatusCode)
            {
                _logger.Warn($"Failed to download {video.VideoId}: {(int)response.StatusCode}");
                return false;
            }

            long total = 0;
            string? hash = null;

            await using (var stream = await response.Content.ReadAsStreamAsync(token))
            await using (var fileStream = new FileStream(tempPath, FileMode.Create, FileAccess.Write, FileShare.None, 1024 * 128, useAsync: true))
            using (var hasher = SHA256.Create())
            {
                var buffer = new byte[1024 * 128];
                int read;
                while ((read = await stream.ReadAsync(buffer, token)) > 0)
                {
                    total += read;
                    await fileStream.WriteAsync(buffer.AsMemory(0, read), token);
                    hasher.TransformBlock(buffer, 0, read, null, 0);
                }
                hasher.TransformFinalBlock(Array.Empty<byte>(), 0, 0);
                hash = Convert.ToHexString(hasher.Hash!).ToLowerInvariant();

                if (!string.Equals(hash, video.Sha256, StringComparison.OrdinalIgnoreCase))
                {
                    _logger.Warn($"Checksum mismatch for {video.VideoId}.");
                    return false;
                }

                fileStream.Flush(true);
            }

            if (hash == null)
            {
                _logger.Warn($"Download incomplete for {video.VideoId}.");
                return false;
            }

            for (var attempt = 0; attempt < 6; attempt++)
            {
                try
                {
                    if (File.Exists(finalPath))
                    {
                        File.Delete(finalPath);
                    }
                    File.Move(tempPath, finalPath);
                    completed = true;
                    _state.Videos[video.VideoId] = new StoredVideo
                    {
                        Path = finalPath,
                        Sha256 = hash,
                        SizeBytes = total,
                    };
                    SaveState();
                    return true;
                }
                catch (IOException ex) when (attempt < 5)
                {
                    _logger.Warn($"Finalize download retry {attempt + 1} for {video.VideoId}: {ex.Message}");
                    await Task.Delay(TimeSpan.FromMilliseconds(250 * (attempt + 1)), token);
                }
                catch (UnauthorizedAccessException ex) when (attempt < 5)
                {
                    _logger.Warn($"Finalize download retry {attempt + 1} for {video.VideoId}: {ex.Message}");
                    await Task.Delay(TimeSpan.FromMilliseconds(250 * (attempt + 1)), token);
                }
            }

            _logger.Warn($"Failed to finalize download for {video.VideoId} (file locked).");
            return false;
        }
        catch (Exception ex)
        {
            _logger.Warn($"Failed to download {video.VideoId}: {ex.Message}");
            return false;
        }
        finally
        {
            if (!completed && File.Exists(tempPath))
            {
                try
                {
                    File.Delete(tempPath);
                }
                catch (Exception ex)
                {
                    _logger.Warn($"Failed to clean up temp download for {video.VideoId}: {ex.Message}");
                }
            }
        }

    }

    private static long? GetDiskFreeBytes(string path)
    {
        try
        {
            var root = Path.GetPathRoot(path);
            if (string.IsNullOrWhiteSpace(root))
            {
                return null;
            }
            var drive = new DriveInfo(root);
            return drive.AvailableFreeSpace;
        }
        catch
        {
            return null;
        }
    }

    private static async Task<string> ComputeFileHashAsync(string path, CancellationToken token)
    {
        using var stream = File.OpenRead(path);
        using var hasher = SHA256.Create();
        var hash = await hasher.ComputeHashAsync(stream, token);
        return Convert.ToHexString(hash).ToLowerInvariant();
    }

    private static void WriteConfigAtomic(string json)
    {
        var directory = Path.GetDirectoryName(ConfigPaths.ConfigPath);
        if (!string.IsNullOrWhiteSpace(directory))
        {
            Directory.CreateDirectory(directory);
        }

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
    }

    private static void EnsureConfigDirectory()
    {
        var directory = Path.GetDirectoryName(ConfigPaths.DeviceAgentStatePath);
        if (!string.IsNullOrWhiteSpace(directory))
        {
            Directory.CreateDirectory(directory);
        }
    }

    private void SyncFallbackVideos()
    {
        try
        {
            var config = ConfigStore.LoadOrDefault(_logger);
            var fallbackIds = config.FallbackVideoIds?.Where(id => !string.IsNullOrWhiteSpace(id)).ToList() ?? new List<string>();
            if (fallbackIds.Count == 0)
            {
                return;
            }

            var fallbackFolder = config.FallbackFolder;
            if (string.IsNullOrWhiteSpace(fallbackFolder))
            {
                return;
            }

            var downloadRoot = _config?.DownloadRoot ?? ConfigPaths.DefaultVideosRoot;
            if (PathsEqual(downloadRoot, fallbackFolder))
            {
                return;
            }

            Directory.CreateDirectory(fallbackFolder);
            var fallbackSet = new HashSet<string>(fallbackIds, StringComparer.OrdinalIgnoreCase);

            foreach (var videoId in fallbackSet)
            {
                var source = ResolveStoredVideoPath(videoId, downloadRoot);
                if (string.IsNullOrWhiteSpace(source))
                {
                    continue;
                }

                var extension = Path.GetExtension(source);
                if (string.IsNullOrWhiteSpace(extension))
                {
                    extension = ".mp4";
                }

                var destination = Path.Combine(fallbackFolder, $"{videoId}{extension}");
                if (string.Equals(source, destination, StringComparison.OrdinalIgnoreCase))
                {
                    continue;
                }

                if (!File.Exists(destination))
                {
                    File.Copy(source, destination, true);
                }
            }

            foreach (var file in Directory.EnumerateFiles(fallbackFolder))
            {
                var name = Path.GetFileNameWithoutExtension(file);
                if (string.IsNullOrWhiteSpace(name))
                {
                    continue;
                }

                if (!fallbackSet.Contains(name) && _state.Videos.ContainsKey(name))
                {
                    try
                    {
                        File.Delete(file);
                    }
                    catch (Exception ex)
                    {
                        _logger.Warn($"Failed to remove stale fallback video '{file}': {ex.Message}");
                    }
                }
            }
        }
        catch (Exception ex)
        {
            _logger.Warn($"Failed to sync fallback videos: {ex.Message}");
        }
    }

    private string? ResolveStoredVideoPath(string videoId, string downloadRoot)
    {
        if (_state.Videos.TryGetValue(videoId, out var stored) && File.Exists(stored.Path))
        {
            return stored.Path;
        }

        if (!string.IsNullOrWhiteSpace(downloadRoot) && Directory.Exists(downloadRoot))
        {
            try
            {
                return Directory.EnumerateFiles(downloadRoot, $"{videoId}.*", SearchOption.TopDirectoryOnly)
                    .FirstOrDefault(path => !path.EndsWith(".download", StringComparison.OrdinalIgnoreCase));
            }
            catch
            {
                return null;
            }
        }

        return null;
    }

    private static bool PathsEqual(string left, string right)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(left) || string.IsNullOrWhiteSpace(right))
            {
                return false;
            }

            var leftFull = Path.GetFullPath(left.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar));
            var rightFull = Path.GetFullPath(right.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar));
            return string.Equals(leftFull, rightFull, StringComparison.OrdinalIgnoreCase);
        }
        catch
        {
            return false;
        }
    }

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
    };

    private void ApplyDownloadRootFromConfig(JsonElement configElement)
    {
        if (_config == null || !_config.SyncDownloadRootWithConfig)
        {
            return;
        }

        if (configElement.TryGetProperty("DefaultVideosRoot", out var rootElement) &&
            rootElement.ValueKind == JsonValueKind.String)
        {
            var root = rootElement.GetString();
            if (!string.IsNullOrWhiteSpace(root))
            {
                _config.DownloadRoot = root;
                DeviceAgentStore.TrySaveAtomic(_config, _logger, out _);
            }
        }
    }

    private sealed class DeviceAgentState
    {
        public string? LastAppliedConfigHash { get; set; }
        public Dictionary<string, StoredVideo> Videos { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    }

    private sealed class StoredVideo
    {
        public string Path { get; set; } = string.Empty;
        public string Sha256 { get; set; } = string.Empty;
        public long SizeBytes { get; set; }
    }

    private sealed class DeviceSyncRequest
    {
        public string Hostname { get; set; } = string.Empty;
        public string AppVersion { get; set; } = string.Empty;
        public long? DiskFreeBytes { get; set; }
        public List<string> CurrentlyStoredVideoIds { get; set; } = new();
        public string? LastAppliedConfigHash { get; set; }
        public string? CurrentActiveRule { get; set; }
        public string? HardwareId { get; set; }
    }

    private sealed class DeviceSyncResponse
    {
        public string ConfigHash { get; set; } = string.Empty;
        public JsonElement? DesiredConfigJson { get; set; }
        public List<DeviceSyncVideo> Videos { get; set; } = new();
    }

    private sealed class DeviceSyncVideo
    {
        public string VideoId { get; set; } = string.Empty;
        public string Filename { get; set; } = string.Empty;
        public long SizeBytes { get; set; }
        public string DownloadUrl { get; set; } = string.Empty;
        public string Sha256 { get; set; } = string.Empty;
    }

    internal sealed record DeviceSyncResult(
        bool Connected,
        bool AppliedConfig,
        int DownloadsAttempted,
        int DownloadsSucceeded,
        IReadOnlyList<string> DownloadFailures,
        string? ErrorMessage)
    {
        public static DeviceSyncResult Skipped(string reason) => new(
            Connected: false,
            AppliedConfig: false,
            DownloadsAttempted: 0,
            DownloadsSucceeded: 0,
            DownloadFailures: Array.Empty<string>(),
            ErrorMessage: reason);

        public static DeviceSyncResult Failed(string message) => new(
            Connected: false,
            AppliedConfig: false,
            DownloadsAttempted: 0,
            DownloadsSucceeded: 0,
            DownloadFailures: Array.Empty<string>(),
            ErrorMessage: message);

        public static DeviceSyncResult Succeeded(bool appliedConfig, int attempted, int succeeded, IReadOnlyList<string> failures) => new(
            Connected: true,
            AppliedConfig: appliedConfig,
            DownloadsAttempted: attempted,
            DownloadsSucceeded: succeeded,
            DownloadFailures: failures,
            ErrorMessage: null);
    }

    private static string? TryGetHardwareId()
    {
        // Best-effort hardware fingerprint to bind a device credential to one PC.
        // We hash the MachineGuid (stable per OS install) so the raw value isn't sent.
        try
        {
            var guidObj = Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Cryptography", "MachineGuid", null);
            var guid = guidObj as string;
            if (string.IsNullOrWhiteSpace(guid))
            {
                return null;
            }

            var bytes = System.Text.Encoding.UTF8.GetBytes($"machineGuid:{guid}");
            var hash = SHA256.HashData(bytes);
            return Convert.ToHexString(hash).ToLowerInvariant();
        }
        catch
        {
            return null;
        }
    }
}
