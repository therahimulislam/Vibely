import { getNameInitials } from '../../utils/userDisplay';

const colors = [
    ['#f5dcbd', '#864419'], ['#c9e7da', '#1e574e'], ['#d5dffb', '#324b7d'],
    ['#f7d0cc', '#8e3644'], ['#e8d9f2', '#68457d'], ['#f8e5a4', '#735411'],
];

export default function AvatarFallback({ name, className = '', icon, variant = 'person' }) {
    const seed = Array.from(String(name)).reduce((sum, c) => sum * 31 % 997 + c.codePointAt(0), 0);
    const [background, color] = variant === 'saved' ? colors[1] : colors[seed % colors.length];
    if (variant === 'group') return <img className="w-full h-full object-cover" src="/grove.svg" alt="" />;
    return (
        <div className={`w-full h-full flex items-center justify-center font-bold select-none ${className}`}
            style={{ background, color }}>
            {icon || getNameInitials(name)}
        </div>
    );
}
