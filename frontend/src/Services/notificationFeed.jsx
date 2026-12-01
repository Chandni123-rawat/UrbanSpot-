import { createContext, useCallback, useContext, useEffect, useState } from "react";
import api from "./api";
import { useSession } from "./session";

const NotificationFeed = createContext(null);

export function NotificationProvider({ children }) {
    const { user } = useSession();
    const userId = user?.id;
    const [unread, setUnread] = useState({ userId: null, count: 0 });
    const count = userId && unread.userId === userId ? unread.count : 0;
    const setCount = useCallback(count => setUnread({ userId, count }), [userId]);

    useEffect(() => {
        const controller = new AbortController();
        if (!userId) return;
        async function refresh() {
            if (document.hidden) return;
            try {
                const { data } = await api.get("/notifications/unread-count", { signal: controller.signal });
                if (!controller.signal.aborted) setCount(data.unreadCount);
            } catch { /* Keep the last known count while reconnecting. */ }
        }
        refresh();
        const timer = window.setInterval(refresh, 20000);
        document.addEventListener("visibilitychange", refresh);
        return () => {
            controller.abort();
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, [userId, setCount]);

    return <NotificationFeed.Provider value={{ count, setCount }}>{children}</NotificationFeed.Provider>;
}

export const useNotifications = () => useContext(NotificationFeed);
