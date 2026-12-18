import api from '../api/axios';
import { unpack } from './vault';

export const supportsPush = () => window.isSecureContext && 'Notification' in window &&
    'serviceWorker' in navigator && 'PushManager' in window;

export async function setPush(enabled, publicKey) {
    if (!enabled) {
        await api.delete('/security/push');
        const registration = await navigator.serviceWorker?.getRegistration();
        const subscription = await registration?.pushManager?.getSubscription();
        await subscription?.unsubscribe().catch(() => {});
        return;
    }
    if (!publicKey || !supportsPush()) throw Error('Push is unavailable on this device.');
    if (await Notification.requestPermission() !== 'granted') throw Error('Allow notifications in browser settings to continue.');
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration?.active) throw Error('The notification service is starting. Try again shortly.');
    const current = await registration.pushManager.getSubscription();
    const subscription = current || await registration.pushManager.subscribe({
        userVisibleOnly:true, applicationServerKey:unpack(publicKey.replaceAll('-', '+').replaceAll('_', '/')),
    });
    try { await api.put('/security/push',subscription.toJSON()); }
    catch (error) {
        if (!current) await subscription.unsubscribe().catch(() => {});
        throw error;
    }
}
