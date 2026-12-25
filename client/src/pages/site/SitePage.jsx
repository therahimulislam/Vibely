import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
    ArrowRight, ArrowUpRight, CalendarDays, Check, Copy, Copyright, Heart,
    LifeBuoy, Lock, Mail, ShieldCheck,
} from 'lucide-react';
import useAuthStore from '../../store/useAuthStore';
import { contactEmail, emailLink } from './details';
import PublicLayout from './PublicLayout';
import Help from './Help';
import PolicyPage from './PolicyPage';

function About() {
    const signedIn = useAuthStore(state => state.isAuthenticated);
    return <PublicLayout title="About" description="How Vibely helps friends and families stay in touch, across the street or across time zones.">
        <div className="about-intro home-width">
            <p className="site-kicker">About Vibely</p>
            <h1 className="site-title">A shared moment, <em>miles apart.</em></h1>
            <p className="site-intro">Vibely is a web messenger for the people you want to keep close, whether you share a street or wake up in different time zones.</p>
        </div>
        <img className="about-bay home-width" src="/landing/bay-anime.webp" width="2172" height="724"
            alt="Two friends sharing a moment on their phones across a coastal bay" />
        <section className="about-story home-width">
            <h2>Why we built Vibely</h2>
            <div>
                <p>A friend says, “We should do this again.” Everyone agrees. By Friday, the time and place are buried under a week of messages.</p>
                <p>That’s the kind of everyday problem we want to solve. A conversation on Vibely can become a plan, with a time, a place and a list of people who are coming. When something changes, everyone can find the new details.</p>
                <p>Some days, a ten-second voice note is all you have time for. We want that to feel just as personal.</p>
            </div>
        </section>
        <div className="about-principles">
            <div className="home-width">
                <article><Heart /><h2>Make room for real life</h2><p>Schedule a birthday message before you forget, or leave a voice note for a friend who’s still asleep.</p></article>
                <article><CalendarDays /><h2>Keep plans in reach</h2><p>Start with a poll. Turn a decision into a group plan. Smart Catch Up helps you find what changed while you were away.</p></article>
                <article><ShieldCheck /><h2>Choose who gets in</h2><p>Review a request before a conversation starts. Control your online status and check which devices can open your chats.</p></article>
            </div>
        </div>
        <section className="site-invite home-width">
            <h2>Who’s on your mind?</h2>
            <Link className="home-primary" to={signedIn ? '/' : '/signup'}>{signedIn ? 'Open chats' : 'Start chatting'} <ArrowRight /></Link>
        </section>
    </PublicLayout>;
}

const topics = [
    ['general', 'General enquiry', 'Tell us what you have in mind, or send a suggestion for Vibely.'],
    ['support', 'Account and technical support', 'Include the device and browser you use, what happened and what you expected.'],
    ['privacy', 'Privacy and data requests', 'Write from your account email. Tell us whether you want access, a correction, account deletion or another change.'],
    ['safety', 'Safety concern', 'Include the username, approximate time and a brief description. For immediate danger, contact local emergency services.'],
    ['copyright', 'Copyright and permissions', 'Identify the work, the rights holder and where the material appears. See the Copyright page for reporting details.'],
    ['accessibility', 'Accessibility feedback', 'Which page or action caused difficulty? Tell us what would help, including any assistive technology you use.'],
    ['terms', 'Terms and Conditions', 'Tell us which part of the agreement you have a question about, or describe why you’re requesting a review.'],
];

function Contact() {
    const [params] = useSearchParams();
    const [selected, setSelected] = useState(params.get('topic'));
    const [copy, setCopy] = useState('');
    const [id, subject, hint] = topics.find(([key]) => key === selected) || topics[0];

    async function copyAddress() {
        try {
            await navigator.clipboard.writeText(contactEmail);
            setCopy('copied');
        } catch {
            setCopy('manual');
        }
    }

    return <PublicLayout title="Contact us" description="Reach Vibely about your account, privacy, accessibility, copyright or a safety concern.">
        <div className="contact-layout home-width">
            <div>
                <p className="site-kicker">Vibely support</p>
                <h1 className="site-title">Contact us</h1>
                <p className="site-intro">Have a question or an idea? Choose a topic to open a draft in your email app, or copy our address.</p>
                <div className="contact-address">
                    <a href={emailLink(subject)}>{contactEmail}</a>
                    <button aria-label="Copy email address" title="Copy email address" onClick={copyAddress}>
                        {copy === 'copied' ? <Check size={18} /> : <Copy size={18} />}
                    </button>
                </div>
                <p role="status">{copy === 'copied' ? 'Email address copied.' : copy === 'manual' ? 'Select the email address above to copy it manually.' : ''}</p>
            </div>
            <section className="contact-panel">
                <Mail size={32} />
                <label htmlFor="contact-topic">What’s this about?</label>
                <select id="contact-topic" value={id} onChange={event => setSelected(event.target.value)}>
                    {topics.map(([key, title]) => <option key={key} value={key}>{title}</option>)}
                </select>
                <p aria-live="polite">{hint}</p>
                <a className="home-primary" href={emailLink(subject)}>Open email app <ArrowUpRight /></a>
                <small>Leave out passwords, verification codes, encryption keys and private chat history.</small>
            </section>
        </div>
        <div className="contact-more home-width">
            <Link to="/help"><LifeBuoy />Help center<ArrowRight /></Link>
            <Link to="/safety"><ShieldCheck />Safety center<ArrowRight /></Link>
            <Link to="/privacy"><Lock />Privacy Policy<ArrowRight /></Link>
            <Link to="/copyright"><Copyright />Copyright<ArrowRight /></Link>
        </div>
    </PublicLayout>;
}

export default function SitePage({ page }) {
    if (page === 'about') return <About />;
    if (page === 'help') return <Help />;
    if (page === 'contact') return <Contact />;
    return <PolicyPage page={page} />;
}
