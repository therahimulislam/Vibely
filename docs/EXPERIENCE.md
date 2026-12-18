# Vibely on phones and laptops

Run `npm run demo` and open [Vibely](http://127.0.0.1:5180/) in separate browser profiles. Sign in as `riya@example.com` and `mira@example.com` with the password `local-fixture`. The two fictional users are mutual contacts. Demo accounts, files and history reset when the demo restarts.

## Start a conversation

Type a name or @username in **Search chats and people**. Existing conversations appear immediately. Vibely waits briefly before looking up people in the directory. Use the down arrow or Enter to open a result. Open **New chat** to add a contact with a preferred display name or to join a group by invitation.

For a fresh pair, open two separate browser profiles and use `zoe@example.com` and `alex@example.com` with the same demo password. From Zoe’s account, search for `@alex`, select Alex and press **Send request**. Alex can review it under **Requests**. Only the recipient can accept or decline. Until acceptance, neither person can message or call the other directly. Existing accepted chats continue to work. A decline keeps the sender from repeatedly requesting access. The person who declined can initiate a new request.

Vibely notifies the sender on acceptance and shows the person’s name and time in the conversation. New accounts receive a default username based on their name, with a generated suffix for collisions and short names. A name without usable Latin letters or digits gets a generated handle. Change it under **Profile and settings → Edit profile**.

[Preview an incoming request](screens/incoming-request.png)

To start a group, select **Create Group**, enter a name and choose at least two people. Select the camera to crop an optional group photo. Search again to add more people and tap a selected name to remove it. The new group opens when creation succeeds.

[See group creation on a phone](screens/create-group.png)

## Manage conversations

Hold an inbox row on a phone or double-click it on a laptop. Right-click and Shift+F10 work too. Pin, archive, block or open the conversation. **Clear chat** removes existing messages from your history across devices. **Delete chat** removes the inbox entry, with a separate option to clear history. New messages can bring the chat back. Neither action alters another participant’s copy or cancels scheduled messages.

Hold a message or right-click it for quick reactions and actions. Use **More reactions** to search. Select a reaction below a bubble to see who reacted or remove your reaction. Select a timestamp to see the message details. The sender can see individual seen times and pending readers. Recipients see their own read entry. Times follow the viewing device’s local time zone.

Select the pin above a conversation to jump to its source. **View all** lists the pinned messages. Both participants can pin in a direct chat. In groups, admins manage pins. View-once messages cannot be pinned.

[Chat actions](screens/chat-options.png) · [Message actions](screens/message-options.png) · [Seen times](screens/seen-time.png)

## Send now or later

- Select the smiley to browse categories, search for an emoji, or press Enter to insert the first match at the cursor.
- Open the paperclip menu and choose **Gallery** to review a photo or video. You can also drop a file on the conversation or paste a photo. Crop a still image before sending. The preview shows upload progress and offers a retry if the upload fails.
- Select **Document** to inspect a file locally before sending. [PDF previews](screens/document-preview.png) have pages and zoom. Text files show an excerpt. Small DOCX, XLSX and PPTX files offer a text sample when available. ZIP files can list filenames. The Office and archive previews process files up to 12 MB with limited extraction. Older binary documents and unsupported files retain a filename and size preview. The original file is uploaded only when you send or schedule it.
- Select **View once** to let each recipient open the photo or video once for ten seconds. Use **Preview** to try the timer before sending. The recipient’s viewer displays their username, disables dragging and the context menu, hides the media from print, and closes on focus loss, [tab hiding](https://developer.mozilla.org/en-US/docs/Web/API/Document/visibilitychange_event) or recognized capture keys. Browser controls cannot guarantee screenshot or screen recording prevention. Opening consumes the view even if loading fails. The caption is ordinary chat text.
- Choose **Schedule** to enter a message, or open it after adding a draft or attachment. Presets use your device’s local time. The scheduler displays the time zone and saves an absolute delivery time. Select the **Scheduled** strip to edit or cancel. The production worker checks for due messages every minute. Leave `RUN_WORKERS=1` enabled on a worker.
- Regular drafts, scheduled messages, view-once media and status posts remain readable by the service. See [the encryption guide](PHASE-3.md) for the separate encrypted composer.

[Emoji search](screens/emoji-mobile.png) · [Schedule a message](screens/schedule-mobile.png) · [Photo preview](screens/one-time-photo.png)

## Share an update

Select the dashed circle in the inbox, then **Add a status**. Pick a color for a text update, or select a photo or video up to 25 MB. Captions and text updates allow up to 500 characters. Each update expires after 24 hours. Both people must save each other as contacts. Blocking prevents further access through the feed.

Tap a tile to start at the first unseen update. Tap the sides, swipe horizontally or use the arrow keys. Hold to pause or use the pause button. Videos start muted. Open your own updates to review viewer names and delete an update early.

[Status library](screens/status-library.png) · [Upload](screens/status-post.png) · [Viewer](screens/status-viewer.png)

## Review calls

Select the phone in the inbox. Filter the loaded history by **All**, **Missed** or **Video**. Scroll to **Older calls** for earlier entries. Open a conversation from its name or select the call icon to check the microphone and camera before calling again. Removing an entry affects only your account.

History starts when this version is installed. The server stores a separate record for each participant with the conversation ID, call reference, type, direction, timing and outcome. Voice, video and connection negotiation data stay out of history. Duration starts when the call is answered. The history is included in database backups.

[Call history](screens/recent-calls.png)

## Recent chats and device location

Reopening a conversation can display the last 30 eligible messages immediately while the server refreshes them. The browser keeps up to 12 recent pages in memory for three minutes. Reloading, signing out or changing accounts clears them. View-once media, disappearing messages, encrypted messages and replies referencing them are excluded. A first visit or an expired entry still requires a network fetch.

Open **Profile and settings → Active devices** to see each session’s sign-in IP and approximate location. The server looks up the address locally using `geoip-lite`. The included data provides country coverage. A compatible city database can add region and city. Local and private addresses get explicit labels. [IP location accuracy varies](https://support.maxmind.com/knowledge-base/articles/maxmind-geolocation-accuracy), especially with VPNs and mobile networks. Vibely does not request GPS permission.

When deploying behind a proxy, configure `TRUST_PROXY` only for your trusted proxy addresses and ensure the edge replaces untrusted forwarding headers. Follow the [Express proxy guidance](https://expressjs.com/en/guide/behind-proxies/). Direct connections use the socket address by default.

## Verification

Run `npm run verify` for the build and automated API and state checks. Stop the demo before running `npm run test:browser`. The browser suite starts its own temporary database, loopback media store and simulated camera and microphone. It includes phone and laptop viewports, multiple accounts, delayed network responses and call controls. Run physical device, relay, media hosting and push delivery checks in staging before release.
