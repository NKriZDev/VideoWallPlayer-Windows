using System;
using System.Collections.Generic;

namespace VideoWall.Core;

public sealed class ScheduleMatch
{
    public ScheduleRule? Rule { get; init; }
    public bool IsEvent { get; init; }
    public int MatchingEvents { get; init; }
    public int MatchingNormal { get; init; }
}

public static class ScheduleLogic
{
    public static ScheduleMatch Match(VideoWallConfig config, DateTime now, ILogger logger)
    {
        var matchingEvents = 0;
        ScheduleRule? selectedEvent = null;

        if (config.EventsEnabled)
        {
            foreach (var rule in config.Events)
            {
                if (!rule.Enabled || !TryGetTimeRange(rule, logger, out var range))
                {
                    continue;
                }

                if (range.Contains(now.TimeOfDay))
                {
                    matchingEvents++;
                    if (selectedEvent == null)
                    {
                        selectedEvent = rule;
                    }
                }
            }
        }

        if (selectedEvent != null)
        {
            return new ScheduleMatch
            {
                Rule = selectedEvent,
                IsEvent = true,
                MatchingEvents = matchingEvents,
                MatchingNormal = 0,
            };
        }

        var matchingNormal = 0;
        ScheduleRule? selectedNormal = null;
        foreach (var rule in config.Schedules)
        {
            if (!rule.Enabled || !TryGetTimeRange(rule, logger, out var range))
            {
                continue;
            }

            if (range.Contains(now.TimeOfDay))
            {
                matchingNormal++;
                if (selectedNormal == null)
                {
                    selectedNormal = rule;
                }
            }
        }

        if (matchingNormal > 1)
        {
            logger.Warn($"Normal schedule overlap detected. Using first match in list order. Matches={matchingNormal}");
        }

        return new ScheduleMatch
        {
            Rule = selectedNormal,
            IsEvent = false,
            MatchingEvents = 0,
            MatchingNormal = matchingNormal,
        };
    }

    public static bool Overlaps(ScheduleRule left, ScheduleRule right, ILogger logger)
    {
        if (!TryGetTimeRange(left, logger, out var leftRange))
        {
            return false;
        }

        if (!TryGetTimeRange(right, logger, out var rightRange))
        {
            return false;
        }

        foreach (var leftSegment in leftRange.ToSegments())
        {
            foreach (var rightSegment in rightRange.ToSegments())
            {
                if (SegmentsOverlap(leftSegment, rightSegment))
                {
                    return true;
                }
            }
        }

        return false;
    }

    private static bool SegmentsOverlap(TimeSegment left, TimeSegment right)
        => left.Start < right.End && right.Start < left.End;

    private static bool TryGetTimeRange(ScheduleRule rule, ILogger logger, out TimeRange range)
    {
        if (!TryParseTime(rule.StartTime, out var start))
        {
            logger.Warn($"Invalid StartTime '{rule.StartTime}' for rule '{rule.Name}'.");
            range = default;
            return false;
        }

        if (!TryParseTime(rule.EndTime, out var end))
        {
            logger.Warn($"Invalid EndTime '{rule.EndTime}' for rule '{rule.Name}'.");
            range = default;
            return false;
        }

        range = new TimeRange(start, end);
        return true;
    }

    public static bool TryParseTime(string? text, out TimeSpan time)
    {
        time = default;
        if (string.IsNullOrWhiteSpace(text))
        {
            return false;
        }

        var parts = text.Split(':');
        if (parts.Length != 2)
        {
            return false;
        }

        if (!int.TryParse(parts[0], out var hours) || !int.TryParse(parts[1], out var minutes))
        {
            return false;
        }

        if (hours < 0 || hours > 24 || minutes < 0 || minutes > 59)
        {
            return false;
        }

        if (hours == 24 && minutes != 0)
        {
            return false;
        }

        time = new TimeSpan(hours, minutes, 0);
        return true;
    }
}

public readonly struct TimeRange
{
    public TimeSpan Start { get; }
    public TimeSpan End { get; }

    public TimeRange(TimeSpan start, TimeSpan end)
    {
        Start = start;
        End = end;
    }

    public bool Contains(TimeSpan time)
    {
        if (Start == End)
        {
            return true;
        }

        if (Start < End)
        {
            return time >= Start && time < End;
        }

        return time >= Start || time < End;
    }

    public IEnumerable<TimeSegment> ToSegments()
    {
        if (Start == End)
        {
            yield return new TimeSegment(TimeSpan.Zero, new TimeSpan(24, 0, 0));
            yield break;
        }

        if (Start < End)
        {
            yield return new TimeSegment(Start, End);
            yield break;
        }

        yield return new TimeSegment(Start, new TimeSpan(24, 0, 0));
        yield return new TimeSegment(TimeSpan.Zero, End);
    }
}

public readonly struct TimeSegment
{
    public TimeSpan Start { get; }
    public TimeSpan End { get; }

    public TimeSegment(TimeSpan start, TimeSpan end)
    {
        Start = start;
        End = end;
    }
}
