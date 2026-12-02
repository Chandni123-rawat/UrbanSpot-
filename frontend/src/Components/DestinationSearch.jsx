import { useEffect, useRef, useState } from "react";
import axios from "axios";

export const categories = [
    { name: "All places", types: [], tags: [] },
    { name: "Hospitals", types: ["hospital"], tags: ["osm.amenity.hospital", "osm.healthcare.hospital"] },
    { name: "Colleges & universities", types: ["university", "educational_institution"], tags: ["osm.amenity.college", "osm.amenity.university"] },
    { name: "Offices", types: ["corporate_office", "business_center", "coworking_space"], tags: ["osm.office"] },
    { name: "Markets", types: ["market", "shopping_mall", "supermarket"], tags: ["osm.amenity.marketplace", "osm.shop.mall", "osm.shop.supermarket"] },
    { name: "Landmarks", types: ["cultural_landmark", "historical_place", "monument", "tourist_attraction"], tags: ["osm.tourism.attraction", "osm.historic", "osm.tourism.museum"] }
];

export default function DestinationSearch({ maps, category = categories[0], destination, onSelect, label = "Destination" }) {
    const [googleError, setGoogleError] = useState("");
    return maps.ready && !googleError
        ? <GoogleDestination category={category} destination={destination} onSelect={onSelect} onError={setGoogleError} label={label} />
        : <FallbackDestination key={category.name} category={category} onSelect={onSelect} message={googleError} label={label} />;
}

function GoogleDestination({ category, destination, onSelect, onError, label }) {
    const host = useRef(null);
    const input = useRef(null);
    const callback = useRef(onSelect);
    callback.current = onSelect;
    const [notice, setNotice] = useState("");

    useEffect(() => {
        let closed = false;
        let element;
        async function select(event) {
            try {
                const place = event.placePrediction.toPlace();
                await place.fetchFields({ fields: ["displayName", "formattedAddress", "location"] });
                if (closed || !place.location) return;
                callback.current({ ...place.location.toJSON(), label: place.displayName || place.formattedAddress, address: place.formattedAddress });
                setNotice("");
            } catch {
                if (!closed) setNotice("Could not open that place. Try another suggestion.");
            }
        }
        window.google.maps.importLibrary("places").then(({ PlaceAutocompleteElement }) => {
            if (closed) return;
            element = new PlaceAutocompleteElement();
            element.placeholder = "Place name, street or city";
            element.setAttribute("aria-label", label);
            element.addEventListener("gmp-select", select);
            element.addEventListener("gmp-error", () => onError("Google Places is unavailable. You can use the alternative destination search."));
            input.current = element;
            host.current.append(element);
            element.includedPrimaryTypes = category.types;
            if (destination) element.locationBias = { center: destination, radius: 15000 };
        }).catch(() => { if (!closed) onError("Google Places could not load. You can use the alternative destination search."); });
        return () => {
            closed = true;
            element?.removeEventListener("gmp-select", select);
            element?.remove();
            input.current = null;
        };
    }, [onError, label]);

    useEffect(() => {
        if (input.current) input.current.includedPrimaryTypes = category.types;
    }, [category]);

    useEffect(() => {
        if (input.current && destination) input.current.locationBias = { center: destination, radius: 15000 };
    }, [destination]);

    return <div className="destination-search"><span className="discovery-label">{label}</span><div ref={host} />
        {notice && <p className="notice error" role="alert">{notice}</p>}
    </div>;
}

function FallbackDestination({ category, onSelect, message, label }) {
    const [query, setQuery] = useState("");
    const [options, setOptions] = useState([]);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);

    async function find() {
        if (!query.trim()) { setError("Enter a destination first."); return; }
        setBusy(true);
        setError("");
        setOptions([]);
        try {
            const { data } = await axios.get("https://photon.komoot.io/api/", {
                params: { q: query.trim(), limit: 5, lang: "en", include: category.tags.length ? category.tags.join(",") : undefined }, timeout: 8000
            });
            if (!data.features?.length) setError("No matching destinations. Try including the city or choose a point on the map.");
            setOptions(data.features || []);
        } catch {
            setError("Place lookup is unavailable. Choose a point on the map to continue.");
        } finally { setBusy(false); }
    }

    return <div className="destination-search">
        {message && <p className="notice error" role="alert">{message}</p>}
        <div className="discovery-destination-row">
            <label>{category.name === "All places" ? label : `${label} · ${category.name}`}
                <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Place name, street or city"
                    onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); find(); } }} />
            </label>
            <button type="button" className="owner-secondary" disabled={busy} onClick={find}>{busy ? "Finding…" : label === "Destination" ? "Find destination" : "Find address"}</button>
        </div>
        {error && <p className="notice error" role="alert">{error}</p>}
        {options.length > 0 && <ul className="destination-options">{options.map((feature, index) => {
            const { name, housenumber, street, city, state, postcode, country } = feature.properties;
            const label = [...new Set([name || street, city, state, country].filter(Boolean))].join(", ");
            const streetAddress = [housenumber, street].filter(Boolean).join(" ");
            const address = [...new Set([name, streetAddress, city, state, postcode, country].filter(Boolean))].join(", ");
            const [lng, lat] = feature.geometry.coordinates;
            return <li key={index}><button type="button" onClick={() => { onSelect({ lat, lng, label, address }); setOptions([]); }}>{address || label}</button></li>;
        })}</ul>}
    </div>;
}
