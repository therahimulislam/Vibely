import {useEffect, useRef, useState} from 'react';
import {ChevronLeft, ChevronRight, FileText, Maximize2, ZoomIn, ZoomOut} from 'lucide-react';
import Sheet from '../ui/Sheet';
import {fileSize} from '../../utils/conversation';

// Extract a small plain-text sample from local documents. Never mount file markup in the page.
async function sample(file,extension) {
    if (file.type==='text/plain' || extension==='txt') return file.slice(0,16384).text();
    if (!['docx','xlsx','pptx','zip'].includes(extension) || file.size>12*1024**2) return '';
    const {unzipSync,strFromU8}=await import('fflate');
    const entries=[];
    let budget=1500000;
    const data=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:entry=>{
        if(entries.length<80 && !entry.name.endsWith('/')) entries.push(entry.name);
        if(extension==='zip' || !/^(word\/document|xl\/(sharedStrings|worksheets\/sheet1)|ppt\/slides\/slide[1-3])\.xml$/.test(entry.name))return false;
        if(entry.originalSize>budget)return false;
        budget-=entry.originalSize;
        return true;
    }});
    if(extension==='zip')return entries.join('\n');
    const nodes=(doc,tag)=>Array.from(doc.getElementsByTagNameNS('*',tag));
    const read=key=>{
        if(!data[key])return null;
        const xml=strFromU8(data[key]);
        if(/<!DOCTYPE/i.test(xml))return null;
        const doc=new DOMParser().parseFromString(xml,'application/xml');
        return doc.querySelector('parsererror') ? null : doc;
    };
    if(extension==='xlsx') {
        const sheet=read('xl/worksheets/sheet1.xml');
        if(!sheet)return '';
        const strings=read('xl/sharedStrings.xml');
        const lookup=strings?nodes(strings,'si').map(n=>n.textContent):[];
        return nodes(sheet,'row').slice(0,40).map(row=>nodes(row,'c').slice(0,12).map(cell=>{
            const value=nodes(cell,'v')[0]?.textContent ?? nodes(cell,'t')[0]?.textContent;
            return cell.getAttribute('t')==='s'?lookup[value]:value;
        }).join('   ')).join('\n');
    }
    return Object.keys(data).sort().map(key=>{
        const doc=read(key);
        return doc?nodes(doc,'p').slice(0,120).map(p=>nodes(p,'t').map(t=>t.textContent).join('')).join('\n'):'';
    }).join('\n');
}

function PdfPage({pdf,index,failed}) {
    const ref=useRef();
    useEffect(()=>{
        let render, cancelled=false;
        const canvas=ref.current;
        pdf.getPage(index).then(page=>{
            if(cancelled)return;
            const unit=page.getViewport({scale:1});
            const viewport=page.getViewport({scale:Math.min(2,1500/Math.max(unit.width,unit.height))});
            canvas.width=viewport.width;
            canvas.height=viewport.height;
            render=page.render({viewport,canvasContext:canvas.getContext('2d')});
            return render.promise;
        }).catch(()=>{if(!cancelled)failed(true);});
        return ()=>{cancelled=true;render?.cancel();};
    },[pdf,index,failed]);
    return <canvas aria-label={'Page '+index} ref={ref}/>;
}

export default function DocumentPreview({file}) {
    const ext=file.name.split('.').pop().toLowerCase();
    const [data,setData]=useState(null);
    const [expanded,expand]=useState(false);
    const [zoom,setZoom]=useState(1);
    const [index,setIndex]=useState(1);
    const [error,failed]=useState(false);
    useEffect(()=>{
        let disposed=false,task,url;
        async function load() {
            if(file.type==='application/pdf'||ext==='pdf') {
                const [pdfjs,worker]=await Promise.all([import('pdfjs-dist'),import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
                const buffer=await file.arrayBuffer();
                if(disposed)return;
                pdfjs.GlobalWorkerOptions.workerSrc=worker.default;
                task=pdfjs.getDocument({data:buffer,isEvalSupported:false,stopAtErrors:true,maxImageSize:16000000});
                task.onPassword=()=>{if(!disposed)failed(true);task.destroy();};
                return {pdf:await task.promise};
            }
            if(/^image\/(jpeg|png|gif|webp)$/.test(file.type)){
                url=URL.createObjectURL(file);
                return {url};
            }
            return {text:(await sample(file,ext)).trim().slice(0,16000)};
        }
        load().then(result=>{if(!disposed)setData(result);}).catch(()=>{if(!disposed)failed(true);});
        return ()=>{disposed=true;task?.destroy();if(url)URL.revokeObjectURL(url);};
    },[file]);
    const available=!error && (data?.pdf || data?.text || data?.url);
    const preview=()=>data.pdf?<PdfPage pdf={data.pdf} index={index} failed={failed}/>:
        data.url?<img src={data.url} alt="Document image" onError={()=>failed(true)}/>:<pre>{data.text}</pre>;
    return <>
        <div className="document-sample">
            {available?<button onClick={()=>expand(true)} aria-label="Expand document preview">
                {preview()}<span><Maximize2 size={15}/>Preview</span>
            </button>:<div><FileText size={28}/><p>{!data&&!error?'Preparing preview…':'No inline preview available. Check the filename before sending.'}</p></div>}
        </div>
        <div className="document-caption"><strong>{ext.slice(0,8).toUpperCase()}</strong>
            {data?.pdf ? data.pdf.numPages+' page'+(data.pdf.numPages===1?'':'s') : data?.text?'Text preview':'Document'}
            <span>Original file will be sent</span>
        </div>
        {expanded && available && <Sheet title="Document preview" className="doc-sheet" close={()=>expand(false)}>
            <div className="v-file-note">{file.name} · {fileSize(file.size)}</div>
            <div className="document-page" key={index}>
                <div style={{width:(data.pdf?zoom:1)*100+'%'}}>{preview()}</div>
            </div>
            {data.pdf && <nav>
                <button className="v-subtle" aria-label="Previous page" disabled={index<=1} onClick={()=>setIndex(index-1)}><ChevronLeft size={18}/></button>
                <span>{index} / {data.pdf.numPages}</span>
                <button className="icon-button" aria-label="Zoom out" disabled={zoom<=1} onClick={()=>setZoom(zoom-.5)}><ZoomOut size={18}/></button>
                <button aria-label="Reset zoom" onClick={()=>setZoom(1)}>{zoom*100}%</button>
                <button className="icon-button" aria-label="Zoom in" disabled={zoom>=3} onClick={()=>setZoom(zoom+.5)}><ZoomIn size={18}/></button>
                <button className="v-subtle" aria-label="Next page" disabled={index>=data.pdf.numPages} onClick={()=>setIndex(index+1)}><ChevronRight size={18}/></button>
            </nav>}
        </Sheet>}
    </>;
}
