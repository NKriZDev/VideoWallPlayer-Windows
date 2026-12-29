using System;
using System.ComponentModel;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Input;
using System.Windows.Threading;
using VideoWall.Core;

namespace VideoWallPlayer;

public partial class MainWindow : Window
{
    private readonly RollingFileLogger _logger;
    private readonly DispatcherTimer _cursorTimer;
    private PlaybackController? _controller;
    private DeviceSyncService? _deviceSync;
    private DateTime _lastMouseMoveUtc;
    private bool _cursorHidden;
    private bool _allowClose;
    private CancellationTokenSource? _startupCts;
    private TaskCompletionSource<bool>? _promptDecisionTcs;
    private bool _startedPlayback;
    private bool _showingBackgroundSync;
    private bool _blockPlaybackForDownloadPrompt;

    public MainWindow()
    {
        InitializeComponent();

        _logger = new RollingFileLogger(ConfigPaths.LogPath);
        _cursorTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromMilliseconds(200),
        };
        _cursorTimer.Tick += (_, _) => UpdateCursor();

        Loaded += OnLoaded;
        Closing += OnClosing;
        PreviewKeyDown += OnPreviewKeyDown;
        MouseMove += OnMouseMove;
        Application.Current.SessionEnding += OnSessionEnding;
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        WindowState = WindowState.Normal;
        var windowed = Environment.GetCommandLineArgs().Any(argument =>
            argument.Equals("--windowed", StringComparison.OrdinalIgnoreCase));
        if (windowed)
        {
            Width = 960;
            Height = 600;
            Left = Math.Max(0, (SystemParameters.WorkArea.Width - Width) / 2);
            Top = Math.Max(0, (SystemParameters.WorkArea.Height - Height) / 2);
            Topmost = false;
            ShowInTaskbar = true;
            WindowStyle = WindowStyle.SingleBorderWindow;
            ResizeMode = ResizeMode.CanResize;
            Title = "VideoWall Player - Preview";
            _allowClose = true;
        }
        else
        {
            Left = 0;
            Top = 0;
            Width = SystemParameters.PrimaryScreenWidth;
            Height = SystemParameters.PrimaryScreenHeight;
            Topmost = true;
        }

        Focus();
        Keyboard.Focus(this);

        _deviceSync = new DeviceSyncService(_logger);
        _deviceSync.Initialize();
        _deviceSync.SyncingChanged += OnSyncingChanged;
        _deviceSync.SyncCompleted += OnSyncCompleted;

        _startupCts = new CancellationTokenSource();
        DeviceSyncService.DeviceSyncResult? initialSyncResult = null;

        if (!PlaybackOptions.IsOffline && _deviceSync.IsConfigured)
        {
            initialSyncResult = await RunInitialSyncAsync(_startupCts.Token);
        }

        if (!_startedPlayback)
        {
            StartPlayback();
        }

        if (!PlaybackOptions.IsOffline)
        {
            // Continue syncing in the background after startup.
            var shouldSyncImmediately = initialSyncResult == null ||
                !initialSyncResult.Connected ||
                initialSyncResult.DownloadFailures.Count > 0;
            _deviceSync.Start(immediate: shouldSyncImmediately);
        }

        _lastMouseMoveUtc = DateTime.UtcNow;
        _cursorTimer.Start();
    }

    private async Task<DeviceSyncService.DeviceSyncResult?> RunInitialSyncAsync(CancellationToken token)
    {
        while (!token.IsCancellationRequested)
        {
            ShowStatus("Syncing…", showButtons: false);
            await Dispatcher.Yield(DispatcherPriority.Background);

            DeviceSyncService.DeviceSyncResult result;
            try
            {
                result = await _deviceSync!.SyncOnceAsync(token);
            }
            catch (Exception ex)
            {
                _logger.Warn($"Initial sync failed: {ex.Message}");
                HideStatus();
                return null;
            }

            if (!result.Connected)
            {
                // No connection: proceed with existing on-disk config/videos.
                HideStatus();
                return result;
            }

            if (result.DownloadFailures.Count > 0)
            {
                var failureCount = result.DownloadFailures.Count;
                var attempted = Math.Max(result.DownloadsAttempted, failureCount);
                ShowStatus($"Download failed ({failureCount}/{attempted}).", showButtons: true);
                var retry = await WaitForDecisionAsync(token);
                if (retry)
                {
                    continue;
                }

                HideStatus();
                return result;
            }

            HideStatus();
            return result;
        }

        return null;
    }

    private Task<bool> WaitForDecisionAsync(CancellationToken token)
    {
        _promptDecisionTcs = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        token.Register(() => _promptDecisionTcs.TrySetCanceled(token));
        return _promptDecisionTcs.Task;
    }

    private void ShowStatus(string message, bool showButtons, string? retryText = null, string? continueText = null)
    {
        StatusText.Text = message;
        if (retryText != null)
        {
            RetryButton.Content = retryText;
        }
        if (continueText != null)
        {
            ContinueButton.Content = continueText;
        }

        StatusButtons.Visibility = showButtons ? Visibility.Visible : Visibility.Collapsed;
        StatusOverlay.Visibility = Visibility.Visible;
        StatusOverlay.IsHitTestVisible = true;
    }

    private void HideStatus()
    {
        StatusOverlay.Visibility = Visibility.Collapsed;
        StatusButtons.Visibility = Visibility.Collapsed;
        StatusOverlay.IsHitTestVisible = false;
        _showingBackgroundSync = false;
        RetryButton.Content = "Retry";
        ContinueButton.Content = "Continue";
    }

    private void StartPlayback()
    {
        _controller = new PlaybackController(VideoView, _logger);
        _controller.Start();
        _startedPlayback = true;
    }

    private void OnRetryClick(object sender, RoutedEventArgs e)
    {
        _promptDecisionTcs?.TrySetResult(true);
    }

    private void OnContinueClick(object sender, RoutedEventArgs e)
    {
        _promptDecisionTcs?.TrySetResult(false);
    }

    private void OnSyncingChanged(bool syncing)
    {
        if (!_startedPlayback)
        {
            return;
        }

        Dispatcher.InvokeAsync(() =>
        {
            if (StatusButtons.Visibility == Visibility.Visible)
            {
                return;
            }

            if (syncing)
            {
                _showingBackgroundSync = true;
                _controller?.PauseForSync();
                ShowStatus("Syncing…", showButtons: false);
            }
            else
            {
                if (_showingBackgroundSync)
                {
                    HideStatus();
                }

                if (!_blockPlaybackForDownloadPrompt)
                {
                    _controller?.ResumeAfterSync();
                }
            }
        });
    }

    private void OnSyncCompleted(DeviceSyncService.DeviceSyncResult result)
    {
        if (!_startedPlayback)
        {
            return;
        }

        if (!result.Connected || result.DownloadFailures.Count == 0)
        {
            return;
        }

        Dispatcher.InvokeAsync(async () =>
        {
            if (StatusButtons.Visibility == Visibility.Visible)
            {
                return;
            }

            try
            {
                _blockPlaybackForDownloadPrompt = true;
                _controller?.PauseForSync();

                var token = _startupCts?.Token ?? CancellationToken.None;
                var current = result;
                while (current.Connected && current.DownloadFailures.Count > 0)
                {
                    var failureCount = current.DownloadFailures.Count;
                    var attempted = Math.Max(current.DownloadsAttempted, failureCount);
                    ShowStatus($"Download failed ({failureCount}/{attempted}).", showButtons: true);

                    var retry = await WaitForDecisionAsync(token);
                    if (!retry)
                    {
                        _blockPlaybackForDownloadPrompt = false;
                        HideStatus();
                        _controller?.ResumeAfterSync();
                        return;
                    }

                    ShowStatus("Syncing…", showButtons: false);
                    current = await _deviceSync!.SyncOnceAsync(token);
                }

                _blockPlaybackForDownloadPrompt = false;
                HideStatus();
                _controller?.ResumeAfterSync();
            }
            catch (OperationCanceledException)
            {
                // Ignore shutdown.
            }
        });
    }

    private void OnPreviewKeyDown(object sender, KeyEventArgs e)
    {
        if (e.Key == Key.Escape)
        {
            _allowClose = true;
            Close();
            e.Handled = true;
            return;
        }

        if (e.Key == Key.F4 && Keyboard.Modifiers.HasFlag(ModifierKeys.Alt))
        {
            _allowClose = true;
            Close();
            e.Handled = true;
        }
    }

    private void OnMouseMove(object sender, MouseEventArgs e)
    {
        _lastMouseMoveUtc = DateTime.UtcNow;
        if (_cursorHidden)
        {
            Mouse.OverrideCursor = null;
            _cursorHidden = false;
        }
    }

    private void UpdateCursor()
    {
        if (_cursorHidden)
        {
            return;
        }

        if (DateTime.UtcNow - _lastMouseMoveUtc > TimeSpan.FromSeconds(1))
        {
            Mouse.OverrideCursor = Cursors.None;
            _cursorHidden = true;
        }
    }

    private void OnSessionEnding(object? sender, SessionEndingCancelEventArgs e)
    {
        _allowClose = true;
    }

    private void OnClosing(object? sender, CancelEventArgs e)
    {
        if (!_allowClose)
        {
            e.Cancel = true;
            return;
        }

        _cursorTimer.Stop();
        _startupCts?.Cancel();
        _controller?.Dispose();
        _deviceSync?.Dispose();
    }
}
