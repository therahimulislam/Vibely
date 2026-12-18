import Brand from './Brand';
import ThemeToggle from './ThemeToggle';

export default function AuthLayout({ children }) {
    return (
        <main className="auth-page">
            <div className="auth-grid">
                <aside className="auth-scene">
                    <Brand />
                    <div className="auth-copy">
                        <h2>Good things<br />start with <em>hello.</em></h2>
                        <p>Messages, calls and little moments with your favorite people.</p>
                    </div>
                    <img src="/grove.svg" alt="" />
                </aside>
                <section className="auth-panel">
                    <div className="auth-nav"><Brand /><ThemeToggle /></div>
                    <div className="auth-form">{children}</div>
                </section>
            </div>
        </main>
    );
}
