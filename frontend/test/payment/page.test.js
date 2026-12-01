import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("renders an accessible loading state before booking data arrives", async () => {
    const dependencies = {
        "react-router-dom": `import { createElement } from "react";
            export const Link = ({ to, children }) => createElement("a", { href: to }, children);
            export const useParams = () => ({ id: "7" });
            export const useNavigate = () => () => {};`,
        "../services/api": "export default {};",
        "../services/discovery": "export const formatMoney = String;",
        "./booking.css": "",
    };
    const server = await createServer({
        root: fileURLToPath(new URL("../../", import.meta.url)),
        server: { middlewareMode: true, ws: false },
        plugins: [{
            name: "payment-original-dependency-fixtures",
            enforce: "pre",
            resolveId(id) {
                if (Object.hasOwn(dependencies, id)) return "\0payment-fixture:" + id;
            },
            load(id) {
                if (id.startsWith("\0payment-fixture:")) return dependencies[id.slice("\0payment-fixture:".length)];
            },
        }],
    });
    try {
        const { default: Payment } = await server.ssrLoadModule("/src/Pages/Payment.jsx");
        const html = renderToStaticMarkup(createElement(Payment));
        assert.match(html, /href="\/booking\/7"/);
        assert.match(html, /role="status">Loading payment information/);
        assert.match(html, /class="payment-feedback" role="status"><\/div>/);
        assert.doesNotMatch(html, /<button/);
    } finally {
        await server.close();
    }
});
