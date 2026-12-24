import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Minus, Plus, ZoomIn } from 'lucide-react';

const MAX = 8;
const clamp = (n, limit) => Math.max(-limit, Math.min(limit, n));

function gesture(points) {
    const [a, b = a] = points.values();
    return {
        x: (a.clientX + b.clientX) / 2,
        y: (a.clientY + b.clientY) / 2,
        distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    };
}

// Only transform the local video element. The incoming track stays untouched.
export default function ViewerZoom({ video, sharing }) {
    const surface = useRef(null);
    const pointers = useRef(new Map());
    const moved = useRef(false);
    const view = useRef({ scale: 1, x: 0, y: 0 });
    const [scale, setScale] = useState(1);

    const adjust = useCallback((requested, dx = 0, dy = 0, anchor) => {
        const el = video.current;
        if (!el || !surface.current) return;
        const rect = surface.current.getBoundingClientRect();
        const { width, height } = rect;
        const prev = view.current;
        const next = Math.max(1, Math.min(MAX, requested));
        const ratio = next / prev.scale;
        const ax = anchor ? anchor.x - rect.left - width / 2 : 0;
        const ay = anchor ? anchor.y - rect.top - height / 2 : 0;
        // Screen shares are letterboxed. Keep each axis centered until it fills the tile.
        const fit = sharing && el.videoWidth && el.videoHeight
            ? Math.min(width / el.videoWidth, height / el.videoHeight) : 0;
        const limitX = Math.max(0, ((fit ? el.videoWidth * fit : width) * next - width) / 2);
        const limitY = Math.max(0, ((fit ? el.videoHeight * fit : height) * next - height) / 2);
        const x = clamp(prev.x * ratio + ax * (1 - ratio) + dx, limitX);
        const y = clamp(prev.y * ratio + ay * (1 - ratio) + dy, limitY);
        view.current = { scale: next, x, y };
        el.style.transform = next === 1 ? '' : `translate(${x}px, ${y}px) scale(${next})`;
        setScale(next);
    }, [video, sharing]);

    useLayoutEffect(() => {
        const area = surface.current;
        const el = video.current;
        const resize = () => adjust(view.current.scale);
        const wheel = event => {
            event.preventDefault();
            const delta = event.deltaY * (event.deltaMode ? 16 : 1);
            adjust(view.current.scale * Math.exp(-delta * (event.ctrlKey ? .01 : .002)),
                0, 0, { x: event.clientX, y: event.clientY });
        };
        const observer = new ResizeObserver(resize);
        observer.observe(area);
        el.addEventListener('resize', resize);
        area.addEventListener('wheel', wheel, { passive: false });
        return () => {
            observer.disconnect();
            el.removeEventListener('resize', resize);
            area.removeEventListener('wheel', wheel);
            el.style.transform = '';
        };
    }, [adjust, video]);

    function start(e) {
        const points = pointers.current;
        if (e.button !== 0 || points.size >= 2) return;
        moved.current = points.size > 0;
        points.set(e.pointerId, e.nativeEvent);
        e.currentTarget.setPointerCapture(e.pointerId);
    }

    function move(e) {
        const points = pointers.current;
        if (!points.has(e.pointerId)) return;
        const before = gesture(points);
        if (!moved.current && Math.hypot(e.clientX - before.x, e.clientY - before.y) < 4) return;
        moved.current = true;
        points.set(e.pointerId, e.nativeEvent);
        const after = gesture(points);
        const factor = before.distance ? after.distance / before.distance : 1;
        adjust(view.current.scale * factor, after.x - before.x, after.y - before.y, before);
    }

    function keys(e) {
        const pan = { ArrowUp: [0, 48], ArrowDown: [0, -48], ArrowLeft: [48, 0], ArrowRight: [-48, 0] };
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === '+' || e.key === '=') adjust(scale * 1.5);
        else if (e.key === '-') adjust(scale / 1.5);
        else if (e.key === '0') adjust(1);
        else if (pan[e.key]) adjust(scale, ...pan[e.key]);
        else return;
        e.preventDefault();
    }

    return <>
        <div ref={surface} className="vc-zoom-surface" data-zoomed={scale > 1}
            onPointerDown={start} onPointerMove={move}
            onLostPointerCapture={e => pointers.current.delete(e.pointerId)}
            onClick={e => { if (moved.current) e.stopPropagation(); }} />
        <div className="vc-zoom" role="group" aria-label="Viewer zoom" onKeyDown={keys}>
            {scale > 1 && <>
                <button aria-label="Zoom out" onClick={() => adjust(scale / 1.5)}><Minus size={17}/></button>
                <button aria-label="Reset zoom" title="Reset zoom" onClick={() => adjust(1)}>
                    {Math.round(scale * 100)}%
                </button>
            </>}
            <button aria-label="Zoom in" title="Zoom in · Drag to pan" disabled={scale >= MAX}
                onClick={() => adjust(scale * 1.5)}>
                {scale > 1 ? <Plus size={17}/> : <ZoomIn size={19}/>}
            </button>
        </div>
    </>;
}
