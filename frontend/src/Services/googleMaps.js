import { useEffect, useState } from "react";

const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim();
export const googleMapId = import.meta.env.VITE_GOOGLE_MAP_ID?.trim() || "DEMO_MAP_ID";
const missing = "Google Maps is not configured. Add VITE_GOOGLE_MAPS_API_KEY to frontend/.env.local and restart Vite. You can still search with the map below.";
const failed = "Google Maps could not connect. Check your API key, enabled APIs, billing and browser restrictions.";
let status = { ready: false, message: key ? "" : missing };
let requested = false;
const subscribers = new Set();

function publish(next) {
    status = next;
    subscribers.forEach(listener => listener(next));
}

function load() {
    if (!key || requested) return;
    requested = true;
    const script = document.createElement("script");
    const query = new URLSearchParams({ key, loading: "async", v: "weekly", callback: "parkShareMapsReady" });
    const timeout = window.setTimeout(() => publish({ ready: false, message: failed }), 15000);
    window.parkShareMapsReady = () => {
        window.clearTimeout(timeout);
        if (!status.message) publish({ ready: true, message: "" });
    };
    window.gm_authFailure = () => {
        window.clearTimeout(timeout);
        publish({ ready: false, message: failed });
    };
    script.onerror = window.gm_authFailure;
    script.src = "https://maps.googleapis.com/maps/api/js?" + query;
    script.async = true;
    document.head.append(script);
}

export function useGoogleMaps() {
    const [current, setCurrent] = useState(status);
    useEffect(() => {
        subscribers.add(setCurrent);
        setCurrent(status);
        load();
        return () => { subscribers.delete(setCurrent); };
    }, []);
    return current;
}

export async function drivingRoute(origin, destination) {
    const { Route } = await window.google.maps.importLibrary("routes");
    const { routes } = await Route.computeRoutes({
        origin: { lat: origin.lat, lng: origin.lng }, destination, travelMode: "DRIVING", fields: ["path", "distanceMeters", "durationMillis", "legs.steps.instructions"]
    });
    if (!routes?.length) throw new Error("No driving route was found.");
    return routes[0];
}
