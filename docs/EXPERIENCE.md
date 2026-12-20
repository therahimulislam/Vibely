# Vibely on phones and laptops

Run `npm run demo` and open [Vibely](http://127.0.0.1:5180/) in separate browser profiles. Sign in as `riya@example.com` and `mira@example.com` with the password `local-fixture`. The two fictional users are mutual contacts. Demo accounts, files and history reset when the demo restarts.

## Navigate the inbox

The bottom bar has six tabs. Tap **All**, **Unread**, **Groups**, **Pinned**, **Calls** or **Status**, or drag the highlight to a tab and release. With focus on the bar, use the arrow keys to move between tabs or Home and End to jump to either end. The Unread badge counts conversations. Requests and custom folders appear below search when available. Select an active folder or **All** to return to the full inbox.

Select your avatar in the top right to open **Profile and settings**. Under **Inbox**, open saved messages, collections, reminders, archived chats or folder management. The same profile panel has online visibility, privacy and recovery, active devices, appearance and sign-out controls.

[See the bottom navigation](screens/inbox-navigation.png)

## Start a conversation

Type a name or @username in **Search chats and people**. Existing conversations appear immediately. Vibely waits briefly before looking up people in the directory. Use the down arrow or Enter to open a result. The floating pencil above the bottom bar opens **New chat** with search, recent contacts and group actions.

In **New chat**, select a name to open the conversation or send a request. Choose **Add** to save a contact with a preferred display name. Choose **Saved** to review and confirm removal. Removing a contact keeps your messages. Clear the search field to see **Create group** and **Join group**.

[See New chat and contact controls](screens/new-chat.png)

For a fresh pair, open two separate browser profiles and use `zoe@example.com` and `alex@example.com` with the same demo password. From Zoe’s account, search for `@alex`, select Alex and press **Send request**. Alex can review it under **Requests**. Only the recipient can accept or decline. Until acceptance, neither person can message or call the other directly. Existing accepted chats continue to work. A decline keeps the sender from repeatedly requesting access. The person who declined can initiate a new request.

Vibely notifies the sender on acceptance and shows the person’s name and time in the conversation. New accounts receive a default username based on their name, with a generated suffix for collisions and short names. A name without usable Latin letters or digits gets a generated handle. Change it under **Profile and settings → Edit profile**.

[Preview an incoming request](screens/incoming-request.png)

To start a group, select **Create group**, enter a name and choose at least two people. Select the camera to crop an optional group photo. Search again to add more people and tap a selected name to remove it. The new group opens when creation succeeds.

[See group creation on a phone](screens/create-group.png)

## Search a conversation

Select the magnifying glass at the top of a chat or press **Ctrl+F** or **⌘F**. Search runs on this device across loaded messages, including readable encrypted text, captions and filenames. It skips view-once content. Choose **Search older messages** to include another page.

Filter results by type or open **Sender and dates** to set a date range or choose a group member. Use the arrows to move between matches. Press Enter or select a result to jump to the message. Escape closes search.

## Group and contact details

Select the name or avatar at the top of a conversation. **Voice** and **Video** open the existing device preview before a call starts. Use **Search** to find a message or **Alerts** to mute the conversation, change sounds or enable desktop notifications. Choose **Pinned messages** to jump to the original message. The chat library groups shared photos and videos, files, links and voice notes.

- In [group details](screens/group-details.png), the badge beside the member count shows your role. Open [Members & roles](screens/group-members.png) to see who owns the group and who can manage it. Admins can change the group icon, add members, manage roles, review requests, create or revoke links and set [posting permissions and message timers](screens/group-permissions.png). [Members can review the rules on a phone](screens/group-phone.png).
- In [contact details on a phone](screens/contact-details.png) or [on a laptop](screens/contact-desktop.png), you can save or remove a contact and open a group you share. Selecting a sender’s avatar inside a group shows their profile with search and alerts for that group.

Use the back arrow or Escape to return to the overview. Select **Close panel** to return to the conversation.

## Manage conversations

In an accepted direct chat, choose **Conversation options** and **Block**. Only you see the blocked notice. The other person can still send messages and see them as sent. Those messages stay in their history and never reach you, even if you unblock them later. You can still see each other in shared groups.

Hold an inbox row on a phone or double-click it on a laptop. Right-click and Shift+F10 work too. Pin, archive, block or open the conversation. **Clear chat** removes messages and call entries from your conversation across devices. Your separate **Calls** list stays intact. **Delete chat** removes the inbox entry, with a separate option to clear history. New messages can bring the chat back. Neither action alters another participant’s copy or cancels scheduled messages.

Hover over a message for [quick actions](screens/message-actions.png). Hold a message or right-click it for reactions and more actions. Use **More reactions** to search. Select a reaction below a bubble to see who reacted or remove your reaction. Select a timestamp to see the message details. The sender can see individual seen times and pending readers. Recipients see their own read entry. Times follow the viewing device’s local time zone.

Select the pin above a conversation to jump to its source. **View all** lists the pinned messages. Both participants can pin in a direct chat. In groups, admins manage pins. View-once messages cannot be pinned.

[Chat actions](screens/chat-options.png) · [Message actions](screens/message-options.png) · [Seen times](screens/seen-time.png)

## Send now or later

- Select the smiley to browse categories, search for an emoji, or press Enter to insert the first match at the cursor.
- Open [Share & create](screens/share-tray.png) from the paperclip and choose **Gallery** to review a photo or video. You can also drop a file on the conversation or paste a photo. Crop a still image before sending. The preview shows upload progress and offers a retry if the upload fails.
- Videos sent through **Gallery**, drop or paste are compressed on your device before upload, including scheduled and view-once videos. The encoder preserves the primary soundtrack, fits the picture inside 1280 × 720 or 720 × 1280 and tries MP4, then WebM. Size savings depend on the source. If encoding is unavailable, use **Document** to send the original file. The current input and upload limits are 25 MB per file.
- Select **Document** to inspect a file locally before sending. [PDF previews](screens/document-preview.png) have pages and zoom. Text files show an excerpt. Small DOCX, XLSX and PPTX files offer a text sample when available. ZIP files can list filenames. The Office and archive previews process files up to 12 MB with limited extraction. Older binary documents and unsupported files retain a filename and size preview. The original file is uploaded only when you send or schedule it.
- Select **View once** to let each recipient open the photo or video once for ten seconds. Use **Preview** to try the timer before sending. The recipient’s viewer displays their username, disables dragging and the context menu, hides the media from print, and closes on focus loss, [tab hiding](https://developer.mozilla.org/en-US/docs/Web/API/Document/visibilitychange_event) or recognized capture keys. Browser controls cannot guarantee screenshot or screen recording prevention. Opening consumes the view even if loading fails. The caption is ordinary chat text.
- Choose **Schedule** and add text, a [photo or video](screens/schedule-photo.png), or a document. You can also select the calendar in an attachment preview to schedule the current file with an optional caption. Presets use your device’s local time. The scheduler displays the time zone and saves an absolute delivery time. Select the **Scheduled** strip to edit or cancel. The production worker checks for due messages every minute. Leave `RUN_WORKERS=1` enabled on a worker.
- The inbox shows the latest readable message or caption using your device’s key. Reading a preview leaves the chat unread. Large files can show **Attachment** until you open the conversation. View-once items and messages sent with **Open privately** keep their contents hidden in the inbox.

[Emoji search](screens/emoji-mobile.png) · [Schedule a message](screens/schedule-mobile.png) · [Photo preview](screens/one-time-photo.png)

## Share a location

Select **Location** from the paperclip menu. Check the recipient and choose **Current location** to send one fixed pin, or **Live location** to share for [10 minutes, 30 minutes, 1 hour, 8 hours, 12 hours or 24 hours](screens/share-location.png). The browser requests location access when you press send. Use HTTPS or localhost.

While sharing, keep this tab open and allow location access. You can change chats. **Stop sharing** above the inbox or **Stop** on the [live pin](screens/location-message.png) ends the share. Only one live share runs per tab. Closing the tab attempts to stop immediately. If the device sleeps or loses connectivity, the last point becomes unavailable after two minutes without an update. A disappearing message can expire sooner.

Coordinates are readable by the server. The chat history and socket notifications carry no coordinates. The location endpoint checks the original audience and current membership. Opening a pin sends its coordinates to OpenStreetMap. Live updates replace the previous point. Stopping removes it and the minute worker clears expired points. A fixed pin stays with its message.

## Share an update

Select **Status** after **Calls** in the bottom bar, then **Add a status**. Pick a color for a text update, or select a photo or video up to 25 MB. Captions and text updates allow up to 500 characters. Each update expires after 24 hours. Both people must save each other as contacts. Blocking prevents further access through the feed.

Tap a tile to start at the first unseen update. Tap the sides, swipe horizontally or use the arrow keys. Hold to pause or use the pause button. Videos start muted. Open your own updates to review viewer names and delete an update early.

[Status library](screens/status-library.png) · [Upload](screens/status-post.png) · [Viewer](screens/status-viewer.png)

## Review calls

Select **Calls** to see history in the inbox. Search the loaded entries by name or username, or filter by **All**, **Missed** or **Video**. Use **Older calls** to load earlier entries. Select a name to open the conversation.

When a call is the latest activity, its type and direction or outcome appear in the inbox preview. Drafts and typing take priority. Direct and group calls also appear alongside messages in time order. Each entry shows the type, direction, time and outcome or duration. Select a call in the conversation or the call icon in **Calls** to check your microphone and camera before calling again. Removing a call from **Calls** deletes your entry in both places. Other participants keep their copies.

History starts when this version is installed. The server stores a separate record for each participant with the conversation ID, call reference, type, direction, timing and outcome. Voice, video and connection negotiation data stay out of history. Duration starts when the call is answered. The history is included in database backups.

[Call history in the inbox and conversation](screens/recent-calls.png)

## Offline chats and device storage

After the first online visit to a production build, the service worker installs the matching app shell, scripts and document viewers. Use HTTPS or localhost. A reload restores the selected conversation in that tab. The signed-in browser can open previously loaded history pages and downloaded attachments without contacting the API. A first download still needs a connection. Browser eviction, an expired session or clearing site data can remove access to local copies.

Vibely keeps a short in-memory history and an encrypted IndexedDB replica. The local key is derived from a non-extractable browser secret and the current login. Each entry uses AES-GCM with a fresh IV and its record identifier as authenticated data. The index contains identifiers, sizes and dates. Automatic devices reuse verified content, including file bytes and locally generated previews. Passphrase devices retain the signed message envelope and require an unlock. View-once items, disappearing messages, private letters, location messages and replies referencing excluded content are skipped.

In **Profile and settings → Offline storage**, change the 256 MB limit, 30-day retention, background loading or large attachment downloads. Cleanup removes expired copies first, then older downloads before the smaller history pages. Data Saver is honored when the browser reports it. Small encrypted envelopes load together, including small files. Background loading considers three frequent or recent chats, fetches up to ten recent inline envelopes per chat and sends no read receipt. Clear copies to reclaim space without deleting messages or the device identity. New downloads can populate the cache again.

The API checks membership and returns the current page order plus changed rows using the optional `X-Vibely-History` header. Deploy the API and allow that header on any additional CORS proxy before rolling out the client. Messages received while disconnected, deletions, access changes and remote revocation require a connection to reconcile. A local copy is accessible in an unlocked session and is not a key backup.

## Device location

Open **Profile and settings → Active devices** to see each session’s sign-in IP and approximate location. The server looks up the address locally using `geoip-lite`. The included data provides country coverage. A compatible city database can add region and city. Local and private addresses get explicit labels. [IP location accuracy varies](https://support.maxmind.com/knowledge-base/articles/maxmind-geolocation-accuracy), especially with VPNs and mobile networks. Vibely does not request GPS permission.

When deploying behind a proxy, configure `TRUST_PROXY` only for your trusted proxy addresses and ensure the edge replaces untrusted forwarding headers. Follow the [Express proxy guidance](https://expressjs.com/en/guide/behind-proxies/). Direct connections use the socket address by default.

## Verification

Run `npm run verify` for the build and automated API and state checks. Stop the demo before running `npm run test:browser`. The browser suite starts its own temporary database, loopback media store and simulated camera and microphone. It includes phone and laptop viewports, multiple accounts, delayed network responses and call controls. Run physical device, relay, media hosting and push delivery checks in staging before release.

Run `VIBELY_TEST_BUILD=1 npm run test:browser -- --grep "offline library"` for the production service-worker test. It uses two accounts to check background loading without read receipts, local encryption, online and offline reloads, media previews, reconnect, download settings and sign-out cleanup.
