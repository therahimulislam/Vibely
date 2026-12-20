import {create} from 'zustand';
import {useEffect} from 'react';
import api from '../api/axios';
import {readLocal,writeLocal,offlineOwner,isOffline,removeLocal} from '../utils/offlineStore';
import {empty,validBook} from './catalog';

const endpoint='/users/wallpapers';
export const useWallpapers=create(()=>({owner:null,book:empty(),notice:'',ready:false}));
const state=useWallpapers.getState;
const set=useWallpapers.setState;
const onlineNotice='Offline. You can preview changes and apply them when you reconnect.';
export function imageIds(book) {
    return new Set([...book.favorites,...Object.values(book.global),...Object.values(book.chats).flatMap(Object.values)]
        .filter(item=>item.type==='image').map(item=>item.imageId));
}
function receive(owner,data) {
    if (state().owner!==owner || !validBook(data) || data.revision<state().book.revision) return;
    if (!state().ready || data.revision!==state().book.revision) {
        const previous=imageIds(state().book);
        set({book:data});
        if (offlineOwner()===owner) {
            writeLocal('wallpapers',data);
            const ids=imageIds(data);
            if ([...previous].some(id=>!ids.has(id))) removeLocal(name=>name.startsWith('wallphoto:') && !ids.has(name.slice(10)));
        }
    }
    set({ready:true,notice:''});
}
export function useWallpaperSession(owner) {
    useEffect(()=>{
        set({owner,book:empty(),ready:false,notice:''});
        if (!owner) return;
        const controller=new AbortController();
        const {signal}=controller;
        let loading=false;
        const sync=async()=>{
            if (loading || signal.aborted) return;
            if (isOffline()) return set({notice:onlineNotice,ready:true});
            loading=true;
            try {
                const {data}=await api.get(endpoint,{signal,timeout:10000});
                if (!validBook(data)) throw Error();
                if (!signal.aborted) receive(owner,data);
            } catch {
                if (!signal.aborted) set({notice:'Couldn’t refresh wallpapers. Your last saved style is still available.',ready:true});
            } finally { loading=false; }
        };
        const offline=()=>set({notice:onlineNotice});
        const visible=()=>{ if (!document.hidden) sync(); };
        if (offlineOwner()===owner) readLocal('wallpapers').then(book=>{
            if (!signal.aborted && validBook(book) && book.revision>state().book.revision) set({book,ready:true});
        });
        sync();
        document.addEventListener('visibilitychange',visible);
        window.addEventListener('online',sync);
        window.addEventListener('offline',offline);
        return ()=>{
            controller.abort();
            document.removeEventListener('visibilitychange',visible);
            window.removeEventListener('online',sync);
            window.removeEventListener('offline',offline);
        };
    },[owner]);
}

export async function save(owner,settings,files) {
    if (owner!==state().owner || isOffline()) throw Error(onlineNotice);
    const form=new FormData();
    form.append('settings',JSON.stringify(settings));
    const ids=imageIds({favorites:settings.favorites || [],global:Object.fromEntries(
        Object.entries(settings.changes).filter(([,item])=>item)),chats:{}});
    const uploads=[...ids].filter(id=>files[id]);
    if (uploads.length>2) throw Error('Apply up to two new photos at a time. Remove a new favorite or reset one appearance.');
    for (const id of uploads) form.append(id,files[id],id);
    try {
        const {data}=await api.put(endpoint,form,{timeout:45000});
        if (!validBook(data)) throw Error();
        receive(owner,data);
    } catch (error) {
        if (error.response?.status===409) {
            const {data}=await api.get(endpoint,{timeout:10000});
            receive(owner,data);
            throw Error('Another device saved changes. Cancel and reopen to review the latest version.');
        }
        throw Error(error.response?.data?.error || 'Couldn’t save your wallpaper. Check your connection and try again.');
    }
}

export async function fetchPhoto(owner,id,signal) {
    const key='wallphoto:'+id;
    const cached=offlineOwner()===owner && await readLocal(key,true);
    if (cached) return new Blob([cached],{type:'image/webp'});
    if (isOffline() || state().owner!==owner) throw Error();
    const {data}=await api.get(endpoint+'/photo/'+id,{responseType:'blob',signal,timeout:18000});
    if (offlineOwner()===owner && imageIds(state().book).has(id)) writeLocal(key,data,true);
    return data;
}
