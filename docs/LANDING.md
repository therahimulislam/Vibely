# Vibely’s public website and signup

## What visitors see

Open [the local demo](http://127.0.0.1:5180/) after starting `npm run demo`. In a new browser profile, the home page follows Weekend Club on a trip to Willow Lake. The tour uses fictional examples and local state. It never joins a call, requests location access, changes account preferences or sends a message.

- Switch between day and night in the lake scene. Sign-in, signup, email verification and password reset follow this choice for the current tab, even after a refresh. The inbox keeps its own appearance setting. Select **See how it works** to open the tour.
- Open **Group plans**, select **Going**, then **Try a time change** to see how reconfirmation works.
- Choose **Calls** and zoom in on the map to read the meeting time at the pier. The preview shows fixed zoom levels. During a call you can also pan.
- Explore scheduled messages, location sharing, shared files and status updates under **Sharing**. **Style** uses five patterns and light and dark colors from the [chat wallpaper catalog](../client/src/wallpapers/catalog.js).
- The **Privacy** and **FAQ** sections link to the complete privacy policy and help center.

Use **Log in** to enter the demo as `riya@example.com` with `local-fixture`. Opening `/` again in the same browser profile goes straight to the inbox. **Sign out** still clears the session and takes all signed-in tabs to the login page. The Vibely logo on the login page returns to the public home page.

## Public pages

Anyone can open these pages directly, including people who have already signed in. The profile panel opens the links in a separate tab to keep a conversation available.

| Page | Purpose |
| --- | --- |
| [About](http://127.0.0.1:5180/about) | The reason for Vibely and how group plans work |
| [Help center](http://127.0.0.1:5180/help) | Search and filter answers locally without sending the query to a server |
| [Contact](http://127.0.0.1:5180/contact) | Choose an email subject or copy the public address |
| [Safety center](http://127.0.0.1:5180/safety) | Chat requests, account recovery, sharing, blocking and reporting |
| [Privacy Policy](http://127.0.0.1:5180/privacy) | Account data, ordinary and encrypted messages, calls, location, providers and privacy requests |
| [Terms and Conditions](http://127.0.0.1:5180/terms) | The same terms displayed during signup |
| [Cookies and storage](http://127.0.0.1:5180/cookies) | Tokens, preferences, drafts, browser keys and clearing data |
| [Copyright](http://127.0.0.1:5180/copyright) | Ownership, permitted use and reporting concerns |

The app also recognises `/privacy-policy` and `/terms-and-conditions`. When hosting the client, keep the fallback to `index.html` for direct page visits. The existing [Vercel configuration](../client/vercel.json) provides this rewrite.

[Public site settings](../client/src/pages/site/details.js) contain the contact address, date and displayed terms version. The contact links open a local email draft addressed to [general@vibely.com](mailto:general@vibely.com). A visitor chooses when to send it. The site does not submit a ticket or store a contact form. Verify that the mailbox is active and monitored before publishing.

## Policy review before publication

The policy text is a draft in English. Vibely is the public name supplied for the site. Confirm the legal operator, location, relevant age rules, processing grounds, cross-border arrangements, retention practices and request handling for each intended market. Confirm actual providers, browser storage and production settings before publication. Keep old terms versions available for the corresponding acceptance records.

Review the notices against the [ICO transparency guidance](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/individual-rights/individual-rights/right-to-be-informed/) for purposes, recipients and retention. The [European Commission’s overview of individual rights](https://commission.europa.eu/law/law-topic/data-protection/information-individuals_en) describes EU rights and their limits. [WIPO’s copyright guidance](https://www.wipo.int/en/web/copyright/faq-copyright) explains ownership, permissions and differences across countries. These sources do not establish compliance for any particular deployment.

## Session lifetime

New sign-ins receive a 30-day refresh token. Access tokens last at most 15 minutes. Renewal checks the server’s record for the device and caps the new access token at the original refresh deadline. Visits do not move the deadline. Previously issued refresh tokens keep their original expiration.

The client verifies a saved session before choosing which home view to render. If the access token is missing or expired, the client tries to renew it. An expired or revoked login on a fresh visit to `/` shows the public page. A network failure preserves stored credentials for a retry. Group invitations still route through login.

## Creating an account

Email signup and password reset require at least eight characters and one digit (0–9). The form shows each requirement as the visitor types. The API enforces both rules. Existing users can still sign in with their current password.

**Get started** and **Start chatting** open signup. People can read the terms without losing their form entries. Closing the terms leaves the checkbox unchanged. Email signup and first-time Google registration require the JSON boolean `termsAccepted: true`. An existing Google account can still sign in without repeating registration.

The server records the acceptance time and version in `User.termsConsent` and excludes this field from the account response. Review the draft [Terms and Conditions](../client/src/pages/site/terms.jsx) before launch. When publishing a new version, update both the displayed version and the version in [recordAgreement](../server/src/services/authService.js).

## Verification

Run `npm run verify` for client and server tests and the production build. The session tests simulate renewal just before expiry and rejection at the deadline. The Google tests use a simulated identity. The local demo captures email codes in memory and disables real Google login.

Stop the demo before running `npm run test:browser`. It starts a dedicated test server and checks the public page, mobile navigation, signup, renewal, invitations, device revocation and sign-out.

## Illustration credits

The built-in image generation tool created the three original JPEG scenes and the [anime panorama](../client/public/landing/bay-anime.webp) based on the original bay scene. The panorama appears on the landing and About pages. The page renders the phone, conversation, decorative paper plane and interactive examples separately. The [tour artwork](../client/public/landing/) includes hand-coded SVGs for the map, sunset, stars, moonlight and speech bubbles.

<details>
<summary>Original prompts and website assets</summary>

[Lake panorama](../client/public/landing/lake.jpg)

> Create a panoramic 3:1 wide full-bleed scenic illustration for Vibely. Art only, no typography, no UI. Luminous morning at a jade alpine lake, in refined contemporary illustrated travel poster style, gently textured gouache and screenprint grain, clean graphic layered silhouettes and delicate hand-painted details. The top third is empty luminous warm ivory sky, fading into apricot near the horizon. Open composition. Mountains are misty mint, seafoam and eucalyptus teal receding in layers into the distance, low on the left, sweeping upwards on the far right. A small flat golden apricot sun just above the horizon slightly LEFT of center at x=41%, a few tiny flying birds near it, long cream clouds. Turquoise lake with elegant horizontal ripples and a trail of sunlit reflections. A single tiny canoe with two friends wearing vermilion and yellow paddling on the water below the sun. Both far edges are framed by clusters of dark emerald conifers, some layered soft leafy green trees. A tiny inviting orange-roofed lakeside cottage on the left shore, a few foreground dark green leaf clusters with little orange wildflowers along the very bottom corners. Intentional, warm, optimistic, premium editorial quality, charming, rich green contrast, stylized, no outlines. Keep center open. No text, no border, no frame, no logos, no gradients of blue or purple.

[Weekend Club selfie](../client/public/landing/friends.jpg)

> A candid landscape-format 16:9 smartphone group selfie of three close adult friends on a bright hike in the mountains. Three expressive happy faces up close, smiling naturally at camera, faces clearly separated, arranged in an even horizontal row. On the left a young adult South Asian woman with long wavy dark hair wearing a cream pullover, in the center a young adult man with short curly brown hair and stubble in a forest green shirt, on the right a young adult East Asian woman with a bob and a mustard yellow beanie and orange sweater. Realistic warm sunlit skin and loose hair, joy, casual lifestyle photo. Turquoise alpine lake and pine trees in the background. No text, borders, watermarks, graphic elements or visible phones.

[Original bay illustration](../client/public/landing/bay.jpg)

> Create a premium, original panoramic editorial illustration, ultra-wide 3:1 landscape, edge-to-edge artwork only. Two adult friends living far apart, sharing a quiet moment by messaging on their phones across a stylized coastal city and a green bay. Contemporary travel poster, finely textured gouache on ivory paper, exquisitely designed layered graphic shapes with painterly brush grain. Left foreground at the 16% position, waist-up relaxed young adult South Asian woman with dark wavy hair in a breezy mustard yellow shirt smiling down at her small phone, by balcony greenery, tall warm old-town buildings behind her. Right foreground at 84%, relaxed young adult man with brown skin and short dark curly hair, green shirt, seated with a phone, soft forest hills and rooftops behind him. The artwork flows as one continuous panoramic scene. Keep the faces away from edges. Between them across the wide center, luminous mint and turquoise blue-green sea, a tiny sailboat, distant teal hills, a long elegant low arched bridge, soft peach sun, swallows and stretched cream clouds in a pale apricot sky. Add a single small white paper airplane with a subtle looping dashed flight path across the center sky, a playful visual connection. Soft rich emerald leaves with a few tangerine blossoms frame the bottom corners. Candid affectionate human mood, elegant editorial quality. The two phones are realistically held, very small in hands. Medium shot, landscape dominant. No outlines, no text anywhere, no logos, no symbols, no interface, no speech bubbles, no watermark, no borders.

</details>
