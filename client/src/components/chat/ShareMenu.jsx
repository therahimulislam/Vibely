import { BarChart3, CalendarClock, FileText, Image, MapPin, Sparkles, X } from 'lucide-react';
import ActionIcon from '../ui/ActionIcon';

export default function ShareMenu({ close, pick, schedule, location, gif, record, poll, mediaDisabled, pollBlocked }) {
    const tools = [
        [Image, 'Gallery', 'mint', () => pick(false), mediaDisabled],
        [FileText, 'Document', 'blue', () => pick(true), mediaDisabled],
        [MapPin, 'Location', 'coral', location],
        [Sparkles, 'GIF', 'violet', gif, mediaDisabled],
        [CalendarClock, 'Schedule', 'amber', schedule],
        ...(poll ? [[BarChart3, 'Poll', 'aqua', poll, pollBlocked]] : []),
    ];
    return <div className="share-menu spring-in" role="group" aria-label="Share and create">
        <header>
            <h3>Share &amp; create</h3>
            <button onClick={close} aria-label="Close sharing tools"><X size={17}/></button>
        </header>
        <div className="share-grid">
            {tools.map(([Icon, label, color, open, disabled]) =>
                <button key={label} disabled={disabled} onClick={() => { close(); open(); }}>
                    <span data-color={color}><Icon size={22} strokeWidth={1.95}/></span>
                    {label}
                </button>)}
        </div>
        {record && <button type="button" className="share-record" onClick={() => { close(); record(); }}>
            <ActionIcon name="mic" size={18}/> Voice note
        </button>}
    </div>;
}
