import { useEffect, useRef, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Check, Crop, Eye, ImagePlus, Loader2, Maximize, Minimize, Send, Shuffle, SmilePlus, Trash2, Users, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { snapshotAttachment } from '../../utils/media';
import useAuthStore from '../../store/useAuthStore';
import useStatusStore from '../../store/useStatusStore';
import AvatarCropModal from '../user/AvatarCropModal';
import Sheet from '../ui/Sheet';
import StatusSticker, { stickers } from './StatusSticker';
import StatusViewer from './StatusViewer';
import StatusVideoEditor from './StatusVideoEditor';
import './statusEditor.css';

const themes = [
    ['Pine','#148c78','#073037'], ['Dusk','#c74b68','#4d1d64'], ['Lagoon','#1288ad','#132d79'],
    ['Clay','#cc612e','#842535'], ['Iris','#9260dd','#342064'], ['Slate','#43546e','#14192a'],
].map(([label, from, to]) => ({ label, background: 'linear-gradient(135deg, '+from+' 0%, '+to+' 100%)' }));
const fonts = ['Classic', 'Editorial', 'Mono', 'Bold'];
const looks = ['Original', 'Glow', 'Amber', 'Arctic', 'Noir'];
const alignments = ['center','left','right'];
const alignIcons = [AlignCenter, AlignLeft, AlignRight];
export const statusFormats = ['image/png','image/jpeg','image/webp','image/gif','video/mp4','video/webm','video/quicktime'];

export default function StatusComposerModal({ initialFile, onClose }) {
    const createStatus = useStatusStore(s => s.createStatus);
    const user = useAuthStore(s => s.user);
    const [text, setText] = useState('');
    const [theme, setTheme] = useState(themes[0]);
    const [font, setFont] = useState('classic');
    const [alignment, setAlignment] = useState(0);
    const [look, setLook] = useState('original');
    const [sticker, setSticker] = useState(null);
    const [tray, setTray] = useState(false);
    const [media, setMedia] = useState(null);
    const [selection, setSelection] = useState(initialFile);
    const [fill, setFill] = useState(false);
    const [progress, setProgress] = useState(null);
    const [error, setError] = useState('');
    const [dialog, setDialog] = useState('');
    const portal = useRef(null);
    const picker = useRef(null);
    const movie = useRef(null);
    const thumbnails = useRef([]);
    const busy = progress !== null || !!selection;
    const video = media?.file.type.startsWith('video/');
    const canPost = !busy && !!(text.trim() || media);
    const Align = alignIcons[alignment];
    const appearance = {
        ...(media ? { look, frame: fill ? 'fill' : 'fit' } : { font, alignment: alignments[alignment] }),
        ...sticker,
    };
    const stickerButtons = Object.entries(stickers).map(([key, emoji]) =>
        <button key={key} aria-label={key} aria-pressed={sticker?.sticker === key}
            onClick={() => {
                setSticker({ x: 50, y: 28, ...sticker, sticker: key });
                setTray(false);
            }}>{emoji}</button>);
    const removeSticker = sticker && <button aria-label="Remove sticker"
        onClick={() => { setSticker(null); setTray(false); }}><X size={17}/></button>;

    useEffect(() => () => { if (media) URL.revokeObjectURL(media.url); }, [media]);

    useEffect(() => {
        if (!selection) return;
        if (!statusFormats.includes(selection.type) || !selection.size || selection.size > 25 * 1024 ** 2) {
            setError('Choose a JPG, PNG, GIF, WebP, MP4, WebM or MOV up to 25 MB.');
            setSelection(null);
            return;
        }
        let active = true;
        setError('');
        snapshotAttachment(selection).then(file => {
            if (!active) return;
            setFill(false);
            setMedia({ file, url: URL.createObjectURL(file) });
        }).catch(() => {
            if (active) setError('Couldn’t read that file. Choose it again from your device.');
        }).finally(() => {
            if (active) setSelection(null);
        });
        return () => { active = false; };
    }, [selection]);

    function openDialog(name) {
        movie.current?.pause();
        setTray(false);
        setDialog(name);
    }
    function close() {
        if (dialog) setDialog('');
        else if (tray) setTray(false);
        else if (text.trim() || media || sticker) openDialog('discard');
        else onClose();
    }
    function choose(file) {
        if (!file || busy) return;
        setTray(false);
        setSelection(file);
    }
    async function post() {
        if (!canPost) return;
        movie.current?.pause();
        setError('');
        setProgress(0);
        try {
            const data = new FormData();
            data.append('text', text.trim());
            data.append('background', theme.background);
            for (const [key, value] of Object.entries(appearance)) data.append(key, value);
            if (media) data.append('media', media.file);
            await createStatus(data, event => setProgress(Math.floor(100 * (event.progress || 0))));
            onClose();
            toast.success('Status posted');
        } catch (e) {
            setError(e.message);
            setProgress(null);
        }
    }

    return <>
        <Sheet title="New status" className="status-compose" busy={progress !== null} close={close}
            actions={<button className="status-preview" disabled={!canPost} onClick={() => openDialog('preview')}>
                <Eye size={17}/>Preview
            </button>}>
            <input type="file" ref={picker} className="!hidden" aria-label="Status file" accept={statusFormats.join(',')}
                onChange={e => { choose(e.target.files[0]); e.target.value = ''; }}/>
            <div className="status-stage" data-frame={appearance.frame} data-wash={!media} style={{ background: media ? '#071413' : theme.background }}
                onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); choose(e.dataTransfer.files[0]); }}>
                {!media ? <>
                    <label className="studio-writing">
                        <textarea aria-label="Status text" rows={3} placeholder="What’s happening?" disabled={busy}
                            data-typeface={font} data-align={alignments[alignment]} data-long={text.length > 60}
                            maxLength={500} value={text} onChange={e => setText(e.target.value)}/>
                    </label>
                    <small className="studio-count">{text.length}/500</small>
                </> : video ?
                    <StatusVideoEditor key={media.url} src={media.url} movie={movie} look={look} thumbnails={thumbnails}/> :
                    <>
                        {!fill && <img className="studio-backdrop" alt="" src={media.url}/>}
                        <img className="studio-photo" src={media.url} alt="Status preview" data-look={look}/>
                    </>}
                <div className="studio-tools">
                    <button onClick={() => picker.current.click()} disabled={busy} title="Choose media up to 25 MB"
                        aria-label={media ? 'Replace' : 'Photo or video'}>
                        <ImagePlus/><span>{media ? 'Replace' : 'Photo or video'}</span>
                    </button>
                    {media && <button aria-label={fill ? 'Fit entire frame' : 'Fill frame'} title={fill ? 'Fit entire frame' : 'Fill frame'}
                        onClick={() => setFill(!fill)} disabled={busy}>{fill ? <Minimize/> : <Maximize/>}</button>}
                    {!media && <button aria-label="Text alignment" title={'Align ' + alignments[alignment]}
                        onClick={() => setAlignment((alignment+1) % alignments.length)} disabled={busy}><Align/></button>}
                    {media && !video && media.file.type !== 'image/gif' &&
                        <button aria-label="Crop" title="Crop" onClick={() => openDialog('crop')} disabled={busy}><Crop/></button>}
                    <button className="sticker-toggle" aria-label="Stickers" title="Stickers" aria-expanded={tray} disabled={busy}
                        onClick={() => setTray(!tray)}><SmilePlus/></button>
                    {media && <button aria-label="Remove status file" title="Remove media" disabled={busy}
                        onClick={() => { setMedia(null); setLook('original'); setError(''); setTray(false); }}><Trash2/></button>}
                </div>
                <StatusSticker appearance={appearance} onMove={busy ? undefined : pos => setSticker({ ...sticker, ...pos })}/>
                {tray && <div className="sticker-tray" role="group" aria-label="Choose a sticker">
                    {stickerButtons}{removeSticker}
                </div>}
                {busy && <div className="studio-progress" role="status">
                    {selection || progress === 100 ? <Loader2 size={32} className="animate-spin"/> :
                        <div role="progressbar" aria-label="Uploading status" aria-valuenow={progress}
                            style={{ '--uploaded': progress + '%' }}><b>{progress}%</b></div>}
                    {selection ? 'Preparing media…' : progress === 100 ? 'Publishing…' : 'Uploading…'}
                </div>}
            </div>
            <div className="studio-panel" inert={busy ? '' : undefined}>
                {!media ? <>
                    <section>
                        <div className="studio-label"><h3>Background</h3>
                            <button onClick={() => setTheme(themes[(themes.indexOf(theme) + 1 + Math.floor(Math.random() * (themes.length-1))) % themes.length])}>
                                <Shuffle size={15}/>Shuffle
                            </button>
                        </div>
                        <div className="studio-swatches" role="group" aria-label="Background color">
                            {themes.map(t => <button key={t.label} style={{background:t.background}} title={t.label}
                                aria-label={t.label} aria-pressed={theme === t} onClick={() => setTheme(t)}>
                                {theme === t && <Check size={19}/>}
                            </button>)}
                        </div>
                    </section>
                    <section>
                        <h3>Text style</h3>
                        <div className="studio-fonts" role="group" aria-label="Text style">
                            {fonts.map(name => <button key={name} data-typeface={name.toLowerCase()}
                                aria-pressed={font === name.toLowerCase()} onClick={() => setFont(name.toLowerCase())}>{name}</button>)}
                        </div>
                    </section>
                </> : <>
                    <section>
                        <h3>Filters</h3>
                        <div className="studio-filters" role="group" aria-label="Filters">
                            {looks.map((name, i) => <button key={name} aria-pressed={look === name.toLowerCase()} onClick={() => setLook(name.toLowerCase())}>
                                <span data-look={name.toLowerCase()}>
                                    {video ? <canvas key={media.url} width="128" height="128" ref={node => { thumbnails.current[i] = node; }}/> :
                                        <img alt="" src={media.url}/>}
                                </span>{name}
                            </button>)}
                        </div>
                    </section>
                    <label className="studio-caption">
                        <textarea aria-label="Caption" rows={1} placeholder="Add a caption…" maxLength={500}
                            value={text} onChange={e => setText(e.target.value)}/>
                        <small>{text.length}/500</small>
                    </label>
                </>}
                <section className="desktop-stickers">
                    <div className="studio-label">
                        <h3>Stickers</h3>
                        {sticker && <span>Drag to position{removeSticker}</span>}
                    </div>
                    <div role="group" aria-label="Choose a sticker">{stickerButtons}</div>
                </section>
                {error && <p role="alert">{error}</p>}
                <footer>
                    <span><Users size={18}/><span>Mutual contacts<small>Visible for 24 hours</small></span></span>
                    <button disabled={!canPost} onClick={post}>Post status<Send size={17}/></button>
                </footer>
            </div>
            <div ref={portal} hidden={dialog !== 'crop'}/>
            {dialog === 'crop' && <AvatarCropModal portalTarget={portal.current} flexible title="Crop photo" file={media.file} src={media.url}
                onConfirm={file => { setDialog(''); choose(file); }} onCancel={close}/>}
        </Sheet>
        {dialog === 'preview' && <StatusViewer preview isOwn onClose={close} group={{ user, items: [{
            _id: 'preview', isViewed: true, mediaUrl: media?.url, type: !media ? 'text' : video ? 'video' : 'image',
            text: text.trim(), appearance, background: theme.background,
        }] }}/>}
        {dialog === 'discard' && <Sheet title="Discard status?" className="status-discard" close={close}>
            <p>Your edits will be lost.</p>
            <footer><button className="v-subtle" onClick={close}>Keep editing</button>
                <button className="v-subtle" onClick={onClose}>Discard</button></footer>
        </Sheet>}
    </>;
}
