# Vibely

Vibely is a web messenger for direct and group conversations, voice and video calls, and 24-hour updates. People can find each other by username, approve chat requests and keep track of messages across conversations.

## Home and signup

[Explore the public website and signup flow](docs/LANDING.md). Visitors can preview group plans, read about Vibely, search the Help center and contact support. The footer links to Privacy, Terms, Cookies, Safety and Copyright. Review the [policy drafts and launch notes](docs/LANDING.md#policy-review-before-publication) before publishing. After sign-in, opening Vibely in the same browser takes you straight to chats for up to 30 days.

## Messaging, calls and status

Choose **Profile and settings → Appearance → Chat wallpaper** for all chats or open a conversation’s details to customize just that chat. See the [wallpaper guide and artwork exports](docs/WALLPAPERS.md).

[Explore the phone and laptop experience](docs/EXPERIENCE.md). Send a chat request, preview a document, schedule a message, check call history or share a 24-hour update. Hold an inbox row or double-click it for chat options. Tap a message timestamp for seen times. Recently opened conversations display cached messages while refreshing in the background.

## Phase 3 · Privacy and recovery

Open **Profile & settings** from your inbox to edit your profile, choose a theme and review active devices. On first sign-in, Vibely creates an encryption key in your browser. Save a backup under **Privacy & recovery → Encryption & recovery** before changing devices. New chats use encryption automatically. Choose **Encrypted message** to verify fingerprints before sending. [Try the two-account walkthrough and read the deployment guide](docs/PHASE-3.md).

**Local pilot.** Only the encrypted composer protects message content and its attachment from the service. Regular messages, drafts and plans remain server-readable. Use fictional data until independent review and staging tests are complete.

## Phase 2 · Group planning

[Try Smart Catch Up and group plans](docs/PHASE-2.md). Open **Catch up** next to Weekend Club in the demo inbox to review a new time, reconfirm an RSVP and find a question addressed to you. Members can record decisions from messages and polls. Group admins can enable the pilot under **Conversation options**. Use non-sensitive data with consenting groups.

## Phase 1 · Everyday messaging

[Try the new flows and view screenshots](docs/PHASE-1.md). Type `@` in a group, swipe a message right to reply, or press Ctrl/⌘ + F to find a message in context. Voice notes have recording controls, a waveform and adjustable playback. Attachments support previews and retry. Calls start with a private device check.

## Phase 0 and the Grove interface

[Implementation notes and release checks](docs/PHASE-0.md) cover trust controls, offline text delivery, design decisions and the remaining production work.

After installing dependencies, run `npm run demo` and open [the local preview](http://127.0.0.1:5180). Choose **Log in** and use `riya@example.com` and `local-fixture` for the disposable demo. The preview uses fictional data, an isolated database, temporary local media and a local email stub. Use a separate browser profile for a second demo account, `mira@example.com` with the same password.

## Planning the next release

- [Product roadmap](docs/ROADMAP.md) covers the competitive review, design direction, proposed features and pilot.
- [Engineering review](docs/ENGINEERING-REVIEW.md) covers the code audit, reproduced issues, release checks and scaling plan.
- [Interactive design concept](docs/preview.html) runs locally in a browser. Open the file and try **Catch up** in Weekend Club. It uses fictional conversations and resets on reload.

The roadmap and concept describe proposals. The inventory below describes features present in the code.

## Highlights

- Real-time 1:1 and group messaging with Socket.IO
- Opt-in group plans, versioned RSVPs, personal reminders, Smart Catch Up and decision history
- Retryable text outbox, device delivery acknowledgements and visible-chat read receipts
- Direct-chat blocking, limited online visibility, reporting and a restricted review queue
- Username-based people search and privacy-focused profiles
- Chat request accept/reject flow for new direct conversations
- Message reactions, edit/delete, read receipts, pinning, and polls
- WhatsApp-style status flow with 24-hour expiry and seen tracking
- [Encrypted calling](docs/PHASE-3.md#calling) for two people or groups of up to 32, with HD capture, camera switching, effects and screen sharing with audio on supported browsers
- Multi-session account management with device/location visibility
- Forgot-password OTP flow, Google sign-in, and device-aware sessions
- PWA support with installable manifest and service worker
- Responsive UI for mobile, tablet, and desktop

## Tech Stack

### Frontend

- React 18
- Vite
- Tailwind CSS
- Zustand
- Socket.IO Client
- Framer Motion
- WebRTC

### Backend

- Node.js
- Express
- MongoDB with Mongoose
- Socket.IO
- MongoDB change streams for optional multi-server delivery
- [LiveKit Cloud with managed TURN](docs/PHASE-3.md#livekit-cloud-for-all-calls) for encrypted one-to-one and group calls, and VAPID for optional Web Push
- Cloudinary
- JWT authentication

## Repository Structure

```text
.
├── client/   # Vite + React frontend
├── server/   # Express + Socket.IO backend
├── docs/     # Product plan, engineering review and interactive concept
└── package.json
```

## Core Features

### Messaging

- Instant messaging with online, typing, and seen states
- Direct and group chats
- Message reactions
- Edit and delete message flows
- Poll messages in groups
- Media and document uploads, voice notes and timed view-once photos and videos
- Replies, forwarding, scheduled sends and per-chat drafts
- Pinned chats and messages, folders, archive and per-chat notification settings
- Saved Messages, stars, bookmark collections and message reminders
- In-chat search with date, media type and group sender filters
- Group roles, invite links, join approval, slow mode and disappearing messages

### Privacy and Identity

- Username-first discovery
- Name + username shown instead of exposing emails in user discovery
- Contacts system
- Mutual-contact status visibility
- Session management and revoke controls

### Status

- Text, image, and video statuses
- 24-hour expiry
- Real-time status refresh
- Seen-by details for status owners
- Owner delete flow with confirmation

### Calling

- 1:1 audio and video calling
- Group audio and video calling
- Screen sharing in video calls
- In-call participant state indicators
- Minimized call overlay

## Local Development

### 1. Clone the repository

```bash
git clone https://github.com/therahimulislam/Vibely.git
cd Vibely
```

### 2. Install dependencies

From the repo root:

```bash
npm install
npm run install:all
```

For a clean installation with Node 24, run `npm ci`, `npm ci --prefix server` and `npm ci --prefix client` from the repository root.

### 3. Configure environment variables

Create `.env` files in both `server/` and `client/`.

#### `server/.env`

```env
PORT=5000
NODE_ENV=development
MONGO_URI=your_mongodb_connection_string
JWT_SECRET=your_access_token_secret
REFRESH_SECRET=your_refresh_token_secret

CLIENT_URL=http://localhost:5173
SOCKET_CLUSTER=0
RUN_WORKERS=1

GOOGLE_CLIENT_ID=your_google_client_id

CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_cloudinary_api_key
CLOUDINARY_API_SECRET=your_cloudinary_api_secret

EMAIL_SCRIPT_URL=your_email_service_endpoint
TRUST_PROXY=false
```

Notes:

- `MONGO_URI`, `JWT_SECRET`, and `REFRESH_SECRET` are required.
- `REVIEWER_IDS` optionally lists comma-separated moderator account IDs. An empty list disables review access.
- Production requires exact HTTPS origins in `CLIENT_URL` or `CLIENT_URLS` (comma-separated) and separate random JWT secrets of at least 32 characters.
- Email signup, verification and password reset use `EMAIL_SCRIPT_URL`. Google sign-in requires matching Google client IDs. Outside the disposable demo, media uploads require Cloudinary. Set the optional public client setting `VITE_TENOR_API_KEY` for Tenor search. Local GIF uploads work without it.
- See [server settings](server/.env.example) and the [Phase 3 guide](docs/PHASE-3.md) for the relay, Web Push, recovery keys, workers and shared MongoDB adapter.

#### `client/.env`

```env
VITE_API_URL=http://localhost:5000/api
VITE_SOCKET_URL=http://localhost:5000
VITE_GOOGLE_CLIENT_ID=your_google_client_id
```

These absolute URLs connect directly to port 5000. The relative-path dev proxies in `client/vite.config.js` target 5001. Keep the API and socket addresses aligned with your server's actual port.

## Run the App

### Run both frontend and backend

From the repo root:

```bash
npm run dev
```

### Run each service separately

Backend:

```bash
cd server
npm run dev
```

Frontend:

```bash
cd client
npm run dev
```

## Verification

Run the repo-level verification command from the root:

```bash
npm run verify
```

Verification checks environment settings, parses the backend, runs the client and API/socket suites and builds the production frontend. Integration tests use a temporary MongoDB replica set on loopback. An initial MongoDB binary download may be required.

Run `npm test` to check behavior without a configured deployment. For the browser suite, stop the demo to free ports 5179 and 5180. Run `npx playwright install chromium` followed by `npm run test:browser`, or use an installed copy of Chrome with `PLAYWRIGHT_CHANNEL=chrome npm run test:browser`. See the [messaging checks](docs/PHASE-1.md#verification), [group pilot checks](docs/PHASE-2.md#verification-and-remaining-work) and [security tests](docs/PHASE-3.md#verification-and-release-gates).

## API Health Check

Once the backend is running, verify it with:

```bash
http://localhost:5000/api/health
```

Example production health route:

```text
https://your-backend-domain/api/health
```

## Deployment

### Frontend on Vercel

Recommended settings:

- Framework Preset: `Vite`
- Root Directory: `client`
- Install Command: `npm install`
- Build Command: `npm run build`
- Output Directory: `dist`
- Development Command: `npm run dev`

Frontend environment variables:

```env
VITE_API_URL=https://your-backend-domain
VITE_SOCKET_URL=https://your-backend-domain
VITE_GOOGLE_CLIENT_ID=your_google_client_id
```

Note:

- `VITE_API_URL` can be the backend root URL or the `/api` URL. The client normalizes it automatically.

### Backend on Render

Recommended settings:

- Root Directory: `server`
- Build Command: `npm install`
- Start Command: `npm start`

Backend environment variables:

```env
NODE_ENV=production
MONGO_URI=your_mongodb_connection_string
JWT_SECRET=your_access_token_secret
REFRESH_SECRET=your_refresh_token_secret
CLIENT_URL=https://your-frontend-domain.vercel.app
GOOGLE_CLIENT_ID=your_google_client_id
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_cloudinary_api_key
CLOUDINARY_API_SECRET=your_cloudinary_api_secret
EMAIL_SCRIPT_URL=your_email_service_endpoint
TRUST_PROXY=true
```

If you use more than one frontend origin, `CLIENT_URL` may contain comma-separated values.

## PWA Support

The frontend includes:

- web app manifest
- service worker
- installable Chrome experience on HTTPS or `localhost`

## Security Notes

- JWT access + refresh token auth
- Session-aware authentication with revoke support
- Protected requests and sockets check session-bound tokens. Revocation disconnects open sockets and clears associated push subscriptions. Cross-server disconnects require cluster mode.
- Encrypted chat attachments support up to 25 MiB per file. Groups support up to 11,000 members, including the owner.
- CORS origin validation for browser clients
- Verification resends and password reset requests return generic responses. Codes are single-use and expire after ten minutes.
- Both chat composers sign and encrypt messages on the sender’s device. [Review its limits](docs/PHASE-3.md#what-the-service-can-see) before use. Recipients can still capture or download content.

## Scripts

### Root

```bash
npm run dev
npm run install:all
npm run build:client
npm run check:env
npm run check:server
npm run check:client
npm test
npm run test:browser
npm run demo
npm run verify
```

### Frontend

```bash
cd client
npm run dev
npm run build
npm run preview
```

### Backend

```bash
cd server
npm run dev
npm start
```

## License

This project is open source and available under the MIT License.
