import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("renders an accessible loading state before booking data arrives", async () => {
    const server = await createServer({
        root: fileURLToPath(new URL("../../", import.meta.url)),
        server: { middlewareMode: true, ws: false },
    });
    try {
        const { default: Payment } = await server.ssrLoadModule("/src/Pages/Payment.jsx");
        const html = renderToStaticMarkup(createElement(Payment, { id: "7", api: {} }));
        assert.match(html, /href="\/booking\/7"/);
        assert.match(html, /role="status">Loading payment information/);
        assert.match(html, /class="payment-feedback" role="status"><\/div>/);
        assert.doesNotMatch(html, /<button/);
    } finally {
        await server.close();
    }
});
