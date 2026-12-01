import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import ParkingPhoto from "../components/ParkingPhoto";
import api from "../services/api";
import { formatDistance, formatMoney, vehicleNames } from "../services/discovery";

export default function ParkingCompare() {
    const [params] = useSearchParams();
    const [results, setResults] = useState(null);
    const [error, setError] = useState("");
    const back = new URLSearchParams(params);
    const ids = (back.get("ids") || "").split(",").filter(Boolean);
    back.delete("ids");
    const query = back.toString();

    useEffect(() => {
        if (!params.get("ids")) return;
        const controller = new AbortController();
        api.get("/parking/search", { params, signal: controller.signal })
            .then(({ data }) => {
                const order = params.get("ids").split(",").map(Number);
                setResults([...data.parkings].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)));
            })
            .catch(error => {
                if (!controller.signal.aborted) setError(error.response?.data?.message || "Unable to load comparison.");
            });
        return () => controller.abort();
    }, [params]);

    return <main className="discovery discovery-comparison">
        <header className="discovery-section-heading"><div><h1>Compare parking</h1>
            {params.get("date") && <p>{params.get("date")} · {params.get("startTime")}–{params.get("endTime")} · {params.get("destination")}</p>}</div>
            <Link className="owner-secondary" to={`/?${query}`}>Back to search</Link></header>
        {error && <p role="alert" className="notice error">{error}</p>}
        {!ids.length && <p className="discovery-panel">Select up to three parking spaces from your search results.</p>}
        {ids.length > 0 && !results && !error && <p role="status">Checking availability for your comparison…</p>}
        {results && results.length < ids.length && <p role="status">Some listings no longer match this search.</p>}
        <div className="discovery-compare-grid">{results?.map(item => <article className="discovery-panel" key={item.id}>
            <ParkingPhoto url={item.photos?.[0]} alt={item.title} />
            <h2>{item.title}</h2>
            <dl>
                <dt>Hourly price</dt><dd>{formatMoney(item.price_per_hour)}</dd>
                <dt>Distance from destination</dt><dd>{formatDistance(item.distance_km)}</dd>
                <dt>Available spaces</dt><dd>{item.available_slots} of {item.capacity}</dd>
                <dt>Vehicle compatibility</dt><dd>{vehicleNames(item.vehicle_types)}</dd>
                <dt>Location</dt><dd>{item.address}</dd>
            </dl>
            <div className="discovery-actions"><Link className="owner-secondary" to={`/parking/${item.id}?${query}`}>View details</Link>
                {item.available_slots > 0 && <Link className="primary" to={`/booking/create/${item.id}?${query}`}>Book now</Link>}</div>
        </article>)}</div>
    </main>;
}
