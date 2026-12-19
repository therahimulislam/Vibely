import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, FileText, FileSpreadsheet, FileImage, FileVideo, FileAudio, Presentation, Maximize2, Play, Music2, ZoomIn, ZoomOut } from 'lucide-react';
import Sheet from '../ui/Sheet';
import { fileSize } from '../../utils/conversation';
import { downloadAttachment, OFFICE_ZIP_EXTS, resolveAttachmentMime } from '../../utils/media';

// Extract a small plain-text sample from local documents. Never mount file markup in the page.
async function sample(file, extension, isText, limit) {
    if (isText) return file.slice(0, limit).text();
    if (!OFFICE_ZIP_EXTS.has(extension) || file.size > 12 * 1024 ** 2) return '';
    const { unzipSync, strFromU8 } = await import('fflate');
    const entries = [];
    let budget = 1500000;
    const data = unzipSync(new Uint8Array(await file.arrayBuffer()), {
        filter: entry => {
            if (entries.length < 80 && !entry.name.endsWith('/')) entries.push(entry.name);
            if (extension === 'zip' || !/^(word\/document|xl\/(sharedStrings|worksheets\/sheet1))\.xml$/.test(entry.name)) return false;
            if (entry.originalSize > budget) return false;
            budget -= entry.originalSize;
            return true;
        },
    });
    if (extension === 'zip') return entries.join('\n');
    const nodes = (doc, tag) => Array.from(doc.getElementsByTagNameNS('*', tag));
    const read = key => {
        if (!data[key]) return null;
        const xml = strFromU8(data[key]);
        if (/<!DOCTYPE/i.test(xml)) return null;
        const doc = new DOMParser().parseFromString(xml, 'application/xml');
        return doc.querySelector('parsererror') ? null : doc;
    };
    if (extension === 'xlsx') {
        const sheet = read('xl/worksheets/sheet1.xml');
        if (!sheet) return '';
        const strings = read('xl/sharedStrings.xml');
        const lookup = strings ? nodes(strings, 'si').map(n => n.textContent) : [];
        return nodes(sheet, 'row').slice(0, 40).map(row => nodes(row, 'c').slice(0, 12).map(cell => {
            const value = nodes(cell, 'v')[0]?.textContent ?? nodes(cell, 't')[0]?.textContent;
            return cell.getAttribute('t') === 's' ? lookup[value] : value;
        }).join('   ')).join('\n');
    }
    return Object.keys(data).sort().map(key => {
        const doc = read(key);
        return doc ? nodes(doc, 'p').slice(0, 120).map(p => nodes(p, 't').map(t => t.textContent).join('')).join('\n') : '';
    }).join('\n');
}

function PdfPage({ pdf, index, failed }) {
    const ref = useRef();
    useEffect(() => {
        let render, cancelled = false;
        const canvas = ref.current;
        pdf.getPage(index).then(page => {
            if (cancelled) return;
            const unit = page.getViewport({ scale: 1 });
            const viewport = page.getViewport({ scale: Math.min(2, 1500 / Math.max(unit.width, unit.height)) });
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            render = page.render({ viewport, canvasContext: canvas.getContext('2d') });
            return render.promise;
        }).catch(() => { if (!cancelled) failed(true); });
        return () => { cancelled = true; render?.cancel(); };
    }, [pdf, index, failed]);
    return <canvas aria-label={'Page ' + index} ref={ref} />;
}

function Slide({ deck, index, failed }) {
    const ref = useRef(null);
    useEffect(() => {
        const controller = new AbortController();
        const slot = document.createElement('div');
        ref.current.append(slot);
        deck.render(slot, index, controller.signal).catch(() => {
            if (!controller.signal.aborted) failed(true);
        });
        return () => {
            controller.abort();
            slot.remove();
        };
    }, [deck, index, failed]);
    return <div className="file-slide" ref={ref} role="img" aria-label={'Slide ' + index}
        style={{aspectRatio:deck.ratio || 16/9}} />;
}

function useDocumentData(file, name, enabled, mime) {
    const [data, setData] = useState(null);
    const [error, setError] = useState(false);
    useEffect(() => {
        setData(null);
        setError(false);
        if (!file || !enabled) return;
        const controller = new AbortController();
        const { signal } = controller;
        let task, url, deck;
        async function load() {
            const info = resolveAttachmentMime({ mime: mime || file.type, name });
            if (info.isPdf) {
                const [pdfjs, worker, buffer] = await Promise.all([
                    import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url'), file.arrayBuffer(),
                ]);
                signal.throwIfAborted();
                pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
                task = pdfjs.getDocument({ data:buffer, isEvalSupported:false, stopAtErrors:true, maxImageSize:16000000 });
                task.onPassword = () => { if (!signal.aborted) setError(true); task.destroy(); };
                return { pdf:await task.promise };
            }
            if (info.isPresentation) {
                const {openSlides} = await import('../../utils/slideDeck');
                signal.throwIfAborted();
                deck = await openSlides(file, info.extension, signal);
                if (signal.aborted) deck.close();
                return {deck};
            }
            if (info.kind !== 'document') {
                url = URL.createObjectURL(file.type === info.mime ? file : file.slice(0, file.size, info.mime));
                return { url, kind:info.kind };
            }
            if (info.isText || info.isOfficeZip) {
                const text = (await sample(file, info.extension, info.isText, 64000)).trim().slice(0, 64000);
                if (text) return { text };
            }
            throw Error('Unsupported file');
        }
        load().then(result => { if (!signal.aborted) setData(result); })
            .catch(() => { if (!signal.aborted) setError(true); });
        return () => {
            controller.abort();
            task?.destroy();
            deck?.close();
            if (url) URL.revokeObjectURL(url);
        };
    }, [file, name, mime, enabled]);
    return { data, error, setError };
}

function fileDetails(info, size, data) {
    const count = data?.pdf?.numPages || data?.deck?.count;
    const unit = data?.deck ? 'slide' : 'page';
    return [(info.extension || 'file').slice(0,8).toUpperCase(),
        count && count + ' ' + unit + (count === 1 ? '' : 's'), size > 0 && fileSize(size)].filter(Boolean).join(' · ');
}

function FileGlyph({ info }) {
    const kind = info.isPdf ? 'pdf' : info.isPresentation ? 'slides' :
        ['xlsx','xls','csv'].includes(info.extension) ? 'sheet' : info.kind;
    const Icon = { slides:Presentation, sheet:FileSpreadsheet, image:FileImage, video:FileVideo, audio:FileAudio }[kind] || FileText;
    return <span aria-hidden="true" className={'file-glyph file-' + kind}><Icon size={21}/></span>;
}

function PageContent({ data, index, failed, name }) {
    if (data.pdf) return <PdfPage pdf={data.pdf} index={index} failed={failed} />;
    if (data.deck) return <Slide deck={data.deck} index={index} failed={failed}/>;
    if (data.kind === 'image') return <img src={data.url} alt={name} onError={() => failed(true)} />;
    return <pre>{data.text}</pre>;
}

// A Matroska file may use familiar codecs in an unsupported container.
// Remux locally only if native playback fails. Keep the download untouched.
function VideoPlayer({ file, url, failed }) {
    const [fallback, setFallback] = useState(false);
    const [playback, setPlayback] = useState('');
    useEffect(() => {
        if (!fallback) return;
        const controller = new AbortController();
        let local;
        import('../../utils/videoPlayback').then(({playableVideo}) => playableVideo(file, controller.signal))
            .then(blob => {
                if (!controller.signal.aborted) {
                    local = URL.createObjectURL(blob);
                    setPlayback(local);
                }
            }).catch(() => { if (!controller.signal.aborted) failed(true); });
        return () => {
            controller.abort();
            if (local) URL.revokeObjectURL(local);
        };
    }, [fallback, file, failed]);
    if (fallback && !playback) return <div className="file-loading" role="status">Preparing video…</div>;
    const unavailable = () => fallback ? failed(true) : setFallback(true);
    return <video controls playsInline preload="metadata" src={playback || url} onError={unavailable}
        onLoadedMetadata={e => { if (!e.currentTarget.videoWidth) unavailable(); }} />;
}

function DocumentModal({ name, info, details, data, error, failed, download, file, close }) {
    const [zoom, setZoom] = useState(1);
    const [index, setIndex] = useState(1);
    const pages = data?.pdf?.numPages || data?.deck?.count;
    const playing = data?.kind === 'video' || data?.kind === 'audio';
    const heading = <><FileGlyph info={info}/><span><b title={name}>{name}</b><small>{details}</small></span></>;
    const actions = <button type="button" className="icon-button" onClick={download} aria-label="Download document"><Download size={18}/></button>;
    const change = offset => setIndex(page => Math.max(1,Math.min(page + offset,pages)));
    return <Sheet title="Document preview" heading={heading} actions={actions} className="file-reader" close={close}>
        <div className="reader-body" onPointerDown={e => e.stopPropagation()} onContextMenu={e => e.stopPropagation()}
            onKeyDown={e => {
                if (!pages) return;
                if (e.key === 'ArrowLeft') change(-1);
                if (e.key === 'ArrowRight') change(1);
            }}>
            <div className="document-page" key={index} tabIndex={0}>
                {error ? <div className="file-loading"><FileGlyph info={info}/>This file can’t open in this browser.
                    <button type="button" onClick={download}>Download original</button></div> :
                    !data ? <div className="file-loading" role="status">Opening file…</div> :
                    data.kind === 'video' ? <VideoPlayer file={file} url={data.url} failed={failed}/> :
                    data.kind === 'audio' ? <div className="file-audio-player">
                        <Music2 size={38} aria-hidden="true"/>
                        <audio src={data.url} controls preload="metadata" onError={() => failed(true)}/>
                    </div> :
                    <div className="reader-paper" style={{width:zoom * 100 + '%',fontSize:zoom + 'em'}}>
                        <PageContent data={data} name={name} index={index} failed={failed}/>
                    </div>}
            </div>
            {data && !playing && !error && <nav aria-label="Document controls">
                {!!pages && <>
                    <button type="button" aria-label="Previous page" disabled={index <= 1} onClick={() => change(-1)}><ChevronLeft size={19}/></button>
                    <span aria-live="polite">{index} / {pages}</span>
                    <button type="button" aria-label="Next page" disabled={index >= pages} onClick={() => change(1)}><ChevronRight size={19}/></button>
                    <i/>
                </>}
                <button type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(zoom - .5)}><ZoomOut size={17}/></button>
                <button type="button" aria-label="Reset zoom" onClick={() => setZoom(1)}>{zoom * 100}%</button>
                <button type="button" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom(zoom + .5)}><ZoomIn size={17}/></button>
            </nav>}
        </div>
    </Sheet>;
}

function FileCover({ data, info, name, open, failed, label }) {
    const playable = ['video','audio'].includes(info.kind);
    return <button type="button" className={'file-cover cover-' + (info.isPresentation ? 'deck' : info.isPdf ? 'pdf' : info.kind)} onClick={open} aria-label={label}>
        {!data ? <FileGlyph info={info}/> :
            info.kind === 'audio' ? <Music2 aria-hidden="true" size={28}/> :
            info.kind === 'video' ? <video preload="metadata" playsInline muted src={data.url + '#t=0.1'}/> :
            <PageContent data={data} name={name} index={1} failed={failed}/>}
        <span className="media-icon" aria-hidden="true">
            {playable ? <Play size={18} fill="currentColor"/> : <Maximize2 size={16}/>}
        </span>
    </button>;
}

export function SentDocumentCard({file = null, fileName, fileSizeBytes, fileUrl = '', mime, isOwn, composing = false}) {
    const [expanded, expand] = useState(false);
    const [inView, setInView] = useState(composing);
    const [remote, setRemote] = useState(null);
    const [remoteError, setRemoteError] = useState(false);
    const ref = useRef(null);
    const name = fileName || file?.name || 'Document';
    const active = file || remote;
    const info = resolveAttachmentMime({mime:mime || active?.type, name});
    const supported = info.previewableDoc || info.kind !== 'document';
    // Release heavy document workers when far offscreen. The fixed cover
    // keeps the list stable as the reader moves between pages of history.
    const heavy = info.isPdf || info.isPresentation;
    const {data, error, setError} = useDocumentData(active, name, supported && (!heavy || inView || expanded), mime);
    const details = fileDetails(info, fileSizeBytes || active?.size, data);
    const download = () => downloadAttachment(fileUrl, name, active);

    useEffect(() => {
        if (!heavy || composing) return;
        if (!window.IntersectionObserver) { setInView(true); return; }
        const observer = new IntersectionObserver(entries => {
            setInView(entries.some(entry => entry.isIntersecting));
        }, {rootMargin:'180px'});
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, [heavy, composing]);

    // Old remote documents remain opt-in. New encrypted files already have local bytes.
    useEffect(() => {
        if (!expanded || file || remote || !fileUrl || !supported) return;
        const controller = new AbortController();
        setRemoteError(false);
        fetch(fileUrl, {signal:controller.signal}).then(response => {
            if (!response.ok) throw Error('Could not load document');
            return response.blob();
        }).then(blob => { if (!controller.signal.aborted) setRemote(blob); })
          .catch(() => { if (!controller.signal.aborted) setRemoteError(true); });
        return () => controller.abort();
    }, [expanded, file, remote, fileUrl, supported]);

    return <div ref={ref} className={composing ? 'document-sample' : 'sent-doc-card ' + (isOwn ? 'is-own' : 'is-peer')}>
        {supported && !error ? <FileCover data={data} info={info} name={name} open={() => expand(true)}
            failed={setError} label={composing ? 'Expand document preview' : 'Preview ' + name}/> :
            composing && <p className="file-unsupported">This file can still be sent and downloaded.</p>}
        {!composing && <div className="sent-doc-row">
            <FileGlyph info={info}/>
            <div className="file-caption"><b title={name}>{name}</b><small>{details}</small></div>
            <button type="button" className="sent-doc-action" aria-label={'Download ' + name} onClick={download}><Download size={18}/></button>
        </div>}
        {expanded && <DocumentModal name={name} info={info} details={details} data={data} error={error || remoteError}
            failed={setError} file={active} download={download} close={() => expand(false)}/>}
    </div>;
}

export default function DocumentPreview({file, downloadUrl}) {
    return <SentDocumentCard file={file} fileUrl={downloadUrl} composing/>;
}
