import useCallStore from '../store/useCallStore';
import { device, checkPin, resolveAuthorKey } from './privateChat';
import { pack, unpack, seal, unseal } from './vault';

const state = useCallStore.getState;

export async function prepareGroupMedia() {
    const {isE2EESupported} = await import('livekit-client');
    if (!isE2EESupported()) throw Error('This browser cannot encrypt call media. Try an updated browser.');
    await device();
}

// Only the host generates media keys. Membership changes get fresh random
// material, bound to this room and its revision by the signed envelope.
export function groupMedia({server, room, hostId, chatId, callId}, socket, config, fail) {
    let closed = false, revision = 0, roster, activeRoom, provider, worker, connected = false;
    let timeout, queue = Promise.resolve();
    const publications = new Map();
    const localTracks = new Map();
    let visible = new Set(), subscribe = () => {};
    function updateSubscriptions() {
        activeRoom?.remoteParticipants.forEach(peer=>{
            peer.trackPublications.forEach(pub=>subscribe(pub,peer));
        });
    }
    const context = version => 'call:' + room + ':' + version;
    const current = () => !closed && state().groupRoom === room;
    const watch = () => {
        clearTimeout(timeout);
        timeout = setTimeout(() => { if (current()) fail('Could not establish encrypted media.'); }, 30000);
    };
    watch();
    function enqueue(action) {
        queue = queue.then(async () => {
            if (current()) await action();
        }).catch(() => { if (current()) fail('Could not secure the call. Check your connection, encryption key and browser.'); });
    }

    async function install(secret, version) {
        if (!current() || revision !== version) return;
        if (!provider) {
            const lk = await import('livekit-client');
            const {default: EncryptionWorker} = await import('livekit-client/e2ee-worker?worker');
            if (!current()) return;
            if (!lk.isE2EESupported()) throw Error('Media encryption unsupported');
            worker = new EncryptionWorker();
            worker.addEventListener('error',()=>{
                if (current()) fail('Media encryption is unavailable. Update your browser and try again.');
            });
            provider = new lk.ExternalE2EEKeyProvider();
            activeRoom = new lk.Room({encryption:{keyProvider:provider,worker},dynacast:true,
                publishDefaults:{videoCodec:'vp8',simulcast:true}});
            // Decode only visible video tiles. Keep the audio of other pages
            // playing, including while the call is minimized.
            subscribe = (pub,peer)=>{
                if (!current()) return;
                const video = pub.kind === lk.Track.Kind.Video;
                const allowed = pub.isEncrypted && !!state().remoteParticipants[peer.identity] &&
                    (!video || visible.has(peer.identity));
                if (pub.isDesired !== allowed) pub.setSubscribed(allowed);
                if (allowed && video) pub.setVideoQuality(visible.size>2 ? lk.VideoQuality.MEDIUM : lk.VideoQuality.HIGH);
            };
            activeRoom.on(lk.RoomEvent.TrackPublished,subscribe);
            activeRoom.on(lk.RoomEvent.Reconnecting,()=>{
                if (current()) useCallStore.setState({mediaReconnecting:true});
            });
            activeRoom.on(lk.RoomEvent.Reconnected,()=>{
                if (!current()) return;
                useCallStore.setState({mediaReconnecting:false});
                updateSubscriptions();
            });
            const sync = participant => {
                if (!current() || !state().remoteParticipants[participant.identity]) return;
                const tracks = [...participant.trackPublications.values()]
                    .filter(p => p.isEncrypted && p.track).map(p=>p.track.mediaStreamTrack);
                state().upsertRemoteParticipant({userId:participant.identity,stream:new MediaStream(tracks),
                    isConnected:!!tracks.length});
            };
            activeRoom.on(lk.RoomEvent.TrackSubscribed, (track, pub, participant) => {
                if (!pub.isEncrypted) { pub.setSubscribed(false); return; }
                sync(participant);
            });
            activeRoom.on(lk.RoomEvent.TrackUnsubscribed, (_track,_pub,participant) => sync(participant));
            activeRoom.on(lk.RoomEvent.Disconnected, () => { if (current()) fail('Media connection ended.'); });
        }
        if (!current()) return;
        await provider.setKey(secret.buffer);
        if (!connected) {
            await activeRoom.setE2EEEnabled(true);
            if (!current()) return;
            // An empty iceServers array overrides the credentials sent by Cloud.
            const rtcConfig = config.managedTurn ? {iceTransportPolicy:'relay'} : config.iceTransportPolicy === 'relay'
                ? {iceTransportPolicy:'relay',iceServers:config.iceServers} : {};
            await activeRoom.connect(server.url,server.token,{rtcConfig,autoSubscribe:false});
            if (!current()) return activeRoom.disconnect();
            updateSubscriptions();
            for (const track of state().localStream.getTracks()) await publish(track);
            connected = true;
        }
        if (current() && revision === version) {
            clearTimeout(timeout);
            useCallStore.setState({securing:false});
        }
    }

    async function publish(track) {
        if (!current()) return;
        const {Track,LocalAudioTrack,LocalVideoTrack} = await import('livekit-client');
        if (!current()) return;
        const audio = track.kind === 'audio';
        const source = audio ? Track.Source.Microphone : Track.Source.Camera;
        const enabled = track.enabled;
        const wrapped = audio ? new LocalAudioTrack(track) : new LocalVideoTrack(track,undefined,true);
        localTracks.set(track.kind,wrapped);
        // The SDK initializes tracks as enabled. Honor pre-call mute before
        // handing any track to the transport.
        if (!enabled) await wrapped.mute();
        if (!current()) return;
        const pub = await activeRoom.localParticipant.publishTrack(wrapped,{source});
        if (!pub.isEncrypted) throw Error('Encryption required');
        if (current()) publications.set(track.kind,pub);
    }

    return {
        roster(data) {
            if (!current() || data.room !== room || data.revision <= revision) return;
            revision = data.revision;
            roster = data.members;
            useCallStore.setState({securing:true});
            watch();
            enqueue(async () => {
                if (revision !== data.revision) return;
                const identity = await device();
                if (!current() || revision !== data.revision) return;
                // Another person could have joined during admission.
                for (const m of data.members) {
                    if (m.id!==identity.uid && !state().remoteParticipants[m.id]) {
                        state().upsertRemoteParticipant({userId:m.id,name:m.name,username:m.username});
                    }
                }
                if (identity.uid !== hostId) return;
                const members = data.members;
                members.forEach(member => checkPin(identity.uid,member));
                const key = crypto.getRandomValues(new Uint8Array(32));
                const envelope = await seal(identity,context(data.revision),members,pack(key));
                if (!current() || revision !== data.revision) return;
                const address = state().callMode==='group' ? {chatId:state().chatId} : {chatId,callId};
                socket.emit('callKey',{...address,room,revision,envelope});
                await install(key,data.revision);
            });
        },
        accept(data) {
            // The key and roster can travel through different cluster nodes.
            if (data.revision > revision) this.roster(data);
            if (!current() || data.room !== room || data.revision !== revision) return;
            enqueue(async () => {
                if (revision !== data.revision) return;
                const identity = await device();
                const member = roster.find(row=>row.id===hostId);
                const author = resolveAuthorKey(member, data.envelope.authorKeyId);
                checkPin(identity.uid,author);
                const expectedPairs = roster.flatMap(m=>[[m.id,m.keyId],...(m.deviceKeys||[]).map(k=>[m.id,k.keyId])]);
                if (JSON.stringify(data.envelope.recipients) !== JSON.stringify(expectedPairs)) throw Error();
                const chatId = context(data.revision);
                const body = await unseal(identity,{...data.envelope,author,chatId},
                    {senderId:hostId,chatId,clientMessageId:data.envelope.clientMessageId});
                const secret = unpack(body.text);
                if (secret.length !== 32) throw Error();
                await install(secret,data.revision);
            });
        },
        toggle(kind,enabled) {
            const local = localTracks.get(kind);
            if (!local) return;
            (enabled ? local.unmute() : local.mute()).catch(()=>{
                if (current()) fail('Could not update the media controls.');
            });
        },
        async replace(kind,track) {
            if (!connected) throw Error('Connecting');
            const pub = publications.get(kind);
            if (!pub && track) return publish(track);
            if (!pub) return;
            if (track) {
                const enabled = track.enabled;
                // A disabled camera or mic must stay disabled even during the swap.
                if (!enabled) await pub.track.mute();
                await pub.track.replaceTrack(track,true);
                if (enabled && pub.track.isMuted) await pub.track.unmute();
            }
            else {
                await activeRoom.localParticipant.unpublishTrack(pub.track,false);
                publications.delete(kind);
                localTracks.delete(kind);
            }
        },
        visible(ids) {
            visible = new Set(ids);
            updateSubscriptions();
        },
        close() {
            closed = true;
            clearTimeout(timeout);
            activeRoom?.disconnect().catch(()=>{});
            worker?.terminate();
        },
    };
}
