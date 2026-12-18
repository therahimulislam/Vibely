import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, Cookie, Copyright, FileText, LifeBuoy, Printer, ShieldCheck } from 'lucide-react';
import { termsVersion, updated, updatedLabel } from './details';
import { policies } from './policies';
import PublicLayout from './PublicLayout';

const icons = { privacy: ShieldCheck, terms: FileText, cookies: Cookie, copyright: Copyright, safety: LifeBuoy };

function Illustration({ page }) {
    const Symbol = icons[page];
    return <svg viewBox="0 0 320 210" className="policy-art" aria-hidden="true">
        <circle cx="164" cy="106" r="91" fill="#d8f1e2" />
        <circle cx="242" cy="46" r="30" fill="#ffbc7e" />
        <path d="M8 160C-4 105 267 9 301 55c28 41-184 126-251 121" fill="none" stroke="#62ae96" strokeDasharray="5 7" strokeWidth="2" strokeLinecap="round" />
        <path d="M223 184Q226 113 285 85Q300 146 223 184" fill="#48af8c" />
        <path d="M210 187Q264 136 306 155Q271 206 210 187" fill="#08735b" />
        <path d="M95 182Q25 169 30 103Q84 119 95 182" fill="#09806a" />
        <path d="M64 185Q9 181 10 146Q48 145 64 185" fill="#70c69c" />
        <g stroke="#ff934f" strokeWidth="5" strokeLinecap="round">
            <path d="m55 67-15-9m29-5-6-17m-12 47-17 2"/>
        </g>
        <g transform="rotate(-9 160 110)">
            <rect x="93" y="48" width="129" height="134" rx="32" fill="#174c3e"/>
            <rect x="98" y="41" width="129" height="134" rx="32" fill="#fffefa" stroke="#174c3e" strokeWidth="3"/>
            <Symbol x="120" y="64" width="85" height="85" strokeWidth="1.55" color="#086954" fill="#c5f1d8" />
        </g>
        <path d="M237 98q0 22 22 22-22 0-22 23 0-23-22-23 22 0 22-22Z" fill="#ffab61" stroke="#ffab61" strokeWidth="5" />
    </svg>;
}

function Contents({ sections }) {
    const [current, setCurrent] = useState(sections[0][0]);
    const [open, setOpen] = useState(false);
    const nav = useRef(null);

    useEffect(() => {
        const container = nav.current.closest('.home-page');
        const headings = sections.map(([id]) => document.getElementById(id));
        const update = () => {
            const atEnd = container.scrollHeight - container.scrollTop - container.clientHeight < 2;
            const visible = atEnd ? headings : headings.filter(node => node.getBoundingClientRect().top <= 110);
            setCurrent((visible.at(-1) || headings[0]).id);
        };
        update();
        container.addEventListener('scroll', update, { passive: true });
        return () => container.removeEventListener('scroll', update);
    }, [sections]);

    return <nav ref={nav} aria-label="On this page" className="policy-nav" data-open={open}>
        <p>On this page</p>
        <button aria-expanded={open} aria-controls="contents-list" onClick={() => setOpen(!open)}>
            On this page <ChevronDown size={17} />
        </button>
        <ol id="contents-list">
            {sections.map(([id, title]) => <li key={id}>
                <a href={'#' + id} aria-current={current === id ? 'location' : undefined} onClick={() => setOpen(false)}>{title}</a>
            </li>)}
        </ol>
    </nav>;
}

export default function PolicyPage({ page }) {
    const { title, description, sections } = policies[page];
    return <PublicLayout title={title} description={description}>
        <div className="policy-hero home-width">
            <div>
                <p className="site-kicker">{page === 'safety' ? 'Vibely support' : 'Vibely legal'}</p>
                <h1 className="site-title">{title}</h1>
                <p className="site-intro">{description}</p>
                <div className="policy-meta">
                    <span>Updated <time dateTime={updated}>{updatedLabel}</time>{page === 'terms' && <span className="policy-version">Version {termsVersion}</span>}</span>
                    <button type="button" onClick={() => window.print()}><Printer size={16} /> Print</button>
                </div>
            </div>
            <Illustration page={page} />
        </div>
        <div className="policy-layout home-width">
            <Contents sections={sections} />
            <article className="policy-body">
                {sections.map(([id, heading, body]) => <section key={id} id={id} tabIndex={-1}>
                    <h2>{heading}</h2>
                    {body}
                </section>)}
                <div className="policy-end">
                    <Link to={page === 'privacy' ? '/terms' : '/privacy'}>
                        {page === 'privacy' ? 'Terms and Conditions' : 'Privacy Policy'} <ArrowRight size={17} />
                    </Link>
                    <Link to={'/contact?topic=' + (page === 'cookies' ? 'privacy' : page)}>Contact us <ArrowRight size={17} /></Link>
                </div>
            </article>
        </div>
    </PublicLayout>;
}
