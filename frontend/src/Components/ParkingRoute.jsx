import { useEffect, useRef, useState } from "react";
import { Route } from "lucide-react";
import { directionsUrl, formatDistance } from "../services/discovery";
import { drivingRoute } from "../services/googleMaps";

export default function ParkingRoute({ maps, from, to, onRoute }) {
    const [result, setResult] = useState(null);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const mounted = useRef(false);

    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    async function calculate() {
        setBusy(true);
        setError("");
        try {
            const route = await drivingRoute(from, to);
            if (!mounted.current) return;
            setResult(route);
            onRoute(route);
        } catch {
            if (mounted.current) setError("A driving route could not be calculated. Try opening Google Maps for directions.");
        } finally {
            if (mounted.current) setBusy(false);
        }
    }

    if (!to) return null;
    const steps = result?.legs?.flatMap(leg => leg.steps || []).filter(step => step.instructions) || [];
    return <div className="discovery-route">
        <div className="discovery-actions">
            {maps.ready && from && <button type="button" className="owner-secondary" onClick={calculate} disabled={busy}>
                <Route size={16} /> {busy ? "Calculating…" : "Show driving route"}
            </button>}
            <a className="owner-secondary" href={directionsUrl(to, from)} target="_blank" rel="noreferrer">Open Google Maps</a>
        </div>
        {result && <p role="status">Driving distance {result.distanceMeters != null ? formatDistance(result.distanceMeters / 1000) : "unavailable"} ·
            Estimated travel time {Number.isFinite(result.durationMillis) ? `${Math.max(1, Math.ceil(result.durationMillis / 60000))} min` : "unavailable"}</p>}
        {steps.length > 0 && <details><summary>Driving directions</summary><ol>{steps.map((step, index) => <li key={index}>{step.instructions}</li>)}</ol></details>}
        {maps.ready && !from && <p>Choose a starting point to see the estimated travel time.</p>}
        {error && <p className="notice error" role="alert">{error}</p>}
    </div>;
}
