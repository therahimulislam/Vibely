import {
    BatteryFull, Camera, CheckCheck, ChevronLeft, Mic, Paperclip,
    Phone, Play, Signal, Smile, Video, Wifi,
} from 'lucide-react';

const wave = [8, 16, 10, 23, 33, 18, 9, 16, 26, 13, 21, 33, 24, 9, 15, 26, 16, 7, 13, 22, 31, 18, 10, 16, 9, 20, 13, 6];

function PaperPlane() {
    return <svg className="preview-plane" viewBox="0 0 180 138" fill="none">
        <path stroke="#16876d" strokeWidth="2" strokeLinecap="round" strokeDasharray="5 6"
            d="M4 130c71-13 75-73 49-64-26 10 12 69 64-6"/>
        <g strokeLinejoin="round" stroke="#136953" strokeWidth="1.8">
            <path fill="#7ee1b7" d="m80 27 93-22-32 78-19-30-16 6-4-20Z"/>
            <path fill="#219a7a" d="m102 39 71-34-51 48-16 6Z"/>
            <path fill="#0a644f" d="m106 59 6-15 10 9Z"/>
            <path fill="#b7f6d5" d="M112 44 173 5l-32 78Z"/>
        </g>
    </svg>;
}

export function VoiceNote() {
    return <div className="preview-note" aria-hidden="true">
        <span className="preview-face" />
        <span className="preview-play"><Play fill="currentColor" /></span>
        <span className="preview-wave">
            {wave.map((height, i) => <i key={i} style={{height: height + '%'}} />)}
        </span>
        <span>0:12</span>
    </div>;
}

// An illustrative conversation, with no live account or media permissions.
export default function ChatPreview() {
    return <div className="chat-preview" aria-hidden="true">
        <PaperPlane />
        <svg className="preview-rays" viewBox="0 0 54 50" fill="none" stroke="#fc914d" strokeWidth="5.5" strokeLinecap="round">
            <path d="m5 22 7-18m6 24L40 10M27 40l21-2"/>
        </svg>
        <div className="preview-phone">
            <div className="preview-screen">
                <div className="preview-status">
                    <strong>9:41</strong><i />
                    <span><Signal /><Wifi /><BatteryFull /></span>
                </div>
                <div className="preview-bar">
                    <ChevronLeft />
                    <span className="preview-group" />
                    <div><b>Weekend Club</b><small>3 members</small></div>
                    <Video /><Phone />
                </div>
                <div className="preview-thread">
                    <span className="preview-day">Today</span>
                    <div className="preview-in">
                        <b>Mira</b>
                        <span>Best weekend ever! 🌞</span><time>9:37</time>
                    </div>
                    <div className="preview-picture">
                        <img src="/landing/friends.jpg" alt="" width="800" height="450" />
                        <span>Take me back 🥹</span><time>9:38 <CheckCheck /></time>
                    </div>
                    <div className="preview-in">
                        <b>Leo</b>
                        <span>Same time next week?</span><time>9:40</time>
                    </div>
                    <div className="preview-out">Count me in! 🙌 <time>9:41 <CheckCheck /></time></div>
                </div>
                <div className="preview-compose">
                    <span><Smile />Message<Paperclip /><Camera /></span><i><Mic /></i>
                </div>
            </div>
        </div>
        <span className="preview-love">
            <svg width="66%" viewBox="0 0 64 60">
                <defs>
                    <linearGradient id="love" x1=".24" y1="0" x2=".7" y2="1">
                        <stop stopColor="#ff9170"/><stop offset=".45" stopColor="#ff5851"/><stop offset="1" stopColor="#df3547"/>
                    </linearGradient>
                </defs>
                <path fill="url(#love)" d="M32 56C25 51 3 36 3 19 3 2 24-2 32 12 41-2 61 2 61 19 61 35 41 50 32 56Z"/>
                <path fill="none" stroke="#ffceae" strokeWidth="4" strokeLinecap="round" d="M10 19q1-8 9-9"/>
            </svg>
        </span>
        <VoiceNote />
    </div>;
}
