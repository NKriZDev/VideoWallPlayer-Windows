using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Threading;
using LibVLCSharp.Shared;
using LibVLCSharp.WPF;
using VideoWall.Core;

namespace VideoWallPlayer;

internal sealed class PlaybackController : IDisposable
{
    private readonly VideoView _videoView;
    private readonly ILogger _logger;
    private readonly FolderScanCache _folderCache;
    private readonly DispatcherTimer _tickTimer;
    private readonly DispatcherTimer _watchdogTimer;
    private readonly DispatcherTimer _initRetryTimer;
    private readonly object _playbackLock = new();
    private readonly Random _random = new();
    private readonly TimeSpan _cacheRefresh = TimeSpan.FromSeconds(30);

    private VideoWallConfig _config = new();
    private LibVLC? _libVlc;
    private MediaPlayer? _mediaPlayer;
    private Media? _currentMedia;
    private Queue<string> _playlist = new();
    private string? _currentFile;
    private string? _activeRuleKey;
    private string? _activeFolder;
    private List<string>? _activeVideoIds;
    private OrderMode _activeOrder;
    private int _consecutiveErrors;
    private DateTime _lastConfigWriteUtc;
    private long _lastPositionMs;
    private DateTime _lastPositionChangeUtc;
    private int _watchdogRestarts;
    private DateTime _watchdogWindowUtc;
    private bool _syncPaused;
    private bool _initialized;
    private bool _disposing;
    private int _transitionInProgress;

    public PlaybackController(VideoView videoView, ILogger logger)
    {
        _videoView = videoView;
        _logger = logger;
        _folderCache = new FolderScanCache(_cacheRefresh, _logger);

        _tickTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(5),
        };
        _tickTimer.Tick += (_, _) =>
        {
            try
            {
                Tick();
            }
            catch (Exception ex)
            {
                _logger.Error($"Tick failure: {ex.Message}");
            }
        };

        _watchdogTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(10),
        };
        _watchdogTimer.Tick += (_, _) =>
        {
            try
            {
                WatchdogTick();
            }
            catch (Exception ex)
            {
                _logger.Error($"Watchdog failure: {ex.Message}");
            }
        };

        _initRetryTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(5),
        };
        _initRetryTimer.Tick += (_, _) => TryInitializeOnce();
    }

    public void Start()
    {
        _logger.Info("VideoWallPlayer starting.");
        TryInitializeOnce();
        _tickTimer.Start();
        _watchdogTimer.Start();
    }

    public void Dispose()
    {
        _disposing = true;
        _initRetryTimer.Stop();
        _tickTimer.Stop();
        _watchdogTimer.Stop();
        _logger.Info("VideoWallPlayer stopping.");

        lock (_playbackLock)
        {
            if (_mediaPlayer != null)
            {
                _mediaPlayer.EndReached -= OnEndReached;
                _mediaPlayer.EncounteredError -= OnEncounteredError;
                _mediaPlayer.Playing -= OnPlaying;
            }

            _currentMedia?.Dispose();
            _mediaPlayer?.Dispose();
            _libVlc?.Dispose();
        }
    }

    private void InitializeLibVlc()
    {
        var libVlcPath = ResolveLibVlcPath();
        if (string.IsNullOrWhiteSpace(libVlcPath))
        {
            throw new InvalidOperationException("libvlc.dll not found. Ensure the libvlc folder is installed.");
        }

        var pluginPath = Path.Combine(libVlcPath, "plugins");
        if (!Directory.Exists(pluginPath))
        {
            throw new InvalidOperationException($"LibVLC plugins folder not found: {pluginPath}");
        }

        Environment.SetEnvironmentVariable("VLC_LIB_PATH", libVlcPath);
        Environment.SetEnvironmentVariable("VLC_PLUGIN_PATH", pluginPath);
        PrependProcessPath(libVlcPath);
        TrySetDllDirectory(libVlcPath);
        Core.Initialize(libVlcPath);
        _logger.Info($"LibVLC initialized from '{libVlcPath}'. Plugins='{pluginPath}'.");
        _libVlc = new LibVLC(
            "--no-video-title-show",
            "--no-osd",
            "--no-sub-autodetect-file",
            "--quiet",
            "--avcodec-hw=none");
        _mediaPlayer = new MediaPlayer(_libVlc);
        _mediaPlayer.EndReached += OnEndReached;
        _mediaPlayer.EncounteredError += OnEncounteredError;
        _mediaPlayer.Playing += OnPlaying;
        _videoView.MediaPlayer = _mediaPlayer;
    }

    private string? ResolveLibVlcPath()
    {
        try
        {
            var baseDir = AppContext.BaseDirectory;
            var candidates = Environment.Is64BitProcess
                ? new[]
                {
                    Path.Combine(baseDir, "libvlc", "win-x64"),
                    Path.Combine(baseDir, "libvlc"),
                    baseDir,
                }
                : new[]
                {
                    Path.Combine(baseDir, "libvlc", "win-x86"),
                    Path.Combine(baseDir, "libvlc"),
                    baseDir,
                };

            foreach (var candidate in candidates)
            {
                if (string.IsNullOrWhiteSpace(candidate))
                {
                    continue;
                }
                var dllPath = Path.Combine(candidate, "libvlc.dll");
                if (File.Exists(dllPath))
                {
                    return candidate;
                }
            }
        }
        catch (Exception ex)
        {
            _logger.Warn($"Failed to resolve LibVLC path: {ex.Message}");
        }

        return null;
    }

    private static void PrependProcessPath(string path)
    {
        try
        {
            var current = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
            if (!current.Contains(path, StringComparison.OrdinalIgnoreCase))
            {
                Environment.SetEnvironmentVariable("PATH", $"{path};{current}");
            }
        }
        catch
        {
            // Ignore PATH update failures.
        }
    }

    private static void TrySetDllDirectory(string path)
    {
        try
        {
            SetDllDirectory(path);
        }
        catch
        {
            // Ignore DLL directory update failures.
        }
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetDllDirectory(string lpPathName);

    private void TryInitializeOnce()
    {
        if (_initialized)
        {
            return;
        }

        try
        {
            if (!Environment.Is64BitProcess)
            {
                throw new InvalidOperationException("VideoWallPlayer requires a 64-bit process.");
            }
            LoadConfig();
            InitializeLibVlc();
            ApplyAudioSetting();
            EvaluateSchedule(true);
            _initialized = true;
            _initRetryTimer.Stop();
        }
        catch (Exception ex)
        {
            _logger.Error($"Initialization failed: {ex.Message}");
            ShowBlackScreen();
            _initRetryTimer.Start();
        }
    }

    private void LoadConfig()
    {
        _config = ConfigStore.LoadOrDefault(_logger);
        _lastConfigWriteUtc = GetConfigWriteTimeUtc();
        _logger.Info($"Config loaded. Orientation={_config.Orientation}, AudioEnabled={_config.AudioEnabled}");
    }

    private DateTime GetConfigWriteTimeUtc()
    {
        try
        {
            if (File.Exists(ConfigPaths.ConfigPath))
            {
                return File.GetLastWriteTimeUtc(ConfigPaths.ConfigPath);
            }
        }
        catch
        {
            // Ignore config timestamp issues.
        }

        return DateTime.MinValue;
    }

    private void Tick()
    {
        if (_syncPaused)
        {
            return;
        }

        ReloadConfigIfChanged();
        EvaluateSchedule(false);

        if (_mediaPlayer == null)
        {
            return;
        }

        if (!_mediaPlayer.IsPlaying)
        {
            TryPlayNext(false);
        }
    }

    private void ReloadConfigIfChanged()
    {
        var writeTime = GetConfigWriteTimeUtc();
        if (writeTime <= _lastConfigWriteUtc)
        {
            return;
        }

        _logger.Info("Config change detected, reloading.");
        LoadConfig();
        ApplyAudioSetting();
        _activeRuleKey = null;
        _playlist.Clear();
    }

    private void EvaluateSchedule(bool forceLog)
    {
        var match = ScheduleLogic.Match(_config, DateTime.Now, _logger);
        var rule = match.Rule;
        var isEvent = match.IsEvent;
        var videoKey = rule?.VideoIds != null && rule.VideoIds.Count > 0 ? $"|videos={rule.VideoIds.Count}:{string.Join(",", rule.VideoIds)}" : string.Empty;
        var key = rule == null ? "fallback" : $"{(isEvent ? "event" : "normal")}:{rule.Name}|{rule.FolderPath}|{rule.StartTime}-{rule.EndTime}|{rule.OrderMode}{videoKey}";

        if (!forceLog && key == _activeRuleKey)
        {
            return;
        }

        _activeRuleKey = key;
        if (rule == null)
        {
            _logger.Info("Schedule match: none, using fallback.");
        }
        else
        {
            _logger.Info($"Schedule match: {(isEvent ? "event" : "normal")} '{rule.Name}' -> {rule.FolderPath}");
        }

        _activeFolder = rule?.FolderPath;
        _activeVideoIds = rule?.VideoIds != null && rule.VideoIds.Count > 0 ? rule.VideoIds : null;
        _activeOrder = rule?.OrderMode ?? OrderMode.RandomShuffle;
        if (_activeVideoIds != null && _activeVideoIds.Count > 0)
        {
            _logger.Info($"Rule video filter enabled ({_activeVideoIds.Count} ids).");
        }
        else if (rule != null)
        {
            _logger.Warn("Rule has no VideoIds; playing from folder scan.");
        }
        _playlist.Clear();
        _consecutiveErrors = 0;

        TryPlayNext(true);
    }

    private void ApplyAudioSetting()
    {
        if (_mediaPlayer == null)
        {
            return;
        }

        _mediaPlayer.Mute = !_config.AudioEnabled;
    }

    private void OnEndReached(object? sender, EventArgs e)
    {
        try
        {
            _consecutiveErrors = 0;
            RequestNextPlayback(false);
        }
        catch (Exception ex)
        {
            _logger.Error($"EndReached handler failed: {ex.Message}");
        }
    }

    private void OnEncounteredError(object? sender, EventArgs e)
    {
        try
        {
            _logger.Error($"Playback error for '{_currentFile ?? "unknown"}'.");
            _consecutiveErrors++;
            if (_consecutiveErrors >= 3 && !string.Equals(_activeFolder, _config.FallbackFolder, StringComparison.OrdinalIgnoreCase))
            {
                _logger.Warn("Too many playback errors, switching to fallback folder.");
                _activeFolder = _config.FallbackFolder;
                _activeVideoIds = null;
                _activeOrder = OrderMode.RandomShuffle;
                _playlist.Clear();
                _consecutiveErrors = 0;
            }

            RequestNextPlayback(false);
        }
        catch (Exception ex)
        {
            _logger.Error($"EncounteredError handler failed: {ex.Message}");
        }
    }

    private void OnPlaying(object? sender, EventArgs e)
    {
        try
        {
            _lastPositionMs = 0;
            _lastPositionChangeUtc = DateTime.UtcNow;
        }
        catch (Exception ex)
        {
            _logger.Error($"Playing handler failed: {ex.Message}");
        }
    }

    private bool TryPlayNext(bool forceRescan)
    {
        if (_mediaPlayer == null || _libVlc == null)
        {
            return false;
        }
        if (_disposing)
        {
            return false;
        }

        if (Interlocked.Exchange(ref _transitionInProgress, 1) == 1)
        {
            return false;
        }

        try
        {
            var folder = _activeFolder;
            var activeIds = _activeVideoIds;
            if (activeIds != null && activeIds.Count > 0)
            {
                folder = _config.DefaultVideosRoot;
            }

            if (string.IsNullOrWhiteSpace(folder))
            {
                folder = _config.FallbackFolder;
            }

            var found = activeIds != null && activeIds.Count > 0
                ? TryGetNextFileFromIds(folder, activeIds, _activeOrder, forceRescan, out var nextFile)
                : TryGetNextFile(folder, _activeOrder, forceRescan, out nextFile);

            if (!found)
            {
                if (!string.Equals(folder, _config.FallbackFolder, StringComparison.OrdinalIgnoreCase))
                {
                    _logger.Warn($"Active folder unavailable, switching to fallback '{_config.FallbackFolder}'.");
                    _activeFolder = _config.FallbackFolder;
                    _activeVideoIds = null;
                    _activeOrder = OrderMode.RandomShuffle;
                    _playlist.Clear();
                    return TryPlayNext(true);
                }

                ShowBlackScreen();
                return false;
            }

            PlayFile(nextFile);
            return true;
        }
        finally
        {
            Interlocked.Exchange(ref _transitionInProgress, 0);
        }
    }

    private bool TryGetNextFileFromIds(string folder, List<string> videoIds, OrderMode orderMode, bool forceRescan, out string nextFile)
    {
        nextFile = string.Empty;
        if (forceRescan)
        {
            _playlist.Clear();
        }
        if (_playlist.Count == 0)
        {
            var files = ResolveVideoIdFiles(folder, videoIds);
            if (files.Length == 0)
            {
                _logger.Warn($"No matching videos in '{folder}'.");
                return false;
            }

            var ordered = orderMode == OrderMode.Alphabetical
                ? files.OrderBy(path => path, StringComparer.OrdinalIgnoreCase).ToArray()
                : Shuffle(files);

            _playlist = new Queue<string>(ordered);
            _logger.Info($"Playlist loaded from selected videos ({ordered.Length} files).");
        }

        if (_playlist.Count == 0)
        {
            return false;
        }

        nextFile = _playlist.Dequeue();
        return true;
    }

    private string[] ResolveVideoIdFiles(string folder, List<string> videoIds)
    {
        var results = new List<string>();
        foreach (var id in videoIds)
        {
            if (string.IsNullOrWhiteSpace(id))
            {
                continue;
            }

            try
            {
                var match = Directory.EnumerateFiles(folder, $"{id}.*", SearchOption.TopDirectoryOnly)
                    .FirstOrDefault(path => !path.EndsWith(".download", StringComparison.OrdinalIgnoreCase));
                if (!string.IsNullOrWhiteSpace(match))
                {
                    results.Add(match);
                }
                else
                {
                    _logger.Warn($"Missing video '{id}' in '{folder}'.");
                }
            }
            catch (Exception ex)
            {
                _logger.Warn($"Failed to resolve video '{id}' in '{folder}': {ex.Message}");
            }
        }

        return results.ToArray();
    }

    private bool TryGetNextFile(string folder, OrderMode orderMode, bool forceRescan, out string nextFile)
    {
        nextFile = string.Empty;
        if (_playlist.Count == 0)
        {
            var files = _folderCache.GetFiles(folder, forceRescan);
            if (files.Length == 0)
            {
                _logger.Warn($"No playable files in '{folder}'.");
                return false;
            }

            var ordered = orderMode == OrderMode.Alphabetical
                ? files.OrderBy(path => path, StringComparer.OrdinalIgnoreCase).ToArray()
                : Shuffle(files);

            _playlist = new Queue<string>(ordered);
            _logger.Info($"Playlist loaded from '{folder}' ({ordered.Length} files).");
        }

        if (_playlist.Count == 0)
        {
            return false;
        }

        nextFile = _playlist.Dequeue();
        return true;
    }

    private string[] Shuffle(string[] files)
    {
        var buffer = files.ToArray();
        for (var i = buffer.Length - 1; i > 0; i--)
        {
            var j = _random.Next(i + 1);
            (buffer[i], buffer[j]) = (buffer[j], buffer[i]);
        }

        return buffer;
    }

    private void PlayFile(string path)
    {
        if (_mediaPlayer == null || _libVlc == null)
        {
            return;
        }

        try
        {
            SetVideoVisibility(true);
            lock (_playbackLock)
            {
                _mediaPlayer.Stop();
                _currentMedia?.Dispose();
                _currentMedia = new Media(_libVlc, path, FromType.FromPath);
                _currentFile = path;
                _logger.Info($"Playing '{path}'.");
                _mediaPlayer.Play(_currentMedia);
            }
        }
        catch (Exception ex)
        {
            _logger.Error($"Failed to play '{path}': {ex.Message}");
            _consecutiveErrors++;
            RequestNextPlayback(false);
        }
    }

    private void ShowBlackScreen()
    {
        try
        {
            lock (_playbackLock)
            {
                _currentMedia?.Dispose();
                _currentMedia = null;
                _currentFile = null;
                _mediaPlayer?.Stop();
            }
        }
        catch
        {
            // Ignore errors stopping playback.
        }
        SetVideoVisibility(false);
    }

    private void RequestNextPlayback(bool forceRescan)
    {
        if (_disposing)
        {
            return;
        }

        _videoView.Dispatcher.InvokeAsync(() => TryPlayNext(forceRescan));
    }

    private void SetVideoVisibility(bool isVisible)
    {
        _videoView.Dispatcher.InvokeAsync(() =>
        {
            _videoView.Visibility = isVisible ? Visibility.Visible : Visibility.Collapsed;
        });
    }

    public void PauseForSync()
    {
        if (_syncPaused)
        {
            return;
        }

        _syncPaused = true;
        _playlist.Clear();
        try
        {
            _mediaPlayer?.Stop();
        }
        catch
        {
            // Ignore playback stop errors.
        }
    }

    public void ResumeAfterSync()
    {
        if (!_syncPaused)
        {
            return;
        }

        _syncPaused = false;
        _logger.Info("Sync complete, resuming playback.");
        LoadConfig();
        ApplyAudioSetting();
        _activeRuleKey = null;
        _playlist.Clear();
        _consecutiveErrors = 0;
        EvaluateSchedule(true);
    }

    private void WatchdogTick()
    {
        if (_syncPaused)
        {
            return;
        }

        if (_mediaPlayer == null)
        {
            return;
        }

        if (_mediaPlayer.IsPlaying)
        {
            try
            {
                var time = _mediaPlayer.Time;
                if (time != _lastPositionMs)
                {
                    _lastPositionMs = time;
                    _lastPositionChangeUtc = DateTime.UtcNow;
                    return;
                }

                if (_lastPositionChangeUtc != default &&
                    DateTime.UtcNow - _lastPositionChangeUtc > TimeSpan.FromSeconds(30))
                {
                    _logger.Warn("Watchdog detected stalled playback. Restarting engine.");
                    HandleWatchdogRestart();
                }
            }
            catch
            {
                // Ignore watchdog polling failures.
            }
        }
    }

    private void HandleWatchdogRestart()
    {
        var now = DateTime.UtcNow;
        if (_watchdogWindowUtc == default || now - _watchdogWindowUtc > TimeSpan.FromMinutes(5))
        {
            _watchdogWindowUtc = now;
            _watchdogRestarts = 0;
        }

        _watchdogRestarts++;
        if (_watchdogRestarts > 2)
        {
            _logger.Error("Watchdog restart limit reached, pausing playback.");
            ShowBlackScreen();
            _initialized = false;
            _initRetryTimer.Start();
            return;
        }

        RestartPlaybackEngine();
    }

    private void RestartPlaybackEngine()
    {
        try
        {
            lock (_playbackLock)
            {
                _mediaPlayer?.Dispose();
                _libVlc?.Dispose();
                InitializeLibVlc();
                ApplyAudioSetting();
                _playlist.Clear();
                TryPlayNext(true);
            }
        }
        catch (Exception ex)
        {
            _logger.Error($"Failed to restart playback engine: {ex.Message}");
            ShowBlackScreen();
            _initialized = false;
            _initRetryTimer.Start();
        }
    }
}
