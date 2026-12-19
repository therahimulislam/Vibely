import { MAX_FILE_BYTES } from './vault';

// Both engines take local bytes and render one static page at a time. The
// thumbnail and full-size reader share a parsed deck, never a remote viewer.
export async function openSlides(file, extension, signal) {
    if (file.size > MAX_FILE_BYTES) throw Error('Presentation too large');
    if (extension === 'ppt') {
        const [{createPptViewer}, worker, buffer] = await Promise.all([
            import('@file-viewer/ppt'), import('@file-viewer/ppt/worker.mjs?url'), file.arrayBuffer(),
        ]);
        signal.throwIfAborted();
        const runtime = await createPptViewer({worker:true, workerUrl:worker.default});
        let deck;
        try {
            deck = await runtime.open(buffer);
            if (!deck.slideCount) throw Error('No slides');
            return {
                count: deck.slideCount, ratio: deck.width / deck.height,
                async render(host, page) {
                    const canvas = document.createElement('canvas');
                    host.append(canvas);
                    const scale = Math.min(2, 1600 / Math.max(deck.width, deck.height));
                    await deck.renderSlide(page - 1, canvas, {scale, pixelRatio:1});
                },
                close: () => runtime.close(),
            };
        } catch (error) {
            await runtime.close();
            throw error;
        }
    }

    const [{PptxDocument, PptxViewer}, worker, css, buffer] = await Promise.all([
        import('@file-viewer/pptx'), import('@file-viewer/pptx/worker/pptx.worker.js?url'),
        import('@file-viewer/pptx/styles.css?inline'), file.arrayBuffer(),
    ]);
    signal.throwIfAborted();
    const deck = await PptxDocument.open(buffer, {
        workerUrl: worker.default, signal, zipLimits:{maxFileBytes:MAX_FILE_BYTES},
    });
    if (!deck.slideCount) {
        deck.destroy();
        throw Error('No slides');
    }
    return {
        count:deck.slideCount, ratio:deck.slideDimensions.width / deck.slideDimensions.height,
        async render(host, page, signal) {
            const root = host.attachShadow({mode:'open'});
            const style = document.createElement('style');
            style.textContent = css.default;
            const stage = document.createElement('div');
            stage.style.cssText = 'width:100%;height:100%;overflow:hidden';
            root.append(style, stage);
            const viewer = await PptxViewer.open(deck, stage, {
                styleRoot:root, signal, mode:'single', slides:[page], fitMode:'contain',
                mediaProcess:false, interactive:false, externalLinkPolicy:'block',
            });
            if (signal.aborted) viewer.destroy();
            else signal.addEventListener('abort', () => viewer.destroy(), {once:true});
        },
        close:() => deck.destroy(),
    };
}
