import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ArrowRight, ArrowUp, Menu, X } from 'lucide-react';
import Brand from '../../components/layout/Brand';
import useAuthStore from '../../store/useAuthStore';
import { contactEmail } from './details';
import '../landing.css';
import './site.css';

export function SiteHeader() {
    const [open, setOpen] = useState(false);
    const toggle = useRef(null);
    const signedIn = useAuthStore(state => state.isAuthenticated);
    return <header className="home-header home-width" onKeyDown={event => {
        if (open && event.key === 'Escape') {
            setOpen(false);
            toggle.current.focus();
        }
    }} onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
        <Link to="/" aria-label="Vibely home" onClick={() => setOpen(false)}><Brand /></Link>
        <button className="home-menu" ref={toggle} aria-controls="home-nav" aria-expanded={open}
            aria-label={open ? 'Close navigation' : 'Open navigation'} onClick={() => setOpen(!open)}>
            {open ? <X /> : <Menu />}
        </button>
        <nav id="home-nav" aria-label="Main navigation" data-open={open} onClick={() => setOpen(false)}>
            {!signedIn && <Link to="/#features">Features</Link>}
            <NavLink to="/about">About</NavLink>
            <NavLink to="/privacy">Privacy</NavLink>
            <NavLink to="/help">Help center</NavLink>
            {signedIn && <NavLink to="/contact">Contact</NavLink>}
        </nav>
        <div className="home-account">
            {signedIn ? <Link className="home-primary open-chats" to="/">Open chats <ArrowRight /></Link> : <>
                <Link to="/login">Log in</Link>
                <Link className="home-primary" to="/signup">Get started <ArrowRight /></Link>
            </>}
        </div>
    </header>;
}

function SiteFooter() {
    const signedIn = useAuthStore(state => state.isAuthenticated);
    return <footer className="site-footer" id="footer">
        <div className="home-width">
            <div className="site-links">
                <div className="site-signature">
                    <Link to="/" aria-label="Vibely home"><Brand /></Link>
                    <p>A little closer, every day.</p>
                    <a href={'mailto:' + contactEmail}>{contactEmail}</a>
                </div>
                <nav aria-label="Vibely">
                    <h2>Vibely</h2>
                    <Link to="/about">About us</Link>
                    {signedIn ? <Link to="/">Open chats</Link> : <>
                        <Link to="/#features">Explore features</Link>
                        <Link to="/login">Log in</Link>
                        <Link to="/signup">Create account</Link>
                    </>}
                </nav>
                <nav aria-label="Support">
                    <h2>Support</h2>
                    <Link to="/help">Help center</Link>
                    <Link to="/safety">Safety center</Link>
                    <Link to="/contact">Contact us</Link>
                    <Link to="/contact?topic=accessibility">Accessibility</Link>
                </nav>
                <nav aria-label="Legal">
                    <h2>Legal</h2>
                    <Link to="/privacy">Privacy Policy</Link>
                    <Link to="/terms">Terms and Conditions</Link>
                    <Link to="/cookies">Cookies and storage</Link>
                    <Link to="/copyright">Copyright</Link>
                </nav>
            </div>
            <div className="site-end">
                <small>© {new Date().getFullYear()} Vibely. All rights reserved.</small>
                <a href="#home" aria-label="Back to top">Back to top <ArrowUp size={16} /></a>
            </div>
        </div>
    </footer>;
}

export default function PublicLayout({ title, description, home = false, children }) {
    const { hash, key } = useLocation();
    const page = useRef(null);

    useLayoutEffect(() => {
        // The destination may have been lazy loaded after the browser tried to find it.
        const target = hash && document.getElementById(hash.slice(1));
        if (target) target.scrollIntoView();
        else page.current.scrollTo({ top: 0, behavior: 'instant' });
    }, [key, hash]);

    useEffect(() => {
        if (!title) return;
        const meta = document.querySelector('meta[name="description"]');
        const oldDescription = meta.content;
        const oldTitle = document.title;
        document.title = title + ' · Vibely';
        meta.content = description;
        return () => {
            document.title = oldTitle;
            meta.content = oldDescription;
        };
    }, [title, description]);

    return <div ref={page} className="home-page">
        {!home && <div className="site-top" id="home"><SiteHeader /></div>}
        <main>{children}</main>
        <SiteFooter />
    </div>;
}
