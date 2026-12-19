import { useRef, useState } from 'react';
import InboxIcon from './InboxIcon';

const destinations = [
    ['all', 'All'],
    ['unread', 'Unread'],
    ['groups', 'Groups'],
    ['pinned', 'Pinned'],
    ['calls', 'Calls', 'Call history'],
    ['status', 'Status', 'Status updates'],
];

export default function InboxNavigation({ active, unread, freshStatus, onFilter }) {
    const index = destinations.findIndex(([key]) => key === active);
    const drag = useRef(null);
    const skipClick = useRef(false);
    const [position, setPosition] = useState(null);
    const count = destinations.length;
    const selection = position ?? index;

    function dragPosition({ centers }, x) {
        const right = centers.findIndex(center => center >= x);
        if (right < 0) return centers.length - 1;
        if (right === 0) return 0;
        const left = right - 1;
        return left + (x - centers[left]) / (centers[right] - centers[left]);
    }

    function start(event) {
        if (!event.isPrimary || event.button !== 0) return;
        skipClick.current = false;
        // Keep the original targets stable as the wider selection changes the tab widths.
        const centers = Array.from(event.currentTarget.children, button => {
            const bounds = button.getBoundingClientRect();
            return bounds.left + bounds.width / 2;
        });
        drag.current = { id: event.pointerId, x: event.clientX, centers };
        // Keep the original button as the click target for an ordinary tap.
        event.target.closest('button')?.setPointerCapture(event.pointerId);
    }
    function move(event) {
        const gesture = drag.current;
        if (gesture?.id !== event.pointerId) return;
        if (!skipClick.current && Math.abs(event.clientX - gesture.x) < 5) return;
        skipClick.current = true;
        setPosition(dragPosition(gesture, event.clientX));
    }
    function end(event) {
        const gesture = drag.current;
        if (gesture?.id !== event.pointerId) return;
        drag.current = null;
        setPosition(null);
        if (skipClick.current && event.type === 'pointerup') {
            const selected = Math.round(dragPosition(gesture, event.clientX));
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
            <div style={{ '--position': Math.max(0, selection), '--tabs':count }}
                data-selected={index >= 0 || position !== null} data-sliding={position !== null}
                onPointerDown={start} onPointerMove={move} onPointerUp={end}
                onPointerCancel={end} onLostPointerCapture={end}>
                {destinations.map(([key, label, title], i) => {
                    const badge = key === 'unread' ? unread : 0;
                    const fresh = key === 'status' && freshStatus;
                    return (
                        <button key={key} aria-pressed={active === key} title={title}
                            aria-label={badge ? label + ' ' + badge : label}
                            aria-description={fresh ? 'New updates' : undefined}
                            style={{ '--share': Math.max(0, 1 - Math.abs(selection - i)) }}
                            data-highlighted={Math.round(selection) === i}
                            onKeyDown={event => navigate(event, i)}
                            onClick={event => {
                                if (!event.detail || !skipClick.current) onFilter(key);
                                skipClick.current = false;
                            }}>
                            <span>
                                <InboxIcon name={key}/>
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
