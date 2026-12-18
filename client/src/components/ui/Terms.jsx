import { useState } from 'react';
import { createPortal } from 'react-dom';
import Sheet from './Sheet';
import { ExternalLink } from 'lucide-react';
import { terms } from '../../pages/site/terms';
import { termsVersion, updatedLabel } from '../../pages/site/details';

export function TermsButton() {
    const [open, setOpen] = useState(false);
    return <>
        <button type="button" className="terms-link" onClick={() => setOpen(true)} aria-haspopup="dialog">
            Terms and Conditions
        </button>
        {open && createPortal(
            <Sheet title="Terms and Conditions" className="terms-sheet" close={() => setOpen(false)}>
                <article>
                    <p>Version {termsVersion} · {updatedLabel}</p>
                    <a className="terms-full" href="/terms" target="_blank" rel="noopener noreferrer">
                        Open full page <ExternalLink size={14} />
                    </a>
                    {terms.sections.map(([id, title, body]) => <section key={id}>
                        <h3>{title}</h3>{body}
                    </section>)}
                </article>
                <button className="btn-primary" type="button" onClick={() => setOpen(false)}>Done</button>
            </Sheet>, document.body
        )}
    </>;
}

export function TermsAgreement({ checked, onChange }) {
    return <div className="terms-agreement">
        <input type="checkbox" id="signup-terms" required checked={checked}
            onChange={event => onChange(event.target.checked)} />
        <div>
            <label htmlFor="signup-terms">I agree to the <span className="sr-only">Terms and Conditions</span></label>
            {' '}<TermsButton />
            <p>Read our <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</p>
        </div>
    </div>;
}
