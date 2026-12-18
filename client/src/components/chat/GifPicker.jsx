import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

const key = import.meta.env.VITE_TENOR_API_KEY;
export default function GifPicker({ choose, upload, close }) {
    const [query, setQuery] = useState('');
    const [items, setItems] = useState([]);
    const [status, setStatus] = useState('');
    useEffect(() => {
        if (!key) return;
        const request = new AbortController();
        setStatus('Searching Tenor…');
        const timer = setTimeout(async () => {
            const params = new URLSearchParams({ key, client_key: 'vibely', limit: 12, contentfilter: 'high' });
            if (query.trim()) params.set('q', query.trim());
            try {
                const response = await fetch('https://tenor.googleapis.com/v2/' +
                    (params.has('q') ? 'search' : 'featured') + '?' + params, { signal: request.signal });
                if (!response.ok) throw new Error();
                const { results } = await response.json();
                if (request.signal.aborted) return;
                const gifs = results.map(r => r.media_formats).filter(f => f?.gif?.url);
                setItems(gifs);
                setStatus(gifs.length ? '' : 'No matches. Try a different word.');
            } catch {
                if (!request.signal.aborted) setStatus('Tenor is unavailable. Choose a GIF from your device.');
            }
        }, 300);
        return () => { clearTimeout(timer); request.abort(); };
    }, [query]);
    return <section className="attachment-preview spring-in">
        <div className="flex items-center gap-2">
            {key && <input autoFocus aria-label="Search Tenor" className="input-glass min-w-0" placeholder="Search Tenor"
                value={query} onChange={e => setQuery(e.target.value)} />}
            <button className="filters-action whitespace-nowrap" onClick={upload}>Upload a GIF</button>
            <button aria-label="Close GIFs" className="icon-button ml-auto" onClick={close}><X size={17} /></button>
        </div>
        {key && (status ? <p className="muted text-sm">{status}</p> :
            <div className="grid grid-cols-3 gap-2 max-h-48 overflow-y-auto">
                {items.map(item => <button key={item.gif.url} onClick={() => choose(item.gif.url)}>
                    <img alt="Send GIF link" className="rounded-xl object-cover h-24 w-full" src={item.tinygif?.url || item.gif.url} />
                </button>)}
            </div>)}
    </section>;
}
