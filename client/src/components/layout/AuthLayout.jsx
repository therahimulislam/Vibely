import { Link } from 'react-router-dom';
import Brand from './Brand';

export default function AuthLayout({ children }) {
    return (
        <main className="auth-page">
            <div className="auth-grid">
                <aside className="auth-scene auth-landscape">
                    <Link to="/" aria-label="Vibely home"><Brand /></Link>
                    <div className="auth-copy">
                        <h2>Good things<br />start with <em>hello.</em></h2>
                        <p>Messages, calls and little moments with your favorite people.</p>
                    </div>
                </aside>
                <section className="auth-panel">
                    <Link className="auth-home" to="/" aria-label="Vibely home"><Brand /></Link>
                    <div className="auth-form">
                        <div className="auth-banner auth-landscape" aria-hidden="true" />
                        {children}
                    </div>
                </section>
            </div>
        </main>
    );
}
