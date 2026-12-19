// client/src/components/layout/AppSkeleton.jsx
// Shimmer skeleton shells shown while the app, chat list, or messages load

const CHAT_ROWS = [
    { name: 'w-28', preview: 'w-44', time: 'w-9' },
    { name: 'w-36', preview: 'w-36', time: 'w-11' },
    { name: 'w-24', preview: 'w-48', time: 'w-8' },
    { name: 'w-32', preview: 'w-40', time: 'w-10' },
    { name: 'w-28', preview: 'w-32', time: 'w-9' },
    { name: 'w-40', preview: 'w-44', time: 'w-10' },
    { name: 'w-24', preview: 'w-36', time: 'w-8' },
];

const MESSAGE_ROWS = [
    { own: false, width: 'w-52', height: 'h-11' },
    { own: false, width: 'w-36', height: 'h-9' },
    { own: true, width: 'w-60', height: 'h-12' },
    { own: false, width: 'w-64', height: 'h-16' },
    { own: true, width: 'w-40', height: 'h-10' },
    { own: true, width: 'w-56', height: 'h-11' },
];

export function ChatListSkeleton({ count = 7 }) {
    const rows = CHAT_ROWS.slice(0, count);
    return (
        <div className="chat-list" role="status" aria-label="Loading conversations">
            {rows.map((row, index) => (
                <div key={index} className="chat-row flex items-center gap-3 pointer-events-none" aria-hidden="true">
                    <span className="skeleton w-12 h-12 rounded-full flex-shrink-0" />
                    <div className="flex-1 min-w-0 space-y-2.5">
                        <div className="flex items-center justify-between gap-3">
                            <span className={`skeleton h-3.5 rounded-full ${row.name}`} />
                            <span className={`skeleton h-2.5 rounded-full flex-shrink-0 ${row.time}`} />
                        </div>
                        <span className={`skeleton h-3 rounded-full block ${row.preview} max-w-full`} />
                    </div>
                </div>
            ))}
        </div>
    );
}

export function MessageListSkeleton() {
    return (
        <div className="py-5 space-y-3" role="status" aria-label="Loading messages">
            <div className="flex justify-center my-2" aria-hidden="true">
                <span className="skeleton h-6 w-20 rounded-full" />
            </div>
            {MESSAGE_ROWS.map((row, index) => (
                <div key={index} className={`flex ${row.own ? 'justify-end' : 'justify-start'}`} aria-hidden="true">
                    <span
                        className={`skeleton ${row.height} ${row.width} max-w-[75%] ${
                            row.own
                                ? 'rounded-[19px] rounded-br-[5px]'
                                : 'rounded-[19px] rounded-bl-[5px]'
                        }`}
                    />
                </div>
            ))}
        </div>
    );
}

export default function AppSkeleton() {
    return (
        <div className="app-skeleton h-[100dvh] w-full flex overflow-hidden relative" role="status" aria-label="Loading Vibely">
            <span className="sr-only">Loading Vibely</span>

            {/* Sidebar skeleton */}
            <div className="flex inbox-shell w-full flex-shrink-0 min-w-0 min-h-0 z-20" aria-hidden="true">
                <aside className="inbox relative w-full h-full min-w-0 flex flex-col overflow-hidden">
                    <header className="inbox-top flex items-center gap-2.5">
                        <span className="skeleton w-9 h-9 rounded-2xl flex-shrink-0" />
                        <span className="skeleton h-6 w-24 rounded-full" />
                        <span className="skeleton w-9 h-9 rounded-full ml-auto flex-shrink-0" />
                    </header>

                    <div className="inbox-tools">
                        <div className="skeleton h-11 w-full rounded-[14px]" />
                    </div>

                    <div className="inbox-results min-h-0 overflow-hidden flex-1">
                        <ChatListSkeleton count={7} />
                    </div>

                    <div className="inbox-dock">
                        <div className="inbox-nav flex items-center">
                            <div className="w-full h-full grid grid-cols-6 gap-2 px-2 items-center">
                                {Array.from({ length: 6 }).map((_, index) => (
                                    <div key={index} className="flex flex-col items-center gap-1.5">
                                        <span className="skeleton w-5 h-5 rounded-lg" />
                                        <span className="skeleton h-2 w-8 rounded-full" />
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </aside>
            </div>

            {/* Main conversation pane skeleton */}
            <div className="hidden md:flex flex-1 flex-col min-w-0 min-h-0 z-10 thread" aria-hidden="true">
                <div className="thread-header flex items-center justify-between">
                    <div className="flex items-center gap-3 min-w-0">
                        <span className="skeleton w-11 h-11 rounded-full flex-shrink-0" />
                        <div className="space-y-2">
                            <span className="skeleton h-3.5 w-36 rounded-full block" />
                            <span className="skeleton h-2.5 w-20 rounded-full block" />
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="skeleton w-9 h-9 rounded-full" />
                        <span className="skeleton w-9 h-9 rounded-full" />
                        <span className="skeleton w-9 h-9 rounded-full" />
                    </div>
                </div>

                <div className="flex-1 min-h-0 overflow-hidden thread-history flex flex-col justify-end">
                    <MessageListSkeleton />
                </div>

                <div className="composer">
                    <div className="composer-bar flex items-center gap-2">
                        <span className="skeleton w-9 h-9 rounded-full flex-shrink-0" />
                        <span className="skeleton w-9 h-9 rounded-full flex-shrink-0" />
                        <span className="skeleton h-9 flex-1 rounded-full" />
                        <span className="skeleton w-10 h-10 rounded-full flex-shrink-0" />
                    </div>
                </div>
            </div>
        </div>
    );
}
