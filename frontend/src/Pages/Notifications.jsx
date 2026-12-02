import { useCallback, useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { Link } from "react-router-dom";
import api from "../services/api";
import { useNotifications } from "../services/notificationFeed";
import { useSession } from "../services/session";
import "./booking.css";

export default function Notifications() {
    const [items, setItems] = useState(null);
    const [cursor, setCursor] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");
    const { count, setCount } = useNotifications();
    const { user } = useSession();

    const load = useCallback(async (before, signal) => {
        const { data } = await api.get("/notifications", { params: { before }, signal });
        if (signal?.aborted) return;
        setItems(current => before ? [...(current || []), ...data.notifications] : data.notifications);
        setCursor(data.next);
        setCount(data.unreadCount);
    }, [setCount]);

    useEffect(() => {
        const controller = new AbortController();
        load(undefined, controller.signal).catch(error => {
            if (!controller.signal.aborted) setError(error.response?.data?.message || "Could not load notifications.");
        });
        return () => controller.abort();
    }, [load]);

    async function mark(id) {
        setError("");
        setMessage("");
        setBusy(true);
        try {
            const { data } = await api.patch(id ? `/notifications/${id}/read` : "/notifications/read-all");
            setItems(current => current.map(item => !id || item.id === id ? { ...item, is_read: true } : item));
            setCount(data.unreadCount);
            setMessage(id ? "Notification marked as read." : "All notifications marked as read.");
        } catch (error) {
            setError(error.response?.data?.message || "Could not update notifications.");
        } finally { setBusy(false); }
    }

    async function refresh(token) {
        setBusy(true);
        setError("");
        setMessage("");
        try { await load(token); }
        catch (error) { setError(error.response?.data?.message || "Could not load notifications."); }
        finally { setBusy(false); }
    }

    return <main className="booking-page">
        <header className="owner-heading">
            <div><h1>Notifications</h1><p>{count} unread</p></div>
            <div className="booking-actions"><button className="owner-secondary" type="button" disabled={busy} onClick={() => refresh()}>Refresh</button>
                <button className="primary" type="button" disabled={busy || count === 0 || !items} onClick={() => mark()}>Mark all as read</button></div>
        </header>
        {error && <p className="notice error" role="alert">{error}</p>}
        {message && <p className="notice success" role="status">{message}</p>}
        {!items && !error && <p role="status">Loading notifications…</p>}
        {items?.length === 0 && <div className="booking-panel"><Bell aria-hidden="true" /><p>You’re all caught up.</p></div>}
        {items?.map(item => <article className={`booking-panel notification-card${item.is_read ? "" : " is-unread"}`} key={item.id}>
            <div className="owner-heading"><h2>{item.title}</h2><span className="owner-status">{item.is_read ? "Read" : "Unread"}</span></div>
            <p>{item.message}</p>
            <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time>
            <div className="booking-actions notification-actions">
                {item.booking_id && user?.role !== "admin" && <Link className="owner-secondary" to={`/booking/${item.booking_id}`}>View booking</Link>}
                {!item.is_read && <button className="owner-secondary" type="button" disabled={busy} onClick={() => mark(item.id)}>Mark as read</button>}
            </div>
        </article>)}
        {cursor && <button type="button" className="owner-secondary" disabled={busy} onClick={() => refresh(cursor)}>Load older notifications</button>}
    </main>;
}
