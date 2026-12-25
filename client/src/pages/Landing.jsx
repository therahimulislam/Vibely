import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
    ArrowDown, ArrowRight, CalendarDays, Check, ChevronDown, KeyRound,
    MessageCircle, Moon, Phone, Plus, ShieldCheck, Sparkles, Sun, Users, Video,
} from 'lucide-react';
import PublicLayout, { SiteHeader } from './site/PublicLayout';
import ChatPreview, { VoiceNote } from './ChatPreview';
import useThemeStore from '../store/useThemeStore';
import { CallsTour, Invitation, SharingTour, StyleTour, TourNav } from './LandingTour';

const features = [
    {
        title: 'Messages and voice notes', icon: MessageCircle,
        description: 'Send the photos, record a voice note or schedule a message for the moment your friend wakes up. Pin the meeting point so it’s easy to find tomorrow.',
    },
    {
        title: 'Voice and video calls', icon: Video,
        description: 'Go from a text to a face-to-face conversation. Flip cameras or blur the room behind you on supported devices. Recent and missed calls stay right in your chat.',
    },
    {
        title: 'Group plans', icon: CalendarDays,
        description: 'Turn a message into a plan with a time, place and RSVPs. If the meeting point or time changes, everyone gets to confirm again. Try an RSVP in the preview.',
    },
    {
        title: 'Smart Catch Up', icon: Sparkles,
        description: 'Missed a hundred messages? Check what changed, see decisions your group recorded and jump to the original conversation. Reviewing changes keeps your chat unread.',
    },
];

const questions = [
    ['Can I use Vibely on my phone and laptop?', 'Yes. Open Vibely in your browser and sign in on each device. You can check your signed-in devices and sign out of old sessions from Profile & settings.'],
    ['How do I find my friends?', 'Choose New chat and search for a name or username. Send a chat request. Once your friend accepts, you can start messaging and calling.'],
    ['How do I make a group plan?', 'In a group with Plans enabled, open a message’s options to create a plan. Add the details and invite the group to RSVP. Group admins can enable Plans in Conversation options.'],
    ['What does Smart Catch Up show?', 'See changes to the plan and decisions your group recorded, including outcomes linked to a poll. You can follow a plan or set a personal reminder. Question detection only works with older unencrypted messages.'],
    ['Can I use Vibely with a larger group?', 'Group chats support up to 11,000 members. Admins can manage invite links, review requests and choose who can post. Up to 32 people can join a call, including the host.'],
    ['How does view once work?', 'Choose View once before sending a photo or video. Each recipient can open it once. A recipient could still capture it with another device, so share with people you trust.'],
    ['How do I keep my chats when I switch devices?', 'Sign in on the new device. On a device that already has your history, tap Approve device. Keep an encrypted backup before clearing browser data.'],
    ['What can I see offline?', 'While you’re signed in, this browser can keep recent chats and downloaded files on your device. What’s available depends on what you’ve opened and the space available. View-once and disappearing messages stay out of this cache.'],
    ['How long do I stay signed in?', 'A new sign-in lasts up to 30 days in the same browser. Return to Vibely during that time and your chats open automatically. On a shared device, sign out when you finish.'],
];

function Hero() {
    const night = useThemeStore(state => state.landingTheme === 'dark');
    const toggleNight = useThemeStore(state => state.toggleLandingTheme);
    return <section className="home-hero" id="home" aria-labelledby="home-title" data-night={night}>
        <div className="home-scenery" aria-hidden="true">
            <img className="home-panorama" alt="" src="/landing/lake.jpg" fetchpriority="high" />
            <div className="home-dusk" />
            <div className="home-night">
                <div className="home-stars" />
                <div className="home-panorama">
                    <div className="home-night-lake">
                        <img alt="" src="/landing/moonlight.svg" />
                    </div>
                </div>
            </div>
            <div className="tour-moon" />
        </div>
        <SiteHeader />
        <div className="home-intro home-width">
            <div className="home-copy">
                <h1 id="home-title">A little closer,<br />
                    <em>every day.<svg viewBox="0 0 354 27" fill="currentColor" aria-hidden="true">
                        <path d="M3 21C75 2 259-9 349 13c5 2 4 6-2 5C235 3 96 17 7 26c-7 1-9-3-4-5Z" />
                    </svg></em>
                </h1>
                <p>From quick hellos to weekend plans, Vibely brings messages, calls, and your favorite people together.</p>
                <div className="home-actions">
                    <Link className="home-primary" to="/signup">Start chatting <ArrowRight /></Link>
                    <a className="home-explore" href="#features"><span><ArrowDown /></span> See how it works</a>
                </div>
            </div>
            <ChatPreview />
        </div>
        <button className="tour-light" aria-label="Night view" aria-pressed={night}
            title={night ? 'See the lake by day' : 'See the lake at night'} onClick={toggleNight}>
            <Sun size={17}/><Moon size={17}/>
        </button>
    </section>;
}

function FeaturePreview({ index }) {
    const [choice, setChoice] = useState('');
    const [later, setLater] = useState(false);
    return <div className="feature-scene" data-preview={index} key={index} role="group" aria-label="Feature preview">
        <svg className="feature-orbits" viewBox="0 0 600 500" aria-hidden="true" fill="none">
            <g transform="rotate(-34 300 250)" stroke="currentColor">
                <ellipse cx="300" cy="250" rx="314" ry="168"/>
                <ellipse cx="300" cy="250" rx="343" ry="202" strokeDasharray="4 6"/>
                <circle cx="300" cy="82" r="6" fill="currentColor"/>
                <circle cx="423" cy="405" r="8" fill="currentColor"/>
            </g>
            <path fill="currentColor" d="M73 102Q74 122 91 123 74 124 73 144 72 124 55 123 72 122 73 102ZM508 357Q511 379 530 380 511 382 508 403 506 382 487 380 506 379 508 357Z"/>
        </svg>
        {index === 0 && <>
            <div className="feature-photo"><img src="/landing/friends.jpg" loading="lazy" alt="Three friends by a mountain lake" /></div>
            <VoiceNote />
        </>}
        {index === 1 && <div className="feature-call">
            <b>Mira</b><small>Video call · 03:21</small>
            <span aria-hidden="true"><Video /><Phone /></span>
        </div>}
        {index === 2 && <div className="feature-paper">
            <CalendarDays /><h3>Sunday paddle</h3>
            <p>Sunday at {later ? '11' : '10'} am · Lake pier</p>
            <div className="feature-vote">
                {['Going', 'Maybe', 'Can’t go'].map(option => <button key={option} aria-pressed={option === choice}
                    onClick={() => setChoice(option)}>{option === choice && <Check size={15} />}{option}</button>)}
            </div>
            <p role="status">{!choice && later ? 'Time changed. Can you still go?' :
                choice === 'Going' ? 'You, Mira and Leo are going' :
                choice ? 'Mira and Leo are going. You chose “' + choice + '”.' : 'Mira and Leo are going'}</p>
            <button className="tour-change" onClick={() => { setLater(!later); setChoice(''); }}>
                {later ? 'Reset example' : 'Try a time change'} <ArrowRight size={15}/>
            </button>
        </div>}
        {index === 3 && <div className="feature-paper">
            <Sparkles /><h3>Weekend Club</h3>
            <p><b>Time changed</b>Sunday paddle moved to 10 am.</p>
            <p><b>Group decision</b>Meet at the lake pier. Leo will bring the paddles.</p>
            <p><b>Question from an older chat</b>Mira asked if you can bring the camera.</p>
        </div>}
    </div>;
}

function Features() {
    const [active, setActive] = useState(0);
    return <section id="features" className="home-features home-width" aria-labelledby="features-title">
        <div>
            <p className="site-kicker">Inside Weekend Club</p>
            <h2 id="features-title">More than <em>messages.</em></h2>
            <div className="feature-list">
                {features.map(({ title, description, icon: Icon }, i) => <div key={title}>
                    <button onClick={() => setActive(i)} aria-expanded={active === i} aria-controls={'feature-' + i}>
                        <Icon />{title}<ChevronDown />
                    </button>
                    <p hidden={active !== i} id={'feature-' + i}>{description}</p>
                </div>)}
            </div>
        </div>
        <FeaturePreview index={active} />
    </section>;
}

export default function Landing() {
    return <PublicLayout home>
        <Hero />
        <TourNav />
        <Features />
        <CallsTour />
        <SharingTour />
        <StyleTour />
        <section id="privacy" className="home-privacy" aria-labelledby="privacy-title">
            <div className="home-width">
                <h2 id="privacy-title">Your space, your choices.</h2>
                <div>
                    <article><Users /><h3>Chat requests</h3><p>Decide who gets to start a conversation with you. Accept or decline a request before messages begin.</p></article>
                    <article><KeyRound /><h3>Encrypted messages</h3><p>Vibely sets up your key at sign-in. New messages and attachments are end-to-end encrypted automatically.</p></article>
                    <article><ShieldCheck /><h3>Active devices</h3><p>See where you’re signed in, check recent activity, and sign out of a device you no longer use.</p></article>
                </div>
                <Link className="privacy-read" to="/privacy">Read the Privacy Policy <ArrowRight size={18} /></Link>
            </div>
        </section>
        <section id="faq" className="home-faq home-width" aria-labelledby="faq-title">
            <div>
                <h2 id="faq-title">Common questions</h2>
                <Link className="tour-help" to="/help">Visit the help center <ArrowRight size={18}/></Link>
                <img className="tour-hello" src="/landing/hello.svg" alt="" width="420" height="270" loading="lazy"/>
            </div>
            <div>
                {questions.map(([question, answer]) => <details key={question}>
                    <summary>{question}<Plus /></summary><p>{answer}</p>
                </details>)}
            </div>
        </section>
        <Invitation />
    </PublicLayout>;
}
