import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CarFront, LocateFixed, MapPin, Search, SlidersHorizontal } from "lucide-react";
import api from "../services/api";
import { useGoogleMaps } from "../services/googleMaps";
import { currentLocation, formatDistance, formatMoney, parkingPoint, readDestination, readSearch, vehicleNames } from "../services/discovery";
import DestinationSearch, { categories } from "../components/DestinationSearch";
import ParkingPhoto from "../components/ParkingPhoto";
import ParkingRoute from "../components/ParkingRoute";
import "./discovery.css";

const DiscoveryMap = lazy(() => import("../components/DiscoveryMap"));

export default function Home() {
    const [params, setParams] = useSearchParams();
    const savedDestination = useMemo(() => readDestination(params), [params]);
    const [destination, setDestination] = useState(savedDestination);
    const [form, setForm] = useState(() => readSearch(params));
    const [category, setCategory] = useState(categories[0]);
    const [parkings, setParkings] = useState([]);
    const [selectedId, setSelectedId] = useState(null);
    const [compare, setCompare] = useState([]);
    const [route, setRoute] = useState(null);
    const [refresh, setRefresh] = useState(0);
    const [busy, setBusy] = useState(Boolean(savedDestination));
    const [gpsBusy, setGpsBusy] = useState(false);
    const [error, setError] = useState("");
    const [searchError, setSearchError] = useState("");
    const maps = useGoogleMaps();

    useEffect(() => {
        setDestination(savedDestination);
        setForm(readSearch(params));
        setSelectedId(null);
        setCompare([]);
        setRoute(null);
        setParkings([]);
        setSearchError("");
        if (!savedDestination || !params.get("date")) { setBusy(false); return; }
        const controller = new AbortController();
        setBusy(true);
        api.get("/parking/search", { params, signal: controller.signal })
            .then(({ data }) => { if (!controller.signal.aborted) setParkings(data.parkings); })
            .catch(error => {
                if (!controller.signal.aborted) setSearchError(error.response?.data?.message || "Could not search parking. Try again.");
            })
            .finally(() => { if (!controller.signal.aborted) setBusy(false); });
        return () => controller.abort();
    }, [params, savedDestination, refresh]);

    function field(name, value) {
        setForm(current => ({ ...current, [name]: value }));
    }

    function pick(point) {
        setDestination(point);
        setError("");
        setSelectedId(null);
        setRoute(null);
    }

    async function locate() {
        setGpsBusy(true);
        setError("");
        try {
            pick(await currentLocation());
        } catch (error) {
            setError(error.message);
        } finally { setGpsBusy(false); }
    }

    function submit(event) {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const data = { ...form, ...Object.fromEntries(values) };
        const manualLat = String(values.get("manualLat") ?? "").trim();
        const manualLng = String(values.get("manualLng") ?? "").trim();
        delete data.manualLat;
        delete data.manualLng;
        let point = destination;
        if (manualLat || manualLng) {
            point = readDestination(new URLSearchParams({ latitude: manualLat, longitude: manualLng, destination: "Entered coordinates" }));
        }
        if (!point) { setError("Choose a destination, use GPS, or click a point on the map."); return; }
        if (data.startTime >= data.endTime) { setError("End time must be after start time."); return; }
        if (data.minPrice !== "" && data.maxPrice !== "" && Number(data.minPrice) > Number(data.maxPrice)) {
            setError("Maximum price must be at least the minimum price."); return;
        }
        setError("");
        const next = new URLSearchParams({ ...data, latitude: point.lat, longitude: point.lng, destination: point.label });
        if (next.toString() === params.toString()) setRefresh(previous => previous + 1);
        else setParams(next);
    }

    function select(id) {
        setSelectedId(id);
        setRoute(null);
    }

    const selection = parkings.find(parking => parking.id === selectedId);
    const mapCenter = destination || savedDestination;
    const compareParams = new URLSearchParams(params);
    compareParams.set("ids", compare.join(","));
    const submitted = Boolean(savedDestination && params.get("date"));
    const searchQuery = params.toString();
    const updateCompare = id => setCompare(current => current.includes(id) ? current.filter(value => value !== id) :
        current.length < 3 ? [...current, id] : current);

    return <main className="discovery">
        <header className="discovery-hero">
            <div><p className="discovery-kicker"><MapPin size={16} /> ParkShare marketplace</p>
                <h1>Find parking near your destination</h1>
                <p>Search private parking spaces, check availability for your visit, and compare your options.</p></div>
            <CarFront size={82} className="discovery-hero-icon" aria-hidden="true" />
        </header>

        <form className="discovery-panel discovery-search" onSubmit={submit}>
            <div className="discovery-categories" aria-label="Destination category">
                {categories.map(item => <button key={item.name} type="button" aria-pressed={category.name === item.name}
                    onClick={() => setCategory(item)}>{item.name}</button>)}
            </div>
            <div className="discovery-place-controls">
                <DestinationSearch maps={maps} category={category} destination={destination} onSelect={pick} />
                <button className="owner-secondary" type="button" onClick={locate} disabled={gpsBusy}>
                    <LocateFixed size={17} /> {gpsBusy ? "Locating…" : "Use current location"}
                </button>
            </div>
            <p className="discovery-destination" role="status"><MapPin size={16} />
                {destination ? destination.label : "Select a suggestion, use GPS, or drop a pin on the map."}</p>
            <div className="discovery-fields">
                <label>Arrival date<input type="date" name="date" required value={form.date} onChange={e => field("date", e.target.value)} /></label>
                <label>Start time<input type="time" name="startTime" required value={form.startTime} onChange={e => field("startTime", e.target.value)} /></label>
                <label>End time<input type="time" name="endTime" required value={form.endTime} onChange={e => field("endTime", e.target.value)} /></label>
                <label>Vehicle type<select name="vehicleType" value={form.vehicleType} onChange={e => field("vehicleType", e.target.value)}>
                    <option value="car">Car</option><option value="bike">Bike</option></select></label>
            </div>
            <details className="discovery-filters" open>
                <summary><SlidersHorizontal size={17} /> Price, distance and availability filters</summary>
                <div className="discovery-fields">
                    <label>Minimum price (₹)<input type="number" name="minPrice" min="0" max="999999.99" step="0.01" value={form.minPrice} onChange={e => field("minPrice", e.target.value)} /></label>
                    <label>Maximum price (₹)<input type="number" name="maxPrice" min="0" max="999999.99" step="0.01" value={form.maxPrice} onChange={e => field("maxPrice", e.target.value)} /></label>
                    <label>Maximum distance (km)<input type="number" name="radius" required min="0.1" max="100" step="0.1" value={form.radius} onChange={e => field("radius", e.target.value)} /></label>
                    <label>Sort by<select name="sort" value={form.sort} onChange={e => field("sort", e.target.value)}><option value="nearest">Nearest first</option><option value="cheapest">Cheapest first</option></select></label>
                </div>
                <label className="discovery-checkbox"><input type="checkbox" checked={form.availableOnly === "true"}
                    onChange={e => field("availableOnly", String(e.target.checked))} /> Available parking only</label>
            </details>
            <details className="discovery-coordinates" key={destination ? `${destination.lat},${destination.lng}` : "unset"}>
                <summary>Enter coordinates manually</summary>
                <div className="discovery-fields">
                    <label>Latitude<input name="manualLat" type="number" min="-90" max="90" step="any" /></label>
                    <label>Longitude<input name="manualLng" type="number" min="-180" max="180" step="any" /></label>
                </div>
            </details>
            {error && <p role="alert" className="notice error">{error}</p>}
            <button className="primary discovery-search-button" disabled={busy}><Search size={19} /> {busy ? "Searching…" : "Search parking"}</button>
        </form>

        <div className="discovery-results-layout">
            <section className="discovery-results" aria-labelledby="search-results">
                <header className="discovery-section-heading"><div><h2 id="search-results">{submitted && !busy && !searchError
                    ? `${parkings.length} parking ${parkings.length === 1 ? "space" : "spaces"} found` : "Nearby parking"}</h2>
                    {submitted && <p>{savedDestination.label} · {params.get("date")} · {params.get("startTime")}–{params.get("endTime")}</p>}</div>
                    {compare.length > 0 && <Link className="owner-secondary" to={`/compare?${compareParams}`}>Compare {compare.length}/3</Link>}
                </header>
                {busy && <p className="discovery-panel" role="status">Checking live availability…</p>}
                {searchError && <p role="alert" className="notice error">{searchError}</p>}
                {!submitted && !busy && !searchError && <p className="discovery-panel">Search a destination and time to see nearby parking.</p>}
                {submitted && !busy && !searchError && !parkings.length && <p className="discovery-panel">No matches for these filters. Try a wider radius or a different time.</p>}
                {parkings.map(parking => <article key={parking.id} className={`discovery-result discovery-panel${selectedId === parking.id ? " is-selected" : ""}`}>
                    <ParkingPhoto url={parking.photos?.[0]} alt={parking.title} />
                    <div className="discovery-result-body">
                        <div className="discovery-section-heading"><h3>{parking.title}</h3><strong>{formatMoney(parking.price_per_hour)}/hr</strong></div>
                        <p><MapPin size={15} /> {parking.address}</p>
                        <p>{formatDistance(parking.distance_km)} from destination · {vehicleNames(parking.vehicle_types)} · {parking.available_slots} available</p>
                        <p>Hosted by {parking.owner_name}</p>
                        <div className="discovery-actions">
                            <button type="button" className="owner-secondary" aria-pressed={selectedId === parking.id} onClick={() => select(parking.id)}>Show on map</button>
                            <Link className="owner-secondary" to={`/parking/${parking.id}?${searchQuery}`}>View details</Link>
                            {parking.available_slots > 0 ? <Link className="primary" to={`/booking/create/${parking.id}?${searchQuery}`}>Book now</Link>
                                : <span className="discovery-unavailable">Unavailable for this time</span>}
                        </div>
                        <label className="discovery-checkbox"><input type="checkbox" checked={compare.includes(parking.id)}
                            disabled={compare.length === 3 && !compare.includes(parking.id)} onChange={() => updateCompare(parking.id)} />
                            Compare {parking.title}</label>
                    </div>
                </article>)}
            </section>
            <aside className="discovery-panel discovery-map-panel">
                <h2>Parking map</h2>
                <Suspense fallback={<p role="status">Loading parking map…</p>}><DiscoveryMap maps={maps} origin={mapCenter} spaces={parkings} selectedId={selectedId} onSelect={select} onPick={pick}
                    radius={submitted ? params.get("radius") || "5" : null} route={route} /></Suspense>
                {selection && <div className="discovery-map-selection">
                    <h3>{selection.title}</h3>
                    <p>{selection.address}</p>
                    <ParkingRoute key={selection.id} maps={maps} from={savedDestination} to={parkingPoint(selection)} onRoute={setRoute} />
                </div>}
            </aside>
        </div>
    </main>;
}
