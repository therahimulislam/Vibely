import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, Search, X } from 'lucide-react';
import PublicLayout from './PublicLayout';

const articles = [
    ['Account', 'How do I create an account?', 'Select Get started, enter your name, email and password, then read and agree to the Terms and Conditions. Choose Create Account and enter the six-digit code sent to your email. You can change your username in Edit profile.'],
    ['Account', 'I forgot my password. How can I sign in?', 'Use Forgot password on the login page. Enter the email linked to Vibely and use the reset code from your inbox. For a Google login, use the same Google account you started with.', '/forgot-password', 'Reset password'],
    ['Account', 'Why does Vibely open straight to my chats?', 'A new sign-in lasts up to 30 days in the same browser. To leave a shared device, open Profile & settings and choose Sign out. Review Active devices to sign out of other browsers.'],
    ['Account', 'How do I delete my account?', 'Email us from the address on your account and ask for deletion. We may need to confirm your identity. Signing out or clearing the browser does not close your account.', '/contact?topic=privacy', 'Request account deletion'],
    ['Messaging', 'How do I sync earlier messages?', 'Sign in on the new browser. Open Vibely on a device with your original history and select Approve device. Only approve a sign-in you recognise. If the request expires, choose Sync earlier messages in a chat and request approval again. You can also use your encrypted backup.'],
    ['Messaging', 'How do I start a new chat?', 'Choose New chat and search for a name or username. Send a chat request. When the person accepts, you can message and call each other.'],
    ['Messaging', 'How do I schedule a photo or video?', 'Add your file from the paperclip menu. Choose Schedule in the preview, then select a future date and time. To send a video in its original quality, attach it as a document.'],
    ['Messaging', 'How do group plans and RSVPs work?', 'In a group with Plans enabled, open a message’s options and create a plan. Add a time and place. Members can respond and reconfirm when details change. Look in Catch up for questions and decisions you missed.'],
    ['Messaging', 'Who can see my status?', 'Status updates are available for 24 hours to eligible mutual contacts. Both of you must have saved each other. Open your own update to see views or remove it.'],
    ['Calls', 'Why isn’t my microphone or camera working?', 'Check site permissions for Vibely in the browser. Allow microphone access for voice calls and camera access for video. Close other apps using the device, reload Vibely and try the call again.'],
    ['Calls', 'How do I switch cameras or change my background?', 'During a video call, select Flip to switch cameras. Choose Effects to apply a filter, blur your surroundings or select a background. Effects depend on your browser and device.'],
    ['Calls', 'How do I share my screen with sound?', 'Choose Share, then Choose screen. Select a tab, window or display and enable audio if your browser offers it. Mute controls your microphone. Use Mute shared audio for the presentation. Some devices can only watch screen shares.'],
    ['Calls', 'How do encrypted group calls work?', 'Up to 32 people can join, including the host. There is no call timer that cuts you off. The call ends when the host leaves. On a new device, restore your encryption key in Privacy & recovery if prompted.'],
    ['Calls', 'Why does a call need a relay?', 'A relay helps calls connect across different networks and keeps your IP address hidden from other callers. On LiveKit Cloud, Vibely uses a relay for every voice and video call. If the relay is unavailable, try another network or contact support.', '/contact', 'Contact support'],
    ['Calls', 'Where can I find a missed call?', 'Open Calls in the bottom bar to see call history. You can also find call events in the conversation with the person or group.'],
    ['Privacy', 'Are all messages encrypted?', 'New chats and scheduled messages require recipient keys. If someone hasn’t set up a key, ask them to sign in and then retry. Older messages may still be readable by Vibely. Back up your key before clearing the browser or changing devices.', '/privacy#messages', 'Read about messages and calls'],
    ['Privacy', 'How do I stop live location sharing?', 'Press Stop sharing above the inbox or Stop on the live pin in your conversation. You can also change location permissions in your browser.', '/privacy#location', 'Location and permissions'],
    ['Privacy', 'How do I block or report someone?', 'In a direct conversation, open Conversation options and choose Block or Report. Only you see the block notice. Direct messages sent while blocked won’t reach you, even after you unblock the person. A report lets you describe the problem without attaching the full chat.', '/safety#report', 'Go to the Safety center'],
];

const categories = ['All', ...new Set(articles.map(([category]) => category))];

export default function Help() {
    const [query, setQuery] = useState('');
    const [category, setCategory] = useState('All');
    const input = useRef(null);
    const words = query.trim().toLowerCase().split(/\s+/);
    const results = articles.filter(([topic, question, answer]) => {
        const text = [topic, question, answer].join(' ').toLowerCase();
        return (category === 'All' || category === topic) && words.every(word => text.includes(word));
    });
    const reset = () => {
        setQuery('');
        setCategory('All');
        input.current.focus();
    };

    return <PublicLayout title="Help center" description="Find answers about signing in, chats, calls, group plans and privacy on Vibely.">
        <section className="help-hero">
            <p className="site-kicker">Help center</p>
            <h1 className="site-title">How can we help?</h1>
            <div className="help-search">
                <Search aria-hidden="true" size={22} />
                <input type="search" value={query} ref={input} onChange={event => setQuery(event.target.value)}
                    aria-label="Search help articles" placeholder="Search chats, calls, accounts…" />
                {query && <button aria-label="Clear search" onClick={reset}><X size={18} /></button>}
            </div>
        </section>
        <div className="help-list home-width">
            <div role="group" aria-label="Filter by topic" className="help-filter">
                {categories.map(topic => <button key={topic} aria-pressed={topic === category} onClick={() => setCategory(topic)}>{topic}</button>)}
            </div>
            <p role="status">{results.length} {results.length === 1 ? 'article' : 'articles'}</p>
            {results.map(([, question, answer, url, label]) => <details key={question}>
                <summary>{question}<ChevronDown size={19} /></summary>
                <p>{answer}</p>
                {url && <Link to={url}>{label} <ArrowRight size={17} /></Link>}
            </details>)}
            {!results.length && <div className="help-empty">
                <p>We couldn’t find a match. Try a shorter search or another topic.</p>
                <button onClick={reset}>Show all articles</button>
            </div>}
        </div>
        <section className="site-invite home-width">
            <h2>Still have a question?</h2>
            <Link className="home-primary" to="/contact?topic=support">Contact us <ArrowRight /></Link>
        </section>
    </PublicLayout>;
}
