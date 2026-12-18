import { ArrowUpRight } from 'lucide-react';

function GroupArt() {
    return (
        <svg viewBox="0 0 92 72" aria-hidden="true">
            <circle cx="47" cy="36" r="32" fill="currentColor" opacity=".08"/>
            <path d="M40 54a19 19 0 0 1 38 0q-20 8-38 0" fill="#1f9e81"/>
            <circle cx="59" cy="27" r="11" fill="#4cd6ae"/>
            <path d="M10 57a22 22 0 0 1 44 0q-22 10-44 0" fill="#0c7965"/>
            <path d="M10 57a22 22 0 0 1 37-16C39 52 26 57 10 57" fill="#21bc99"/>
            <circle cx="32" cy="22" r="13" fill="#89eac5"/>
            <circle cx="66" cy="51" r="13" fill="#ffb267"/>
            <path d="M60 51h12m-6-6v12" stroke="#6a381f" strokeWidth="3.5" strokeLinecap="round"/>
            <path d="M76 6q1 7 7 7-6 1-7 7-1-6-7-7 6 0 7-7" fill="currentColor"/>
        </svg>
    );
}

function InviteArt() {
    return (
        <svg viewBox="0 0 92 72" aria-hidden="true">
            <circle cx="48" cy="36" r="32" fill="currentColor" opacity=".08"/>
            <path d="M9 62c25 0 34-18 20-18-11 0-5 17 15 5" stroke="currentColor"
                strokeWidth="2.2" strokeDasharray="3 5" fill="none" strokeLinecap="round"/>
            <path d="M17 27 78 8 58 61 45 45 35 51 33 36Z" fill="#eb8549" stroke="#eb8549"
                strokeLinejoin="round" strokeWidth="3"/>
            <path d="m34 36 1 15 42-42Z" fill="#ba552f"/>
            <path d="m17 27 61-19-44 28Z" fill="#ffe1ac" stroke="#ffe1ac" strokeLinejoin="round" strokeWidth="3"/>
            <path d="M41 39 78 8 58 61Z" fill="#ffb069" stroke="#ffb069" strokeLinejoin="round" strokeWidth="3"/>
            <path d="M16 6q1 7 7 7-6 1-7 7-1-6-7-7 6 0 7-7" fill="currentColor"/>
        </svg>
    );
}

export default function GroupShortcuts({ create, join }) {
    return (
        <div className="people-actions">
            <button onClick={create}><GroupArt/><span>Create group</span><ArrowUpRight size={17}/></button>
            <button onClick={join}><InviteArt/><span>Join group</span><ArrowUpRight size={17}/></button>
        </div>
    );
}
