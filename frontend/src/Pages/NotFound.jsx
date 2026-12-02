import { Link } from "react-router-dom";
import AccountPage from "../components/AccountPage";

export default function NotFound() {
    return <AccountPage title="Page not found" description="This page may have moved, or the address may be incorrect.">
        <Link className="primary" to="/">Back to ParkShare</Link>
    </AccountPage>;
}
