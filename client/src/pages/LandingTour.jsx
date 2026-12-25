import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
    ArrowRight, CalendarClock, Check, CheckCheck, FileText, MapPin, Mic, MonitorUp,
    Moon, Phone, Sun, Users, ZoomIn,
} from 'lucide-react';
import { asset, collection, palette } from '../wallpapers/catalog';
import './landing-tour.css';

const stops = [
    ['features', 'Overview'], ['calls', 'Calls'], ['sharing', 'Sharing'],
    ['appearance', 'Style'], ['privacy', 'Privacy'], ['faq', 'FAQ'],
];

export function TourNav() {
    const [current, setCurrent] = useState('features');
    useEffect(() => {
        const sections = stops.map(([id]) => document.getElementById(id));
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (entry.isIntersecting) setCurrent(entry.target.id);
            }
        }, { root: document.querySelector('.home-page'), rootMargin: '-25% 0px -74% 0px' });
        sections.forEach(section => observer.observe(section));
        return () => observer.disconnect();
    }, []);
    return <nav className="tour-nav" aria-label="Explore Vibely">
        <div className="home-width">
            <a href="#home" aria-label="Return to introduction"><img src="/icons/vibely.svg" width="30" height="30" alt="" /></a>
            <div>{stops.map(([id, name]) => <a key={id} href={'#' + id}
                aria-current={current === id ? 'location' : undefined}>{name}</a>)}</div>
            <Link to="/signup">Join Vibely <ArrowRight size={16} /></Link>
        </div>
    </nav>;
}

function ScreenShare() {
    const [zoom, setZoom] = useState(1);
    return <div className="tour-display">
        <div className="tour-window">
            <div className="tour-title">
                <span><MonitorUp size={17}/> Mira’s screen</span>
                <span><Users size={15}/> 3</span>
            </div>
            <div className="tour-map">
                <img src="/landing/paddle-map.svg" alt="Willow Lake trail map. Meet at the lake pier at 10 am." loading="lazy"
                    width="720" height="440" style={{ transform: 'scale(' + zoom + ')' }} />
                <div className="tour-speaker" aria-hidden="true">
                    <span><i/><i/><i/><i/></span>
                </div>
            </div>
            <div className="tour-zoom" role="group" aria-label="Screen share preview zoom">
                <span><ZoomIn size={18}/> Try the zoom</span>
                { [1, 2, 4, 8].map(value => <button key={value} aria-pressed={value === zoom}
                    onClick={() => setZoom(value)}>{value}×</button>) }
            </div>
        </div>
    </div>;
}

export function CallsTour() {
    return <section className="tour-calls" id="calls" aria-labelledby="tour-calls-title">
        <div className="home-width tour-split">
            <div className="tour-copy">
                <p className="site-kicker">Voice &amp; video</p>
                <h2 id="tour-calls-title">“Wait, which <em>pier?”</em></h2>
                <p>Mira shares her map. You zoom in on the meeting point. Everyone else still sees the whole lake.</p>
                <ul>
                    <li><Phone/><span><b>Start with a voice call.</b> Switch to video when you both agree. Either of you can go back to audio at any time.</span></li>
                    <li><Users/><span><b>Bring up to 32 people together.</b> Add friends mid-call, focus on a speaker or keep the video in a small window while you chat.</span></li>
                    <li><MonitorUp/><span><b>Share a tab or your screen.</b> Include sound on supported browsers. During a call, pinch or scroll to zoom up to 8×, then drag to look around.</span></li>
                </ul>
            </div>
            <ScreenShare />
        </div>
    </section>;
}

function PhotoStack() {
    return <div className="tour-photos" aria-hidden="true">
        <img src="/landing/dusk.svg" alt="" loading="lazy"/>
        <img src="/landing/friends.jpg" alt="" loading="lazy"/>
        <span><FileText/>Trail guide.pdf</span>
    </div>;
}

function Route() {
    return <div className="tour-route" aria-hidden="true">
        <svg viewBox="0 0 430 190" fill="none">
            <g stroke="#fffef9" strokeWidth="9">
                <path d="M0 55 120 90l104-65 206 69M110 0 53 190M262 0l-84 190m250-38-102-47-68 85"/>
                <path d="m0 145 102-19 100 39 228-136M160 0l-21 62M380 0l-44 93" strokeWidth="5"/>
            </g>
            <path d="M286-4c-4 88 83 69 31 151q-25 29-24 55" stroke="#72cada" strokeWidth="25"/>
            <path d="M106 130C146 121 151 36 199 65S167 175 263 127Q291 113 328 78" stroke="#117463" strokeWidth="3.5" strokeDasharray="4 8" strokeLinecap="round"/>
            <circle cx="106" cy="130" r="30" fill="#1ba57b" opacity=".19"/>
            <circle cx="106" cy="130" r="17" fill="#0c8867" stroke="#fff" strokeWidth="4"/>
            <path fill="#fff" d="m100 128 13-6-5 15-2-7Z"/>
            <ellipse cx="328" cy="79" rx="19" ry="5" fill="#41655d" opacity=".23"/>
            <path d="M328 79Q298 54 298 38a30 30 0 1 1 60 0q0 16-30 41" fill="#f27d43" stroke="white" strokeWidth="4"/>
            <circle cx="328" cy="38" r="10" fill="#fff8e6"/>
        </svg>
    </div>;
}

export function SharingTour() {
    return <section className="tour-sharing home-width" id="sharing" aria-labelledby="tour-share-title">
        <p className="site-kicker">Everyday sharing</p>
        <h2 id="tour-share-title">A weekend <em>in one chat.</em></h2>
        <div className="tour-stories">
            <article className="tour-later">
                <div className="tour-story-art" aria-hidden="true">
                    <div className="tour-scheduled">
                        <span>Don’t forget the paddles! <CheckCheck size={17}/></span>
                        <span><CalendarClock size={17}/> Scheduled for 8:00 am</span>
                    </div>
                </div>
                <h3>Write it tonight. Send it at eight.</h3>
                <p>Schedule a message, voice note, photo, video or document. If the group decides to sleep in, change the time before it goes out.</p>
            </article>
            <article className="tour-meet">
                <div className="tour-story-art"><Route/></div>
                <h3>Find each other by the water.</h3>
                <p>Drop a pin or share your live location for 10 minutes to 24 hours. Keep the tab open while you’re on the move, and stop sharing when you arrive.</p>
            </article>
            <article className="tour-memories">
                <div className="tour-story-art"><PhotoStack/></div>
                <h3>“Who took that photo?”</h3>
                <p>Find photos, videos, links and files in the chat library. Search by sender or date to jump back to the moment. For the original video, send it as a document up to 25 MB.</p>
            </article>
            <article className="tour-status">
                <div className="tour-story-art" aria-hidden="true">
                    <div className="tour-status-shot">
                        <div><i/><i/><i/></div>
                        <span className="preview-face"/>Mira
                        <span className="tour-status-place"><MapPin size={13}/> Willow Lake</span>
                    </div>
                </div>
                <h3>A sunset that lasts 24 hours.</h3>
                <p>Share a photo, video or text status with mutual contacts. Add a caption or sticker, see who viewed it and take it down whenever you like.</p>
            </article>
        </div>
    </section>;
}

const samples = [
    ['vibely-signature', 'morning-mist', 'midnight-forest'],
    ['cosmic-dreams', 'arctic-blue', 'midnight-navy'],
    ['love-letters', 'rose-quartz', 'burgundy-wine'],
    ['golden-hour', 'warm-sandstone', 'mocha-brown'],
    ['dreamscape', 'dusty-lavender', 'royal-aubergine'],
];

function sampleStyle([id, light, dark], night) {
    const { background, pattern } = palette(night ? dark : light);
    return { '--base-color': background, '--art-color': pattern, '--pattern': 'url(' + asset(id, 'thumb') + ')' };
}

export function StyleTour() {
    const [sample, setSample] = useState(samples[0]);
    const [night, setNight] = useState(true);
    return <section id="appearance" className="tour-look tour-split home-width" aria-labelledby="tour-look-title">
        <div className="tour-copy">
            <p className="site-kicker">Chat wallpapers</p>
            <h2 id="tour-look-title">Make it feel <em>like you.</em></h2>
            <p>Give the weekend crew a sky full of stars. Keep your family chat in the forest. Pick a pattern or upload a photo, then tune the colors for light and dark mode.</p>
            <div className="tour-palette" role="group" aria-label="Preview a chat wallpaper">
                {samples.map(option => <button key={option[0]} style={sampleStyle(option, night)}
                    aria-label={collection(option[0]).name} title={collection(option[0]).name}
                    aria-pressed={sample === option} onClick={() => setSample(option)}>
                    {sample === option && <Check size={18}/>}
                </button>)}
            </div>
            <div className="tour-look-label">
                <span aria-live="polite">{collection(sample[0]).name}</span>
                <button aria-label="Dark wallpaper preview" aria-pressed={night} onClick={() => setNight(!night)}>
                    <Sun size={17}/><Moon size={17}/>
                </button>
            </div>
        </div>
        <div className="tour-chat" aria-hidden="true" data-night={night} style={sampleStyle(sample, night)}>
            <div className="tour-bubble"><b>Mira</b>One more trip before summer ends?<small>9:41</small></div>
            <div className="tour-bubble">I’m already packed <small>9:42 <CheckCheck size={16}/></small></div>
            <div className="tour-bubble"><b>Leo</b><Mic size={18}/> <span className="preview-wave">
                {[8,23,16,32,17,12,22,19,9,20,28,33,22,10,16,22,14,12,8,16,6].map((h,i) =>
                    <i key={i} style={{height: h + '%'}} />)}
            </span> 0:08</div>
        </div>
    </section>;
}

export function Invitation() {
    return <section className="tour-invite" aria-labelledby="tour-invite-title">
        <img src="/landing/bay-anime.webp" loading="lazy" alt=""/>
        <div>
            <h2 id="tour-invite-title">Who came <em>to mind?</em></h2>
            <p>Send them that first hello.</p>
            <Link to="/signup" className="home-primary">Get started with Vibely <ArrowRight /></Link>
        </div>
    </section>;
}
