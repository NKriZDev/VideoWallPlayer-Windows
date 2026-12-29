using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Runtime.CompilerServices;
using VideoWall.Core;

namespace VideoWallConfig;

public sealed class ConfigViewModel : INotifyPropertyChanged
{
    private string _defaultVideosRoot = ConfigPaths.DefaultVideosRoot;
    private string _fallbackFolder = @"C:\videos\fallback";
    private bool _audioEnabled;
    private OrientationMode _orientation = OrientationMode.Portrait;
    private bool _eventsEnabled = true;
    private ScheduleRule? _selectedSchedule;
    private ScheduleRule? _selectedEvent;
    private string _testResult = string.Empty;
    private string _startupStatus = string.Empty;
    private string _deviceApiBaseUrl = string.Empty;
    private string _deviceId = string.Empty;
    private string _deviceSecret = string.Empty;
    private bool _deviceOnlineSyncEnabled = true;
    private int _deviceSyncIntervalMinutes = 60;
    private string _deviceDownloadRoot = ConfigPaths.DefaultVideosRoot;
    private bool _deviceSyncDownloadRootWithConfig = true;

    public string DefaultVideosRoot
    {
        get => _defaultVideosRoot;
        set => SetProperty(ref _defaultVideosRoot, value);
    }

    public string FallbackFolder
    {
        get => _fallbackFolder;
        set => SetProperty(ref _fallbackFolder, value);
    }

    public bool AudioEnabled
    {
        get => _audioEnabled;
        set => SetProperty(ref _audioEnabled, value);
    }

    public OrientationMode Orientation
    {
        get => _orientation;
        set => SetProperty(ref _orientation, value);
    }

    public bool EventsEnabled
    {
        get => _eventsEnabled;
        set => SetProperty(ref _eventsEnabled, value);
    }

    public ObservableCollection<ScheduleRule> Schedules { get; } = new();
    public ObservableCollection<ScheduleRule> Events { get; } = new();

    public ScheduleRule? SelectedSchedule
    {
        get => _selectedSchedule;
        set => SetProperty(ref _selectedSchedule, value);
    }

    public ScheduleRule? SelectedEvent
    {
        get => _selectedEvent;
        set => SetProperty(ref _selectedEvent, value);
    }

    public string TestResult
    {
        get => _testResult;
        set => SetProperty(ref _testResult, value);
    }

    public string StartupStatus
    {
        get => _startupStatus;
        set => SetProperty(ref _startupStatus, value);
    }

    public string DeviceApiBaseUrl
    {
        get => _deviceApiBaseUrl;
        set => SetProperty(ref _deviceApiBaseUrl, value);
    }

    public string DeviceId
    {
        get => _deviceId;
        set => SetProperty(ref _deviceId, value);
    }

    public string DeviceSecret
    {
        get => _deviceSecret;
        set => SetProperty(ref _deviceSecret, value);
    }

    public bool DeviceOnlineSyncEnabled
    {
        get => _deviceOnlineSyncEnabled;
        set => SetProperty(ref _deviceOnlineSyncEnabled, value);
    }

    public int DeviceSyncIntervalMinutes
    {
        get => _deviceSyncIntervalMinutes;
        set => SetProperty(ref _deviceSyncIntervalMinutes, value);
    }

    public string DeviceDownloadRoot
    {
        get => _deviceDownloadRoot;
        set => SetProperty(ref _deviceDownloadRoot, value);
    }

    public bool DeviceSyncDownloadRootWithConfig
    {
        get => _deviceSyncDownloadRootWithConfig;
        set => SetProperty(ref _deviceSyncDownloadRootWithConfig, value);
    }

    public event PropertyChangedEventHandler? PropertyChanged;

    private void SetProperty<T>(ref T field, T value, [CallerMemberName] string? name = null)
    {
        if (Equals(field, value))
        {
            return;
        }

        field = value;
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(name));
    }
}
