import { useEffect, useRef, useState } from "react";
import { Circle, CircleMarker, MapContainer, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import { googleMapId } from "../services/googleMaps";
import { parkingPoint } from "../services/discovery";

const defaultCenter = { lat: 27.605, lng: 77.595 };
const empty = [];

export default function DiscoveryMap({ maps, origin = null, spaces = empty, selectedId, onSelect, onPick, radius, route }) {
    const [mapError, setMapError] = useState(false);
    const props = { origin, spaces, selectedId, onSelect, onPick, radius, route };
    return <div className="discovery-map-wrap">
        {maps.message && <p className="discovery-map-note" role="status">{maps.message}</p>}
        {mapError && <p className="discovery-map-note" role="status">Google Maps could not render. The alternative map is available below.</p>}
        {maps.ready && !mapError ? <GoogleMap {...props} onError={setMapError} /> : <LeafletMap {...props} />}
    </div>;
}

function LeafletMap({ origin, spaces, selectedId, onSelect, onPick, radius }) {
    const center = origin || parkingPoint(spaces[0] || {}) || defaultCenter;
    return <MapContainer className="discovery-map" center={center} zoom={13} scrollWheelZoom={false} aria-label="Parking map">
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="© OpenStreetMap contributors" />
        <LeafletControls origin={origin} spaces={spaces} onPick={onPick} />
        {origin && <CircleMarker center={origin} radius={8} pathOptions={{ color: "#fff", fillColor: "#2672be", fillOpacity: 1 }}>
            <Tooltip>{origin.label}</Tooltip>
        </CircleMarker>}
        {origin && radius && <Circle center={origin} radius={Number(radius) * 1000} interactive={false}
            pathOptions={{ color: "#3472a0", weight: 1, fillOpacity: 0.07 }} />}
        {spaces.filter(parkingPoint).map(item => {
            const selected = item.id === selectedId;
            return <CircleMarker key={item.id} center={parkingPoint(item)} radius={selected ? 12 : 8} bubblingMouseEvents={false}
                pathOptions={{ color: "#fff", fillColor: selected ? "#cf6220" : "#17664d", fillOpacity: 1 }}
                eventHandlers={{ click: () => onSelect?.(item.id) }}><Tooltip>{item.title}</Tooltip></CircleMarker>;
        })}
    </MapContainer>;
}

function LeafletControls({ origin, spaces, onPick }) {
    const map = useMap();
    useMapEvents({ click: event => onPick?.({ ...event.latlng, label: "Dropped map pin" }) });
    useEffect(() => {
        const points = [origin, ...spaces.map(parkingPoint)].filter(Boolean);
        if (points.length > 1) map.fitBounds(points, { padding: [35, 35], maxZoom: 16 });
        else if (points.length) map.setView(points[0], origin ? 14 : 16);
    }, [map, origin, spaces]);
    return null;
}

function GoogleMap({ origin, spaces, selectedId, onSelect, onPick, radius, route, onError }) {
    const host = useRef(null);
    const pick = useRef(onPick);
    const select = useRef(onSelect);
    pick.current = onPick;
    select.current = onSelect;
    const [context, setContext] = useState(null);

    useEffect(() => {
        let canceled = false;
        let listener;
        Promise.all(["maps", "marker", "core"].map(library => window.google.maps.importLibrary(library)))
            .then(([{ Map, Circle }, { AdvancedMarkerElement, PinElement }, { LatLngBounds }]) => {
                if (canceled) return;
                const map = new Map(host.current, { center: defaultCenter, zoom: 13, mapId: googleMapId,
                    mapTypeControl: false, streetViewControl: false, fullscreenControl: false });
                listener = map.addListener("click", event => {
                    if (event.latLng) pick.current?.({ ...event.latLng.toJSON(), label: "Dropped map pin" });
                });
                setContext({ map, Circle, AdvancedMarkerElement, PinElement, LatLngBounds });
            }).catch(() => { if (!canceled) onError(true); });
        return () => { canceled = true; listener?.remove(); };
    }, [onError]);

    useEffect(() => {
        if (!context) return;
        const { map, LatLngBounds } = context;
        const points = [origin, ...spaces.map(parkingPoint)].filter(Boolean);
        if (points.length > 1) {
            const bounds = new LatLngBounds();
            points.forEach(point => bounds.extend(point));
            map.fitBounds(bounds, 45);
        } else if (points.length) {
            map.setCenter(points[0]);
            map.setZoom(origin ? 14 : 16);
        }
    }, [context, origin, spaces]);

    useEffect(() => {
        if (!context) return;
        const { map, Circle, AdvancedMarkerElement, PinElement } = context;
        const create = (position, title, background, glyphText, id) => {
            const marker = new AdvancedMarkerElement({ map, position, title, gmpClickable: id != null && Boolean(select.current),
                zIndex: id === selectedId ? 10 : 1 });
            marker.append(new PinElement({ background, borderColor: "#fff", glyphColor: "#fff", glyphText, scale: id === selectedId ? 1.27 : 1 }));
            if (id != null) marker.addEventListener("gmp-click", () => select.current?.(id));
            return marker;
        };
        const markers = spaces.filter(parkingPoint).map(item =>
            create(parkingPoint(item), item.title, item.id === selectedId ? "#cf6220" : "#17664d", "P", item.id));
        if (origin) markers.push(create(origin, origin.label, "#2672be", "•"));
        const circle = origin && radius ? new Circle({ map, center: origin, radius: Number(radius) * 1000,
            strokeColor: "#3472a0", strokeWeight: 1, fillColor: "#3472a0", fillOpacity: 0.07, clickable: false }) : null;
        return () => { markers.forEach(marker => { marker.map = null; }); circle?.setMap(null); };
    }, [context, origin, radius, selectedId, spaces]);

    useEffect(() => {
        if (!context || !route) return;
        const { map, LatLngBounds } = context;
        const lines = route.createPolylines();
        lines.forEach(line => line.setMap(map));
        if (route.path?.length > 1) {
            const bounds = new LatLngBounds();
            route.path.forEach(point => bounds.extend(point));
            map.fitBounds(bounds, 45);
        }
        return () => lines.forEach(line => line.setMap(null));
    }, [context, route]);

    return <div className="discovery-map" ref={host} role="region" aria-label="Google parking map" />;
}
