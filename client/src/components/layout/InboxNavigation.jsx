import { useRef, useState } from 'react';
import { CircleDashed, MessageSquareDot, MessagesSquare, Phone, Pin, Users } from 'lucide-react';

const destinations = [
    ['all', 'All', MessagesSquare],
    ['unread', 'Unread', MessageSquareDot],
    ['groups', 'Groups', Users],
    ['pinned', 'Pinned', Pin],
    ['calls', 'Calls', Phone, 'Call history'],
    ['status', 'Status', CircleDashed, 'Status updates'],
];

export default function InboxNavigation({ active, unread, freshStatus, onFilter }) {
    const index = destinations.findIndex(([key]) => key === active);
    const drag = useRef(null);
    const skipClick = useRef(false);
    const [position, setPosition] = useState(null);
    const count = destinations.length;
    const clamp = n => Math.min(count - 1, Math.max(0, n));

    function start(event) {
        if (!event.isPrimary || event.button !== 0) return;
        skipClick.current = false;
        const bounds = event.currentTarget.getBoundingClientRect();
        drag.current = { id: event.pointerId, x: event.clientX, left: bounds.left, step: bounds.width / count };
        // Keep the original button as the click target for an ordinary tap.
        event.target.closest('button')?.setPointerCapture(event.pointerId);
    }
    function move(event) {
        const gesture = drag.current;
        if (gesture?.id !== event.pointerId) return;
        if (!skipClick.current && Math.abs(event.clientX - gesture.x) < 5) return;
        skipClick.current = true;
        setPosition(clamp((event.clientX - gesture.left) / gesture.step - .5));
    }
    function end(event) {
        const gesture = drag.current;
        if (gesture?.id !== event.pointerId) return;
        drag.current = null;
        setPosition(null);
        if (skipClick.current && event.type === 'pointerup') {
            const selected = clamp(Math.floor((event.clientX - gesture.left) / gesture.step));
            onFilter(destinations[selected][0]);
            event.currentTarget.children[selected].focus({ preventScroll: true });
        }
    }
    function navigate(event, current) {
        const next = { ArrowLeft:current-1, ArrowRight:current+1, Home:0, End:count-1 }[event.key];
        if (next == null) return;
        event.preventDefault();
        const selected = (next + count) % count;
        event.currentTarget.parentElement.children[selected].focus({ preventScroll:true });
        onFilter(destinations[selected][0]);
    }
    return (
        <nav className="inbox-nav" aria-label="Filter chats">
            <div style={{ '--position': position ?? Math.max(0,index), '--tabs':count }}
                data-selected={index >= 0 || position !== null} data-sliding={position !== null}
                onPointerDown={start} onPointerMove={move} onPointerUp={end}
                onPointerCancel={end} onLostPointerCapture={end}>
                {destinations.map(([key, label, Icon, title], i) => {
                    const badge = key === 'unread' ? unread : 0;
                    const fresh = key === 'status' && freshStatus;
                    return (
                        <button key={key} aria-pressed={active === key} title={title}
                            aria-label={badge ? label + ' ' + badge : label}
                            aria-description={fresh ? 'New updates' : undefined}
                            data-highlighted={Math.round(position ?? index) === i}
                            onKeyDown={event => navigate(event, i)}
                            onClick={event => {
                                if (!event.detail || !skipClick.current) onFilter(key);
                                skipClick.current = false;
                            }}>
                            <span>
                                <Icon size={21} strokeWidth={active === key ? 2.25 : 1.85}/>
                                {badge > 0 && <b>{badge > 99 ? '99+' : badge}</b>}
                                {fresh && <i/>}
                            </span>
                            {label}
                        </button>
                    );
                })}
            </div>
        </nav>
    );
}
