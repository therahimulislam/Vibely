import {lazy,memo,Suspense,useEffect,useState} from 'react';
import {ChevronRight,Wallpaper as WallpaperIcon} from 'lucide-react';
import {createPortal} from 'react-dom';
import {fetchPhoto,useWallpapers} from './store';
import {asset,colors,defaults,resolve} from './catalog';
import useThemeStore from '../store/useThemeStore';
import useAuthStore from '../store/useAuthStore';
import {DetailRow} from '../components/user/DetailRows';
import './wallpaper.css';

const Editor=lazy(()=>import('./Editor'));
function Photograph({item,file}) {
    const owner=useWallpapers(s=>s.owner);
    const [src,setSrc]=useState('');
    const [attempt,retry]=useState(0);
    useEffect(()=>{
        const controller=new AbortController();
        let url;
        const load=async()=>{
            try {
                const photo=file || await fetchPhoto(owner,item.imageId,controller.signal);
                if (!controller.signal.aborted) setSrc(url=URL.createObjectURL(photo));
            } catch { if (!controller.signal.aborted) setSrc(null); }
        };
        const resume=()=>retry(i=>i+1);
        load();
        window.addEventListener('online',resume);
        return ()=>{
            controller.abort();
            window.removeEventListener('online',resume);
            if (url) URL.revokeObjectURL(url);
        };
    },[owner,file,item.imageId,attempt]);
    const position=item.x+'% '+item.y+'%';
    return <div className="wp-surface wp-image" data-error={src===null} aria-hidden="true">
        {src && <img alt="" src={src} draggable="false" onError={()=>setSrc(null)}
            style={{objectPosition:position,transformOrigin:position,transform:'scale('+item.zoom/100+')',
                filter:'blur('+item.blur+'px)',opacity:1-item.dimming/100,'--bleed':item.blur*2+'px'}}/>}
    </div>;
}
export const Surface=memo(function Surface({item,file,thumb=false}) {
    if (item.type==='image') return <Photograph key={item.imageId} item={item} file={file}/>;
    const {ink,background}=colors(item);
    const mask='url('+asset(item.collectionId,thumb?'thumb':item.density)+')';
    const size=(thumb?310:1120)*item.scale/100+'px';
    return <div className="wp-surface" style={{background}} aria-hidden="true">
        {item.type==='pattern' && item.intensity>0 && <div style={{backgroundColor:ink,maskImage:mask,
            WebkitMaskImage:mask,maskSize:size,WebkitMaskSize:size}}/>}
    </div>;
});

export const ChatWallpaper=memo(function ChatWallpaper({chatId}) {
    const mode=useThemeStore(s=>s.theme);
    const userId=useAuthStore(s=>s.user?._id);
    const {owner,book}=useWallpapers();
    return <Surface item={owner===userId?resolve(book,mode,chatId):defaults(mode)}/>;
});

export function WallpaperEntry({chatId,name}) {
    const [open,setOpen]=useState(false);
    const {book,ready,notice}=useWallpapers();
    const mode=useThemeStore(s=>s.theme);
    const label='Chat wallpaper';
    return <>
        {chatId ? <DetailRow title={label} icon={WallpaperIcon} onClick={()=>setOpen(true)}
            subtitle={book.chats[chatId]?.[mode]?'Custom for this chat':'Using global wallpaper'}/> :
            <button className="account-row" onClick={()=>setOpen(true)}>
                <span className="account-symbol"><WallpaperIcon size={19}/></span>
                <span className="account-label"><b>{label}</b><small>Patterns, colors and photos</small></span>
                <ChevronRight size={17}/>
            </button>}
        {open && createPortal(<Suspense fallback={<div className="wp-loader" role="status">Opening wallpapers…</div>}>
            <Editor close={()=>setOpen(false)} chatId={chatId} name={name} book={book} ready={ready} notice={notice}/>
        </Suspense>,document.body)}
    </>;
}
