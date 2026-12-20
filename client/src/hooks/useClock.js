import useAuthStore from '../store/useAuthStore';
import { clockFormatter } from '../utils/formatters';

export default function useClock(style) {
    const mode = useAuthStore(state => state.user?.preferences?.timeFormat);
    return clockFormatter(mode, style);
}

export function usePlanTime() {
    const mode = useAuthStore(state => state.user?.preferences?.timeFormat);
    return row => clockFormatter(mode, 'time', row.timeZone)(row.startsAt);
}
