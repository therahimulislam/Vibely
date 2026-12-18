import { ChevronRight } from 'lucide-react';
import AvatarFallback from '../ui/AvatarFallback';

export function Portrait({ name, src, group = false }) {
    return <span className="v-avatar" aria-hidden="true">
        {src ? <img src={src} alt=""/> : <AvatarFallback name={name} variant={group ? 'group' : 'person'}/>}
    </span>;
}

export function DetailRow({ icon: Icon, tone, leading, title, subtitle, children, onClick, href, ...props }) {
    const Tag = href ? 'a' : onClick ? 'button' : 'div';
    return <Tag className="info-row" onClick={onClick}
        {...(href ? {href, target:'_blank', rel:'noreferrer'} : {})} {...props}>
        {leading || (Icon && <span className="info-symbol" data-tone={tone}><Icon size={19}/></span>)}
        <span className="info-text"><b>{title}</b>{subtitle && <small>{subtitle}</small>}</span>
        {children}
        {onClick && props.role !== 'switch' && <ChevronRight size={17} className="info-arrow"/>}
    </Tag>;
}

export function Toggle({ active, change, title, ...props }) {
    return <DetailRow title={title} role="switch" aria-label={title} aria-checked={active}
        onClick={() => change(!active)} {...props}><span className="info-toggle"/></DetailRow>;
}

export function Empty({ icon: Icon, children }) {
    return <div className="info-empty" role="status"><span className="info-symbol"><Icon size={23}/></span>{children}</div>;
}

export function Problem({ retry, children }) {
    return <p role="alert" className="info-problem">{children} {retry && <button onClick={retry}>Retry</button>}</p>;
}
