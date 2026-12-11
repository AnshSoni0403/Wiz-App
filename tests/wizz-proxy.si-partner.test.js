// Allow-list tests for the SI Partner routes in api/wizz-proxy.js (run: npm test).
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.WIZZ_BACKEND_ORIGIN = "https://backend.example.test";
const { default: proxy } = await import("../api/wizz-proxy.js");

const APP = "https://wizz.example.test";
const PID = "64b7f0c2a1b2c3d4e5f60718";
const realFetch = globalThis.fetch;
let calls = [];
let reply = () => Response.json({ isOk: true, status: 200, data: {} });

before(() => {
    globalThis.fetch = async (url, init) => {
        calls.push({ url: String(url), method: init.method });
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

const call = (method, path, { viaRewrite = false } = {}) => {
    const url = viaRewrite ? `${APP}/api/wizz-proxy?__wizz_path=${encodeURIComponent(path.replace(/^\/api\/v1\//, ""))}` : `${APP}${path}`;
    const hasBody = ["POST", "PUT", "PATCH"].includes(method);
    return proxy.fetch(new Request(url, { method, body: hasBody ? "{}" : undefined, headers: hasBody ? { "content-type": "application/json" } : {} }));
};

const P = `/api/v1/si-partner/projects/${PID}`;
const ALLOWED = [
    ["GET", "/api/v1/si-partner/me"],
    ["GET", "/api/v1/si-partner/profile"],
    ["PUT", "/api/v1/si-partner/profile"],
    ["POST", "/api/v1/si-partner/profile/logo"],
    ["POST", "/api/v1/si-partner/profile/complete"],
    ["GET", "/api/v1/si-partner/projects"],
    ["POST", "/api/v1/si-partner/projects"],
    ["GET", P],
    ["PATCH", P],
    ["DELETE", P],
    ["GET", `${P}/quote/versions`],
    ["GET", `${P}/quote/refresh-preview`],
    ["POST", `${P}/quote/refresh`],
    ["PATCH", `${P}/quote/prices`],
    ["POST", `${P}/chat`],
    ["POST", `${P}/chat/apply`],
    ["POST", `${P}/chat/dismiss`],
    ["POST", `${P}/research`],
    ["PATCH", `${P}/research/findings`],
    ["POST", `${P}/deck`],
    ["PATCH", `${P}/deck`],
    ["POST", `${P}/deck/refresh`],
    ["POST", `${P}/proposal`],
    ["PATCH", `${P}/proposal`],
    ["POST", `${P}/proposal/refresh`],
    ["POST", `${P}/rewrite`],
    ["GET", `${P}/export-check`],
];

const BLOCKED = [
    // staff routes are Admin-only
    ["GET", "/api/v1/si-partner/admin/server-configs"],
    ["POST", "/api/v1/si-partner/admin/server-configs"],
    ["PUT", `/api/v1/si-partner/admin/service-rates/${PID}`],
    ["GET", "/api/v1/si-partner/admin/templates"],
    ["GET", "/api/v1/si-partner/admin/branding"],
    ["POST", `/api/v1/si-partner/admin/branding/${PID}/approve`],
    ["GET", `/api/v1/si-partner/admin/branding/${PID}/logo`],
    // wrong methods / shapes
    ["DELETE", "/api/v1/si-partner/profile"],
    ["DELETE", "/api/v1/si-partner/profile/logo"],
    ["PUT", P],
    ["POST", P],
    ["GET", `${P}/chat`],
    ["DELETE", `${P}/deck`],
    ["GET", `${P}/export/xlsx`],
    ["POST", `${P}/export/pdf`],
    ["GET", "/api/v1/si-partner/projects/not-an-id"],
    ["GET", `/api/v1/si-partner/projects/${PID}/../admin/templates`],
    ["GET", "/api/v1/si-partner"],
];

describe("wizz-proxy: SI Partner allow-list", () => {
    for (const [method, path] of ALLOWED) {
        it(`allows ${method} ${path.replace(PID, ":id")}`, async () => {
            const res = await call(method, path);
            assert.equal(res.status, 200);
            assert.equal(calls.length, 1);
            assert.equal(calls[0].method, method);
            assert.equal(new URL(calls[0].url).pathname, path);
        });
    }

    for (const [method, path] of BLOCKED) {
        it(`blocks ${method} ${path.replace(PID, ":id")}`, async () => {
            const res = await call(method, path);
            assert.equal(res.status, 404);
            assert.equal(calls.length, 0);
        });
    }

    it("allows the Vercel rewrite form (/api/wizz-proxy?__wizz_path=...)", async () => {
        const res = await call("PATCH", `${P}/quote/prices`, { viaRewrite: true });
        assert.equal(res.status, 200);
        assert.equal(new URL(calls[0].url).pathname, `${P}/quote/prices`);
    });

    it("blocks staff routes through the rewrite form too", async () => {
        const res = await call("GET", "/api/v1/si-partner/admin/templates", { viaRewrite: true });
        assert.equal(res.status, 404);
        assert.equal(calls.length, 0);
    });
});

describe("wizz-proxy: SI Partner files", () => {
    for (const format of ["pptx", "docx", "pdf"]) {
        it(`passes the ${format} export through as a file with its Content-Disposition`, async () => {
            reply = () =>
                new Response(new Uint8Array([1, 2, 3]), {
                    status: 200,
                    headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="Acme proposal.${format}"` },
                });
            const res = await call("GET", `${P}/export/${format}?mode=draft`);
            assert.equal(res.status, 200);
            assert.match(res.headers.get("content-disposition"), new RegExp(`\\.${format}"$`));
            assert.equal(new URL(calls[0].url).search, "?mode=draft");
            assert.equal((await res.arrayBuffer()).byteLength, 3);
        });
    }

    it("passes the partner's own logo through as an image", async () => {
        reply = () => new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { "content-type": "image/png" } });
        const res = await call("GET", "/api/v1/si-partner/profile/logo");
        assert.equal(res.status, 200);
        assert.equal(res.headers.get("content-type"), "image/png");
    });

    it("passes a JSON error from an export through (e.g. 409 ONBOARDING_INCOMPLETE)", async () => {
        reply = () => Response.json({ isOk: false, status: 409, code: "ONBOARDING_INCOMPLETE", message: "Finish onboarding" }, { status: 409 });
        const res = await call("GET", `${P}/export/pdf?mode=final`);
        assert.equal(res.status, 409);
        assert.equal((await res.json()).code, "ONBOARDING_INCOMPLETE");
    });

    it("still refuses an HTML 'file' (no script content through the app origin)", async () => {
        reply = () => new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } });
        const res = await call("GET", `${P}/export/pdf`);
        assert.equal(res.status, 502);
    });

    it("rejects a non-JSON answer on a JSON route", async () => {
        reply = () => new Response("oops", { status: 200, headers: { "content-type": "text/plain" } });
        const res = await call("GET", P);
        assert.equal(res.status, 502);
    });
});
