import { create } from 'zustand';
import api from '../api/axios';
import useAuthStore from './useAuthStore';

let latestRead = 0;
let expiryTimer;
function unexpired(group) {
    if (!group) return null;
    const items = group.items.filter(i => Date.parse(i.expiresAt) > Date.now());
    if (!items.length) return null;
    return {...group,items,hasUnviewed:items.some(i=>!i.isViewed)};
}
function prune(state) {
    clearTimeout(expiryTimer);
    const myStatuses = unexpired(state.myStatuses);
    const statuses = state.statuses.map(unexpired).filter(Boolean);
    const times = [myStatuses,...statuses].flatMap(g=>g?.items.map(i=>Date.parse(i.expiresAt)) || []);
    if (times.length) {
        const first = times.reduce((a,b)=>Math.min(a,b));
        expiryTimer = setTimeout(()=>useStatusStore.setState(prune), Math.max(0,first-Date.now())+1);
    }
    return {myStatuses,statuses};
}

const useStatusStore = create((set, get) => ({
    myStatuses: null,
    statuses: [],
    isLoading: false,
    error: null,

    fetchStatuses: async () => {
        const read = ++latestRead;
        set({ isLoading: true, error: null });
        try {
            const { data } = await api.get('/status');
            if (read === latestRead) set({...prune(data), isLoading:false});
        } catch (error) {
            if (read !== latestRead) return;
            set({
                error: error.response?.data?.error || 'Failed to load statuses',
                isLoading: false,
            });
        }
    },

    createStatus: async (payload, onUploadProgress) => {
        try {
            await api.post('/status', payload, {
                onUploadProgress,
                headers: payload instanceof FormData ? { 'Content-Type': 'multipart/form-data' } : undefined,
            });
            await get().fetchStatuses();
        } catch (error) {
            throw new Error(error.response?.data?.error || 'Failed to create status');
        }
    },

    markViewed: async (statusId) => {
        try {
            await api.patch(`/status/${statusId}/view`);
            set((state) => ({
                statuses: state.statuses.map((group) => ({
                    ...group,
                    items: group.items.map((item) => (
                        item._id === statusId ? { ...item, isViewed: true } : item
                    )),
                    hasUnviewed: group.items.some((item) =>
                        item._id === statusId ? false : !item.isViewed
                    ),
                })),
            }));
        } catch (error) {
            console.error('Failed to mark status as viewed', error);
        }
    },

    deleteStatus: async (statusId) => {
        try {
            await api.delete(`/status/${statusId}`);
            await get().fetchStatuses();
        } catch (error) {
            throw new Error(error.response?.data?.error || 'Failed to delete status');
        }
    },

    applySeenUpdate: ({ statusId, viewer, viewersCount }) => {
        set((state) => ({
            myStatuses: state.myStatuses ? {
                ...state.myStatuses,
                items: state.myStatuses.items.map((item) => {
                    if (item._id !== statusId) return item;
                    const existingViewers = Array.isArray(item.viewers) ? item.viewers : [];
                    const alreadyExists = existingViewers.some((entry) => String(entry.userId) === String(viewer.userId));
                    return {
                        ...item,
                        viewersCount,
                        viewers: alreadyExists ? existingViewers : [...existingViewers, viewer],
                    };
                }),
            } : state.myStatuses,
        }));
    },

    clearError: () => set({ error: null }),
}));

useAuthStore.subscribe((next,previous)=>{
    if(next.user?._id !== previous.user?._id) {
        latestRead++;
        clearTimeout(expiryTimer);
        useStatusStore.setState(useStatusStore.getInitialState(),true);
    }
});

export default useStatusStore;
