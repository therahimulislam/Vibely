import { useRef } from 'react';

export const stickers = {
    heart: '❤️', sparkles: '✨', fire: '🔥', laugh: '😂',
    sun: '☀️', party: '🥳', flower: '🌸', wave: '👋',
};

export default function StatusSticker({ appearance, onMove }) {
    const drag = useRef(null);
    const { sticker, x, y } = appearance || {};
    if (!Object.hasOwn(stickers, sticker)) return null;
    const style = { left: x + '%', top: y + '%' };
    const content = <span>{stickers[sticker]}</span>;
    if (!onMove) return <span className="status-sticker" style={style} aria-hidden="true">{content}</span>;

    function place(left, top) {
        onMove({
            x: Math.round(Math.max(10, Math.min(90, left))),
            y: Math.round(Math.max(14, Math.min(84, top))),
        });
    }
    return <button className="status-sticker" style={style} aria-label="Move sticker"
        aria-description="Drag or use the arrow keys"
        onPointerDown={e => {
            if (!e.isPrimary || e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            const { width, height } = e.currentTarget.parentElement.getBoundingClientRect();
            drag.current = { id: e.pointerId, left: e.clientX, top: e.clientY, width, height, x, y };
        }}
        onPointerMove={e => {
            const start = drag.current;
            if (start?.id !== e.pointerId) return;
            place(start.x + (e.clientX-start.left)*100/start.width, start.y + (e.clientY-start.top)*100/start.height);
        }}
        onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={e => {
            const direction = { ArrowLeft: [-2,0], ArrowRight: [2,0], ArrowUp: [0,-2], ArrowDown: [0,2] }[e.key];
            if (!direction) return;
            e.preventDefault();
            place(x+direction[0], y+direction[1]);
        }}>{content}</button>;
}
