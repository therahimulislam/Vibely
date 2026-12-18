# Vibely Phase 0

**18 December 2026 · Local implementation, release checks open**

[Roadmap](ROADMAP.md) · [Original engineering review](ENGINEERING-REVIEW.md) · [Setup](../README.md)

The [Phase 1 update](PHASE-1.md) adds local preview media, voice controls, search and calling. The evidence below records the Phase 0 baseline.

## Try the implementation

After installing the root, server and client dependencies, run `npm run demo` from the root. Open [the local app](http://127.0.0.1:5180) when the terminal reports that fictional accounts are ready. Sign in as `riya@example.com` with `local-fixture`. For a second user, sign in as `mira@example.com` in a separate browser profile with the same demo password. Two tabs in one profile share a login.

The preview binds the API to loopback port 5179 and Vite to 5180. It starts an empty, temporary MongoDB database, inserts fictional records and captures codes in memory. The first run may download a MongoDB binary. Email delivery, Google authentication, real media hosting and background jobs are outside this preview. Use sample data only. Stop both processes with Ctrl+C. Restarting discards the demo data.

## Grove design

[Sign-in](screens/sign-in.png) · [Desktop chat](screens/weekend-club.png) · [Mobile dark mode](screens/mobile-dark.png)

**Grove** is the default for new accounts. Existing saved color presets remain selectable in Profile and settings. The [visual tokens](../client/src/grove.css), [theme presets](../client/src/utils/themePresets.js), [brand](../client/src/components/layout/Brand.jsx) and [sunrise](../client/public/grove.svg) define the core experience.

| Surface | Decision |
| --- | --- |
| Sign-in, signup and recovery | A single form, labeled credentials and a shared illustration. The landscape takes a side panel on desktop and a shallow strip on phones. |
| Inbox | Put conversations first. Keep compose, status, search and the common filters in reach. Move saved messages, reminders, collections, archive, folders, online visibility and sign-out into Profile and settings. |
| Conversation | Use warm paper, white incoming bubbles, evergreen outgoing bubbles and distinct initials. Show sender names in groups. Place timestamps beside short texts where they fit. |
| Composer | Keep emoji, attachments, voice and send visible. Put scheduling, GIF links, files and polls under the paperclip. Show a pending text, its state and available actions directly above the composer. |
| Narrow screens | Below 768 CSS pixels, keep one pane visible. Preserve an open conversation across resizing. Honor reduced motion, keep focus visible and use native dialogs for block, report and sign-out. |
| Dark mode | Use deep green surfaces, light text and mint accents. Keep the same layout and artwork. |

The [Weekend Club concept](preview.html) remains a standalone design exercise. Plans, reconfirmations and Catch up are Phase 2 proposals. The application shows only actual conversations from its connected database.

## Trust and delivery

- **Conversation isolation.** Scoped requests are canceled and checked again before applying results. The store merges history with live rows, deduplicates events and clears conversation state when the account changes. Opening another conversation resets the composer. Draft writes update one chat at a time.
- **Text delivery.** The client generates a UUID per intent. A unique partial index covers sender, chat and client message ID. A retry with different content is rejected. The same service handles text over HTTP and sockets. MongoDB replica sets and sharded deployments use transactions for the message and inbox writes. Standalone MongoDB supports local development with separate writes. Require a transaction-capable database for a pilot.
- **Receipts.** One check means sent. Two indicate at least one recipient device acknowledged delivery. The highlighted pair indicates a read by a recipient. These are aggregate group indicators. The browser checks focus, visibility and the last displayed row before submitting a read boundary. A late acknowledgement cannot change seen back to delivered.
- **Reconnect.** A socket reconnect reloads the inbox, current history page, scheduled items, pins and status. The recent page has 30 rows. Older history remains available by scrolling. A full event cursor, durable event replay and scroll restoration across reconnects are open work.
- **Offline queue.** Only text and GIF links participate. The per-tab queue uses AES-GCM and a key derived from that login with HKDF. An item older than a day needs manual retry on restore. Signing out clears the queue. Closing the tab may discard it. Encryption here does not protect against malicious scripts in the page or an attacker holding the refresh token. Cancel stops a queued retry. Dismissing an unconfirmed send cannot retract a server commit.
- **Sessions.** Every socket joins a user room and a device session room. Logout, reset and device revocation disconnect the targeted sessions. Access tokens expire after 15 minutes. HTTP and socket refresh share a pending request within a tab. New refresh tokens are stored as hashes on the server. Previously issued tokens remain compatible for their unexpired lifetime.
- **Recovery.** Verification and reset codes use cryptographic randomness, separate keyed digests, ten-minute expiry and atomic consumption. The request endpoint returns a generic response before account lookup and email dispatch. Rate limits apply by address and IP on this process. A response confirms receipt of the request only.
- **Contact controls.** Online visibility is reciprocal among accepted direct chats. Hiding it hides peers’ presence too. Blocking prevents direct messaging, ringing and mutual status visibility. Shared group conversations remain visible. Call identities come from authenticated profiles. Direct signaling is bound to a call ID and answering socket.
- **Reports.** The reporter sends a description of up to 500 characters. Reports contain both account IDs and review metadata. No transcript is attached. Configure trusted account IDs in `REVIEWER_IDS` on the server. Reviewers use authenticated `GET /api/users/moderation/reports` and `PATCH /api/users/moderation/reports/:id`. The queue is inaccessible by default. Assign reviewers and define retention and escalation before inviting testers.
- **Media.** New message and status uploads use authenticated delivery. The server signs grants for up to one hour, capped by source expiry. View-once opens use an atomic per-recipient claim and a grant for the display duration plus 15 seconds. An already granted URL may work until expiry. Recipients can capture content. Old public uploads need a separate migration and invalidation. Avatars remain public. The service worker caches only approved shell and build assets.

## Encryption decision

Target default end-to-end encryption for direct and small-group messages and attachments before a broad release. Today the server can read messages, drafts and scheduled text. Treat existing history as legacy server-readable data. Keep any pilot limited to informed testers and non-sensitive content.

Use maintained, independently reviewed implementations. Evaluate Signal-style asynchronous device sessions for direct chat and MLS for groups against device removal, key verification, browser code delivery, lost-device recovery and changing membership. Require a separate media and signaling review for calls. The [engineering review](ENGINEERING-REVIEW.md#privacy-decision-before-public-launch) records the protocol references and design trade-offs.

Keep search, recap and attachment decryption on authorized devices. Keep routing, delivery and rate limits on the service. Define the minimum exposed metadata and make report evidence an explicit user selection. Decide whether scheduling requires an online sender or opaque delayed delivery before migrating scheduled messages. Review backups, key changes, historical access and recovery UX before selecting libraries or making user-facing encryption claims.

## Evidence and release gates

| Check | Evidence or next step |
| --- | --- |
| Automated locally | `npm run verify` passed the preflight, server syntax checks, 10 client tests, 14 integration tests and the Vite production build. Tests include a temporary single-node replica set, failed inbox write rollback, duplicate HTTP/socket sends, lost acknowledgement, simultaneous view-once opens, revocation across tabs, blocked calls, recovery and concurrent jobs. |
| Browser checks | Checked sign-in, signup layout, inbox counts, real text send, phone navigation, resize, group and direct chats, attachment menu, block confirmation, presence, profile and sign-out with fictional accounts. Checked light and dark presentation at desktop and phone widths. |
| Browser automation | Five [Playwright tests](../client/test/browser/messaging.spec.js) passed locally in headless Chrome. They cover cold start, draft persistence across resizing and reload, a queued text reaching a second browser exactly once after reconnect, call rejection and blocking, and device revocation across tabs. Set `VIBELY_CAPTURE=1` when running the suite to refresh the three screenshots above. |
| CI | The [workflow](../.github/workflows/verify.yml) runs verification and browser tests on pushes and pull requests. Confirm the hosted run and configure required branch checks before release. |
| Storage | Grant generation was checked locally with test credentials. Verify provider authorization, expiry, seek and playback on actual media in staging. Inventory public legacy objects and revoke old links after migration. |
| Authentication | Plan short-lived rotating refresh credentials in Secure, HttpOnly cookies with deployment-appropriate SameSite, origin and CSRF checks. Coordinate renewal across tabs, detect reuse and revoke the token family. Browser tokens remain script-readable today. |
| Operations | Presence, active calls and rate limiting remain process-local. Rehearse two-server revocation, membership changes during reconnect, Redis loss, job interruption, rollback and a backup restore. Test real two-way calls on restricted networks. Run the [capacity experiment](ENGINEERING-REVIEW.md#operational-checks) before setting service objectives. |

Deploy matching client and server versions together. Confirm the unique message index and database topology before accepting writes. Keep any rollback compatible with the hashed sessions, signed media and new receipt payloads. Do not revert to serving authenticated files publicly to resolve playback issues.
