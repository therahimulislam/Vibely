// Shared silhouettes for the controls in the conversation and the call dock.
const icons = {
    mic: <>
        <rect x="8.4" y="2" width="7.2" height="12.6" rx="3.6" fill="currentColor" stroke="none"/>
        <path d="M5.1 10.8v.6a6.9 6.9 0 0 0 13.8 0v-.6M12 18.3v3.1"/>
    </>,
    micOff: <>
        <path d="M8.5 5a3.6 3.6 0 0 1 7.1.6v6.2M8.4 9v2a3.6 3.6 0 0 0 4.3 3.5M5 10.8v.6a7 7 0 0 0 11.7 5.2M19 10.8v.6q0 1.3-.5 2.6M12 18.4v3M2.8 2.8l18.4 18.4"/>
    </>,
    video: <g fill="currentColor" stroke="none">
        <rect x="1.5" y="5" width="14.4" height="14" rx="3.7"/>
        <path d="m17.6 9.4 3.1-2.2q1.8-1.2 1.8 1v7.6q0 2.2-1.8 1l-3.1-2.2z"/>
    </g>,
    videoOff: <path d="M8.5 5.8H12q3.3 0 3.3 3.3v3.6m0-2.2 5-3.3q1.2-.7 1.2.7V16m-6.6.6q-.7 1.6-3 1.6H5.8q-3.3 0-3.3-3.3V9q0-2.2 1.5-2.9M2.6 2.6l18.8 18.8"/>,
    sound: <path d="M3 9h3l4.4-3.7q1.1-.9 1.1.5v12.4q0 1.4-1.1.5L6 15H3zM15 9a4.3 4.3 0 0 1 0 6m3-9a8.5 8.5 0 0 1 0 12"/>,
    silent: <path d="M3 9h3l4.4-3.7q1.1-.9 1.1.5v12.4q0 1.4-1.1.5L6 15H3zM16 9.5l5 5m0-5-5 5"/>,
    flip: <>
        <path d="M2.8 10A9.4 9.4 0 0 1 19 5.8l1.1 1.3m0-4.4v4.4h-4.4M21.2 14A9.4 9.4 0 0 1 5 18.2l-1.1-1.3m0 4.4v-4.4h4.4"/>
        <circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none"/>
    </>,
    effects: <>
        <path d="M10 3.5C11.3 10 12 11 18 12.5c-6 1.4-6.7 2.5-8 9-1.3-6.5-2-7.6-8-9C8 11 8.7 10 10 3.5Z" fill="currentColor" strokeWidth="1.1"/>
        <path d="M18.7 2.4v5.2m-2.6-2.6h5.2m-2.6 11.9v3.6m-1.8-1.8h3.6"/>
    </>,
    share: <path d="M8.3 18H5.6q-3.6 0-3.6-3.6V7.2q0-3.6 3.6-3.6h12.8q3.6 0 3.6 3.6v7.2q0 3.6-3.6 3.6h-2.7M12 20.6V8.7m-3.8 3.7L12 8.6l3.8 3.8"/>,
    stop: <>
        <rect x="2.2" y="4" width="19.6" height="15.8" rx="3.5"/>
        <rect x="8.6" y="8.5" width="6.8" height="6.8" rx="1.5" fill="currentColor" stroke="none"/>
    </>,
    hangup: <path d="M1.2 13.5C1.2 10.2 6.8 7.4 12 7.4s10.8 2.8 10.8 6.1c0 .9-.4 1.8-1 2.5-.5.6-1.2.7-1.9.4l-3.2-1.5c-.7-.3-1-.9-1-1.6l.1-1.6a13.2 13.2 0 0 0-7.6 0l.1 1.6c0 .7-.3 1.3-1 1.6l-3.2 1.5c-.7.3-1.4.2-1.9-.4-.6-.7-1-1.6-1-2.5Z" fill="currentColor" stroke="none"/>,
};

export default function ActionIcon({name,size=24}) {
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        {icons[name]}
    </svg>;
}
