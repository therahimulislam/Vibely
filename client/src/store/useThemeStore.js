import { create } from 'zustand';

const STORAGE_KEY = 'theme';
const LANDING_KEY = 'vibely:landing-theme';
const DARK_THEME_COLOR = '#0f201e';
const LIGHT_THEME_COLOR = '#f6f6f0';

const getPreferredTheme = () => {
    if (typeof window === 'undefined') return 'dark';

    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') {
        return saved;
    }

    return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light';
};

export const applyThemeToDocument = (theme) => {
    if (typeof document === 'undefined') return;

    const isDark = theme === 'dark';
    const root = document.documentElement;
    const body = document.body;

    root.classList.toggle('dark', isDark);
    root.dataset.theme = theme;
    root.style.colorScheme = theme;

    if (body) {
        body.classList.toggle('dark', isDark);
        body.style.colorScheme = theme;
    }

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
        themeMeta.setAttribute('content', isDark ? DARK_THEME_COLOR : LIGHT_THEME_COLOR);
    }

    const appleStatusMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (appleStatusMeta) {
        appleStatusMeta.setAttribute('content', isDark ? 'black-translucent' : 'default');
    }
};

const useThemeStore = create((set, get) => ({
    theme: getPreferredTheme(),

    // The lake and account forms share a tab preference independent of the inbox.
    landingTheme: typeof window !== 'undefined' && window.sessionStorage.getItem(LANDING_KEY) === 'dark' ? 'dark' : 'light',
    toggleLandingTheme: () => {
        const landingTheme = get().landingTheme === 'dark' ? 'light' : 'dark';
        set({ landingTheme });
        window.sessionStorage.setItem(LANDING_KEY, landingTheme);
    },

    setTheme: (theme) => {
        const nextTheme = theme === 'light' ? 'light' : 'dark';
        if (typeof window !== 'undefined') {
            window.localStorage.setItem(STORAGE_KEY, nextTheme);
        }
        set({ theme: nextTheme });
    },

    toggleTheme: () => {
        const currentTheme = get().theme;
        get().setTheme(currentTheme === 'dark' ? 'light' : 'dark');
    },
}));

export default useThemeStore;
