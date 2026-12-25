# Phase 3 · Privacy and recovery

**Local pilot for fictional data.** This phase adds an encrypted composer, a privacy panel, call recovery, opt-in Web Push, encrypted database snapshots and multi-server delivery. The public release is pending independent review and staging trials.

## Try two accounts

Run `npm run demo` from the repository root. Open [Vibely](http://127.0.0.1:5180) in two separate browser profiles. Sign in as `riya@example.com` and `mira@example.com` with the demo password `local-fixture`. Restarting the demo replaces the database.

1. In both profiles, select your avatar and choose **Privacy & recovery** in **Profile and settings**. You can hide online status, typing and notification previews or silence incoming calls. Relay and push controls show when the server lacks a provider.
2. On first sign-in the browser creates the key automatically. Open **Encryption & recovery → Back up key** and choose a unique backup passphrase of at least 14 characters. Select **Download key backup** and keep the encrypted `.vibely` file separate from the passphrase. The file holds the private key without chat history. If setup is interrupted, select **Retry key setup** to reuse the saved key.
3. In an accepted chat, open **Conversation options → Encrypted message**. Compare every character of each fingerprint with its owner's key screen in person or over a separate trusted channel. Stop on a mismatch. Confirm each match, then select **Trust verified keys**.
4. Send up to 16,000 characters and one optional file up to 25 MiB. The composer also works in groups with up to 11,000 members when everyone has a key and group permissions allow attachments. Closing it discards the unsent draft.
5. In the other profile, choose **Open encrypted message**. Verify the sender. The client checks the signature and message context before displaying the contents. Download attachments only from trusted senders.
6. Test recovery in a fresh profile with the same account. Approve the new sign-in from a browser with the original key. For file recovery, select **Sync earlier messages → Use a backup instead** and supply the backup and passphrase. Verify peers again on the new device and reopen the message.

![Privacy and recovery settings in the Vibely inbox](screens/privacy.png)

**Back up before clearing browser storage.** If you lose every linked browser, recovery requires a saved file and its passphrase. Account password resets cannot recover private keys. On another browser, Vibely offers restoration when the account already has a key. It never automatically replaces a registered identity.

## Profile and devices

[See the messaging and call history guide](EXPERIENCE.md) for device location, proxy setup, history deletion, status privacy and recent chat caching.

Select your avatar at the top right of the inbox to open **Profile and settings**. Edit your profile and public links, crop a photo, or review active sessions. A theme selection saves to your account immediately. Dark mode is local to the browser.

![Profile overview with a lake illustration, online visibility and inbox settings](screens/profile-settings.png)

[View the inbox shortcuts and theme previews on mobile](screens/profile-mobile.png). Selecting **Sign out** in your profile clears the session across tabs and loads a fresh login page. If Vibely cannot reach the server, the login screen warns that server sign-out is unconfirmed. Review **Active devices** when online.

## Automatic key storage

The first browser generates an account key after authentication. It uses AES-256-GCM with a [non-extractable Web Crypto wrapping key](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/generateKey) and binds the ciphertext to the account ID. The browser stores the [CryptoKey](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Structured_clone_algorithm) and encrypted private bytes together in IndexedDB. Concurrent tabs use one read/write transaction to select an existing record or [add a new one](https://developer.mozilla.org/en-US/docs/Web/API/IDBObjectStore/add). Vibely reopens the saved key before publishing the public half.

On the original browser the app opens this key automatically for encrypted messages. Closing the dialog, signing out or reaching the ten-minute timeout releases the unlocked copy. **Sign-out leaves the browser key in place.** A script running on the same origin can request decryption with this key. Use only a trusted browser profile. A local device compromise or clearing site data can put encrypted history at risk. Existing passphrase-protected keys and restored backups continue to require manual unlocking and offer **Lock now**.

## What the service can see

| Action | Data visible to Vibely |
| --- | --- |
| Encrypted composer | Ciphertext, approximate size, participant and key identifiers, public keys, conversation, timestamps, delivery and read state. Text, file name and file bytes are encrypted in the browser. |
| Regular chat | New messages and scheduled sends use the same encryption. Drafts stay in encrypted tab storage. Plan titles, locations and decisions are encrypted. Membership, event times, RSVPs and legacy data remain service-readable. |
| Push | A subscription endpoint and delivery metadata. Background alerts use fixed wording with no sender, message, chat link or attachment. |
| Calling | LiveKit Cloud sees network and room metadata. In self-hosted peer mode, direct connections can reveal network addresses to peers. |

The normal composer trusts the current public key directory on first use and rejects changes to manually verified keys. Verify fingerprints independently before sharing sensitive information. Missing keys pause sending until the recipient enrolls and the sender retries. Existing identities require recovery on a fresh browser. Earlier plaintext schedules are paused and must be recreated. Server search and question detection cannot inspect new encrypted text. The 11,000-member and 25 MiB attachment limits apply to both composers.

Allow up to 50 MiB of JSON on the authenticated encrypted message endpoint to accommodate encoding and the signed recipient list. The browser checks the 25 MiB file limit before encryption and after decryption. The server can bound ciphertext size only. Large encrypted messages and plan fields use the CipherPart collection. Include it in backups and run the retention worker to remove unreferenced parts. Key lookup, encryption and delivery costs grow with group size. Test representative devices and concurrency before a production rollout.

The encrypted composer uses [OpenPGP.js](https://github.com/openpgpjs/openpgpjs) with v6 Curve25519 keys. The signed body binds the chat, client message ID, sender and recipients. The client pins a SHA-256 digest of the serialized public key after the user verifies it. Ordinary inbox events contain a placeholder. Opening the message requires a separate authenticated request, current membership and original recipient status. Decrypted text stays out of server search, forwarding and plan creation.

Passphrase-protected keys and exported files use AES-256-GCM with the account ID bound to the encrypted data. Key derivation uses PBKDF2-HMAC-SHA-256 with 600,000 iterations and a fresh 16-byte salt, following the [OWASP work factor guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Use a long, unpredictable passphrase because a stolen file permits offline guessing.

Each additional browser registers its own key for new messages. A signed-in browser holding the original account key can approve a five-minute request to send a signed copy of that key encrypted for the requesting browser. Approval shares signing capability as well as access to history. Only approve your own trusted browsers. This pilot lacks forward secrecy and key rotation. Session revocation stops future service access but cannot revoke a copied private key or recall saved content. A stolen login before first enrollment, compromised browser, malicious app update, same-origin script or dishonest recipient can undermine protection. The design has not received independent review.

## Deploy to an isolated staging environment

Begin with [server/.env.example](../server/.env.example). Keep provider credentials, JWT signing secrets and archive keys outside source control, logs and frontend variables. Set `NODE_ENV=production`, configure exact HTTPS frontend origins in `CLIENT_URL` and use two different random secrets of at least 32 characters for `JWT_SECRET` and `REFRESH_SECRET`. Set `TRUST_PROXY` only for the actual proxy topology. Run `npm run check:env` before launching.

### Calling

Open the voice or video action in an accepted conversation. The device preview stays local. Use **Flip** to change cameras and **Effects** to choose a color filter, blur or a virtual background. The browser processes the video locally. Vibely requests 1280 × 720 at up to 30 fps. Actual resolution depends on the device, network and number of tiles. Select one person for a larger view. Minimize to keep talking while reading messages.

Use **Share → Choose screen** to present in a voice or video call. Select audio in the browser picker if offered. **Mute** affects your microphone. **Mute shared audio** affects the presentation. **Stop** or the browser’s stop action restores the previous camera and microphone state. [Screen and audio capture](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia) depend on the browser, OS, permissions and chosen surface. Devices without capture support can still watch. Background effects require canvas capture and compatible local graphics and WebAssembly support.

#### LiveKit Cloud for all calls

1. Set `LIVEKIT_URL` to the project's `wss://<project>.livekit.cloud` endpoint. Put `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` and `LIVEKIT_MANAGED_TURN=1` in protected settings for every API instance. Keep the credentials out of the web build, logs and version control. The Cloud URL automatically selects managed TURN. The flag prevents startup if the URL is missing or points elsewhere.
2. Run `npm run check:env` and `npm run check:calls` with those settings. The second command checks the relay policy and authenticates with a read-only room query. Run the media tests below to verify actual playback.
3. Deploy the matching API and rebuilt HTTPS client together. Drain active calls before restarting signaling servers. Allow secure WebSockets, workers and the [LiveKit Cloud endpoints](https://docs.livekit.io/deploy/admin/firewall/), including TURN over UDP on port 3478 and TURN over TLS on TCP port 443. Check **Privacy & recovery → Relay calls only** is locked on and the call preview shows **Private relay**.
4. In a one-to-one call, only the calling socket and the device that answers receive a room ticket. In groups, each admitted participant receives their own ticket. In both cases the SDK receives temporary ICE credentials during signaling. Vibely sets a relay-only ICE policy and skips separate coturn and STUN configuration. If encrypted media or a relay is unavailable the call fails closed.

#### Other deployments

These settings apply to direct WebRTC or self-hosted deployments without managed TURN.

- One-to-one calls use WebRTC DTLS-SRTP between browsers. A [TURN relay](https://webrtc.org/getting-started/turn-server) can forward encrypted packets when a direct route fails. Select **End-to-end encrypted** and compare the call codes over a trusted channel to verify the two endpoints. The code comes from both DTLS fingerprints. Direct connections can reveal your IP to peers.
- With no TURN or STUN configured, production uses Google STUN for network discovery. The discovery service sees your network address. Set `STUN_URL` to your own `stun:` endpoint or `off` to suppress this default. The test fixture uses local candidates only. STUN cannot provide connectivity through every firewall.
- Configure [coturn REST authentication](https://github.com/coturn/coturn/blob/master/README.turnserver) with a random server-only shared secret of at least 32 characters in `TURN_SECRET`. Set `TURN_URLS` to your deployed endpoints, for example `turn:relay.example.com:3478?transport=udp,turns:relay.example.com:5349?transport=tcp`. Configure TLS, quotas and network restrictions on the relay. Both **Relay calls only** and the operator setting `TURN_RELAY_ONLY=1` require a working relay. Vibely refuses a direct fallback when either applies.

#### Encrypted media rooms

Up to 32 people can join, including the host. Without a media server, each browser opens an encrypted WebRTC connection to each other participant. This is suitable for small groups. Use a [LiveKit deployment](https://docs.livekit.io/home/self-hosting/deployment/) for larger rooms so each participant publishes once and receives just the video tiles they view. The server forwards encrypted media and sees connection and room metadata. Configure relay coverage for the media service too.

1. Supply `LIVEKIT_URL` (a secure `wss://` origin), `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` together on every API process. Keep credentials in server configuration. The client receives only a short-lived room join token for its own identity. Use HTTPS for the web app. Allow connections to the media service, same-origin workers and the bundled effect assets.
2. Rebuild the client and restart the API. Check **Connection quality** in the call for **Encrypted room**. On a new device, restore or unlock the account encryption key before joining. Unsupported browsers cannot join a server-routed room. Check [LiveKit media encryption](https://docs.livekit.io/transport/encryption/) for platform requirements.
3. The host generates a random 32-byte key and sends it through the signed encrypted account envelope for the current participants. The room ID and membership revision are bound into that envelope. The host refreshes the key as people enter and leave. Verify account keys over a trusted channel before sensitive calls. This design depends on the account key directory and trusted client delivery. It has not undergone an independent security review.

Vibely sets no active-call duration limit. A two-minute media token limits initial entry. Unanswered invitations expire after 45 seconds. The API renews active leases every 30 seconds. Peer connections refresh one-hour TURN credentials before expiry. Provider quotas, session expiry, a lost signaling session, OS suspension or the host leaving can still end a call. Test long calls and network changes under deployment conditions.

#### Verification

Run `npm run verify` to exercise ICE settings, answering-device isolation and 33 concurrent signaling clients competing for 32 seats. Stop the demo before the media tests to free ports 5179 and 5180.

The following commands use real LiveKit Cloud capacity and may incur charges. They run local signaling and a temporary database with synthetic accounts. Only the three LiveKit settings are read from the environment or `server/.env`. Use a dedicated test project where possible.

```sh
PLAYWRIGHT_CHANNEL=chrome VIBELY_TEST_BUILD=1 VIBELY_TEST_CLOUD=1 npm run test:browser -- --grep 'managed TURN|encrypted group video keeps'
PLAYWRIGHT_CHANNEL=chrome npm run test:calls -- --cloud --participants=3 --route=mixed --seconds=8
PLAYWRIGHT_CHANNEL=chrome npm run test:calls -- --cloud --participants=32 --seconds=10
```

The first command checks one-to-one voice and video, playback on both sides, camera controls, screen sharing, chat history and group membership changes. The second limits alternate participants to UDP and TLS TURN endpoints to test restricted networks. The last one leaves transport selection to the SDK within the relay-only policy. Each client publishes a synthetic 160 × 90 video and a test tone, subscribes to all remote audio tracks, and checks sound and decoded video from its assigned neighbor. That arrangement tests each publisher once. The runner checks encrypted publications, selected ICE routes, packet counters and continued playback, then closes its test room. A single host needs substantial CPU and memory for 32 clients and 992 incoming audio tracks.

For a local media test, start a loopback LiveKit server in a separate terminal.

```sh
livekit-server --dev --bind 127.0.0.1 --node-ip 127.0.0.1
```

```sh
PLAYWRIGHT_CHANNEL=chrome VIBELY_TEST_BUILD=1 VIBELY_TEST_SFU=1 npm run test:browser -- --grep 'encrypted group video keeps'
PLAYWRIGHT_CHANNEL=chrome VIBELY_TEST_BUILD=1 npm run test:browser -- --grep 'video streams resume|device preview stays|an answering voice|group members can join audio|only an authorized incoming'
```

Omit `--cloud` from `npm run test:calls` to use this loopback server. The local browser test checks decoded video across key changes, presentation and grid changes. Before rollout, repeat on physical phones, tablets and desktops over different networks. Check sustained HD playback, calls across Wi-Fi and cellular, restricted corporate networks, camera switching, screen audio and session renewal. Losing the Vibely signaling connection still ends the call.

#### Cloud media test results

The run at `3461c66` used one Mac, Chrome, local Vibely signaling and real LiveKit Cloud rooms. All media sources were synthetic. The 32-client test admitted the host first, then up to four people at a time. Earlier attempts timed out during admission or lost a browser during measurement. Distributing the load across two browser instances and eight pages completed the short sample.

| Check | Result |
| --- | --- |
| 32 participants, 10.048 seconds after setup | 64 encrypted publications, 32 TURN/UDP connections, 503,493 packets received and no reported loss. Every client received 31 audio tracks and decoded at least 76 more frames from its assigned video during the sample. |
| 3 participants, 8 seconds after setup | Two TURN/UDP and one TURN/TLS connections. Six encrypted publications, 2,555 packets received and no reported loss. |
| Production client in desktop, tablet and phone layouts | One-to-one voice and video, camera toggling, screen presentation, audio controls, call history and group video across joins and departures passed. |

These results cover short calls from one network. Sustained HD at capacity, mobile hardware, carrier changes, geographically distributed users and a deployed Vibely API still need separate verification.

### Background notifications

Generate one VAPID pair with [web-push](https://github.com/web-push-libs/web-push) and save it in a secret manager. Configure matching `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and a contact URI in `VAPID_SUBJECT` on each node. Leave all three unset to disable background pushes.

On a [supported secure origin](https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe), select **Background notifications** and grant permission. Subscriptions expire after seven days and are tied to the signed-in session. Re-enable after expiry. The worker checks visibility, membership, blocks, mutes, mentions and seen state. It attempts delivery up to three times within five minutes, pruning endpoints that return 404 or 410. The service worker focuses Vibely or opens the app. Push is best effort and currently covers new messages through the shared delivery service. Test browser permission denial, background delivery, mute, logout and revocation with real providers.

### Multiple servers

- Use a MongoDB replica set or sharded cluster. Set `SOCKET_CLUSTER=1` on **every** API process. The [Socket.IO MongoDB adapter](https://socket.io/docs/v4/mongo-adapter/) uses change streams. Allow index creation during setup. Protect `socket_events` as sensitive temporary data, including regular message and call events. Its TTL index is set to 60 seconds. Deletion is asynchronous.
- Set `RUN_WORKERS=1` on one process for scheduled work and push. Set `RUN_WORKERS=0` elsewhere. Configure worker restart and monitor queue age. Use sticky routing when HTTP long polling is enabled.
- Use `/api/health` for liveness and `/api/ready` for MongoDB readiness. Monitor relay, change streams, workers and provider failures separately. Drain traffic before sending SIGTERM.
- Authentication and API rate limits share expiring counters in cluster mode. Socket burst limits are per connection. Check trusted proxy handling, reconnection storms, database failover, stalled consumers and session revocation across nodes.

## Database backup and restore drill

A database archive and a user's key backup serve different purposes. The operator archive cannot unlock a user's encrypted history.

1. Provision a random 32-byte key, stored as Base64 in a restricted secret manager. Give the backup process `BACKUP_KEY_BASE64` and read access via `MONGO_URI` with an explicit database name. The CLI reads process environment variables directly. Use a deployment supporting [snapshot reads](https://www.mongodb.com/docs/manual/reference/read-concern-snapshot/).
2. Use a new path in a private directory. The script streams BSON through AES-256-GCM and creates a mode-0600 file with exclusive creation. Only retain completed archives. Copy them to protected storage separately from the key and record the associated key version.

```sh
node server/src/scripts/backup.js create /private/path/snapshot.vibelydb
```

3. For a drill, inject the corresponding key and `RESTORE_URI` for a **new, isolated, empty database**. Keep the archive read-only throughout recovery. Disable workers and outbound delivery. The script checks the authentication tag before creating collections, recreates model indexes and skips expired messages and statuses.

```sh
node server/src/scripts/backup.js restore /private/path/snapshot.vibelydb
```

4. Verify record counts, permissions, references and sample messages. Review deletions, scheduled sends, reminders and moderation changes since the snapshot. Require fresh logins. Reconcile separately backed-up media with the provider before switching traffic. Never promote a partial restore. On failure, retain the source, investigate and restart with a new empty target.
5. Agree on recovery time and acceptable data loss. Schedule backups and recurring drills accordingly. Record elapsed time, archive age and the rollback target before a cutover.

The archive includes accounts, chats, messages, bookmarks, reports, reminders, scheduled messages, call history and statuses. It excludes live location points, sessions, one-time codes, live calls, push subscriptions and jobs, transient adapter data, provider media bytes and browser private keys. Treat it as sensitive even when encrypted.

## Verification and release gates

Run `npm run verify` and, with demo ports free, `npm run test:browser`. The [Phase 3 API suite](../server/test/phase3.test.js) uses temporary MongoDB, two local Socket.IO servers and a stub push transport. It covers relay credentials, deployment checks, encrypted delivery, revocation, shared rate limiting, a 32-message burst with four in flight, and recovery with damaged archives and wrong keys. The browser suite exercises direct and group calls, interrupted automatic enrollment, fingerprint verification, encrypted attachments, passphrase recovery, profile edits, avatar cropping, theme persistence and sign-out across tabs.

Before wider rollout, complete an independent encryption and application review, key compromise and migration design, real network and push trials, an isolated restore with media, an abuse response rehearsal and sustained load testing above expected peak. Use measured results to define service targets. The local burst confirms routing and delivery only.
