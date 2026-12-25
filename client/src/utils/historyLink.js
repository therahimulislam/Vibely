import api from '../api/axios';
import { receiveHistoryKey, shareHistoryKey } from './vault';
import { saveHistoryKey } from './deviceIdentity';

export const linksPath = '/security/history-link';
export const dismissLink = id => api.post(linksPath + '/' + id, {dismiss:true});

export async function approveLink(source, target, current) {
    const reply = await shareHistoryKey(source, target);
    if (current()) await api.post(linksPath + '/' + target.id, {keyId:target.keyId,reply});
}

export async function acceptLink(identity, primary, mine, current) {
    const history = await receiveHistoryKey(identity, primary, mine);
    if (!current() || Date.parse(mine.expiresAt) <= Date.now()) return false;
    await saveHistoryKey(history);
    await dismissLink(mine.id).catch(() => {});
    return current();
}
