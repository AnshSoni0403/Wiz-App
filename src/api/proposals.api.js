import api, { unwrap } from "./client";

const root = "/api/v1/wizz/proposals";
const draft = (id) => `${root}/${encodeURIComponent(id)}`;
const longRequest = { timeout: 120000 };

export const listProposals = async (signal) => unwrap(await api.get(root, { signal }));
/** One draft (polled while Wizz writes it in the background: draft.writing.status "running" → "done" | "failed"). */
export const getProposal = async (id, signal) => unwrap(await api.get(draft(id), { signal }));
export const startProposal = async (branch) => unwrap(await api.post(root, { branch }));
export const answerProposal = async (id, body) => unwrap(await api.patch(`${draft(id)}/answer`, body));
export const chatProposal = async (id, body) => unwrap(await api.post(`${draft(id)}/chat`, body, longRequest));
export const getProposalPricing = async (id, signal) => unwrap(await api.get(`${draft(id)}/pricing`, { signal }));
/**
 * Starts Wizz writing the proposal (and putting it into its Google Doc). Answers at once (202) with the draft,
 * writing.status "running"; poll getProposal until it is "done" or "failed". 409 WRITE_RUNNING: already being written.
 */
export const writeProposal = async (id, mode) => unwrap(await api.post(`${draft(id)}/write`, { mode }));
export const createProposalDoc = async (id, source) => unwrap(await api.post(`${draft(id)}/google-doc`, { source }, longRequest));

// ------------------------------------------------------------------ presentation (PPT maker)
// Server contract: marwizvision-v2-server/docs/marwiz-deck-contract.md §4.

/**
 * Starts Wizz making the customer deck: `{ prompt (1–2000), length: short|standard|detailed, accent: "RRGGBB"|"",
 * theme: auto|classic|lab|manufacturing|city, withPrices }`. 202 → draft, deckWriting.status "running"; poll
 * getProposal until it ends. 409 DECK_RUNNING: a deck is already being made.
 */
export const makeDeck = async (id, body) => unwrap(await api.post(`${draft(id)}/deck`, body, longRequest));

/** Customer logo for the co-branded cover (png/jpg ≤ 2 MB) → draft. */
export const uploadCustomerLogo = async (id, file) => {
    const form = new FormData();
    form.append("file", file, file.name);
    // multipart, not the client's JSON default (axios would otherwise send the FormData as JSON text)
    return unwrap(await api.put(`${draft(id)}/customer-logo`, form, { headers: { "Content-Type": "multipart/form-data" }, timeout: 60000 }));
};
export const deleteCustomerLogo = async (id) => unwrap(await api.delete(`${draft(id)}/customer-logo`));

/** The customer logo as an object URL (revoke it when done), or null when there is none. */
export const getCustomerLogoUrl = async (id, signal) => {
    try {
        const res = await api.get(`${draft(id)}/customer-logo`, { responseType: "blob", signal });
        if (!res.data || /json/i.test(res.data.type || "")) return null;
        return URL.createObjectURL(res.data);
    } catch (error) {
        if (error?.response?.status === 404) return null;
        throw error;
    }
};

const fileNameFrom = (disposition, fallback) => {
    const star = disposition.match(/filename\*=(?:UTF-8'')?([^;]+)/i)?.[1];
    if (star) {
        try {
            return decodeURIComponent(star.trim().replace(/^"|"$/g, ""));
        } catch {
            // fall through to the plain name
        }
    }
    return disposition.match(/filename="?([^";]+)"?/i)?.[1]?.trim() || fallback;
};

/** A failed blob request carries the JSON error envelope as a Blob: read it so the real code/message show. */
const readBlobError = async (error) => {
    const data = error?.response?.data;
    if (typeof Blob !== "undefined" && data instanceof Blob && /json/i.test(data.type || "")) {
        try {
            error.response.data = JSON.parse(await data.text());
        } catch {
            // unreadable: the generic message is shown
        }
    }
    return error;
};

/** Downloads the deck's .pptx and saves it (name from Content-Disposition, else "<title>.pptx"). 409: no deck yet. */
export const downloadPptx = async (id, title) => {
    let res;
    try {
        res = await api.get(`${draft(id)}/pptx`, { responseType: "blob", timeout: 180000 });
    } catch (error) {
        throw await readBlobError(error);
    }
    if (/json/i.test(res.data?.type || "")) {
        unwrap({ ...res, data: JSON.parse(await res.data.text()) });
        throw new Error("The server did not return a file.");
    }
    const fallback = `${String(title || "Presentation").replace(/[\\/:*?"<>|]+/g, "-").trim() || "Presentation"}.pptx`;
    const name = fileNameFrom(res.headers?.["content-disposition"] || "", fallback);
    const url = URL.createObjectURL(res.data);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    return name;
};
