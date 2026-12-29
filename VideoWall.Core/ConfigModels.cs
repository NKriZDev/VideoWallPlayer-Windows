using System;
using System.Collections.Generic;

namespace VideoWall.Core;

public enum OrderMode
{
    RandomShuffle = 0,
    Alphabetical = 1,
}

public enum OrientationMode
{
    Portrait = 0,
    Landscape = 1,
}

public sealed class ScheduleRule
{
    public string Name { get; set; } = string.Empty;
    public string FolderPath { get; set; } = string.Empty;
    public string StartTime { get; set; } = "00:00";
    public string EndTime { get; set; } = "23:59";
    public bool Enabled { get; set; } = true;
    public OrderMode OrderMode { get; set; } = OrderMode.RandomShuffle;
    public List<string> VideoIds { get; set; } = new();
}

public sealed class VideoWallConfig
{
    public string DefaultVideosRoot { get; set; } = @"C:\videos";
    public string FallbackFolder { get; set; } = @"C:\videos\fallback";
    public bool AudioEnabled { get; set; } = false;
    public OrientationMode Orientation { get; set; } = OrientationMode.Portrait;
    public bool EventsEnabled { get; set; } = true;
    public List<string> FallbackVideoIds { get; set; } = new();
    public List<ScheduleRule> Schedules { get; set; } = new();
    public List<ScheduleRule> Events { get; set; } = new();
}
