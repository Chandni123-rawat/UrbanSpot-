import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney } from "../services/discovery";

const palette = ["#17664d", "#458ca6", "#cb793f", "#7777ab", "#81a68a"];
const shortMonth = new Intl.DateTimeFormat("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });

function TimeSeries({ title, note, data, series, kind = "line", money = false }) {
    const Chart = kind === "bar" ? BarChart : LineChart;
    const AxisFormatter = money ? value => `₹${value}` : undefined;
    return <section className="admin-panel admin-chart">
        <h2>{title}</h2><p>{note}</p>
        <ResponsiveContainer width="100%" height={225}>
            <Chart data={data} margin={{ left: money ? 5 : -10, right: 14, top: 5 }}>
                <CartesianGrid vertical={false} stroke="#e3ece6" />
                <XAxis dataKey="label" minTickGap={15} />
                <YAxis allowDecimals={money} tickFormatter={AxisFormatter} />
                <Tooltip formatter={money ? formatMoney : undefined} />
                {series.length > 1 && <Legend />}
                {series.map(([key, label], index) => kind === "bar"
                    ? <Bar key={key} name={label} dataKey={key} fill={palette[index]} radius={[4, 4, 0, 0]} />
                    : <Line key={key} name={label} dataKey={key} stroke={palette[index]} strokeWidth={2.5} dot={false} />)}
            </Chart>
        </ResponsiveContainer>
    </section>;
}

export default function AdminAnalytics({ analytics }) {
    const { monthly, locations } = analytics;
    const data = monthly.map(row => ({ ...row, label: shortMonth.format(new Date(row.month + "-01T00:00:00Z")) }));
    return <div className="admin-chart-grid">
        <TimeSeries title="Monthly bookings" note="Reservations created per month" data={data} series={[["bookings","Bookings"]]} kind="bar" />
        <TimeSeries title="Monthly revenue" note="Platform commission recorded on completed settlements" data={data} series={[["revenue","Platform revenue"]]} money />
        <TimeSeries title="Booking trends" note="Current outcomes, grouped by the month the reservation was created" data={data} series={[["completed","Completed"],["cancelled","Cancelled"]]} />
        <section className="admin-panel admin-chart"><h2>Popular parking locations</h2><p>Most confirmed, active or completed reservations by address</p>
            {locations.length === 0 ? <p>No qualifying bookings yet.</p> : <ResponsiveContainer width="100%" height={255}>
                <BarChart data={locations} layout="vertical" margin={{ right: 20 }}>
                    <XAxis type="number" allowDecimals={false} /><YAxis type="category" dataKey="location" width={125}
                        tickFormatter={value => value.length > 19 ? value.slice(0, 18) + "…" : value} />
                    <Tooltip /><Bar dataKey="bookings" name="Bookings" fill={palette[1]} radius={[0, 4, 4, 0]} />
                </BarChart>
            </ResponsiveContainer>}</section>
        <TimeSeries title="Platform activity" note="In-app notifications and recorded admin actions" data={data}
            series={[["notifications","Notifications"],["admin_actions","Admin actions"]]} kind="bar" />
    </div>;
}
