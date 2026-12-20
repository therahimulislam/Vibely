# Vibely chat wallpapers

Open **Profile and settings → Appearance → Chat wallpaper** to set an account default. Tap a person or group’s name in a conversation, then **Chat wallpaper**, to change just that conversation on your account.

Choose Light or Dark to edit either appearance. The active chat follows the app theme. The preview uses a fictional conversation. Expand it to see replies, a photo, a reaction and a voice note on a phone. Browse patterns, choose a color pair, change intensity or size, or switch to a solid color. Pattern changes keep the chosen colors. **Use recommended colors** loads the combination illustrated in a collection thumbnail. The thumbnails increase intensity to make fine details easier to see.

Use the bookmark beside the preview to save combinations. **Apply** saves the edits for both appearances and your favorites together. **Cancel** discards them. **Use global wallpaper** clears a chat override for the selected appearance. **Reset to default** chooses Little Moments in Morning Mist or Midnight Forest. A global change preserves all chat overrides.

[Phone editor](screens/wallpaper-editor-390.png) · [Desktop editor](screens/wallpaper-editor-1440.png) · [Phone conversation](screens/wallpaper-mobile.png) · [Light conversation](screens/wallpaper-signature.png) · [Dark conversation](screens/wallpaper-dark.png)

## Artwork

The [illustration sheet](screens/wallpaper-collection.png) shows enlarged crops in a high-contrast review color. Read the columns from left to right.

| First | Second | Third | Fourth |
| --- | --- | --- | --- |
| Vibely Signature · Little Moments | Cosmic Dreams | Botanical Journal | Little Things |
| Midnight Club | Love Letters | Japanese Zen | Wanderlust |
| Retro Nostalgia | Geometric Studio | Dreamscape | Quiet Luxury |
| Weekend Escape | Golden Hour | Evergreen | After Hours |

The library contains 205 original vector drawings including supporting details. There are 183 distinct designs used as primary motifs across the sets. Little Moments uses 88 primary designs, with 223 primary placements, 317 secondary placements and 646 tiny ornaments on its Classic tile. Each collection has its own composition, seed and selection of motifs. Some related illustrations and small ornaments recur across collections.

The 15 universal palettes and three Vibely presets give **288 combinations** before density, custom colors and solid fills. Each palette specifies the actual ink and background at 100%. Intensity interpolates between them in sRGB up to 150%. At zero the mask is omitted. Size ranges from 60% to 180%. Airy, Classic and Rich use independent placement runs at approximately 70%, 100% and 125% of the collection's base count.

## Generate and verify

Run from the repository root with root, client and server dependencies installed. The artwork tools share the server's Sharp installation.

```sh
npm run wallpapers
npm run wallpapers:check
npm run wallpapers:export
```

- The generator builds 48 lossless WebP masks at 2048 × 2048 and 16 thumbnail masks at 512 × 512 in `client/public/wallpapers/v1/`. Keep the generated runtime files with the code. Bump the asset path version and service worker rule when changing the artwork.
- The check rebuilds all mask and thumbnail alpha channels in memory, compares them to disk and checks all pairs for overlap across wrapped edges. Each Classic master is independently rendered at half-tile horizontal, vertical and diagonal offsets for comparison with cyclic pixel shifts. Inspect the resulting 3 × 3 and 5 × 5 repeats, individual crops and contact sheet in `build/wallpaper-proofs/`.
- Export also writes colored and transparent SVG and PNG masters, 2048 and 1024 lossless WebP, and 512 WebP previews for each Classic collection. Open the SVG definitions to edit individual motifs. Edit the source modules for permanent changes. The local `build/` directory is ignored by Git and excluded from the web app.

## Rendering and persistence

The generator measures the vector drawings and places them with a seeded sampler, spatial buckets and wraparound distances. A motif crossing an edge gets matching copies on adjacent edges, including corners. The runtime uses a memoized background layer behind the chat history. Its repeating alpha mask colors the artwork at a consistent 1120 CSS pixel tile width at 100%. It has no pointer events or per-message SVG elements. The palette background remains visible when a mask cannot load. The editor loads separately, observes visible thumbnails and releases temporary photo URLs when they leave the view.

The authenticated API at `/api/users/wallpapers` reads or updates one private MongoDB document per account. A chat override requires membership. There is no migration or backfill. Older accounts use the defaults until first save. Rolling back the UI and route leaves the additive collection unused. Settings refresh on sign-in, reload, reconnect and return to the tab. A stale save returns 409. Reopen the editor to review the latest version before applying again.

Personal photos support a cover crop with drag or position sliders, 100–300% zoom, dimming and blur. Choose a still JPEG, PNG or WebP up to 8 MiB, 64–10,000 pixels per side and 32 megapixels. The API checks decoded content, corrects orientation, strips metadata and saves WebP with a longest side up to 2400 pixels. Two new photos can be applied together. The account limit is 10 MiB after conversion, 32 favorites and 1,000 chat overrides. Removing the final reference, including favorites, removes the saved photo.

Private photos are account data, readable by the server for processing. Only the owner can fetch them through the authenticated photo endpoint. Wallpaper edits create no chat events. The existing encrypted local cache stores preferences and previously loaded photo bytes under the signed-in account, subject to its retention and storage settings. The public service worker caches only built-in masks on demand. Offline changes can be previewed and applied after reconnection while the editor stays open.

## File map

| Scope | Files |
| --- | --- |
| New editor and renderer | `client/src/wallpapers/` contains `Wallpaper.jsx`, `Editor.jsx`, `catalog.js`, `store.js`, `image.js`, `wallpaper.css`, `editor.css` |
| New artwork and tools | `client/scripts/wallpapers/` contains `ink.mjs`, `outdoors.mjs`, `everyday.mjs`, `wild.mjs`, `sky.mjs`, `studio.mjs`, `plates.mjs`, `pattern.mjs`, `make.mjs` |
| New assets and documentation | `client/public/wallpapers/v1/*.webp`, `docs/screens/wallpaper-*.png`, this guide |
| New server code | `server/src/models/Wallpaper.js`, `server/src/routes/wallpapers.js` |
| Updated integration | `client/src/App.jsx`, `client/src/components/chat/MessageArea.jsx`, `client/src/components/user/ChatDetailsDrawer.jsx`, `client/src/components/user/UserProfile.jsx`, `client/public/sw.js`, `server/src/routes/userRoutes.js` |
| Updated tooling and documentation | `package.json`, `server/package.json`, `server/package-lock.json`, `README.md` |
| Updated tests | `client/test/chat.test.mjs`, `client/test/browser/messaging.spec.js`, `server/test/phase3.test.js` |


## Verification checklist

- [x] Reviewed the existing site, app navigation, themes, chat layout, authentication, offline cache and API conventions.
- [x] Generated the illustration library, Little Moments and the other fifteen collections. Inspected high-contrast studies, repeated tiles and the five requested Signature color treatments.
- [x] Integrated the account and chat editors, light and dark appearances, private photo storage, fallback rendering and offline cache.
- [x] Ran `npm run wallpapers:export` and `npm run wallpapers:check`. All 48 masks and 16 thumbnails matched. Placement checks and Classic seam comparisons passed.
- [x] Ran `npm run verify`. Environment and server syntax checks passed, all 34 client tests and 45 server tests passed, and the production client built. Vite reported a large-chunk warning and an older Browserslist database. There is no standalone type-check or lint script in this checkout.
- [x] Ran `PLAYWRIGHT_CHANNEL=chrome VIBELY_TEST_BUILD=1 npm run test:browser -- --grep wallpaper` against local fixtures. Four tests passed. Set `VIBELY_CAPTURE=1` to refresh the UI screenshots. Coverage includes the two theme defaults, global and chat precedence, favorites, reset, invalid inputs, keyboard controls, interaction with a draft, network failure, photo repositioning, offline pattern and photo recovery, and two-browser revision conflicts.
- [x] Inspected the browser captures. Checked layouts at 360 × 800, 390 × 844, 430 × 932, 768 × 1024, 1024 × 1366, 1440 × 900 and 1920 × 1080, plus 844 × 390 and 390 × 480. The fallback test blocks artwork, checks that the default chat requests only the selected mask, and measures at least 4.5 to 1 text contrast on the incoming and outgoing bubbles, author labels and date chips in both default Grove modes.
- [ ] The wider production-build browser suite is not green. The full run with the first two wallpaper tests had 58 passes, 16 failures and 2 skipped calling scenarios. On isolated reruns of those 16 scenarios, the same six passed and the same ten failed on this working tree and on base revision `d677045`. The ten involve gallery filenames, retry, plan state, location sharing, scheduled media, encryption UI and a call flow. Some rely on development-only module paths. The original application logic and those assertions were left intact.
- [ ] Physical Android, iOS, foldable and low-memory device profiling remain unverified. The short viewport approximates a keyboard. These checks cover Chrome, the default Grove bubbles and a subset of message types. There is no separate chat sticker renderer to test in this checkout. No production data or deployment was changed.
