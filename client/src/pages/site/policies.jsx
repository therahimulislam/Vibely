import { Link } from 'react-router-dom';
import { contactEmail, emailLink } from './details';
import { terms } from './terms';

const privacy = {
    title: 'Privacy Policy',
    description: 'What Vibely collects, how your information moves between devices and the choices you have about sharing it.',
    sections: [
        ['overview', 'Who handles your information', <>
            <p>This policy covers the Vibely website, accounts, chats and calls. Contact Vibely at <a href={emailLink('Privacy request')}>{contactEmail}</a> with a privacy question or a request about your data.</p>
            <p>We receive information from you, your browser and people you interact with. For example, a friend might save your contact, invite you to a group or include your name in a message.</p>
        </>],
        ['information', 'Information we collect', <ul>
            <li><strong>Account and profile.</strong> Your name, email, username, password hash or Google account identifier, verification records and acceptance of the terms. You can add a profile photo, bio and links.</li>
            <li><strong>Conversations.</strong> Messages, files, voice notes, older synced drafts, scheduled posts, reactions, read receipts and the people and groups involved. We also store chat requests, contacts, blocks, plans, votes and RSVPs.</li>
            <li><strong>Activity and devices.</strong> Sign-in IP, approximate location inferred from it, browser, operating system, device identifier, session activity, online status, preferences and notification subscriptions.</li>
            <li><strong>Support.</strong> When you reach out, we receive your email address and what you include. An in-app report records both account IDs and the explanation you provide.</li>
        </ul>],
        ['purposes', 'Why we use it', <>
            <p>We use account and conversation information to verify sign-ins, find contacts, deliver messages, connect calls and keep your activity in sync. Smart Catch Up checks group changes and recent questions addressed to you. It does not send the conversation to an external AI service.</p>
            <p>We use session records and reports to protect accounts, investigate abuse and resolve technical problems. Where a legal basis is required, the basis depends on the purpose. These may include providing the service you requested, legitimate interests in security and abuse prevention, consent for optional processing and legal obligations.</p>
        </>],
        ['messages', 'Messages and calls', <>
            <p><strong>New chat messages and attachments are end-to-end encrypted.</strong> Your browser encrypts them before sending or scheduling. Poll questions and choices, shared coordinates, plan titles, places and decision text are also encrypted. New chat drafts stay in this browser tab. Vibely can see who participates, message sizes, timing, plan time zones, RSVPs, poll votes and reactions. Status posts, older synced drafts and previously unencrypted content remain readable by the service. Verify recipient keys through the Encrypted message option before sharing sensitive information.</p>
            <p>When you approve a new browser, your trusted device encrypts a copy of your original private key for that browser. Vibely relays the encrypted copy. Requests expire after five minutes. The linked browser stores the key locally even after sign-out. Only approve your own trusted devices.</p>
            <p>Vibely encrypts call audio, video and screen shares end to end. You choose whether to share your screen and include sound. Camera filters and backgrounds run on your device. Call history includes the conversation, type, times and outcome. It contains no recording.</p>
            <p>When Vibely uses LiveKit Cloud, it relays all one-to-one and group calls. LiveKit receives your IP address and connection details and can see room membership and track activity. Other callers do not receive your IP address through the call. On servers that allow direct connections, other callers may see your IP address and services such as Google STUN may receive it. Check Relay calls only in Privacy &amp; recovery to see which setting applies.</p>
        </>],
        ['audience', 'Who can see what', <>
            <p>Other signed-in people can search for your name or username and see your profile picture. Information you add to your profile can be visible to others. A person can send you a chat request before you decide whether to accept.</p>
            <p>People in a conversation can see what you share there. Mutual contacts can see eligible status updates, and the author can see who viewed them. Recipients may save copies outside Vibely. Use the <Link to="/safety">Safety center</Link> to learn about blocks, reports and safer sharing.</p>
        </>],
        ['location', 'Location and permissions', <>
            <p>The approximate sign-in location in Active devices comes from your IP address. Sending a location pin is a separate choice that uses your browser’s location permission. A fixed pin stays with its message. A live share replaces the previous point as you move, for the duration you select.</p>
            <p>New pins and live updates use end-to-end encryption. Earlier pins may still be readable by Vibely. Opening a pin on OpenStreetMap sends them to that provider. Use Stop sharing to end a live share early. You can also revoke location, camera, microphone and notification permissions in your browser’s site settings.</p>
        </>],
        ['providers', 'Providers and international use', <>
            <p>Hosting, database, media storage, email delivery, call relay and push providers handle information needed for their parts of the service. For example, Cloudinary can store uploaded media, and your browser’s push service receives a subscription endpoint and a notification payload.</p>
            <p>Loading fonts and sign-in tools can connect your browser to Google. When you choose Google sign-in, we receive your account identifier, name, email and profile image. When available, Tenor receives GIF search requests. See <Link to="/cookies">Cookies and storage</Link> for browser details.</p>
            <p>People you contact and providers may be in other countries. Data protection rules can differ. Contact us for information about the providers, locations and transfer arrangements relevant to your account. We may also disclose information when required by applicable law.</p>
        </>],
        ['retention', 'How long data stays', <>
            <p>New sign-ins last up to 30 days. Status posts expire after 24 hours. Live sharing can run from 10 minutes to 24 hours. Ending a share removes the live point, and a background task clears expired points. Push subscriptions expire after seven days unless renewed.</p>
            <p>Account information, ordinary chat history and call records can remain beyond a session. Clearing a chat for yourself may leave other people’s copies intact. We assess retention for support and report records based on resolution, abuse prevention and legal needs. Backup copies can persist after changes to live data.</p>
        </>],
        ['choices', 'Your choices and rights', <>
            <p>Edit your profile, control presence and notifications, or end other sessions in Profile &amp; settings. Signing out leaves the local encryption key on your device. Back it up before clearing browser storage.</p>
            <p>Depending on where you live, you may have rights to access, correct, delete or receive a portable copy of personal data, object to or restrict processing, withdraw consent or complain to a data protection authority.</p>
            <p>To make a request, including account deletion, email <a href={emailLink('Privacy request')}>{contactEmail}</a> from your account address and explain what you need. We may ask you to verify your identity. Never send your password, verification code or private key.</p>
        </>],
        ['children', 'Young people and changes', <>
            <p>If a child has shared personal information without required permission, a parent or guardian can <Link to="/contact?topic=privacy">contact Vibely</Link> for help. Include only the details needed to identify the concern.</p>
            <p>We update the date on this page when this policy changes. Where necessary, we will provide additional notice about material changes.</p>
        </>],
    ],
};

const cookies = {
    title: 'Cookies and storage',
    description: 'How Vibely remembers this browser, restores your session and keeps encryption keys on your device.',
    sections: [
        ['basics', 'How storage works', <>
            <p>Cookies are small values a browser can send back to a site. Web storage and IndexedDB let an app keep data on a device. Vibely uses local storage and session storage for sign-in and preferences.</p>
            <p>Some storage is specific to a single tab. Other data stays available to tabs on the same site and browser profile, including after a restart.</p>
        </>],
        ['login', 'Sign-in and preferences', <>
            <p>Local storage holds access and refresh tokens. A short-lived token lets the app contact the service. A refresh token can restore a session for up to 30 days from sign-in. Signing out removes both tokens.</p>
            <p>A device identifier helps Vibely recognise this browser in Active devices. Your theme and related display choices may remain until you change them or clear site data.</p>
        </>],
        ['drafts', 'Drafts and offline use', <>
            <p>Session storage can hold a pending invitation, an unsent draft or messages waiting for a connection. Some of these entries are protected with a key tied to the current login. New drafts stay in this tab and are cleared on sign-out.</p>
            <p>A service worker caches public application files such as scripts, styles and icons. The service worker skips authenticated API requests. Recently opened chats can also stay in memory for quick access.</p>
            <p>While you’re signed in, Vibely can save an encrypted profile, inbox, messages, thumbnails and downloaded files in IndexedDB. A local index tracks identifiers, sizes and dates for cleanup. View-once and disappearing messages are excluded. Anyone with access to your unlocked browser session may be able to read saved conversations.</p>
            <p>Open <strong>Profile &amp; settings → Offline storage</strong> to clear copies, adjust downloads or change the default 256 MB and 30-day limits. Signing out clears these copies. While you’re offline, changes such as a remote sign-out or a deleted message can take effect only when you reconnect.</p>
        </>],
        ['keys', 'Keys on this device', <>
            <p>Vibely uses IndexedDB to store key material for encrypted messages. Local storage may also keep key verification choices or a passphrase-protected key. Signing out does not erase this material.</p>
            <p>Save a protected backup under <strong>Profile &amp; settings → Privacy &amp; recovery</strong> before clearing site data. A password reset alone cannot recover an encrypted conversation if you lose your only key.</p>
        </>],
        ['third-parties', 'Other services', <>
            <p>External fonts, Google sign-in, GIF search, hosted media and notification providers may receive network details such as your IP address. Providers may set or read their own cookies or storage according to your browser settings and their policies.</p>
            <p>For details about information sent to the service, read the <Link to="/privacy">Privacy Policy</Link>.</p>
        </>],
        ['manage', 'Manage site data', <>
            <p>In your browser, open site settings for Vibely. You can review permissions, block third-party cookies or clear saved data. Restricting storage may prevent sign-in, offline recovery or encrypted messaging from working.</p>
            <p>On a shared device, use your own browser profile and sign out when finished. Clearing local data does not delete your server account. <Link to="/contact?topic=privacy">Contact us</Link> for account or data requests.</p>
        </>],
    ],
};
const copyright = {
    title: 'Copyright',
    description: 'How to share creative work responsibly, request permission or tell us about a possible infringement.',
    sections: [
        ['ownership', 'Creative work on Vibely', <>
            <p>© {new Date().getFullYear()} Vibely. All rights reserved.</p>
            <p>Vibely and its licensors retain their rights in the website, software, designs, text and artwork. The Vibely name and logo identify the service. Please ask before using them in a way that suggests a partnership or endorsement.</p>
            <p>Other names and marks belong to their respective owners. Open-source components, fonts, illustrations and icons may carry separate licences. Those licences and permissions provided by law continue to apply.</p>
        </>],
        ['your-work', 'Your photos, words and files', <>
            <p>Sharing an original photo in a group does not transfer your ownership to Vibely. You allow us to handle it to provide the service as described in the <Link to="/terms#content">Terms and Conditions</Link>.</p>
            <p>Before reposting someone else’s work, check whether you have permission, a suitable licence or another lawful basis to do so. Naming the creator alone may not give you permission to share.</p>
        </>],
        ['notice', 'Report a copyright concern', <>
            <p>If you own the rights or have authority to act for the owner, email <a href={emailLink('Copyright report')}>{contactEmail}</a>. To help us find and assess the issue, include the following.</p>
            <ul>
                <li>Your name, reply address and relationship to the rights owner.</li>
                <li>A description of the original work and a link to it, if one is available.</li>
                <li>Where the material appears on Vibely, such as a username, message date and time zone.</li>
                <li>Why you believe the use is unauthorised, a good-faith statement that your information is accurate and your typed signature.</li>
            </ul>
            <p>Avoid sending unrelated chat history, personal documents or private keys. We may need more context to identify material in private conversations.</p>
        </>],
        ['review', 'Questions and review', <>
            <p>If you believe your work was restricted in error, reply to the notice or contact us with the reference, your explanation and any relevant licence or permission. For a request to use Vibely materials, tell us what you want to use and where it will appear.</p>
            <p><Link to="/contact?topic=copyright">Contact Vibely about copyright</Link></p>
        </>],
    ],
};

const safety = {
    title: 'Safety center',
    description: 'Practical ways to protect your account, choose who can contact you and get help when something feels wrong.',
    sections: [
        ['requests', 'Before you accept a request', <>
            <p>Check the username as well as the profile photo. If someone you recognise asks for a code, money or a private document, confirm with them through another channel first.</p>
            <p>Decline unwanted requests. Respect other people’s decisions, avoid adding them to groups without permission and keep private conversations private.</p>
        </>],
        ['account', 'Protect your account', <>
            <p>Choose a unique password and keep email verification codes to yourself. Review <strong>Profile &amp; settings → Active devices</strong> and sign out unfamiliar sessions. A sign-in location is an estimate based on the network and can be inaccurate.</p>
            <p>If you’ve lost access, secure your email first. Then <Link to="/forgot-password">reset your password</Link> or recover the Google account you used to sign in. Keep a separate backup of your encryption key.</p>
        </>],
        ['sharing', 'Share with care', <>
            <p>Check the group members before sharing photos or a location. A disappearing message or view-once photo can still be captured with another device. Use the separate Encrypted message option for sensitive content and verify keys with your recipient.</p>
            <p>A fixed location is a single pin. A live location updates as you move. Choose the shortest useful duration and press <strong>Stop sharing</strong> above the inbox when you’re finished.</p>
        </>],
        ['report', 'Block or report someone', <>
            <p>In a direct chat, open Conversation options and choose Block or Report. Blocking limits direct contact. People who share a group with you may still see what you post there.</p>
            <p>When reporting, describe what happened in up to 500 characters. The report includes your account ID, the other account ID and your explanation. Vibely does not automatically attach your conversation.</p>
            <p>For help beyond an in-app report, <Link to="/contact?topic=safety">contact us about safety</Link>. Leave out passwords, verification codes and private images.</p>
        </>],
        ['urgent', 'If there is immediate danger', <p>Contact emergency services where you are or reach out to someone nearby who can help. Vibely calls, reports and email support do not provide emergency assistance.</p>],
    ],
};

export const policies = { privacy, terms, cookies, copyright, safety };
