import { useEffect, useState } from "react";
import api from "../services/api";

function MyVehicles() {
    const [vehicles, setVehicles] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");
    const [editingId, setEditingId] = useState(null);
    const [formData, setFormData] = useState({
        vehicle_number: "",
        vehicle_type: "car",
    });

    const fetchVehicles = async () => {
        try {
            const response = await api.get("/vehicles/my");

            setVehicles(response.data.vehicles || []);
        } catch (error) {
            setError(
                error.response?.data?.message ||
                "Unable to load vehicles."
            );
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchVehicles();
    }, []);

    const handleChange = (e) => {
        setFormData({
            ...formData,
            [e.target.name]: e.target.value,
        });
    };

    const handleAddVehicle = async (e) => {
        e.preventDefault();

        setError("");
        setMessage("");

        try {
            await api.post("/vehicles", formData);

            setMessage("Vehicle added successfully.");

            setFormData({
                vehicle_number: "",
                vehicle_type: "car",
            });

            await fetchVehicles();
        } catch (error) {
            setError(
                error.response?.data?.message ||
                "Unable to add vehicle."
            );
        }
    };


    const handleDeleteVehicle = async (vehicleId) => {
    const confirmed = window.confirm(
        "Are you sure you want to delete this vehicle?"
    );

    if (!confirmed) {
        return;
    }

    setError("");
    setMessage("");

    try {
        await api.delete(`/vehicles/${vehicleId}`);

        setMessage("Vehicle deleted successfully.");

        await fetchVehicles();
    } catch (error) {
        setError(
            error.response?.data?.message ||
            "Unable to delete vehicle."
        );
    }
};



const handleUpdateVehicle = async (e) => {
    e.preventDefault();

    setError("");
    setMessage("");

    try {
        await api.patch(
            `/vehicles/${editingId}`,
            formData
        );

        setMessage("Vehicle updated successfully.");

        setEditingId(null);

        setFormData({
            vehicle_number: "",
            vehicle_type: "car",
        });

        await fetchVehicles();
    } catch (error) {
        setError(
            error.response?.data?.message ||
            "Unable to update vehicle."
        );
    }
};

    if (loading) {
        return <h2>Loading vehicles...</h2>;
    }

    return (
        <div>
            <h1>ParkShare</h1>

            <h2>My Vehicles</h2>

            <form
    onSubmit={
        editingId
            ? handleUpdateVehicle
            : handleAddVehicle
    }
>
                <div>
                    <label>Vehicle Number</label>

                    <input
                        type="text"
                        name="vehicle_number"
                        value={formData.vehicle_number}
                        onChange={handleChange}
                        placeholder="e.g. UP85AB1234"
                        required
                    />
                </div>

                <br />

                <div>
                    <label>Vehicle Type</label>

                    <select
                        name="vehicle_type"
                        value={formData.vehicle_type}
                        onChange={handleChange}
                    >
                        <option value="car">Car</option>
                        <option value="bike">Bike</option>
                        <option value="scooter">
                            Scooter
                        </option>
                        <option value="other">Other</option>
                    </select>
                </div>

                <br />

                <button type="submit">
    {editingId ? "Update Vehicle" : "Add Vehicle"}
</button>

{editingId && (
    <button
        type="button"
        onClick={() => {
            setEditingId(null);

            setFormData({
                vehicle_number: "",
                vehicle_type: "car",
            });
        }}
    >
        Cancel Edit
    </button>
)}
            </form>

            {error && <p>{error}</p>}

            {message && <p>{message}</p>}

            <hr />

            <h3>Your Vehicles</h3>

            {vehicles.length === 0 ? (
                <p>No vehicles added yet.</p>
            ) : (
                vehicles.map((vehicle) => (
                    <div key={vehicle.id}>
                        <p>
                            <strong>
                                {vehicle.vehicle_number}
                            </strong>
                        </p>

                        <p>
                            Type: {vehicle.vehicle_type}
                        </p>
                        <button
    type="button"
    onClick={() => handleDeleteVehicle(vehicle.id)}
>
    Delete
</button>

<button
    type="button"
    onClick={() => {
        setEditingId(vehicle.id);

        setFormData({
            vehicle_number: vehicle.vehicle_number,
            vehicle_type: vehicle.vehicle_type,
        });
    }}
>
    Edit
</button>
                        <hr />
                    </div>
                ))
            )}
        </div>
    );
}

export default MyVehicles;