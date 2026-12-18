import { useEffect, useRef } from 'react';

// Lock only a deliberate horizontal gesture. Vertical scrolling and native
// media controls remain browser interactions.
export default function useLongPress(onHold, delay = 480, onReply) {
    const timer = useRef();
    const start = useRef();
    const suppress = useRef(false);
    useEffect(() => () => clearTimeout(timer.current), []);

    const finish = (event, allowReply = false) => {
        clearTimeout(timer.current);
        const node = event.currentTarget;
        const reply = allowReply && start.current?.distance >= 58;
        start.current = null;
        node.style.removeProperty('--reply-offset');
        delete node.dataset.drag;
        if (reply) {
            suppress.current = true;
            onReply?.();
        }
    };
    const down = e => {
        suppress.current = false;
        if (!e.isPrimary || e.button !== 0 || e.target.closest('input, button:not(.message-image):not(.chat-row), audio, video, a, textarea')) return;
        start.current = { x: e.clientX, y: e.clientY, distance: 0 };
        timer.current = setTimeout(() => {
            start.current = null;
            suppress.current = true;
            onHold();
        }, delay);
    };
    const move = e => {
        const from = start.current;
        if (!from) return;
        const x = e.clientX - from.x;
        const y = Math.abs(e.clientY - from.y);
        if (Math.abs(x) < 7 && y < 7 && !from.distance) return;
        clearTimeout(timer.current);
        if (!onReply || e.pointerType !== 'touch' || y > Math.abs(x) || x < 0) return finish(e);
        from.distance = x;
        const node = e.currentTarget;
        node.dataset.drag = x >= 58 ? 'ready' : 'moving';
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
            node.style.setProperty('--reply-offset', Math.min(x * .65, 48) + 'px');
        }
    };
    return {
        onPointerDown: down,
        onPointerMove: move,
        onPointerUp: e => finish(e, true),
        onPointerCancel: e => finish(e),
        onPointerLeave: e => finish(e),
        onClickCapture: e => {
            if (!suppress.current) return;
            e.preventDefault();
            e.stopPropagation();
            suppress.current = false;
        },
    };
}
