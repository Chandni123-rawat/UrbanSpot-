import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { LocateFixed, MapPin } from "lucide-react";
import api from "../services/api";
import { useGoogleMaps } from "../services/googleMaps";
import { currentLocation, distanceKm, formatDistance, formatMoney, parkingPoint, readDestination, vehicleNames } from "../services/discovery";
import ParkingPhoto from "../components/ParkingPhoto";
import ReportParking from "../components/ReportParking";
import ParkingRoute from "../components/ParkingRoute";
import "./discovery.css";

const DiscoveryMap = lazy(() => import("../components/DiscoveryMap"));

export default function ParkingDetails() {
    const { id } = useParams();
    return <ParkingDetailsPage key={id} id={id} />;
}

function ParkingDetailsPage({ id }) {
    const [search] = useSearchParams();
    const source = readDestination(search);
    const [gps, setGps] = useState(null);
    const [gpsBusy, setGpsBusy] = useState(false);
    const [gpsError, setGpsError] = useState("");
    const [route, setRoute] = useState(null);
    const [parking, setParking] = useState(null);
    const [schedule, setSchedule] = useState(null);
    const [error, setError] = useState("");
    const [scheduleError, setScheduleError] = useState("");
    const [activeImage, setActiveImage] = useState(0);
    const maps = useGoogleMaps();
    const date = search.get("date");
    const startTime = search.get("startTime");
    const endTime = search.get("endTime");
    const hasWindow = Boolean(date && startTime && endTime);
    const query = search.toString();
    const origin = gps || source;

    useEffect(() => {
        const controller = new AbortController();
        const signal = controller.signal;
        api.get(`/parking/${id}`, { signal })
            .then(({ data }) => { if (!signal.aborted) setParking(data.parking); })
            .catch(error => {
                if (!signal.aborted) setError(error.response?.data?.message || "Unable to load parking details.");
            });
        return () => controller.abort();
    }, [id]);

    useEffect(() => {
        if (parking?.approval_status !== "APPROVED") return;
        const controller = new AbortController();
        const signal = controller.signal;
        const params = hasWindow ? { date, startTime, endTime } : date ? { date } : {};
        setSchedule(null);
        setScheduleError("");
        api.get(`/parking/${id}/schedule`, { params, signal })
            .then(({ data }) => { if (!signal.aborted) setSchedule(data); })
            .catch(error => {
                if (!signal.aborted) setScheduleError(error.response?.data?.message || "Unable to load availability.");
            });
        return () => controller.abort();
    }, [id, date, startTime, endTime, hasWindow, parking?.approval_status]);

    async function locate() {
        setGpsError("");
        setGpsBusy(true);
        try { setGps(await currentLocation()); setRoute(null); }
        catch (error) { setGpsError(error.message); }
        finally { setGpsBusy(false); }
    }

    if (error) return <main className="discovery"><p className="notice error" role="alert">{error}</p><Link to={`/?${query}`}>Back to search</Link></main>;
    if (!parking) return <p role="status">Loading parking details…</p>;

    const point = parkingPoint(parking);
    const photos = parking.photos || [];
    const canBook = parking.is_available && parking.approval_status === "APPROVED" &&
        (hasWindow ? schedule?.available_slots > 0 : Boolean(schedule?.slots.length));
    const itinerary = new URLSearchParams(search);
    if (!hasWindow && schedule?.slots.length) {
        const first = schedule.slots[0];
        itinerary.set("date", first.date);
        itinerary.set("startTime", first.start_time.slice(0, 5));
        itinerary.set("endTime", first.end_time === "24:00:00" ? "23:59" : first.end_time.slice(0, 5));
    }

    return <main className="discovery">
        <Link className="discovery-back" to={`/?${query}`}>← Back to search</Link>
        <header className="discovery-section-heading discovery-detail-heading">
            <div><h1>{parking.title}</h1><p><MapPin size={17} /> {parking.address}</p></div>
            <strong>{formatMoney(parking.price_per_hour)}/hr</strong>
        </header>
        <div className="discovery-detail-layout">
            <div>
                <section className="discovery-panel discovery-gallery" aria-label="Parking image gallery">
                    <ParkingPhoto url={photos[activeImage]} alt={`${parking.title} photograph ${activeImage + 1}`} />
                    {photos.length > 1 && <div className="discovery-gallery-thumbnails">{photos.map((url, index) =>
                        <button type="button" key={url} aria-pressed={activeImage === index} aria-label={`Show photo ${index + 1}`}
                            onClick={() => setActiveImage(index)}><ParkingPhoto url={url} alt="" /></button>
                    )}</div>}
                </section>
                <section className="discovery-panel">
                    <h2>About this parking</h2>
                    <p>{parking.description || "The owner has not added a description."}</p>
                    <p>Hosted by {parking.owner_name}</p>
                </section>
                <section className="discovery-panel">
                    <h2>Availability</h2>
                    {parking.approval_status !== "APPROVED" && <p>This listing has not been approved for reservations.</p>}
                    {parking.approval_status === "APPROVED" && !parking.is_available && <p>This listing is currently paused.</p>}
                    {parking.approval_status === "APPROVED" && !schedule && !scheduleError && <p role="status">Checking available dates…</p>}
                    {scheduleError && <p className="notice error" role="alert">{scheduleError}</p>}
                    {hasWindow && schedule && <p><strong>{schedule.available_slots} {schedule.available_slots === 1 ? "space" : "spaces"} available</strong> for {date}, {startTime}–{endTime}.</p>}
                    {schedule && <p>Availability for 14 days from {date ? "the selected date" : "today"}.</p>}
                    {schedule?.slots.length > 0 && <div className="discovery-table"><table>
                        <thead><tr><th>Date</th><th>Time</th><th>Spaces available</th></tr></thead>
                        <tbody>{schedule.slots.map(item => <tr key={item.date + item.start_time}><td>{item.date}</td>
                            <td>{item.start_time.slice(0, 5)}–{item.end_time.slice(0, 5)}</td><td>{item.available_slots}</td></tr>)}</tbody>
                    </table></div>}
                    {schedule?.slots.length === 0 && parking.is_available && <p>No open time slots are listed for that period.</p>}
                </section>
                <ReportParking parking={parking} />
            </div>
            <aside>
                <section className="discovery-panel">
                    <h2>Reserve a space</h2>
                    <dl><dt>Hourly rate</dt><dd>{formatMoney(parking.price_per_hour)}</dd>
                        <dt>Total capacity</dt><dd>{parking.capacity} {parking.capacity === 1 ? "space" : "spaces"}</dd>
                        <dt>Supported vehicles</dt><dd>{vehicleNames(parking.vehicle_types)}</dd>
                        {source && point && <><dt>Distance from destination</dt><dd>{formatDistance(distanceKm(source, point))}</dd></>}
                    </dl>
                    {canBook && <Link className="primary" to={`/booking/create/${parking.id}?${itinerary}`}>Book now</Link>}
                </section>
                {point && <section className="discovery-panel">
                    <h2>Map location</h2>
                    <Suspense fallback={<p role="status">Loading parking map…</p>}>
                        <DiscoveryMap maps={maps} spaces={[parking]} origin={origin} selectedId={parking.id} route={route} />
                    </Suspense>
                    <div className="discovery-map-selection">
                        <button type="button" className="owner-secondary" disabled={gpsBusy} onClick={locate}>
                            <LocateFixed size={17} /> {gpsBusy ? "Locating…" : "Use my location for directions"}
                        </button>
                        {gpsError && <p className="notice error" role="alert">{gpsError}</p>}
                        <ParkingRoute key={origin ? `${origin.lat},${origin.lng}` : "no-origin"} maps={maps} from={origin} to={point} onRoute={setRoute} />
                    </div>
                </section>}
            </aside>
        </div>
    </main>;
}
