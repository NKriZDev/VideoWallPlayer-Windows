using System;
using System.IO;
using System.Text;

namespace VideoWall.Core;

public interface ILogger
{
    void Info(string message);
    void Warn(string message);
    void Error(string message);
}

public sealed class RollingFileLogger : ILogger
{
    private readonly string _path;
    private readonly long _maxBytes;
    private readonly int _maxBackups;
    private readonly object _lock = new();

    public RollingFileLogger(string path, long maxBytes = 5 * 1024 * 1024, int maxBackups = 3)
    {
        _path = path;
        _maxBytes = maxBytes;
        _maxBackups = maxBackups;
        EnsureLogDirectory();
    }

    public void Info(string message) => Write("INFO", message);

    public void Warn(string message) => Write("WARN", message);

    public void Error(string message) => Write("ERROR", message);

    private void Write(string level, string message)
    {
        var line = $"{DateTime.Now:yyyy-MM-dd HH:mm:ss.fff} [{level}] {message}";
        lock (_lock)
        {
            try
            {
                EnsureLogDirectory();
                RotateIfNeeded();
                File.AppendAllText(_path, line + Environment.NewLine, Encoding.UTF8);
            }
            catch
            {
                // Swallow logging failures to keep the player running.
            }
        }
    }

    private void RotateIfNeeded()
    {
        if (!File.Exists(_path))
        {
            return;
        }

        var info = new FileInfo(_path);
        if (info.Length < _maxBytes)
        {
            return;
        }

        for (var i = _maxBackups - 1; i >= 1; i--)
        {
            var source = _path + "." + i;
            var dest = _path + "." + (i + 1);
            if (File.Exists(dest))
            {
                File.Delete(dest);
            }
            if (File.Exists(source))
            {
                File.Move(source, dest);
            }
        }

        var first = _path + ".1";
        if (File.Exists(first))
        {
            File.Delete(first);
        }
        File.Move(_path, first);
    }

    private void EnsureLogDirectory()
    {
        var directory = Path.GetDirectoryName(_path);
        if (!string.IsNullOrWhiteSpace(directory))
        {
            Directory.CreateDirectory(directory);
        }
    }
}
