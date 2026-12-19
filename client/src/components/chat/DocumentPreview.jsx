import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Eye, FileText, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import Sheet from '../ui/Sheet';
import { fileSize } from '../../utils/conversation';
import { downloadAttachment, getExtension, OFFICE_ZIP_EXTS, PLAIN_TEXT_EXTS, resolveAttachmentMime } from '../../utils/media';

// Extract a small plain-text sample from local documents. Never mount file markup in the page.
async function sample(file, extension, limit = 16000) {
    if (PLAIN_TEXT_EXTS.has(extension) || ['text/plain', 'text/markdown', 'text/csv', 'application/json'].includes(file.type)) {
        return file.slice(0, Math.max(16384, limit)).text();
    }
    if (!OFFICE_ZIP_EXTS.has(extension) || file.size > 12 * 1024 ** 2) return '';
    const { unzipSync, strFromU8 } = await import('fflate');
    const entries = [];
    let budget = 1500000;
    const data = unzipSync(new Uint8Array(await file.arrayBuffer()), {
        filter: entry => {
            if (entries.length < 80 && !entry.name.endsWith('/')) entries.push(entry.name);
            if (extension === 'zip' || !/^(word\/document|xl\/(sharedStrings|worksheets\/sheet1)|ppt\/slides\/slide[1-3])\.xml$/.test(entry.name)) return false;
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

function useDocumentData(file, fileName, enabled = true, maxText = 16000) {
    const ext = getExtension(fileName || file?.name || '');
    const [data, setData] = useState(null);
    const [error, setError] = useState(false);

    useEffect(() => {
        setData(null);
        setError(false);
        if (!file || !enabled) return;
        let disposed = false, task, url;
        async function load() {
            const info = resolveAttachmentMime({ mime: file.type, name: fileName || file.name });
            if (info.isPdf) {
                const [pdfjs, worker] = await Promise.all([
                    import('pdfjs-dist'),
                    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
                ]);
                const buffer = await file.arrayBuffer();
                if (disposed) return null;
                pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
                task = pdfjs.getDocument({ data: buffer, isEvalSupported: false, stopAtErrors: true, maxImageSize: 16000000 });
                task.onPassword = () => { if (!disposed) setError(true); task.destroy(); };
                return { pdf: await task.promise };
            }
            if (info.kind === 'image') {
                url = URL.createObjectURL(file);
                return { url };
            }
            if (info.isText || info.isOfficeZip) {
                const text = (await sample(file, info.extension || ext, maxText)).trim().slice(0, maxText);
                return { text };
            }
            return { text: '' };
        }
        load()
            .then(result => { if (!disposed && result) setData(result); })
            .catch(() => { if (!disposed) setError(true); });
        return () => {
            disposed = true;
            task?.destroy();
            if (url) URL.revokeObjectURL(url);
        };
    }, [file, fileName, ext, enabled, maxText]);

    const resetError = useCallback(val => setError(val), []);
    return { data, error, setError: resetError, ext };
}

function DocumentModal({ fileName, sizeBytes, data, error, onError, downloadUrl, blob, onClose }) {
    const [zoom, setZoom] = useState(1);
    const [index, setIndex] = useState(1);
    const available = !error && (data?.pdf || data?.text || data?.url);
    const handleDownload = () => downloadAttachment(downloadUrl, fileName, blob);

    const renderBody = () => {
        if (error) {
            return (
                <div className="doc-modal-empty">
                    <FileText size={32} />
                    <p>Inline preview unavailable for this file. Download it to open.</p>
                </div>
            );
        }
        if (!data) {
            return (
                <div className="doc-modal-empty" role="status">
                    <FileText size={32} />
                    <p>Preparing preview…</p>
                </div>
            );
        }
        if (!available) {
            return (
                <div className="doc-modal-empty">
                    <FileText size={32} />
                    <p>No inline preview available for this file type. Download it to open.</p>
                </div>
            );
        }
        if (data.pdf) return <PdfPage pdf={data.pdf} index={index} failed={onError} />;
        if (data.url) return <img src={data.url} alt={fileName || 'Document image'} onError={() => onError(true)} />;
        return <pre>{data.text}</pre>;
    };

    return (
        <Sheet title="Document preview" className="doc-sheet" close={onClose}>
            <div className="doc-sheet-meta">
                <div className="v-file-note">
                    {fileName || 'Document'}{sizeBytes ? ' · ' + fileSize(sizeBytes) : ''}
                </div>
                {(downloadUrl || blob) && (
                    <button type="button" className="doc-download-btn" onClick={handleDownload} aria-label="Download document">
                        <Download size={15} />
                        <span>Download</span>
                    </button>
                )}
            </div>
            <div className="document-page" key={index}>
                <div style={{ width: (data?.pdf ? zoom : 1) * 100 + '%' }}>
                    {renderBody()}
                </div>
            </div>
            {data?.pdf && !error && (
                <nav>
                    <button className="v-subtle" aria-label="Previous page" disabled={index <= 1} onClick={() => setIndex(index - 1)}>
                        <ChevronLeft size={18} />
                    </button>
                    <span>{index} / {data.pdf.numPages}</span>
                    <button className="icon-button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(zoom - 0.5)}>
                        <ZoomOut size={18} />
                    </button>
                    <button aria-label="Reset zoom" onClick={() => setZoom(1)}>{zoom * 100}%</button>
                    <button className="icon-button" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.5)}>
                        <ZoomIn size={18} />
                    </button>
                    <button className="v-subtle" aria-label="Next page" disabled={index >= data.pdf.numPages} onClick={() => setIndex(index + 1)}>
                        <ChevronRight size={18} />
                    </button>
                </nav>
            )}
        </Sheet>
    );
}

export function SentDocumentCard({ file = null, fileName = 'Document', fileSizeBytes = 0, fileUrl = '', mime = '', isOwn = false }) {
    const [expanded, setExpanded] = useState(false);
    const [inView, setInView] = useState(false);
    const [remoteBlob, setRemoteBlob] = useState(null);
    const [remoteError, setRemoteError] = useState(false);
    const cardRef = useRef(null);

    const name = fileName || file?.name || 'Document';
    const size = fileSizeBytes || file?.size || 0;
    const info = resolveAttachmentMime({ mime: mime || file?.type, name });
    const extLabel = (info.extension || 'FILE').slice(0, 8).toUpperCase();
    const activeBlob = file || remoteBlob;
    const canInlinePreview = info.previewableDoc || info.kind === 'image';

    // Text files are tiny to preview; PDFs and Office/ZIP load lazily when visible or opened.
    const shouldLoad = !!activeBlob && canInlinePreview && (info.isText || info.kind === 'image' || inView || expanded);
    const { data, error, setError } = useDocumentData(activeBlob, name, shouldLoad, 64000);
    const previewReady = !error && !remoteError && (data?.pdf || data?.text || data?.url);

    useEffect(() => {
        if (!file || !canInlinePreview || info.isText || info.kind === 'image' || inView) return;
        const node = cardRef.current;
        if (!node || typeof IntersectionObserver === 'undefined') {
            setInView(true);
            return;
        }
        const observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) {
                setInView(true);
                observer.disconnect();
            }
        }, { rootMargin: '180px' });
        observer.observe(node);
        return () => observer.disconnect();
    }, [file, canInlinePreview, info.isText, info.kind, inView]);

    // For legacy remote documents, fetch bytes only when the user clicks Preview.
    useEffect(() => {
        if (!expanded || file || remoteBlob || !fileUrl || !canInlinePreview) return;
        const controller = new AbortController();
        setRemoteError(false);
        fetch(fileUrl, { signal: controller.signal })
            .then(response => {
                if (!response.ok) throw Error('Could not load document');
                return response.blob();
            })
            .then(blob => {
                if (!controller.signal.aborted) setRemoteBlob(blob);
            })
            .catch(() => {
                if (!controller.signal.aborted) setRemoteError(true);
            });
        return () => controller.abort();
    }, [expanded, file, remoteBlob, fileUrl, canInlinePreview]);

    const handleDownload = e => {
        e.stopPropagation();
        downloadAttachment(fileUrl, name, activeBlob);
    };

    const metaLabel = data?.pdf
        ? `${data.pdf.numPages} page${data.pdf.numPages === 1 ? '' : 's'}`
        : size
            ? fileSize(size)
            : 'Document';

    return (
        <div ref={cardRef} className={`sent-doc-card ${isOwn ? 'is-own' : 'is-peer'}`}>
            {previewReady && (
                <button
                    type="button"
                    className="sent-doc-preview"
                    onClick={() => setExpanded(true)}
                    aria-label={`Preview ${name}`}
                >
                    {data.pdf ? <PdfPage pdf={data.pdf} index={1} failed={setError} />
                        : data.url ? <img src={data.url} alt={name} onError={() => setError(true)} />
                            : <pre>{data.text}</pre>}
                    <span className="sent-doc-preview-badge">
                        <Maximize2 size={13} /> Preview
                    </span>
                </button>
            )}

            <div className="sent-doc-row">
                <span className="sent-doc-badge" aria-hidden="true">
                    {extLabel.length <= 5 ? extLabel : <FileText size={18} />}
                </span>
                <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{name}</p>
                    <p className="text-[11px] opacity-75 mt-0.5 truncate">
                        {extLabel} · {metaLabel}{data?.pdf && size ? ` · ${fileSize(size)}` : ''}
                    </p>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                    {canInlinePreview && !previewReady && (
                        <button
                            type="button"
                            onClick={() => setExpanded(true)}
                            aria-label={`Preview ${name}`}
                            title="Preview document"
                            className="sent-doc-action"
                        >
                            <Eye size={16} />
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={handleDownload}
                        aria-label={`Download ${name}`}
                        title="Download file"
                        className="sent-doc-action"
                    >
                        <Download size={16} />
                    </button>
                </div>
            </div>

            {expanded && (
                <DocumentModal
                    fileName={name}
                    sizeBytes={size}
                    data={data}
                    error={error || remoteError}
                    onError={setError}
                    downloadUrl={fileUrl}
                    blob={activeBlob}
                    onClose={() => setExpanded(false)}
                />
            )}
        </div>
    );
}

export default function DocumentPreview({ file, downloadUrl = '' }) {
    const [expanded, expand] = useState(false);
    const { data, error, setError, ext } = useDocumentData(file, file.name, true, 16000);
    const available = !error && (data?.pdf || data?.text || data?.url);
    const preview = () => data.pdf ? <PdfPage pdf={data.pdf} index={1} failed={setError} />
        : data.url ? <img src={data.url} alt="Document image" onError={() => setError(true)} />
            : <pre>{data.text}</pre>;

    return <>
        <div className="document-sample">
            {available ? (
                <button type="button" onClick={() => expand(true)} aria-label="Expand document preview">
                    {preview()}<span><Maximize2 size={15} />Preview</span>
                </button>
            ) : (
                <div>
                    <FileText size={28} />
                    <p>{!data && !error ? 'Preparing preview…' : 'No inline preview available. Check the filename before sending.'}</p>
                </div>
            )}
        </div>
        <div className="document-caption">
            <strong>{(ext || 'FILE').slice(0, 8).toUpperCase()}</strong>
            {data?.pdf ? data.pdf.numPages + ' page' + (data.pdf.numPages === 1 ? '' : 's') : data?.text ? 'Text preview' : 'Document'}
            <span>Original file will be sent</span>
        </div>
        {expanded && available && (
            <DocumentModal
                fileName={file.name}
                sizeBytes={file.size}
                data={data}
                error={error}
                onError={setError}
                downloadUrl={downloadUrl}
                blob={file}
                onClose={() => expand(false)}
            />
        )}
    </>;
}
