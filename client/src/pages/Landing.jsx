import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
    ArrowDown, ArrowRight, CalendarDays, Check, ChevronDown, KeyRound,
    MessageCircle, Phone, Plus, ShieldCheck, Sparkles, Users, Video,
} from 'lucide-react';
import PublicLayout, { SiteHeader } from './site/PublicLayout';
import ChatPreview, { VoiceNote } from './ChatPreview';

const features = [
    {
        title: 'Messages and voice notes', icon: MessageCircle,
        description: 'Share the photos, send a voice note, or schedule a message for the moment your friend wakes up.',
    },
    {
        title: 'Voice and video calls', icon: Video,
        description: 'Go from a text to a face-to-face conversation. Find recent and missed calls right in your chat.',
    },
    {
        title: 'Group plans', icon: CalendarDays,
        description: 'Set a time and place, collect RSVPs, and ask everyone to reconfirm if plans change. Try an RSVP in the preview.',
    },
    {
        title: 'Smart Catch Up', icon: Sparkles,
        description: 'Come back to the questions, decisions, and changes that matter to you, even after a busy group chat.',
    },
];

const questions = [
    ['Can I use Vibely on my phone and laptop?', 'Yes. Open Vibely in your browser and sign in on each device. You can check your signed-in devices and sign out of old sessions from Profile & settings.'],
    ['How do I find my friends?', 'Choose New chat and search for a name or username. Send a chat request. Once your friend accepts, you can start messaging and calling.'],
    ['How do I make a group plan?', 'In a group with Plans enabled, open a message’s options to create a plan. Add the details and invite the group to RSVP. Group admins can enable Plans in Conversation options.'],
    ['How long do I stay signed in?', 'A new sign-in lasts up to 30 days in the same browser. Return to Vibely during that time and your chats open automatically. On a shared device, sign out when you finish.'],
];

function Hero() {
    return <section className="home-hero" id="home" aria-labelledby="home-title">
        <img className="home-panorama" alt="" src="/landing/lake.jpg" fetchpriority="high" />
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
    </section>;
}

function FeaturePreview({ index }) {
    const [choice, setChoice] = useState('');
    return <div className="feature-scene" data-preview={index} key={index} role="group" aria-label="Feature preview">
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
            <p>Sunday at 10 am · Lake pier</p>
            <div className="feature-vote">
                {['Going', 'Maybe', 'Can’t go'].map(option => <button key={option} aria-pressed={option === choice}
                    onClick={() => setChoice(option)}>{option === choice && <Check size={15} />}{option}</button>)}
            </div>
            <p role="status">{choice === 'Going' ? 'You, Mira and Leo are going' : 'Mira and Leo are going'}</p>
        </div>}
        {index === 3 && <div className="feature-paper">
            <Sparkles /><h3>Weekend Club</h3>
            <p><b>Time changed</b>Sunday paddle moved to 10 am.</p>
            <p><b>Question for you</b>Mira asked if you can bring the camera.</p>
        </div>}
    </div>;
}

function Features() {
    const [active, setActive] = useState(0);
    return <section id="features" className="home-features home-width" aria-labelledby="features-title">
        <div>
            <h2 id="features-title">More than messages.</h2>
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
        <Features />
        <section id="privacy" className="home-privacy" aria-labelledby="privacy-title">
            <div className="home-width">
                <h2 id="privacy-title">Your space, your choices.</h2>
                <div>
                    <article><Users /><h3>Chat requests</h3><p>Decide who gets to start a conversation with you. Accept or decline a request before messages begin.</p></article>
                    <article><KeyRound /><h3>Encrypted messages</h3><p>New chat messages are end-to-end encrypted automatically. Each person sets up a key when they sign in.</p></article>
                    <article><ShieldCheck /><h3>Active devices</h3><p>See where you’re signed in, check recent activity, and sign out of a device you no longer use.</p></article>
                </div>
                <Link className="privacy-read" to="/privacy">Read the Privacy Policy <ArrowRight size={18} /></Link>
            </div>
        </section>
        <section id="faq" className="home-faq home-width" aria-labelledby="faq-title">
            <h2 id="faq-title">Common questions</h2>
            <div>
                {questions.map(([question, answer]) => <details key={question}>
                    <summary>{question}<Plus /></summary><p>{answer}</p>
                </details>)}
            </div>
        </section>
    </PublicLayout>;
}
