import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Contrast, Droplet, FlipHorizontal, ImagePlus, Loader2, RotateCcw, RotateCw, Sun, X, ZoomIn } from 'lucide-react';
import { snapshotAttachment } from '../../utils/media';
import './photoEditor.css';

const size = 512;
const defaults = { x:0, y:0, zoom:1, turns:0, flip:false, light:0, contrast:0, color:0 };
const controls = [
    ['zoom','Zoom',ZoomIn,1,4,0.01],
    ['light','Light',Sun,-60,60,1],
    ['contrast','Contrast',Contrast,-60,60,1],
    ['color','Color',Droplet,-100,100,1],
];
const bound = (value,limit) => Math.max(-limit,Math.min(limit,value));

// Keep offsets in output pixels so changing the viewport never changes the crop.
function fit(image, edit) {
    const {naturalWidth:w,naturalHeight:h} = image;
    const scale = size * edit.zoom / Math.min(w,h);
    const width = (edit.turns % 2 ? h : w) * scale;
    const height = (edit.turns % 2 ? w : h) * scale;
    return {...edit, scale, x:bound(edit.x,(width-size)/2), y:bound(edit.y,(height-size)/2)};
}

function paint(canvas, image, edit) {
    const ctx = canvas.getContext('2d',{willReadFrequently:true});
    const {x,y,scale,turns,flip,light,contrast,color} = fit(image,edit);
    ctx.clearRect(0,0,size,size);
    ctx.save();
    ctx.translate(size/2+x,size/2+y);
    ctx.scale(flip ? -scale : scale,scale);
    ctx.rotate(turns*Math.PI/2);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image,-image.naturalWidth/2,-image.naturalHeight/2,image.naturalWidth,image.naturalHeight);
    ctx.restore();
    if (!light && !contrast && !color) return;
    // Use identical pixels for the preview and PNG, including browsers without canvas filters.
    const pixels = ctx.getImageData(0,0,size,size);
    const data = pixels.data;
    const slope = 1 + contrast/100;
    const offset = 128*(1-slope) + light*1.6;
    for (let i=0; i<data.length; i+=4) {
        const gray = .2126*data[i] + .7152*data[i+1] + .0722*data[i+2];
        for (let j=i; j<i+3; j++) data[j] = (data[j]+(data[j]-gray)*color/100)*slope+offset;
    }
    ctx.putImageData(pixels,0,0);
}

function gesture(points) {
    const [a,b=a] = points.values();
    return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,distance:Math.hypot(a.x-b.x,a.y-b.y)};
}

export default function ProfilePhotoEditor({source, onCancel, onSave}) {
    const dialog = useRef(null);
    const canvas = useRef(null);
    const picker = useRef(null);
    const points = useRef(new Map());
    const [input,setInput] = useState(source);
    const [image,setImage] = useState(null);
    const [loading,setLoading] = useState(true);
    const [error,setError] = useState('');
    const [saving,setSaving] = useState(false);
    const [edit,setEdit] = useState(defaults);
    const [active,setActive] = useState('zoom');
    const [dragging,setDragging] = useState(false);
    const [,label,,min,max,step] = controls.find(([id])=>id===active);
    const blocked = !image || saving || loading;

    useEffect(()=>{
        const node=dialog.current;
        node.showModal();
        return ()=>node.close();
    },[]);
    useEffect(()=>{
        let url, cancelled=false;
        async function load() {
            setError('');
            setLoading(true);
            points.current.clear();
            setDragging(false);
            if (typeof input !== 'string' && (!input.type.startsWith('image/') || input.size > 25*1024*1024)) {
                setError('Choose an image up to 25 MB.');
                return;
            }
            const photo = new Image();
            photo.crossOrigin='anonymous';
            if (typeof input === 'string') photo.src=input;
            else {
                const copy = await snapshotAttachment(input);
                if (cancelled) return;
                url = URL.createObjectURL(copy);
                photo.src=url;
            }
            await photo.decode();
            if (cancelled) return;
            setEdit(defaults);
            setActive('zoom');
            setImage(photo);
        }
        load().catch(()=>{
            if (!cancelled) setError('This photo couldn’t be loaded. Choose a different image.');
        }).finally(()=>{if (!cancelled) setLoading(false);});
        return ()=>{cancelled=true; if(url) URL.revokeObjectURL(url);};
    },[input]);

    useLayoutEffect(()=>{
        if (image) paint(canvas.current,image,edit);
    },[image,edit]);

    function adjust(change) {
        if (blocked) return;
        setEdit(old=>fit(image,{...old,...change(old)}));
    }
    function move(event) {
        const touches=points.current;
        if (!touches.has(event.pointerId)) return;
        const before=gesture(touches);
        touches.set(event.pointerId,{x:event.clientX,y:event.clientY});
        const after=gesture(touches);
        const rect=canvas.current.getBoundingClientRect();
        const unit=size/rect.width;
        adjust(old=>{
            const zoom=Math.min(4,Math.max(1,old.zoom*(before.distance ? after.distance/before.distance : 1)));
            const ratio=zoom/old.zoom;
            return {zoom,
                x:old.x*ratio + ((after.x-before.x)+(before.x-rect.left-rect.width/2)*(1-ratio))*unit,
                y:old.y*ratio + ((after.y-before.y)+(before.y-rect.top-rect.height/2)*(1-ratio))*unit};
        });
    }
    function release(event) {
        points.current.delete(event.pointerId);
        setDragging(points.current.size>0);
    }
    async function save() {
        if (blocked) return;
        setSaving(true);
        setError('');
        try {
            const blob = await new Promise(resolve=>canvas.current.toBlob(resolve,'image/png'));
            if (!blob) throw Error();
            await onSave(new File([blob],'profile.png',{type:'image/png'}));
        } catch (err) {
            setError(err.response?.data?.error || 'Couldn’t save your photo. Your edits are here. Please try again.');
            setSaving(false);
        }
    }
    return <dialog ref={dialog} className="photo-studio" aria-label="Adjust profile photo"
        onCancel={event=>{event.preventDefault(); event.stopPropagation(); if(!saving) onCancel();}}>
        <header>
            <button aria-label="Cancel crop" disabled={saving} onClick={onCancel}><X/></button>
            <h2>Adjust profile photo</h2>
            <button aria-label="Reset edits" title="Reset edits" disabled={blocked}
                onClick={()=>{setEdit(defaults);setActive('zoom');}}><RotateCcw/></button>
        </header>
        <div className="photo-stage">
            {image ? <div className="photo-frame" data-moving={dragging}>
                <canvas ref={canvas} width={size} height={size} tabIndex={0} aria-label="Photo preview. Use arrow keys to reposition."
                    onKeyDown={event=>{
                        const direction={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowRight:[1,0],ArrowLeft:[-1,0]}[event.key];
                        if (!direction) return;
                        event.preventDefault();
                        const amount=event.shiftKey?24:6;
                        adjust(old=>({x:old.x+direction[0]*amount,y:old.y+direction[1]*amount}));
                    }}
                    onPointerDown={event=>{
                        if (blocked || event.button!==0 || points.current.size>=2) return;
                        event.currentTarget.setPointerCapture(event.pointerId);
                        points.current.set(event.pointerId,{x:event.clientX,y:event.clientY});
                        setDragging(true);
                    }}
                    onPointerMove={move} onLostPointerCapture={release}/>
                <span className="photo-mask"/>
            </div> : error ? <ImagePlus size={40}/> : <Loader2 className="animate-spin"/>}
            <small>Drag to position · Pinch or slide to zoom</small>
        </div>
        <div className="photo-controls">
            <div className="photo-tools">
                <button disabled={saving} onClick={()=>picker.current.click()}><ImagePlus/>Replace</button>
                <input type="file" hidden ref={picker} accept="image/*" onChange={event=>{
                    const next=event.target.files?.[0];
                    if(next) setInput(next);
                    event.target.value='';
                }}/>
                <button disabled={blocked} onClick={()=>adjust(old=>({turns:(old.turns+(old.flip?3:1))%4, x:-old.y,y:old.x}))}><RotateCw/>Rotate</button>
                <button disabled={blocked} aria-pressed={edit.flip} onClick={()=>adjust(old=>({flip:!old.flip,x:-old.x}))}><FlipHorizontal/>Mirror</button>
            </div>
            <div className="photo-modes" role="group" aria-label="Adjustments">
                {controls.map(([key,name,Icon])=><button key={key} disabled={blocked} aria-pressed={active===key}
                    onClick={()=>setActive(key)}><Icon/>{name}</button>)}
            </div>
            <div className="photo-slider">
                <input aria-label={label} type="range" min={min} max={max} step={step} value={edit[active]} disabled={blocked}
                    style={{'--progress':100*(edit[active]-min)/(max-min)+'%'}}
                    onChange={event=>{
                        const value=Number(event.target.value);
                        adjust(old=>active==='zoom' ? {zoom:value,x:old.x*value/old.zoom,y:old.y*value/old.zoom} : {[active]:value});
                    }}/>
                <output>{active==='zoom' ? edit.zoom.toFixed(2)+'×' : (edit[active]>0?'+':'')+edit[active]}</output>
            </div>
            {error && <p role="alert">{error}</p>}
            <button className="photo-save" disabled={blocked} onClick={save}>
                {saving ? <><Loader2 className="animate-spin"/>Saving…</> : <><Check/>Use photo</>}
            </button>
        </div>
    </dialog>;
}
