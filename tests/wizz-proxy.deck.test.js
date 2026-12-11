// Allow-list tests for the proposal PPT maker routes in api/wizz-proxy.js (run: npm test).
// Server contract: marwizvision-v2-server/docs/marwiz-deck-contract.md §4.
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.WIZZ_BACKEND_ORIGIN = "https://backend.example.test";
const { default: proxy } = await import("../api/wizz-proxy.js");

const APP = "https://wizz.example.test";
const ID = "64b7f0c2a1b2c3d4e5f60719";
const D = `/api/v1/wizz/proposals/${ID}`;
const realFetch = globalThis.fetch;
let calls = [];
let reply = () => Response.json({ isOk: true, status: 200, data: {} });

before(() => {
    globalThis.fetch = async (url, init) => {
        calls.push({ url: String(url), method: init.method, body: init.body, contentType: init.headers.get("content-type") });
        return reply();
    };
});
after(() => {
    globalThis.fetch = realFetch;
});
beforeEach(() => {
    calls = [];
    reply = () => Response.json({ isOk: true, status: 200, data: {} });
});

const call = (method, path, { viaRewrite = false, body, contentType } = {}) => {
    const url = viaRewrite ? `${APP}/api/wizz-proxy?__wizz_path=${encodeURIComponent(path.replace(/^\/api\/v1\//, ""))}` : `${APP}${path}`;
    const hasBody = ["POST", "PUT", "PATCH"].includes(method);
    return proxy.fetch(
        new Request(url, {
            method,
            body: hasBody ? body ?? "{}" : undefined,
            headers: hasBody ? { "content-type": contentType || "application/json" } : {},
        })
    );
};

const ALLOWED = [
    ["POST", `${D}/deck`],
    ["GET", `${D}/pptx`],
    ["PUT", `${D}/customer-logo`],
    ["DELETE", `${D}/customer-logo`],
    ["GET", `${D}/customer-logo`],
    // existing proposal routes keep working after the methods table became lists
    ["GET", D],
    ["PATCH", `${D}/answer`],
    ["POST", `${D}/chat`],
    ["GET", `${D}/pricing`],
    ["POST", `${D}/write`],
    ["POST", `${D}/google-doc`],
];

const BLOCKED = [
    ["GET", `${D}/deck`],
    ["PUT", `${D}/deck`],
    ["DELETE", `${D}/deck`],
    ["POST", `${D}/pptx`],
    ["DELETE", `${D}/pptx`],
    ["POST", `${D}/customer-logo`],
    ["PATCH", `${D}/customer-logo`],
    ["GET", `/api/v1/wizz/proposals/not-an-id/pptx`],
    ["GET", `${D}/pptx/extra`],
    ["GET", `${D}/../../tasks/pptx`],
    ["GET", `${D}/docx`],
];

describe("wizz-proxy: proposal PPT maker allow-list", () => {
    for (const [method, path] of ALLOWED) {
        it(`allows ${method} ${path.replace(ID, ":id")}`, async () => {
            if (method === "GET" && /\/(pptx|customer-logo)$/.test(path)) {
                reply = () => new Response(new Uint8Array([1]), { status: 200, headers: { "content-type": "application/octet-stream" } });
            }
            const res = await call(method, path);
            assert.equal(res.status, 200);
            assert.equal(calls.length, 1);
            assert.equal(calls[0].method, method);
            assert.equal(new URL(calls[0].url).pathname, path);
        });
    }

    for (const [method, path] of BLOCKED) {
        it(`blocks ${method} ${path.replace(ID, ":id")}`, async () => {
            const res = await call(method, path);
            assert.equal(res.status, 404);
            assert.equal(calls.length, 0);
        });
    }

    it("allows the Vercel rewrite form for the deck routes", async () => {
        const res = await call("POST", `${D}/deck`, { viaRewrite: true });
        assert.equal(res.status, 200);
        assert.equal(new URL(calls[0].url).pathname, `${D}/deck`);
    });

    it("passes a 202 deck start through as JSON", async () => {
        reply = () => Response.json({ isOk: true, status: 202, data: { id: ID, deckWriting: { status: "running" } } }, { status: 202 });
        const res = await call("POST", `${D}/deck`, { body: JSON.stringify({ prompt: "PPT for ERDA" }) });
        assert.equal(res.status, 202);
        assert.equal((await res.json()).data.deckWriting.status, "running");
    });

    it("passes 409 DECK_RUNNING through", async () => {
        reply = () => Response.json({ isOk: false, status: 409, code: "DECK_RUNNING", message: "Already making" }, { status: 409 });
        const res = await call("POST", `${D}/deck`);
        assert.equal(res.status, 409);
        assert.equal((await res.json()).code, "DECK_RUNNING");
    });

    it("forwards the multipart logo upload with its boundary", async () => {
        const form = new FormData();
        form.append("file", new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }), "logo.png");
        const req = new Request(`${APP}${D}/customer-logo`, { method: "PUT", body: form });
        const res = await proxy.fetch(req);
        assert.equal(res.status, 200);
        assert.equal(calls[0].method, "PUT");
        assert.match(calls[0].contentType, /^multipart\/form-data; boundary=/);
        assert.ok(calls[0].body.byteLength > 4);
    });
});

describe("wizz-proxy: proposal PPT maker files", () => {
    it("passes the .pptx through as a binary file with its Content-Disposition", async () => {
        const bytes = new Uint8Array([80, 75, 3, 4, 0, 1, 2]);
        reply = () =>
            new Response(bytes, {
                status: 200,
                headers: {
                    "content-type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                    "content-disposition": `attachment; filename="ERDA.pptx"; filename*=UTF-8''ERDA%20%E2%80%93%20Marwiz.pptx`,
                },
            });
        const res = await call("GET", `${D}/pptx`);
        assert.equal(res.status, 200);
        assert.match(res.headers.get("content-type"), /presentationml/);
        assert.match(res.headers.get("content-disposition"), /ERDA%20%E2%80%93%20Marwiz\.pptx$/);
        assert.equal(res.headers.get("cache-control"), "private, no-store");
        assert.deepEqual(new Uint8Array(await res.arrayBuffer()), bytes);
    });

    it("passes the customer logo through as an image", async () => {
        reply = () => new Response(new Uint8Array([255, 216, 255]), { status: 200, headers: { "content-type": "image/jpeg" } });
        const res = await call("GET", `${D}/customer-logo`);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get("content-type"), "image/jpeg");
        assert.equal((await res.arrayBuffer()).byteLength, 3);
    });

    it("passes a JSON 409 (no deck yet) and 404 (no logo) through", async () => {
        reply = () => Response.json({ isOk: false, status: 409, code: "NO_DECK", message: "Make the PPT first" }, { status: 409 });
        assert.equal((await call("GET", `${D}/pptx`)).status, 409);
        reply = () => Response.json({ isOk: false, status: 404, message: "No logo" }, { status: 404 });
        assert.equal((await call("GET", `${D}/customer-logo`)).status, 404);
    });

    it("refuses an SVG or HTML 'logo' (no script content through the app origin)", async () => {
        reply = () => new Response("<svg/>", { status: 200, headers: { "content-type": "image/svg+xml" } });
        assert.equal((await call("GET", `${D}/customer-logo`)).status, 502);
        reply = () => new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } });
        assert.equal((await call("GET", `${D}/pptx`)).status, 502);
    });

    it("still requires JSON from the logo PUT/DELETE (they answer with the draft)", async () => {
        reply = () => new Response("oops", { status: 200, headers: { "content-type": "text/plain" } });
        assert.equal((await call("DELETE", `${D}/customer-logo`)).status, 502);
    });
});
