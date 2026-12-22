import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const backendOrigin = () => process.env.WIZZ_BACKEND_ORIGIN
    || parseEnv(readFileSync(new URL("../.env", import.meta.url), "utf8")).WIZZ_BACKEND_ORIGIN;

const readRoutes = new Set(["/api/v1/auth/me", "/api/v1/wizz/me", "/api/v1/wizz/conversations"]);
const authWrites = new Set(["/api/v1/auth/company/login", "/api/v1/auth/logout"]);
const proposalPath = /^\/api\/v1\/wizz\/proposals\/([a-f\d]{24})\/(answer|chat|pricing|write)$/;
const proposalMethods = { answer: "PATCH", chat: "POST", pricing: "GET", write: "POST" };
// The written proposal as a file: the preview, the PDF and the Word download.
const proposalFilePath = /^\/api\/v1\/wizz\/proposals\/[a-f\d]{24}\/(written-pdf|pdf|docx)$/;
// One draft: polled while Wizz writes the proposal in the background (the write answers 202 at once).
const proposalDraftPath = /^\/api\/v1\/wizz\/proposals\/[a-f\d]{24}$/;
// A document Wizz makes from the chat: its status (polled while it is written) and its files (PDF / Word / Excel).
const documentPath = /^\/api\/v1\/wizz\/documents\/[a-f\d]{24}$/;
const documentFilePath = /^\/api\/v1\/wizz\/documents\/[a-f\d]{24}\/file$/;
// Research is started by the chat itself; the PWA only follows a run's progress.
const researchRunPath = /^\/api\/v1\/wizz\/research\/runs\/[a-f\d]{24}$/;

// Task Agent and notification inbox (marwizvision-v2-server/docs/task-agent-api.md): exactly the
// routes the PWA calls, each with its methods. The backend checks who may see or change each task.
const ID = "[a-f\\d]{24}";
const SERVICE = "(?!(?:own|services|actions|blocked|callback)(?:/|$))[a-z0-9][a-z0-9-]{0,59}";
const route = (methods, pattern) => ({ methods, re: new RegExp(`^/api/v1/${pattern}$`) });
const taskRoutes = [
    route(["GET", "POST"], "tasks"),
    route(["GET"], "tasks/(access|directory|summary|workload|teams)"),
    route(["GET", "PUT"], `tasks/${ID}`),
    route(["PUT"], `tasks/${ID}/(status|follow-up)`),
    route(["POST"], `tasks/${ID}/(review|comments|checklist|attachments|watch)`),
    route(["PATCH", "DELETE"], `tasks/${ID}/checklist/${ID}`),
    route(["DELETE"], `tasks/${ID}/attachments/${ID}`),
    route(["GET"], "notifications"),
    route(["GET"], "notifications/(unread-count|push/config)"),
    route(["POST"], "notifications/(read-all|push/subscribe|push/unsubscribe)"),
    route(["POST"], `notifications/${ID}/read`),
    route(["PATCH"], `wizz/tasks/actions/${ID}`),
    route(["POST"], `wizz/tasks/actions/${ID}/(confirm|cancel)`),
    // WhatsApp and Telegram linking (Profile → Connections): get a link code, unlink.
    route(["POST"], "wizz/me/whatsapp-code"),
    route(["DELETE"], "wizz/me/whatsapp"),
    route(["POST"], "wizz/me/telegram-code"),
    route(["DELETE"], "wizz/me/telegram"),
    // Saving a file from the chat to the knowledge base / Drive (📎): folder menu, new folder, the upload (small
    // files in one request, bigger ones in pieces under this proxy's body limit), then save or cancel.
    route(["GET", "POST"], "wizz/kb-folders"),
    route(["POST"], "wizz/kb-uploads"),
    route(["POST"], "wizz/kb-uploads/parts"),
    route(["PUT"], "wizz/kb-uploads/parts/[a-f\\d]{32}"),
    route(["POST"], "wizz/kb-uploads/parts/[a-f\\d]{32}/finish"),
    route(["GET", "DELETE"], `wizz/kb-uploads/${ID}`),
    route(["POST"], `wizz/kb-uploads/${ID}/commit`),
    // Sales Agent: the campaigns with their emails (read only), the reply count, and the Sales chat. Changes go through
    // the chat; a start, an approval or a send is only a card until the member confirms it. The backend checks the
    // Sales role and campaign rights on every call.
    route(["GET"], "wizz/sales/email/campaigns"),
    route(["GET"], `wizz/sales/email/campaigns/${ID}`),
    route(["GET"], "wizz/sales/email/inbox/summary"),
    route(["GET", "DELETE"], "wizz/sales/assistant"),
    route(["POST"], "wizz/sales/assistant/messages"),
    route(["POST"], `wizz/sales/assistant/actions/${ID}/(confirm|cancel)`),
    route(["POST"], `wizz/sales/assistant/changes/${ID}/undo`),
    // Connections: the member's own Google and other services, and the Confirm / Cancel of a change Wizz prepared. The
    // owner's service settings are not here (Admin only). The sign-in callback goes straight to the backend.
    route(["GET"], "wizz/connections"),
    route(["POST"], "wizz/connections/own"),
    route(["PUT", "DELETE"], `wizz/connections/own/${SERVICE}`),
    route(["POST"], `wizz/connections/actions/${ID}/(confirm|cancel)`),
    route(["POST"], `wizz/connections/${SERVICE}/connect`),
    route(["GET"], `wizz/connections/${SERVICE}/tools`),
    route(["DELETE"], `wizz/connections/${SERVICE}`),
];
// Evidence downloads are files (images, PDFs, ...), not JSON.
const taskAttachmentPath = new RegExp(`^/api/v1/tasks/${ID}/attachments/${ID}$`);

async function handler(request) {
    const url = new URL(request.url);
    const routedPath = url.searchParams.getAll("__wizz_path");
    const pathname = url.pathname === "/api/wizz-proxy"
        ? (routedPath.length === 1 ? `/api/v1/${routedPath[0]}` : "")
        : url.pathname;
    url.searchParams.delete("__wizz_path");
    const search = url.search;
    const method = request.method;
    const isAttachment = ["GET", "HEAD"].includes(method) && (taskAttachmentPath.test(pathname) || documentFilePath.test(pathname) || proposalFilePath.test(pathname));
    const isFile = /^\/api\/v1\/wizz\/public\/file\/[\w.-]+$/.test(pathname) || isAttachment;
    const proposalAction = proposalPath.exec(pathname)?.[2];
    const allowed = (method === "GET" && readRoutes.has(pathname))
        || isAttachment
        || taskRoutes.some((r) => r.methods.includes(method) && r.re.test(pathname))
        || (method === "POST" && authWrites.has(pathname))
        || (method === "POST" && pathname === "/api/v1/wizz/chat")
        || (["GET", "DELETE"].includes(method) && /^\/api\/v1\/wizz\/conversations\/[a-f\d]{24}$/.test(pathname))
        || (["GET", "HEAD"].includes(method) && isFile)
        || (["GET", "POST"].includes(method) && pathname === "/api/v1/wizz/proposals")
        || (method === "GET" && proposalDraftPath.test(pathname))
        || (method === "GET" && documentPath.test(pathname))
        || (proposalAction && proposalMethods[proposalAction] === method)
        || (method === "GET" && researchRunPath.test(pathname));
    if (!allowed) return new Response(null, { status: 404 });

    let origin;
    try {
        origin = new URL(backendOrigin());
        if (origin.protocol !== "https:" || origin.username || origin.password
            || origin.pathname !== "/" || origin.search || origin.hash
            || origin.origin === new URL(request.url).origin) throw new Error();
    } catch {
        return Response.json({ message: "Wizz backend is not configured." }, { status: 503 });
    }

    const headers = new Headers();
    for (const name of ["cookie", "content-type", "accept", "range"]) {
        if (request.headers.has(name)) headers.set(name, request.headers.get(name));
    }
    // Preserve the browser origin check before presenting the request to the API as same-origin.
    const browserOrigin = request.headers.get("origin");
    if (browserOrigin && browserOrigin !== new URL(request.url).origin) {
        return new Response(null, { status: 403 });
    }
    if (browserOrigin) headers.set("origin", origin.origin);
    // Where a service's sign-in page brings the browser back to (the backend accepts only the app's known address).
    headers.set("x-wizz-app-origin", new URL(request.url).origin);

    try {
        const upstream = await fetch(new URL(pathname + search, origin), {
            method,
            headers,
            body: ["POST", "PATCH", "PUT"].includes(method) ? await request.arrayBuffer() : undefined,
            redirect: "manual",
            signal: AbortSignal.timeout(110000),
        });
        const contentType = upstream.headers.get("content-type") || "";
        if ((!isFile && ![204, 304].includes(upstream.status) && !/^application\/json\b/i.test(contentType))
            || (isFile && /^(text\/html|image\/svg\+xml|application\/xhtml\+xml)\b/i.test(contentType))) {
            await upstream.body?.cancel();
            return Response.json({ message: "The configured backend did not return a supported Wizz API response." }, { status: 502 });
        }
        const responseHeaders = new Headers({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
        for (const name of ["content-type", "content-disposition", "accept-ranges", "content-range"]) {
            if (upstream.headers.has(name)) responseHeaders.set(name, upstream.headers.get(name));
        }
        for (const cookie of upstream.headers.getSetCookie()) {
            // The browser stores the session on the Vercel app host.
            responseHeaders.append("set-cookie", cookie.replace(/;\s*Domain=[^;]*/gi, ""));
        }
        const location = upstream.headers.get("location");
        if (location) {
            const destination = new URL(location, origin);
            if (destination.protocol === "https:") {
                responseHeaders.set("location", destination.origin === origin.origin
                    ? destination.pathname + destination.search : destination.href);
            }
        }
        return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
    } catch {
        return Response.json({ message: "Wizz backend is temporarily unavailable." }, { status: 502 });
    }
}

export default { fetch: handler };
