using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;
using VideoWall.Core;
using CoreConfig = VideoWall.Core.VideoWallConfig;

namespace VideoWallConfig;

public partial class MainWindow : Window
{
    private const string RunKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string RunValueName = "VideoWallPlayer";

    private readonly RollingFileLogger _logger;
    private readonly ConfigViewModel _viewModel;
    private readonly FolderScanCache _folderCache;
    private DeviceAgentConfig? _deviceAgentConfig;

    public MainWindow()
    {
        InitializeComponent();
        _logger = new RollingFileLogger(ConfigPaths.LogPath);
        _viewModel = new ConfigViewModel();
        _folderCache = new FolderScanCache(TimeSpan.FromSeconds(10), _logger);
        DataContext = _viewModel;
        if (PlaybackOptions.IsOffline)
        {
            DeviceSyncGroup.Visibility = Visibility.Collapsed;
        }
        Loaded += (_, _) => LoadConfig();
    }

    private void LoadConfig()
    {
        var config = ConfigStore.LoadOrDefault(_logger);
        _viewModel.DefaultVideosRoot = config.DefaultVideosRoot;
        _viewModel.FallbackFolder = config.FallbackFolder;
        _viewModel.AudioEnabled = config.AudioEnabled;
        _viewModel.Orientation = config.Orientation;
        _viewModel.EventsEnabled = config.EventsEnabled;

        _viewModel.Schedules.Clear();
        foreach (var rule in config.Schedules)
        {
            _viewModel.Schedules.Add(rule);
        }

        _viewModel.Events.Clear();
        foreach (var rule in config.Events)
        {
            _viewModel.Events.Add(rule);
        }

        UpdateStartupStatus();
        _viewModel.TestResult = string.Empty;

        _deviceAgentConfig = DeviceAgentStore.LoadOrCreate(_logger);
        _viewModel.DeviceApiBaseUrl = _deviceAgentConfig.ApiBaseUrl;
        _viewModel.DeviceId = _deviceAgentConfig.DeviceId;
        _viewModel.DeviceSecret = _deviceAgentConfig.DeviceSecret;
        _viewModel.DeviceOnlineSyncEnabled = _deviceAgentConfig.OnlineSyncEnabled;
        _viewModel.DeviceSyncIntervalMinutes = _deviceAgentConfig.SyncIntervalMinutes;
        _viewModel.DeviceDownloadRoot = _deviceAgentConfig.DownloadRoot;
        _viewModel.DeviceSyncDownloadRootWithConfig = _deviceAgentConfig.SyncDownloadRootWithConfig;
    }

    private CoreConfig BuildConfigFromView()
    {
        return new CoreConfig
        {
            DefaultVideosRoot = _viewModel.DefaultVideosRoot,
            FallbackFolder = _viewModel.FallbackFolder,
            AudioEnabled = _viewModel.AudioEnabled,
            Orientation = _viewModel.Orientation,
            EventsEnabled = _viewModel.EventsEnabled,
            Schedules = _viewModel.Schedules.ToList(),
            Events = _viewModel.Events.ToList(),
        };
    }

    private void OnSave(object sender, RoutedEventArgs e)
    {
        CommitEdits();
        var config = BuildConfigFromView();
        if (!ValidateConfig(config))
        {
            return;
        }

        if (!ConfigStore.TrySaveAtomic(config, _logger, out var error))
        {
            MessageBox.Show($"Failed to save configuration to {ConfigPaths.ConfigPath}. {error}", "VideoWall Config", MessageBoxButton.OK, MessageBoxImage.Error);
            return;
        }

        var agentConfig = BuildDeviceAgentConfigFromView(config);
        if (!DeviceAgentStore.TrySaveAtomic(agentConfig, _logger, out var agentError))
        {
            MessageBox.Show($"Saved player config, but failed to save device agent config: {agentError}", "VideoWall Config", MessageBoxButton.OK, MessageBoxImage.Warning);
            return;
        }

        MessageBox.Show($"Configuration saved to {ConfigPaths.ConfigPath}.", "VideoWall Config", MessageBoxButton.OK, MessageBoxImage.Information);
    }

    private void OnReload(object sender, RoutedEventArgs e)
    {
        LoadConfig();
    }

    private DeviceAgentConfig BuildDeviceAgentConfigFromView(CoreConfig playerConfig)
    {
        var downloadRoot = _viewModel.DeviceDownloadRoot;
        if (_viewModel.DeviceSyncDownloadRootWithConfig)
        {
            downloadRoot = playerConfig.DefaultVideosRoot;
        }

        var interval = _viewModel.DeviceSyncIntervalMinutes;
        if (interval <= 0)
        {
            interval = 60;
        }

        return new DeviceAgentConfig
        {
            ApiBaseUrl = _viewModel.DeviceApiBaseUrl,
            DeviceId = _viewModel.DeviceId,
            DeviceSecret = _viewModel.DeviceSecret,
            OnlineSyncEnabled = _viewModel.DeviceOnlineSyncEnabled && !PlaybackOptions.IsOffline,
            SyncIntervalMinutes = interval,
            DownloadRoot = downloadRoot,
            SyncDownloadRootWithConfig = _viewModel.DeviceSyncDownloadRootWithConfig,
        };
    }

    private bool ValidateConfig(CoreConfig config)
    {
        if (!ValidateTimes(config.Schedules, "normal schedules") || !ValidateTimes(config.Events, "events"))
        {
            return false;
        }

        if (HasOverlaps(config.Schedules))
        {
            MessageBox.Show("Normal schedules overlap. Adjust the time ranges or reorder them.", "Validation", MessageBoxButton.OK, MessageBoxImage.Warning);
            return false;
        }

        return true;
    }

    private bool ValidateTimes(IEnumerable<ScheduleRule> rules, string label)
    {
        foreach (var rule in rules)
        {
            if (!ScheduleLogic.TryParseTime(rule.StartTime, out _))
            {
                MessageBox.Show($"Invalid StartTime '{rule.StartTime}' in {label} for rule '{rule.Name}'.", "Validation", MessageBoxButton.OK, MessageBoxImage.Warning);
                return false;
            }

            if (!ScheduleLogic.TryParseTime(rule.EndTime, out _))
            {
                MessageBox.Show($"Invalid EndTime '{rule.EndTime}' in {label} for rule '{rule.Name}'.", "Validation", MessageBoxButton.OK, MessageBoxImage.Warning);
                return false;
            }
        }

        return true;
    }

    private bool HasOverlaps(IReadOnlyList<ScheduleRule> rules)
    {
        for (var i = 0; i < rules.Count; i++)
        {
            var left = rules[i];
            if (!left.Enabled)
            {
                continue;
            }

            for (var j = i + 1; j < rules.Count; j++)
            {
                var right = rules[j];
                if (!right.Enabled)
                {
                    continue;
                }

                if (ScheduleLogic.Overlaps(left, right, _logger))
                {
                    return true;
                }
            }
        }

        return false;
    }

    private void OnAddSchedule(object sender, RoutedEventArgs e)
    {
        _viewModel.Schedules.Add(new ScheduleRule
        {
            Name = "New Schedule",
            FolderPath = _viewModel.DefaultVideosRoot,
            StartTime = "08:00",
            EndTime = "12:00",
            Enabled = true,
            OrderMode = OrderMode.RandomShuffle,
        });
    }

    private void OnRemoveSchedule(object sender, RoutedEventArgs e)
    {
        if (_viewModel.SelectedSchedule != null)
        {
            _viewModel.Schedules.Remove(_viewModel.SelectedSchedule);
        }
    }

    private void OnMoveScheduleUp(object sender, RoutedEventArgs e)
    {
        MoveItemUp(_viewModel.Schedules, _viewModel.SelectedSchedule);
    }

    private void OnMoveScheduleDown(object sender, RoutedEventArgs e)
    {
        MoveItemDown(_viewModel.Schedules, _viewModel.SelectedSchedule);
    }

    private void OnAddEvent(object sender, RoutedEventArgs e)
    {
        _viewModel.Events.Add(new ScheduleRule
        {
            Name = "New Event",
            FolderPath = _viewModel.DefaultVideosRoot,
            StartTime = "10:00",
            EndTime = "11:00",
            Enabled = true,
            OrderMode = OrderMode.RandomShuffle,
        });
    }

    private void OnRemoveEvent(object sender, RoutedEventArgs e)
    {
        if (_viewModel.SelectedEvent != null)
        {
            _viewModel.Events.Remove(_viewModel.SelectedEvent);
        }
    }

    private void OnMoveEventUp(object sender, RoutedEventArgs e)
    {
        MoveItemUp(_viewModel.Events, _viewModel.SelectedEvent);
    }

    private void OnMoveEventDown(object sender, RoutedEventArgs e)
    {
        MoveItemDown(_viewModel.Events, _viewModel.SelectedEvent);
    }

    private void MoveItemUp<T>(IList<T> list, T? item)
    {
        if (item == null)
        {
            return;
        }

        var index = list.IndexOf(item);
        if (index <= 0)
        {
            return;
        }

        list.RemoveAt(index);
        list.Insert(index - 1, item);
    }

    private void MoveItemDown<T>(IList<T> list, T? item)
    {
        if (item == null)
        {
            return;
        }

        var index = list.IndexOf(item);
        if (index < 0 || index >= list.Count - 1)
        {
            return;
        }

        list.RemoveAt(index);
        list.Insert(index + 1, item);
    }

    private void OnTestMatch(object sender, RoutedEventArgs e)
    {
        CommitEdits();
        var config = BuildConfigFromView();
        if (!ValidateTimes(config.Schedules, "normal schedules") || !ValidateTimes(config.Events, "events"))
        {
            return;
        }

        var match = ScheduleLogic.Match(config, DateTime.Now, _logger);
        var label = match.Rule == null ? "Fallback" : match.IsEvent ? "Event" : "Normal";
        var ruleName = match.Rule?.Name ?? "None";

        var folder = match.Rule?.FolderPath ?? config.FallbackFolder;
        var files = _folderCache.GetFiles(folder, true);
        if (files.Length == 0 && !string.Equals(folder, config.FallbackFolder, StringComparison.OrdinalIgnoreCase))
        {
            folder = config.FallbackFolder;
            files = _folderCache.GetFiles(folder, true);
        }

        if (files.Length == 0)
        {
            _viewModel.TestResult = $"{label} '{ruleName}' -> no playable files. Black screen fallback.";
        }
        else
        {
            _viewModel.TestResult = $"{label} '{ruleName}' -> {folder} ({files.Length} files).";
        }
    }

    private void OnEnableStartup(object sender, RoutedEventArgs e)
    {
        var exePath = Path.Combine(AppContext.BaseDirectory, "VideoWallPlayer.exe");
        if (!File.Exists(exePath))
        {
            MessageBox.Show($"VideoWallPlayer.exe not found at '{exePath}'.", "Startup", MessageBoxButton.OK, MessageBoxImage.Warning);
            return;
        }

        using var key = Registry.CurrentUser.OpenSubKey(RunKeyPath, true) ?? Registry.CurrentUser.CreateSubKey(RunKeyPath);
        key?.SetValue(RunValueName, $"\"{exePath}\"");
        UpdateStartupStatus();
    }

    private void OnDisableStartup(object sender, RoutedEventArgs e)
    {
        using var key = Registry.CurrentUser.OpenSubKey(RunKeyPath, true);
        key?.DeleteValue(RunValueName, false);
        UpdateStartupStatus();
    }

    private void UpdateStartupStatus()
    {
        using var key = Registry.CurrentUser.OpenSubKey(RunKeyPath, false);
        var value = key?.GetValue(RunValueName)?.ToString();
        _viewModel.StartupStatus = string.IsNullOrWhiteSpace(value) ? "Startup: Disabled" : "Startup: Enabled";
    }

    private void CommitEdits()
    {
        CommitGridEdits(SchedulesGrid);
        CommitGridEdits(EventsGrid);
    }

    private static void CommitGridEdits(DataGrid grid)
    {
        if (grid == null)
        {
            return;
        }

        grid.CommitEdit(DataGridEditingUnit.Cell, true);
        grid.CommitEdit(DataGridEditingUnit.Row, true);
    }
}
