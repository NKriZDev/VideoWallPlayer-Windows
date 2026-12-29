# Video Wall API

## Setup

1) Install dependencies

```bash
npm install
```

2) Create `.env` from `.env.example` and update values.

3) Run migrations

```bash
npm run prisma:migrate
```

4) Start the API

```bash
npm run build
npm start
```

For development:

```bash
npm run dev
```

## User Management

`users.json` stores credentials (bcrypt hashes) and tenant quota.

```bash
npm run users -- add <username> <password> <tenantId> [quotaBytes] [deviceLimit]
npm run users -- remove <username>
npm run users -- passwd <username> <newPassword>
npm run users -- list
```

## Storage

Videos are stored in:

`/opt/videowall-api/storage/<tenantId>/videos/<videoId>.<ext>`

Thumbnails are stored in:

`/opt/videowall-api/storage/<tenantId>/thumbs/<videoId>.jpg`

## FFmpeg

Uploads use `ffprobe` to detect duration and `ffmpeg` to generate thumbnails. Configure `FFMPEG_PATH` and `FFPROBE_PATH` in `.env` (or ensure both are available on `PATH`). If they are missing, uploads will still succeed but duration/thumbnail may be unavailable.

## Nginx upload limits

If you proxy the API through nginx, you must allow large request bodies; otherwise nginx will reject uploads (typically `413`) and browsers often just show `failed to fetch`.

Add this in the API `server {}` block (or inside the `location / {}`):

```nginx
client_max_body_size 600m;
proxy_read_timeout 600s;
proxy_send_timeout 600s;
proxy_request_buffering off;
```

## Device Config

The API generates device-specific JSON config compatible with the Windows player.

Devices should write it to:

`%LOCALAPPDATA%\VideoWallPlayer\VideoWallPlayer.json`

If the Windows apps use `VIDEOWALL_CONFIG_DIR`, write the file in that selected directory instead.
