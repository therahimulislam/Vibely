import {useEffect,useRef,useState} from 'react';
import {Bookmark,Check,ChevronLeft,ImagePlus,Maximize2,Minimize2,Moon,Play,RotateCcw,Sun,X} from 'lucide-react';
import useThemeStore from '../store/useThemeStore';
import useClock from '../hooks/useClock';
import {Surface} from './Wallpaper';
import {collections,palettes,collection,palette,defaults,densities,hex,ranges,resolve,version} from './catalog';
import {save,useWallpapers} from './store';
import {checkPhoto} from './image';
import './editor.css';

const titleOf=item=>item.type==='image'?'Personal photo':item.type==='solid'?'Solid color':collection(item.collectionId).name;
const keyOf=item=>JSON.stringify(item,Object.keys(item).sort());
const categories=['All','Vibely Originals','Nature','Minimal','Lifestyle','Romantic','Adventure','Abstract','Dark'];
const tools={patterns:'Patterns',colors:'Colors',adjust:'Adjust',photo:'Photo',favorites:'Favorites'};
const labels={intensity:'Intensity',scale:'Pattern size',blur:'Blur',dimming:'Dimming',zoom:'Zoom',x:'Horizontal position',y:'Vertical position'};

function Preview({item,file,mode,change,large,toggle}) {
    const clock=useClock();
    const drag=useRef(null);
    const image=item.type==='image';
    const move=e=>{
        const start=drag.current;
        if (!start || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const point=(v,d,size)=>Math.min(100,Math.max(0,Math.round(v-d*100/size)));
        change({...item,x:point(start.x,e.clientX-start.left,e.currentTarget.clientWidth),
            y:point(start.y,e.clientY-start.top,e.currentTarget.clientHeight)});
    };
    return <div className="wp-preview" data-mode={mode} data-photo={image} aria-label="Wallpaper preview"
        onPointerDown={e=>{
            if (!image || e.target.closest('button')) return;
            drag.current={x:item.x,y:item.y,left:e.clientX,top:e.clientY};
            e.currentTarget.setPointerCapture(e.pointerId);
        }} onPointerMove={move} onLostPointerCapture={()=>{drag.current=null;}}>
        <Surface item={item} file={file}/>
        <button className="wp-expand" onClick={toggle} aria-label={large?'Close full preview':'Full preview'}>
            {large?<Minimize2 size={17}/>:<Maximize2 size={17}/>}
        </button>
        <div className="wp-sample" aria-hidden="true">
            <span className="wp-date">Today</span>
            <div className="wp-in"><img alt="" src="/landing/lake.jpg" onError={e=>{
                if (!e.currentTarget.src.endsWith('/profile-lake.svg')) e.currentTarget.src='/profile-lake.svg';
            }}/>One more lake day? <time>{clock(new Date(2026,4,4,9,36))}</time><i>☀️</i></div>
            <div className="wp-out"><div><b>Mira</b>One more lake day?</div>Count me in! <time>{clock(new Date(2026,4,4,9,37))} ✓✓</time></div>
            <div className="wp-in wp-voice"><Play size={15} fill="currentColor"/><span>
                {[4,8,14,7,10,17,13,9,6,5,8,14,20,14,5,8,12,6,3].map((h,i)=><em key={i} style={{height:h}}/>)}
            </span>0:12</div>
        </div>
    </div>;
}

function Slider({item,field,change}) {
    const [min,max,initial]=ranges[field];
    const value=item[field];
    const unit=field==='blur'?'px':'%';
    return <div className="wp-range">
        <label htmlFor={'wp-'+field}>{labels[field]}</label><output>{value}{unit}</output>
        <button aria-label={'Reset '+labels[field]} onClick={()=>change({...item,[field]:initial})}><RotateCcw size={15}/></button>
        <input type="range" id={'wp-'+field} min={min} max={max} value={value} aria-valuetext={value+unit}
            onChange={e=>change({...item,[field]:Number(e.target.value)})}/>
    </div>;
}

function Pigment({name,value,update,invalid}) {
    return <label className="wp-pigment">{name}
        <span><input type="color" aria-label={'Pick '+name} value={hex(value)?value:'#000000'} onChange={e=>update(e.target.value)}/>
        <input type="text" aria-label={name+' hex'} spellCheck="false" maxLength={7} value={value}
            aria-invalid={invalid} onChange={e=>update(e.target.value)}/></span></label>;
}

function ColorPanel({item,change,fields,setFields}) {
    const pair=palette(item.paletteId) || item;
    const custom=(field,value)=>{
        const updated={...fields,[field]:value};
        setFields(updated);
        const background=updated.background??pair.background;
        const pattern=updated.pattern??pair.pattern;
        if (hex(background) && hex(pattern)) change({...item,paletteId:'custom',background,pattern},true);
    };
    const current=field=>fields[field]??pair[field];
    const applyColor=id=>{
        const {background,pattern,...rest}=item;
        change({...rest,paletteId:id});
    };
    return <>
        <div className="wp-switch" aria-label="Wallpaper type" role="group">
            {['pattern','solid'].map(type=><button key={type} aria-pressed={item.type===type}
                onClick={()=>change({...item,type})}>{type==='pattern'?'Illustrated':'Solid color'}</button>)}
        </div>
        {['light','dark'].map(mode=><div key={mode}>
            <h4>{mode==='light'?'Light':'Dark'} palettes</h4>
            <div className="wp-colors">{palettes.filter(p=>p.theme===mode).map(p=>
                <button key={p.id} aria-label={p.name} title={p.name} aria-pressed={item.paletteId===p.id}
                    onClick={()=>applyColor(p.id)} style={{background:p.background,color:mode==='dark'?'white':'#103C34'}}>
                    {item.paletteId===p.id && <Check size={17}/>}
                </button>)}</div>
        </div>)}
        <h4>Custom colors</h4>
        <div className="wp-custom">{['background',...(item.type==='pattern'?['pattern']:[])].map(field=>
            <Pigment key={field} name={field==='background'?'Background':'Illustration'} value={current(field)}
                invalid={!hex(current(field))} update={v=>custom(field,v)}/>)}</div>
        {Object.values(fields).some(v=>!hex(v)) && <p role="alert">Use a six-digit hex color like #08755C.</p>}
        <button className="wp-link" onClick={()=>applyColor(collection(item.collectionId).recommended)}>Use recommended colors</button>
    </>;
}

function Thumbnail({item,file,selected}) {
    const ref=useRef(null);
    const [visible,setVisible]=useState(false);
    useEffect(()=>{
        if (!window.IntersectionObserver) { setVisible(true); return; }
        const observer=new IntersectionObserver(entries=>{
            if (entries.some(entry=>entry.isIntersecting)) {
                setVisible(true);
                observer.disconnect();
            }
        },{root:ref.current.closest('section'),rootMargin:'100px'});
        observer.observe(ref.current);
        return ()=>observer.disconnect();
    },[]);
    return <span ref={ref}>{visible && <Surface item={item} file={file} thumb/>}
        {selected && <i><Check size={14}/></i>}</span>;
}

function Gallery({item,mode,change}) {
    const [category,setCategory]=useState('All');
    return <>
        <div className="wp-categories">{categories.map(name=>
            <button key={name} aria-pressed={category===name} onClick={()=>setCategory(name)}>{name}</button>)}</div>
        <div className="wp-tiles">
            {collections.filter(c=>category==='All' || c.category===category || (category==='Vibely Originals' && c.original))
                .map(c=>{
                    const active=item.type==='pattern' && item.collectionId===c.id;
                    const sample={...defaults('light'),collectionId:c.id,paletteId:c.recommended,intensity:150};
                    return <button key={c.id} title={c.description} aria-label={c.name} aria-pressed={active}
                        onClick={()=>change({...(item.type==='image'?defaults(mode):item),type:'pattern',collectionId:c.id})}>
                        <Thumbnail item={sample} selected={active}/>{c.name}
                    </button>;
                })}
        </div>
    </>;
}

export default function Editor({close,chatId,name,book,ready,notice}) {
    const owner=useWallpapers(s=>s.owner);
    const theme=useThemeStore(s=>s.theme);
    const [mode,setMode]=useState(theme);
    const [tool,setTool]=useState('patterns');
    const [changes,setChanges]=useState({});
    const [base,setBase]=useState(null);
    const [saved,setSaved]=useState(null);
    const [files,setFiles]=useState({});
    const [fields,setFields]=useState({});
    const [large,setLarge]=useState(false);
    const [busy,setBusy]=useState(false);
    const [problem,setProblem]=useState('');
    const dialog=useRef(null);
    const panel=useRef(null);
    const upload=useRef(null);
    const favorites=saved || book.favorites;
    const item=Object.hasOwn(changes,mode) ? changes[mode] || (chatId?resolve(book,mode):defaults(mode)) : resolve(book,mode,chatId);
    const photo=item.type==='image';
    const selected=keyOf(item);
    const favorite=favorites.some(value=>keyOf(value)===selected);
    const invalid=Object.values(fields).some(value=>!hex(value));
    const dirty=Object.keys(changes).length>0 || !!saved;
    const changed=()=>{setBase(v=>v??book.revision);setProblem('');};
    const change=(value,keepFields=false)=>{
        changed();
        if (!keepFields) setFields({});
        setChanges(prev=>({...prev,[mode]:value}));
    };
    useEffect(()=>{
        const node=dialog.current;
        node.showModal();
        return ()=>node.close();
    },[]);
    useEffect(()=>{if (panel.current) panel.current.scrollTop=0;},[tool,mode]);
    useEffect(()=>{if (!dirty && photo) setTool('photo');},[dirty,photo]);
    const bookmark=()=>{
        if (!favorite && favorites.length>=32) return setProblem('Remove a favorite before saving another.');
        if (!favorite && photo && files[item.imageId] && favorites.filter(p=>files[p.imageId]).length>=2)
            return setProblem('Apply your changes before adding more photos.');
        changed();
        setSaved(favorite?favorites.filter(p=>keyOf(p)!==selected):[item,...favorites]);
    };
    const chooseFile=async e=>{
        const file=e.target.files[0];
        e.target.value='';
        if (!file) return;
        setBusy(true);
        try {
            await checkPhoto(file);
            const imageId=crypto.randomUUID();
            const keep=new Set([...favorites,...Object.values(changes)].map(i=>i?.imageId));
            const next=Object.fromEntries(Object.entries(files).filter(([id])=>keep.has(id)));
            setFiles({...next,[imageId]:file});
            change({type:'image',imageId,zoom:100,x:50,y:50,dimming:20,blur:0});
        } catch(error) {setProblem(error.message);}
        finally {setBusy(false);}
    };
    const apply=async()=>{
        if (busy || invalid) return;
        setBusy(true);
        try {
            await save(owner,{version,chatId,changes,revision:base??book.revision,favorites:saved??undefined},files);
            close();
        } catch(error) {setProblem(error.message);}
        finally {setBusy(false);}
    };
    const toggleMode=next=>{
        setFields({});
        setMode(next);
        setTool('patterns');
        const target=Object.hasOwn(changes,next)?changes[next] || (chatId?resolve(book,next):defaults(next)):resolve(book,next,chatId);
        if (target.type==='image') setTool('photo');
    };
    const pickTool=id=>{
        if (id!==tool) setFields({});
        setTool(id);
    };
    return <dialog ref={dialog} className="wp-dialog" aria-label="Chat wallpaper" data-large={large}
        onCancel={e=>{e.preventDefault();e.stopPropagation();if (large) setLarge(false);else if (!busy) close();}}
        onClick={e=>{if(e.target===dialog.current && !busy) close();}}>
        <div className="wp-layout">
            <header inert={large?'':undefined}>
                <button className="icon-button" aria-label="Close wallpaper editor" disabled={busy} onClick={close}><ChevronLeft size={22}/></button>
                <div><h2>Chat wallpaper</h2><small>{chatId?name:'All chats'}</small></div>
                <div className="wp-switch" role="group" aria-label="Edit appearance">
                    {['light','dark'].map((key,i)=><button key={key} aria-label={i?'Dark':'Light'} aria-pressed={mode===key}
                        disabled={busy} onClick={()=>toggleMode(key)}>{i?<Moon size={16}/>:<Sun size={16}/>}<span>{i?'Dark':'Light'}</span></button>)}
                </div>
            </header>
            <div className="wp-showcase" inert={busy || !ready?'':undefined}>
                <Preview item={item} file={files[item.imageId]} mode={mode} large={large} toggle={()=>setLarge(v=>!v)} change={change}/>
                <div className="wp-caption"><div><h3>{titleOf(item)}</h3>
                    <small>{photo?'Drag to reposition':(palette(item.paletteId)?.name || 'Custom colors')+(item.type==='pattern'?' · '+item.density:'')}</small></div>
                    <button aria-label={favorite?'Remove favorite':'Save favorite'} aria-pressed={favorite} className="icon-button" onClick={bookmark}>
                        <Bookmark size={19} fill={favorite?'currentColor':'none'}/></button>
                </div>
            </div>
            <div className="wp-controls" inert={busy || large || !ready?'':undefined}>
                <nav aria-label="Wallpaper tools">{Object.entries(tools).map(([id,label])=>
                    <button aria-label={label} key={id} aria-pressed={tool===id} onClick={()=>pickTool(id)}>
                        {id==='favorites'?<Bookmark size={17}/>:label}
                    </button>)}</nav>
                <section ref={panel}>
                    {tool==='patterns' && <Gallery item={item} mode={mode} change={change}/>}
                    {photo && ['colors','adjust'].includes(tool) && <>
                        <p>Use Photo to adjust this picture, or switch to a pattern to edit its colors and details.</p>
                        <button className="wp-link" onClick={()=>change(defaults(mode))}>Switch to an illustrated wallpaper</button>
                    </>}
                    {tool==='colors' && !photo && <ColorPanel {...{item,fields,setFields,change}}/>}
                    {tool==='adjust' && !photo && (item.type==='solid'?
                        <button className="wp-link" onClick={()=>change({...item,type:'pattern'})}>Turn on illustrations to adjust them</button>:<>
                        {['intensity','scale'].map(field=><Slider key={field} {...{item,change,field}}/>)}
                        <h4>Density</h4><div className="wp-switch">{Object.keys(densities).map(density=>
                            <button key={density} aria-pressed={density===item.density}
                                onClick={()=>change({...item,density})}>{density}</button>)}</div>
                    </>)}
                    {tool==='photo' && <>
                        <input type="file" ref={upload} hidden aria-label="Wallpaper image" onChange={chooseFile} accept="image/jpeg,image/png,image/webp"/>
                        <button className="wp-upload" onClick={()=>upload.current.click()}><ImagePlus size={19}/>{photo?'Replace photo':'Choose a photo'}</button>
                        <p>JPEG, PNG or WebP up to 8 MB. Saved privately to your account when you apply.</p>
                        {photo && <>
                            {['zoom','x','y','dimming','blur'].map(field=><Slider key={field} {...{item,change,field}}/>)}
                            <button className="wp-link" onClick={()=>{
                                change(chatId && resolve(book,mode).type==='image'?defaults(mode):null);
                                setTool('patterns');
                            }}><X size={15}/>Remove photo</button>
                        </>}
                    </>}
                    {tool==='favorites' && (favorites.length?<div className="wp-tiles">
                        {favorites.map(value=><button key={keyOf(value)} aria-pressed={keyOf(value)===selected} onClick={()=>change(value)}>
                            <Thumbnail item={value} file={files[value.imageId]} selected={keyOf(value)===selected}/>{titleOf(value)}
                            <small>{palette(value.paletteId)?.name}</small>
                        </button>)}
                    </div>:<p>Use the bookmark beside the preview to save your favorite combinations. Apply to keep your changes.</p>)}
                    <div className="wp-reset">
                        <button onClick={()=>{change(chatId?defaults(mode):null);setTool('patterns');}}>Reset to default</button>
                        {chatId && <button onClick={()=>{change(null);setTool('patterns');}}>Use global wallpaper</button>}
                    </div>
                </section>
            </div>
            <footer inert={large?'':undefined}>
                <small role="status">{!ready?'Loading your wallpapers…':problem || notice || (chatId?'Only you will see this wallpaper.':'Chats with their own wallpaper keep it.')}</small>
                <button className="wp-cancel" onClick={close} disabled={busy}>Cancel</button>
                <button className="wp-apply" disabled={busy || !ready || invalid || !dirty} onClick={apply}>
                    {busy?'Working…':chatId?'Apply to this chat':'Apply to all chats'}</button>
            </footer>
        </div>
    </dialog>;
}
