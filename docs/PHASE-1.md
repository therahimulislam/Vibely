# Phase 1 · Everyday messaging

**18 December 2026 · Local implementation**

[Setup](../README.md) · [Roadmap](ROADMAP.md) · [Trust and release checks](PHASE-0.md)

## Try it locally

Run `npm run demo` from the repository root after installing dependencies. Open [Vibely](http://127.0.0.1:5180) as `riya@example.com`. In another browser profile or private window, sign in as `mira@example.com`. Both use `local-fixture`. The [Weekend Club invitation](http://127.0.0.1:5180/join/weekend-demo) also works when signed out.

The preview uses isolated accounts, temporary storage and local WebRTC connections. Use sample files. The database and uploaded files are disposable. With a normal shutdown, the demo deletes its temporary files. The demo media URLs are for local testing only. In the live application, regular uploads still require Cloudinary. Browser tests simulate microphones and cameras. The manual preview uses your actual devices after permission.

| Try | What to look for |
| --- | --- |
| [Weekend Club](screens/weekend-club.png) | Type `@mi`, select Mira and finish a message. Arrow keys navigate suggestions. Enter accepts a suggestion or sends a message. Shift + Enter inserts a line break. Swipe a message right on a phone or choose Reply from its actions. Select the quote to return to the original. |
| [Voice notes](screens/voice-note.png) | Tap the microphone. Pause, resume, discard or stop to review. Drag across the waveform to seek. Press the speed button to cycle through 1×, 1.25×, 1.5× and 2×. Switch chats and come back to resume. |
| [Sharing](screens/media-preview.png) | Drop one file over the conversation, paste into the composer or use the paperclip. Preview and caption it. Only photos and videos have a timed, single-open option. Open a regular photo to zoom or download. Escape closes the viewer. |
| [Search](screens/conversation-search.png) | Press Ctrl/⌘ + F inside an open conversation or use the conversation menu on a phone. Combine keywords with a file type, sender or local date range. Use ↑ and ↓, then Enter. A recent match is highlighted in place. Older matches open a separate view with up to six visible messages on each side. |
| [Calls](screens/call-setup.png) | Open Mira’s conversation. Check your camera and microphone locally, choose available devices, start muted, or switch to audio. Select Start to ring. Try minimizing the call, muting the microphone and restoring the call. Silence mutes incoming sound locally during audio calls. |

## Behavior and limits

- **Drafts and navigation.** A signed-out invitation is kept in the tab through authentication. The user chooses whether to join after previewing group details. Browser Back returns to the inbox and Forward can restore the selected thread during the same visit. Text drafts normally sync after 450 ms of inactivity, when hidden or when switching conversations. Failed writes retry when the app reconnects. Where browser storage permits, encrypted pending drafts can survive a same-tab reload under the same login for up to 24 hours. Closing the tab or immediately killing the app can lose unsynced changes. Draft conflicts across devices use the last successful write.
- **Voice.** New recordings include a duration and up to 48 measured sound levels. Older recordings without this information use a simple progress line. Seeking depends on the browser and media format. Positions for up to 100 notes stay in memory and clear on logout or refresh. The recorder stops after an hour and enforces the 25 MiB attachment limit. Voice notes require a supported MediaRecorder and microphone permission.
- **Uploads.** A manual retry of the same immediate upload uses its original client message ID. The server checks file bytes, caption and delivery options before returning an existing message. Editing the caption, reply or view-once setting creates a new send. The selected file is held in the current composer. Switching chats or reloading discards unsent file selections. Scheduled uploads and browser restarts do not share the immediate retry guarantee. Administrators should restrict any public Tenor client key by origin and API. With no key, the GIF picker offers file upload.
- **Motion.** New messages animate once. Paging older history avoids replaying entry animations. Reduced motion applies to scrolling, gestures and transitions. Quick acknowledgements avoid a temporary sending panel.
- **Calls.** A disconnected media peer gets fifteen seconds to recover while signaling remains available. A failed connection or lost signaling session requires a new call. The device check applies to outgoing calls. Production relay coverage, cross-network recovery, hardware switching across browsers, screen sharing on physical devices and larger group calls require staging tests.
- **Privacy.** The server can still read messages and drafts. The local encrypted cache protects neither against scripts running in the app nor against anyone holding the login secrets. Mentions are username text and can become stale after a rename. Search stays within one conversation.

## Verification

The local run on 18 December passed 13 client tests, 16 integration tests and 15 Chrome browser tests. The environment checks, server syntax checks and Vite production build passed. The build warned that Browserslist data is out of date.

Run `npm run verify` from the root. Stop the demo before running `npm run test:browser`. The browser suite launches its own isolated server on ports 5179 and 5180. Set `PLAYWRIGHT_CHANNEL=chrome` to use an installed Chrome, and `VIBELY_CAPTURE=1` to update the screenshots.

[Client tests](../client/test/chat.test.mjs) cover state, queue recovery and interaction helpers. [Integration tests](../server/test/phase0.test.js) include concurrent uploads, conflicting retries, pagination with identical timestamps and context visibility. [Browser tests](../client/test/browser/messaging.spec.js) exercise interrupted sends, recording and replay, invitations, real WebRTC connections with simulated devices, and mobile input.

Before a pilot, test real device permissions, playback and seeking with signed production-style media URLs, background transitions, slow connections and relay-only calls on restricted networks. The [Phase 0 release checks](PHASE-0.md#evidence-and-release-gates) still apply. Call history, cross-device playback positions, multi-file transfer, full event replay and the Phase 2 group planning concept remain future work.
