import { Link } from 'react-router-dom';
import Brand from './Brand';
import ThemeToggle from './ThemeToggle';

export default function AuthLayout({ children }) {
    return (
        <main className="auth-page">
            <div className="auth-grid">
                <aside className="auth-scene">
                    <Link to="/" aria-label="Vibely home"><Brand /></Link>
                    <div className="auth-copy">
                        <h2>Good things<br />start with <em>hello.</em></h2>
                        <p>Messages, calls and little moments with your favorite people.</p>
                    </div>
                    <img src="/grove.svg" alt="" />
                </aside>
                <section className="auth-panel">
                    <div className="auth-nav">
                        <Link to="/" aria-label="Vibely home"><Brand /></Link>
                        <ThemeToggle />
                    </div>
                    <div className="auth-form">{children}</div>
                </section>
            </div>
        </main>
    );
}
