export const localDate = () => new Date().toLocaleDateString("sv-SE");

export const searchDefaults = {
    date: localDate(), startTime: "09:00", endTime: "10:00", vehicleType: "car",
    minPrice: "", maxPrice: "", radius: "5", availableOnly: "true", sort: "nearest"
};

export function readSearch(params) {
    return Object.fromEntries(Object.entries(searchDefaults).map(([key, value]) => [key, params.get(key) ?? value]));
}

export function readDestination(params) {
    const latitude = params.get("latitude");
    const longitude = params.get("longitude");
    if (!latitude?.trim() || !longitude?.trim()) return null;
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat, lng, label: params.get("destination") || "Map location" };
}

export function parkingPoint(parking) {
    return parking.latitude == null || parking.longitude == null ? null :
        { lat: Number(parking.latitude), lng: Number(parking.longitude) };
}

export function distanceKm(from, to) {
    const radians = value => value * Math.PI / 180;
    const angle = Math.sin(radians(from.lat)) * Math.sin(radians(to.lat)) +
        Math.cos(radians(from.lat)) * Math.cos(radians(to.lat)) * Math.cos(radians(from.lng - to.lng));
    return 6371 * Math.acos(Math.min(1, Math.max(-1, angle)));
}

export function currentLocation() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error("This browser does not provide GPS location."));
            return;
        }
        navigator.geolocation.getCurrentPosition(
            ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude, label: "Current location" }),
            error => reject(new Error(error.code === 1
                ? "Location access was denied. You can choose a destination or map pin instead."
                : "Your location is unavailable right now. Try again or choose a destination.")),
            { timeout: 10000, maximumAge: 30000 }
        );
    });
}

export const formatMoney = new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", maximumFractionDigits: 2
}).format;

export const formatDistance = value => `${Number(value).toFixed(2)} km`;
export const vehicleNames = values => values.map(type => type === "car" ? "Car" : "Bike").join(", ");
export const directionsUrl = (to, from) => {
    const point = ({ lat, lng }) => `${lat},${lng}`;
    const params = new URLSearchParams({ api: 1, destination: point(to), travelmode: "driving" });
    if (from) params.set("origin", point(from));
    return "https://www.google.com/maps/dir/?" + params;
};
