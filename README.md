<p align="center">
  <img src="docs/assets/vibely-banner.svg" alt="Vibely — A calmer, private web messenger for messages, calls, and everyday plans" width="100%" />
</p>

<p align="center">
  <img src="docs/assets/tech-badges.svg" alt="Built with React 18, Vite 6, Tailwind CSS, Node.js 24, Express, MongoDB, Socket.IO, OpenPGP, LiveKit, and PWA support" width="95%" />
</p>

<p align="center">
  <a href="#screenshots">Screenshots</a> &nbsp;&middot;&nbsp;
  <a href="#features">Features</a> &nbsp;&middot;&nbsp;
  <a href="#architecture">Architecture</a> &nbsp;&middot;&nbsp;
  <a href="#security--privacy">Security</a> &nbsp;&middot;&nbsp;
  <a href="#quick-start">Quick Start</a> &nbsp;&middot;&nbsp;
  <a href="#production-deployment">Deployment</a> &nbsp;&middot;&nbsp;
  <a href="#testing--ci">Testing</a>
</p>

---

**Vibely** is an installable, production-oriented web messenger and calling platform built with React, Node.js, Socket.IO, MongoDB, and WebRTC. It brings real-time 1:1 and group messaging, encrypted audio/video calls, structured group plans with Smart Catch Up, customizable wallpapers, 24-hour status updates, and multi-device session controls into one cohesive light-and-dark interface.

The goal behind Vibely is straightforward: keep everyday conversations fast and responsive like a native app, avoid asking users to babysit encryption keys when switching devices, and stay honest about what is protected on the client versus what the backend needs in order to route traffic.

## Screenshots

### Desktop workspace — Light & Dark Grove themes

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screens/wallpaper-signature.png" alt="Vibely desktop chat in light Grove theme with custom signature wallpaper and group plan card" />
      <br />
      <sub><strong>Light Grove</strong> &mdash; Group thread, pinned plan card, and subtle pattern wallpaper</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screens/wallpaper-dark.png" alt="Vibely desktop chat in dark Grove theme with custom wallpaper and bottom navigation dock" />
      <br />
      <sub><strong>Dark Grove</strong> &mdash; Low-glare palette, floating dock, and per-chat wallpaper</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screens/wallpaper-editor-1440.png" alt="Chat wallpaper customization studio with patterns, colors, adjustments, and photo uploads" />
      <br />
      <sub><strong>Wallpaper Studio</strong> &mdash; Patterns, colors, intensity, blur, dimming, and photo crops</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screens/catch-up.png" alt="Smart Catch Up drawer showing a group plan time change, decision log, and direct question" />
      <br />
      <sub><strong>Smart Catch Up</strong> &mdash; Time changes, recorded decisions, and questions waiting on you</sub>
    </td>
  </tr>
</table>

### Mobile, calling, documents, and active devices

<table>
  <tr>
    <td width="25%" align="center">
      <img src="docs/screens/mobile-dark.png" alt="Mobile dark mode group conversation with RSVP plan card" />
      <br />
      <sub><strong>Mobile chat</strong></sub>
    </td>
    <td width="25%" align="center">
      <img src="docs/screens/group-details.png" alt="Group details drawer showing roles, invites, permissions, and shared media" />
      <br />
      <sub><strong>Group details</strong></sub>
    </td>
    <td width="25%" align="center">
      <img src="docs/screens/document-preview.png" alt="In-app PDF document preview viewer with paging and zoom" />
      <br />
      <sub><strong>Document viewer</strong></sub>
    </td>
    <td width="25%" align="center">
      <img src="docs/screens/status-viewer.png" alt="24-hour status viewer with view counts and progress bar" />
      <br />
      <sub><strong>24-hour status</strong></sub>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="44%" align="center">
      <img src="docs/screens/call-setup.png" alt="Pre-call lobby for checking camera, microphone, and relay routing before dialing" />
      <br />
      <sub><strong>Pre-call device check</strong> &mdash; Mic meter, camera preview, and route status</sub>
    </td>
    <td width="28%" align="center">
      <img src="docs/screens/active-devices-dark.png" alt="Active devices management page in dark mode with custom laptop, Android, iOS, tablet, and desktop SVGs and IP locations" />
      <br />
      <sub><strong>Active devices (Dark)</strong></sub>
    </td>
    <td width="28%" align="center">
      <img src="docs/screens/active-devices-light.png" alt="Active devices management page in light mode with custom laptop, Android, iOS, tablet, and desktop SVGs and IP locations" />
      <br />
      <sub><strong>Active devices (Light)</strong></sub>
    </td>
  </tr>
</table>

## Features

### Messaging & Media
- Real-time 1:1 and group messaging over Socket.IO with typing indicators, online presence, delivery acknowledgements, and per-message seen timestamps.
- Retryable offline text outbox with idempotent client message IDs so reconnects never duplicate messages.
- Replies (with swipe-to-reply on touch screens), forwarding, reactions, message edits, deletes, pins, stars, and scheduled messages.
- Inline photo lightbox with zoom and download, video playback, PDF/Office/text document previews, voice notes with waveform and adjustable playback speed, and timed view-once media.
- Per-chat drafts, Saved Messages, bookmark collections, message reminders, folders, archive, and per-chat mute/notification preferences.
- In-conversation search (`Ctrl/Cmd + F`) with date, media type, and sender filters plus contextual jump-to-message highlighting.
- Warm in-memory message paint with background reconciliation and shimmer skeletons during cold session restores.

### Voice & Video Calling
- 1:1 and group audio/video calls for up to 32 participants using WebRTC and optional **LiveKit Cloud** managed TURN routing.
- Offline call delivery: calls ring when the recipient comes back online within the ring window, paired with a built-in looping Web Audio/WAV ringtone and outgoing ringback tone.
- Pre-call lobby with live microphone meter, camera selection, mute-before-join, and constraint fallbacks for mobile devices.
- Redesigned obsidian-emerald glass calling screens with safe-area mobile layout, draggable picture-in-picture, camera flip, client-side background/filter effects, screen sharing (with display audio where supported), and minimized call bar.

### Group Planning & Smart Catch Up
- Opt-in group plans with times, locations, timezone-aware formatting, versioned RSVPs, and reconfirmation prompts when details change.
- **Smart Catch Up** drawer summarizing decisions, plan edits, and direct questions addressed to you, complete with source message links.
- Group polls, admin roles, join-approval invite links, slow mode, disappearing messages, and configurable group permissions.

### Identity, Devices & Customization
- Username-first people search with direct-chat request approval, blocking, mutual-contact visibility rules, and moderation reports.
- **Active devices** console inside Profile & settings and at `/settings/sessions` displaying every signed-in browser/phone, custom SVG hardware icons (Laptop, Android, iOS, iPad/Tablet, Desktop), approximate IP-based geolocation via local `geoip-lite`, and instant remote session revocation.
- Light and dark Grove themes, five chat color palettes, and a full **Chat Wallpaper Studio** with generated pattern collections, colors, blur/dimming controls, custom photo crops, and per-chat overrides.
- 24-hour text, photo, and video status updates with owner view lists and delete confirmation.
- Public marketing/landing site, interactive feature preview, Help center, and policy pages (`/about`, `/help`, `/contact`, `/privacy`, `/terms`, `/cookies`, `/safety`, `/copyright`).

## Architecture

<p align="center">
  <img src="docs/assets/architecture.svg" alt="Vibely system architecture showing React browser PWA, Node.js Express and Socket.IO backend, MongoDB, LiveKit Cloud, Cloudinary, and Web Push" width="100%" />
</p>

- **Frontend (`client/`)**: React 18 SPA built with Vite 6 and Tailwind CSS. State is partitioned into focused Zustand stores (`useAuthStore`, `useChatStore`, `useCallStore`, `usePrivacy`, `useOutbox`, `useReminderStore`, `useThemeStore`). Heavy modules (OpenPGP.js, LiveKit, PDF/Office viewers, wallpaper editor, selfie segmentation) are code-split and lazy-loaded with automatic chunk-error retry.
- **Backend (`server/`)**: Express REST API + Socket.IO server on Node.js 24. Mongoose models back MongoDB with optional multi-server fan-out via the MongoDB Socket.IO adapter (`SOCKET_CLUSTER=1`). Background jobs (`node-cron`) and Web Push delivery can run in-process or be isolated on a worker instance (`RUN_WORKERS=0`).
- **PWA & Offline**: Includes a web app manifest and service worker (`client/public/sw.js`) for installability and background Web Push notifications. Push payloads intentionally omit untrusted message text and URLs when previews are hidden.
- **Media & Calling**: Uploads go through Cloudinary in production (local temporary storage in demo mode). Encrypted attachments support up to 25 MiB per file. Direct and group calls support direct WebRTC with optional coturn STUN/TURN or **LiveKit Cloud** (`LIVEKIT_MANAGED_TURN=1`).

## Security & Privacy

Vibely combines automatic client-side cryptography with hardened session controls:

- **Automatic multi-device OpenPGP keys**: On first sign-in in a secure browser (`HTTPS` or `localhost`), Vibely generates a key pair locally, wraps the private key with a non-extractable AES-GCM WebCrypto key inside IndexedDB, and publishes only the public key. Signing in on a second browser or mobile device automatically enrolls an additional device key (`deviceKeys`, capped at 10 per user, never returned in public JSON) so messaging and calling work immediately without blocking prompts.
- **Manual backups & fingerprint pinning**: Users can export or restore passphrase-protected `.vibely` key backups from **Privacy & recovery** for legacy sealed messages. The **Encrypted message** composer lets contacts verify and pin key fingerprints before sending.
- **Session-bound authentication**: JWT access and refresh tokens are bound to a durable session document in MongoDB. Refresh tokens are stored as SHA-256 digests, new sessions expire after 30 days, each account keeps up to **5 active devices** (signing in on a 6th evicts the oldest inactive session), and revoking a session immediately invalidates tokens, disconnects open sockets across tabs, and deletes its Web Push subscriptions.
- **Network & request hardening**: Strict CORS origin allowlist, `helmet` headers, rate limiting (`express-rate-limit`), generic single-use 10-minute OTP responses for email verification and password reset, and explicit `TRUST_PROXY` handling so forwarded headers cannot be spoofed.
- **Local IP geolocation**: Active device locations are resolved server-side with the bundled `geoip-lite` database; client IPs and session records are never sent to a third-party geolocation API.

| Data / Flow | Protected by client-side E2EE | Notes |
| --- | :---: | --- |
| Inline encrypted chats & media | Yes | Encrypted per recipient device key before upload; up to 25 MiB per file |
| Sealed **Encrypted message** letters | Yes | Signed and encrypted after optional fingerprint verification |
| Call audio, video & screen share | Yes | Encrypted media frames (DTLS-SRTP direct, or E2EE keys via LiveKit) |
| Metadata (participants, timing, sizes) | No | Visible to the server for delivery, storage limits, and ordering |
| Plans, drafts, legacy plaintext messages | No | Server-readable when stored outside the encrypted composer |

> For full threat-model details, key recovery behavior, and staging review gates, read [docs/PHASE-3.md](docs/PHASE-3.md).

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 18, Vite 6, React Router 6, Tailwind CSS 3, Zustand, Framer Motion, Lucide React |
| **Cryptography & Media** | OpenPGP.js 6, WebCrypto API, IndexedDB, Mediabunny, PDF.js, `@mediapipe/selfie_segmentation`, `fflate` |
| **Realtime & Calling** | Socket.IO Client 4, WebRTC, `livekit-client`, Web Audio API |
| **Backend** | Node.js 24, Express 4, Socket.IO 4, Mongoose 8, `node-cron`, Helmet, Compression, `express-rate-limit` |
| **Auth, Geo & Storage** | JWT (access + refresh), `bcryptjs`, Google OAuth (`google-auth-library`), `ua-parser-js`, `geoip-lite`, Cloudinary, `web-push`, `livekit-server-sdk` |
| **Testing & CI** | Node Test Runner (`node --test`), `mongodb-memory-server-core`, Playwright, GitHub Actions |

## Repository Structure

```text
.
├── .github/workflows/verify.yml   # Node 24 CI: env, syntax, unit, API/socket, build, Playwright
├── client/
│   ├── public/                    # Manifest, service worker, icons, landing & wallpaper assets
│   ├── scripts/wallpapers/        # Deterministic wallpaper artwork generator & validator
│   ├── src/
│   │   ├── api/                   # Axios instance with token refresh handling
│   │   ├── components/            # chat/, call/, layout/, security/, status/, ui/, user/
│   │   ├── hooks/                 # useSocket, useWebRTC, useClock, useLongPress
│   │   ├── pages/                 # Landing, Login, Signup, Chat, ManageSessions, site/
│   │   ├── store/                 # Zustand stores (auth, chat, call, privacy, outbox, theme)
│   │   ├── utils/                 # vault, deviceIdentity, privateChat, media, audio, cameraStudio
│   │   └── wallpapers/            # Wallpaper catalog, renderer, store, and studio editor
│   └── test/                      # Unit tests (chat.test.mjs), Playwright E2E, call load test
├── server/
│   ├── src/
│   │   ├── config/                # Database, Cloudinary, and CORS configuration
│   │   ├── controllers/           # HTTP route handlers
│   │   ├── middleware/            # Session-aware JWT auth and rate limiters
│   │   ├── models/                # Mongoose schemas (User, Chat, Message, Call, Push, etc.)
│   │   ├── routes/                # Express route modules
│   │   ├── scripts/               # checkEnv, checkCalls, and encrypted backup/restore utilities
│   │   ├── services/              # auth, deviceLocation, directCalls, push, cron, infrastructure
│   │   └── sockets/               # Socket.IO handlers and cluster adapter wiring
│   └── test/                      # Integration suites (phase0, phase3) and local demo fixture
├── docs/
│   ├── assets/                    # Custom README SVGs (banner, tech badges, architecture)
│   ├── screens/                   # Captured desktop and mobile screenshots
│   └── *.md                       # Feature guides, phase notes, roadmap, engineering review
├── playwright.config.js
└── package.json
```

## Quick Start

### Option A: Zero-config disposable demo

Explore the full app with fictional accounts, an isolated in-memory MongoDB replica set, temporary local media, and a stubbed email service &mdash; no external credentials required:

```bash
npm ci
npm ci --prefix server
npm ci --prefix client
npm run demo
```

Open `http://127.0.0.1:5180` and sign in with:

- **Account 1**: `riya@example.com` / `local-fixture`
- **Account 2** (use a separate browser profile): `mira@example.com` / `local-fixture`

### Option B: Full local development

1. **Install dependencies**

   ```bash
   git clone https://github.com/therahimulislam/Vibely.git
   cd Vibely
   npm install && npm run install:all
   ```

2. **Configure environment files**

   Copy [server/.env.example](server/.env.example) to `server/.env` and [client/.env.example](client/.env.example) to `client/.env`.

   #### `server/.env` (required + common optional values)

   | Variable | Required | Description |
   | --- | :---: | --- |
   | `PORT` | No | Server port (defaults to `5000`) |
   | `NODE_ENV` | Yes | `development` or `production` |
   | `MONGO_URI` | Yes | MongoDB connection string (replica set required for transactions/cluster mode) |
   | `JWT_SECRET` | Yes | Random secret (32+ chars in production) |
   | `REFRESH_SECRET` | Yes | Separate random secret (32+ chars in production) |
   | `CLIENT_URL` | Yes | Allowed frontend origin(s), comma-separated; HTTPS required in production |
   | `TRUST_PROXY` | Prod | `false` locally; set to proxy hop count (e.g. `1`) behind a reverse proxy |
   | `GOOGLE_CLIENT_ID` | Optional | Must match `VITE_GOOGLE_CLIENT_ID` for Google sign-in |
   | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Prod | Media and encrypted attachment storage |
   | `EMAIL_SCRIPT_URL` | Optional | Email endpoint for verification and password-reset OTPs |
   | `REVIEWER_IDS` | Optional | Comma-separated moderator user IDs (empty disables moderation queue) |
   | `SOCKET_CLUSTER` | Optional | Set `1` to enable MongoDB Socket.IO adapter across multiple servers |
   | `RUN_WORKERS` | Optional | Set `0` on API nodes when running scheduled jobs/push separately |
   | `LIVEKIT_MANAGED_TURN`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Optional | LiveKit Cloud (`wss://<project>.livekit.cloud`) for managed 1:1 & group calls |
   | `TURN_URLS`, `TURN_SECRET`, `TURN_RELAY_ONLY`, `STUN_URL` | Optional | Self-hosted coturn relay settings (ignored when LiveKit Cloud is enabled) |
   | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Optional | Web Push keys (never expose private key to the client) |

   #### `client/.env`

   | Variable | Required | Description |
   | --- | :---: | --- |
   | `VITE_API_URL` | Yes | Backend API base URL (e.g. `http://localhost:5000/api`) |
   | `VITE_SOCKET_URL` | Yes | Backend Socket.IO origin (e.g. `http://localhost:5000`) |
   | `VITE_GOOGLE_CLIENT_ID` | Optional | Google OAuth client ID matching server config |
   | `VITE_TENOR_API_KEY` | Optional | Leave blank to allow device GIF uploads only |

   > Keep `VITE_API_URL` and `VITE_SOCKET_URL` aligned with `PORT`. The client normalizes `VITE_API_URL` whether or not `/api` is appended.

3. **Run both services**

   ```bash
   npm run dev
   ```

   Or run separately: `npm run dev:server` and `npm run dev:client`.

## API Overview

All API routes live under `/api` and return `Cache-Control: private, no-store`.

| Prefix | Responsibility |
| --- | --- |
| `/api/health` | Liveness probe (`{ status: "ok", timestamp }`) |
| `/api/ready` | Readiness probe checking server state and MongoDB ping |
| `/api/auth` | Signup, email OTP, login, Google OAuth, token refresh, logout, active sessions |
| `/api/security` | Public device keys, multi-device registration, sealed letters, ICE/LiveKit grants, Web Push |
| `/api/users` | Profiles, avatars, username discovery, contacts, blocking, presence privacy, drafts |
| `/api/chats` | Direct/group creation, requests, roles, invites, permissions, archive, wallpaper prefs |
| `/api/messages` | Message history, edits/deletes, reactions, pins, view-once claims, search |
| `/api/planning` | Group plans, versioned RSVPs, decisions, and Smart Catch Up feed |
| `/api/status` | 24-hour status posts, view tracking, and deletion |
| `/api/bookmarks` | Saved bookmark collections |
| `/api/reminders` | Personal message reminders |

## Production Deployment

### Frontend on Vercel

- **Framework Preset**: `Vite`
- **Root Directory**: `client`
- **Install Command**: `npm install`
- **Build Command**: `npm run build`
- **Output Directory**: `dist`
- **Environment variables**: `VITE_API_URL`, `VITE_SOCKET_URL`, `VITE_GOOGLE_CLIENT_ID`, and optionally `VITE_TENOR_API_KEY`

### Backend on Render (or any Node 24 host)

- **Root Directory**: `server`
- **Build Command**: `npm install`
- **Start Command**: `npm start`
- **Health Check Path**: `/api/ready`
- **Environment variables**:
  - `NODE_ENV=production`
  - `MONGO_URI`, `JWT_SECRET` (32+ chars), `REFRESH_SECRET` (32+ chars)
  - `CLIENT_URL=https://<your-frontend-domain>` (comma-separated for multiple origins)
  - `TRUST_PROXY=1` (required behind a reverse proxy so rate limiting and IP geolocation use the real client IP)
  - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
  - `EMAIL_SCRIPT_URL`, `GOOGLE_CLIENT_ID`
  - Optional: `LIVEKIT_MANAGED_TURN=1` with LiveKit Cloud credentials, `VAPID_*` keys for Web Push, and `SOCKET_CLUSTER=1` for multi-instance deployments

After deploying, verify both probes return HTTP `200`:

```bash
curl https://<your-backend-domain>/api/health
curl https://<your-backend-domain>/api/ready
```

Note that browser encryption (`crypto.subtle`), IndexedDB key wrapping, push notifications, and WebRTC camera/microphone access all require **HTTPS** in production.

## Testing & CI

Every push and pull request runs [.github/workflows/verify.yml](.github/workflows/verify.yml) on Node 24:

```bash
# Full local verification (env check, backend syntax, unit + integration tests, Vite build)
npm run verify

# Individual suites
npm run check:env          # Validate server configuration
npm run check:server       # Parse every file in server/src with node --check
npm run check:client       # Build production client bundle
npm run test:client        # Client unit tests (node --test)
npm run test:server        # API, socket, security, and wallpaper tests (mongodb-memory-server)
npm run check:calls        # Verify calling/LiveKit configuration
npm run wallpapers:check   # Verify generated wallpaper assets stay deterministic

# Playwright end-to-end suite (stop `npm run demo` first to free ports 5179/5180)
npx playwright install chromium
npm run test:browser

# Or reuse a locally installed Google Chrome
PLAYWRIGHT_CHANNEL=chrome npm run test:browser
```

## Documentation

| Guide | Contents |
| --- | --- |
| [docs/LANDING.md](docs/LANDING.md) | Public landing site, signup flow, and policy publication checklist |
| [docs/EXPERIENCE.md](docs/EXPERIENCE.md) | Desktop and mobile UX details, caching, drafts, and notifications |
| [docs/WALLPAPERS.md](docs/WALLPAPERS.md) | Wallpaper customization studio, artwork generation, and exports |
| [docs/PHASE-0.md](docs/PHASE-0.md) | Foundation, Grove design system, trust controls, and offline delivery |
| [docs/PHASE-1.md](docs/PHASE-1.md) | Everyday messaging flows, search, voice notes, and pre-call checks |
| [docs/PHASE-2.md](docs/PHASE-2.md) | Opt-in group plans, Smart Catch Up, and decision history |
| [docs/PHASE-3.md](docs/PHASE-3.md) | E2EE model, multi-device backups, LiveKit Cloud calling, and rollout gates |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Product direction and planned milestones |
| [docs/ENGINEERING-REVIEW.md](docs/ENGINEERING-REVIEW.md) | Code audit, reproduced issues, and scaling plan |
| [docs/preview.html](docs/preview.html) | Standalone local interactive UI concept (disposable fictional data) |

## Scripts Reference

| Command | Description |
| --- | --- |
| `npm run dev` | Run backend and frontend together with hot reload |
| `npm run demo` | Start the disposable local demo on `http://127.0.0.1:5180` |
| `npm run install:all` | Install dependencies in `server/` and `client/` |
| `npm run build:client` | Build production frontend into `client/dist` |
| `npm run verify` | Run env checks, syntax checks, unit/integration tests, and build |
| `npm run test:browser` | Run Playwright end-to-end tests |
| `npm run test:calls` | Run calling load test harness |
| `npm run wallpapers` | Regenerate wallpaper collection assets |

## License

This project is open source under the **MIT License**.
