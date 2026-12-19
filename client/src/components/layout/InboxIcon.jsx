import { useId } from 'react';

function ChatsIcon() {
    const id = useId();
    const bubble = 'M11.5 3C6.1 3 2 6.6 2 11.4c0 2.4 1.1 4.6 3 6.1l-1.1 4 4.8-2.2c1 .3 1.9.4 2.8.4 5.5 0 9.6-3.6 9.6-8.3C21.1 6.6 17 3 11.5 3Z';
    return <>
        <mask id={id}>
            <rect width="28" height="28" fill="white" stroke="none"/>
            <path d={bubble} fill="black" stroke="black" strokeWidth="5.2"/>
        </mask>
        <path mask={`url(#${id})`} className="dock-back" d="M18 8.8c7.4 0 10.5 7.6 5.8 12.3l.9 3.6-4.2-1.6C15 25 9.2 21.4 9.2 16S13 8.8 18 8.8Z"/>
        <path className="dock-face" d={bubble}/>
        <path className="dock-detail" d="M8 12.3q3.5 3.7 7 0"/>
    </>;
}

function UnreadIcon() {
    // Cut the corner out of both the outline and fill, preserving the glass behind it.
    const id = useId();
    return <>
        <mask id={id}>
            <rect width="28" height="28" fill="white" stroke="none"/>
            <circle cx="22.5" cy="6.3" r="5.6" fill="black" stroke="none"/>
        </mask>
        <g mask={`url(#${id})`}>
            <rect className="dock-face" x="2.3" y="5.8" width="23.4" height="16.9" rx="5.8"/>
            <path className="dock-detail" d="m6.6 10.7 5.1 3.8a3.8 3.8 0 0 0 4.6 0l5.1-3.8"/>
        </g>
        <circle className="dock-dot" cx="22.5" cy="6.3" r="3.45" fill="currentColor" stroke="none"/>
    </>;
}

// All six glyphs share a 28-unit grid and inherit their color from the sliding selection.
const glyphs = {
    all: <ChatsIcon/>,
    unread: <UnreadIcon/>,
    groups: <>
        <g className="dock-back">
            <path d="M6.1 7a3.4 3.4 0 1 0 .6 6.45M21.9 7a3.4 3.4 0 1 1-.6 6.45"/>
            <path d="M5.7 16.6c-2.6.5-4.3 2-4.3 4.1 0 .9.6 1.5 1.8 1.6M22.3 16.6c2.6.5 4.3 2 4.3 4.1 0 .9-.6 1.5-1.8 1.6"/>
        </g>
        <circle className="dock-face" cx="14" cy="8.5" r="4.6"/>
        <path className="dock-face" d="M14 16.3c-4.3 0-7.6 2.1-7.6 5.3 0 2.5 3.1 2.8 7.6 2.8s7.6-.3 7.6-2.8c0-3.2-3.3-5.3-7.6-5.3Z"/>
    </>,
    pinned: <g transform="rotate(38 14 14)">
        <path d="M14 18.7v8"/>
        <path className="dock-face" d="M9 3h10a1.65 1.65 0 0 1 1.1 2.9l-1.7 1.5.7 5.2c.1.7.5 1.3 1 1.8l1.8 1.5c1.1 1 .5 2.8-1 2.8H7.1c-1.5 0-2.1-1.8-1-2.8l1.8-1.5c.5-.5.9-1.1 1-1.8l.7-5.2-1.7-1.5A1.65 1.65 0 0 1 9 3Z"/>
    </g>,
    calls: <>
        <path className="dock-face" d="M4.5 4.3c1.4-1.4 3.6-1.9 4.7-.1l2.1 3.6c.6 1 .5 2.1-.3 3l-1.5 1.6a17 17 0 0 0 6.1 6.1l1.6-1.5c.9-.8 2-.9 3-.3l3.6 2.1c1.8 1.1 1.3 3.3-.1 4.7-2.8 2.8-8.9 1.3-15-4.9s-7-11.5-4.2-14.3Z"/>
        <path d="M16.8 3.1a9.8 9.8 0 0 1 8.1 8.1M16.5 7.6a5 5 0 0 1 3.9 3.9"/>
    </>,
    status: <>
        <circle cx="14" cy="14" r="11" strokeDasharray="18.55 4.49" transform="rotate(-33 14 14)"/>
        <path className="dock-face" strokeWidth="1.7" d="M14 7.7C15.1 12 16 12.9 20.3 14 16 15.1 15.1 16 14 20.3 12.9 16 12 15.1 7.7 14 12 12.9 12.9 12 14 7.7Z"/>
    </>,
};

export default function InboxIcon({ name }) {
    return <svg className="dock-icon" aria-hidden="true" viewBox="0 0 28 28" width="26" height="26"
        fill="none" stroke="currentColor" strokeWidth="2.05" strokeLinecap="round" strokeLinejoin="round">
        {glyphs[name]}
    </svg>;
}
