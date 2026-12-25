import { useState } from 'react';
import { Circle, CheckCircle2, Eye, EyeOff, Lock } from 'lucide-react';

const minimum = 8;
const digit = /[0-9]/;
const instructions = `Use at least ${minimum} characters, including at least one number.`;

function Requirement({ met, children }) {
    const Icon = met ? CheckCircle2 : Circle;
    return <span className="inline-flex items-center gap-1.5" style={{ color: met ? 'var(--green)' : 'var(--muted)' }}>
        <Icon size={15} aria-hidden="true" />
        {children}
        <span className="sr-only">{met ? ' met' : ' required'}</span>
    </span>;
}

export default function NewPasswordField({ id, label, value, onChange }) {
    const [visible, setVisible] = useState(false);
    return <div>
        <label htmlFor={id}>{label}</label>
        <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 opacity-40" aria-hidden="true" />
            <input
                id={id} autoComplete="new-password"
                type={visible ? 'text' : 'password'}
                value={value}
                onChange={event => onChange(event.target.value)}
                placeholder="Create a password"
                required minLength={minimum}
                pattern={`(?=.*${digit.source}).{${minimum},}`}
                title={instructions}
                aria-describedby={id + '-requirements'}
                className="input-glass pl-11 pr-11"
            />
            <button type="button" aria-label={visible ? 'Hide password' : 'Show password'}
                onClick={() => setVisible(!visible)}
                className="absolute right-0 inset-y-0 w-11 grid place-items-center opacity-70 hover:opacity-100">
                {visible ? <EyeOff size={20} /> : <Eye size={20} />}
            </button>
        </div>
        <div id={id + '-requirements'} className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium" aria-live="polite">
            <Requirement met={Array.from(value).length >= minimum}>At least {minimum} characters</Requirement>
            <Requirement met={digit.test(value)}>1 number</Requirement>
        </div>
    </div>;
}
