import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export default function Sheet({title, heading=title, actions, close, children, className='', busy=false}) {
    const ref = useRef(null);
    useEffect(()=>{
        const node = ref.current;
        node.showModal();
        return ()=>node.close();
    },[]);
    return <dialog ref={ref} className={'v-sheet '+className} aria-label={title}
        onCancel={e=>{if(e.target===ref.current){e.preventDefault();if(!busy)close();}}}
        onClick={e=>{if(!busy && e.target===ref.current)close();}}>
        <div>
            <header><h2>{heading}</h2>{actions}<button className="icon-button" aria-label={'Close '+title} disabled={busy} onClick={close}><X size={19}/></button></header>
            {children}
        </div>
    </dialog>;
}
