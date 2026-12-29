<div align="center">

![VideoWall Player — From schedules to screens.](docs/banner.svg)

**A standalone Windows video-wall player with scheduling, a config app, and optional web management.**

[![Windows](https://img.shields.io/badge/Windows-x64-38bdf8?style=flat-square)](#downloads)
[![NET](https://img.shields.io/badge/.NET-8-818cf8?style=flat-square)](#build)
[![Playback](https://img.shields.io/badge/Playback-LibVLC-34d399?style=flat-square)](#features)
[![Release](https://img.shields.io/github/v/release/NKriZDev/VideoWallPlayer-Windows?style=flat-square&label=download&color=38bdf8)](https://github.com/NKriZDev/VideoWallPlayer-Windows/releases/latest)

[**Download**](https://github.com/NKriZDev/VideoWallPlayer-Windows/releases/latest) · [Screenshots](#screenshots) · [Quick start](#quick-start) · [Build](#build) · [Web management](#optional-web-management)

</div>

---

## From schedules to screens

Play local video folders on a fullscreen Windows display. Set daily schedules, insert higher-priority events, choose a fallback playlist, and manage it all through a separate configuration app.

The Windows player starts directly. The optional web stack provides remote device configuration and media downloads when you choose to configure it.

## Features

| | Capability | Behavior |
| :---: | --- | --- |
| ▣ | **Fullscreen playback** | Borderless, topmost player on the primary display; cursor hides after inactivity. |
| ◷ | **Scheduled folders** | Time-of-day rules, including ranges crossing midnight. |
| ★ | **Priority events** | Events override normal schedules; first matching rule in list order wins. |
| ↺ | **Loop and fallback** | Alphabetical or shuffled playlists, plus fallback content. |
| ↔ | **Display options** | Portrait/landscape settings and optional audio; audio defaults to off. |
| ⇄ | **Optional device sync** | Poll a configured API for settings and assigned video downloads. |
| ◎ | **Recovery and logs** | Cached scans, rotating logs, and playback watchdog/retry logic. |

Recognized local extensions: **MP4, MKV, MOV, AVI, WMV, and WebM**. Scanning covers files directly inside the selected folder.

## Screenshots

The configuration previews use sample values. Web screenshots use an isolated demo backend. They do not show customer devices, credentials, or media.

| Windows configuration | Schedules and events |
| :---: | :---: |
| ![Configuration overview](docs/config-overview.png) | ![Schedules, events, and startup controls](docs/config-schedules.png) |
| **Web dashboard** | **Device management** |
| ![Dashboard with sample counts](docs/web-dashboard.png) | ![Device list with sample displays](docs/web-devices.png) |

## Downloads

Get the Windows x64 artifacts from [Releases](https://github.com/NKriZDev/VideoWallPlayer-Windows/releases/latest):

| Artifact | Use |
| --- | --- |
| **VideoWallSetup.exe** | Per-user installer for both Windows apps and the VLC runtime. |
| **VideoWallPlayer-Windows-x64.zip** | Portable bundle containing both apps, the VLC engine/plugins, and third-party notices. Extract the whole folder. |
| **VideoWallPlayer.exe** | Player update; keep the matching `libvlc/win-x64` folder beside it. |
| **VideoWallConfig.exe** | Self-contained configuration app. |

The Windows builds include their .NET runtime. A separate .NET installation is not needed to run them.

## Quick start

1. Install **VideoWallSetup.exe**, or extract the full portable ZIP.
2. Open **VideoWallConfig.exe**.
3. Choose your videos root and fallback folder, then add schedules and optional events.
4. Click **Save**, then launch **VideoWallPlayer.exe**.
5. Press **Esc** or **Alt+F4** to exit playback.

Keep the `libvlc/win-x64` folder beside the player EXE. For local-only playback, leave device-sync settings blank or run:

```powershell
.\VideoWallPlayer.exe --offline
```

For a resizable preview window, use `VideoWallPlayer.exe --windowed`.

## Settings and logs

By default, each Windows user has independent settings under:

```text
%LOCALAPPDATA%\VideoWallPlayer\
├── VideoWallPlayer.json     Player settings, schedules, and events
├── DeviceAgent.json         Optional device-sync settings
├── DeviceAgentState.json    Sync state
└── VideoWallPlayer.log      Rotating log
```

To select another settings folder, set **VIDEOWALL_CONFIG_DIR** before running either app:

```powershell
$env:VIDEOWALL_CONFIG_DIR = 'D:\DisplaySettings'
.\VideoWallConfig.exe
.\VideoWallPlayer.exe
```

Both apps must use the same settings directory. The default content root is `C:\videos`; choose another location in the config app if needed. Startup controls change the current user's Windows **Run** entry only when you use those controls.

## How scheduling works

1. The first enabled, matching **event** takes priority, when events are enabled.
2. Otherwise, the first enabled, matching **normal schedule** is selected.
3. When no rule matches, fallback content is used.

Ranges include their start and exclude their end. `22:00 → 06:00` crosses midnight. Equal endpoints represent an all-day range. `24:00` is accepted; `24:30` is not.

The config app rejects overlapping enabled normal schedules. Events may overlap; list order determines priority. **Test Now** reports the current match and available file count.

```json
{
  "DefaultVideosRoot": "C:\\videos",
  "FallbackFolder": "C:\\videos\\fallback",
  "AudioEnabled": false,
  "Orientation": "Landscape",
  "EventsEnabled": true,
  "Schedules": [
    {
      "Name": "Morning",
      "FolderPath": "C:\\videos\\morning",
      "StartTime": "06:00",
      "EndTime": "12:00",
      "Enabled": true,
      "OrderMode": "Alphabetical"
    }
  ],
  "Events": []
}
```

## Build

Install the **.NET 8 SDK** on Windows, then run:

```powershell
.\build-release.ps1
```

Outputs are in **publish/player** and **publish/config**. The build compresses the managed single-file runtime while keeping native VLC libraries and plugins external.

To compile the installer, stage both EXEs and the VLC directory in **publish/bundle/**, then compile **installer/VideoWallSetup.nsi** with NSIS 3. The installer uses a per-user program directory and creates ordinary application shortcuts.

## Optional web management

The **opt/** stack supplies a React manager and a Node API using Prisma/SQLite, account records, device configuration, uploads, thumbnails, and sync logs. The interface supports English and Persian.

API setup:

```sh
cd opt/videowall-api
npm install
cp .env.example .env
# Set your own JWT secret, database/storage paths, and account settings.
npm run prisma:generate
npm run prisma:migrate
npm run users -- add <username> <password> <tenantId>
npm run build
npm start
```

Web setup:

```sh
cd opt/videowall-web
npm ci
cp .env.example .env
# Set VITE_API_BASE_URL to your API.
npm run dev
```

Use `npm run build` for static hosting. Optional FFmpeg/ffprobe tools supply upload duration and thumbnail generation. See the [API README](opt/videowall-api/README.md) and [web README](opt/videowall-web/README.md) for additional setup.

The Windows bundle does not host the web stack. Online synchronization needs your configured API and device credentials.

## Project map

```text
VideoWallPlayer-Windows/
├── VideoWallPlayer/      Fullscreen WPF player and optional device sync
├── VideoWallConfig/      WPF configuration app
├── VideoWall.Core/       Shared scheduling, scanning, settings, and logging
├── opt/videowall-api/    Node / Prisma / SQLite API
├── opt/videowall-web/    React management interface
├── installer/           Standalone NSIS installer source
├── docs/                Banner and sample-data screenshots
└── build-release.ps1    Self-contained Windows publish commands
```

---

<div align="center"><sub>VideoWall Player · C# / WPF · LibVLC · React + Node management</sub></div>
