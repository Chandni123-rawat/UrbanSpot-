import { useState } from "react";
import api from "../services/api";
import { useSession } from "../services/session";

export default function ReportParking({ parking }) {
    const { user } = useSession();
    const [open, setOpen] = useState(false);
    const [reason, setReason] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    async function submit(event) {
        event.preventDefault();
        setBusy(true);
        setError("");
        try {
            const { data } = await api.post(`/parking/${parking.id}/report`, { reason });
            setSuccess(data.message);
            setOpen(false);
            setReason("");
        } catch (error) { setError(error.response?.data?.message || "The report could not be submitted."); }
        finally { setBusy(false); }
    }

    if (!user || user.id === parking.owner_id || parking.approval_status !== "APPROVED" || !parking.is_available || parking.admin_deactivated_at) return null;
    return <section className="discovery-panel"><h2>Report this listing</h2>
        {success && <p className="notice success" role="status">{success}</p>}
        {!open && !success && <button className="owner-secondary" type="button" onClick={() => setOpen(true)}>Report listing</button>}
        {open && <form className="booking-form" onSubmit={submit}>
            <label>What’s wrong with this listing?<textarea rows={4} minLength={10} maxLength={1000} required
                value={reason} onChange={event => setReason(event.target.value)} /></label>
            {error && <p className="notice error" role="alert">{error}</p>}
            <div className="booking-actions"><button className="primary" type="submit" disabled={busy}>{busy ? "Sending…" : "Send report"}</button>
                <button className="owner-secondary" type="button" onClick={() => setOpen(false)} disabled={busy}>Cancel</button></div>
        </form>}
    </section>;
}
