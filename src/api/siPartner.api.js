/**
 * SI Partner Workspace — partner endpoints (marwizvision-v2-server/docs/si-partner-workspace-contract.md).
 * Money is integer paise; the server does every calculation. Staff /si-partner/admin/* routes are not used here.
 */
import api, { unwrap } from "./client";
import { ApiError } from "../utils/errors";

const root = "/api/v1/si-partner";
const enc = encodeURIComponent;
const project = (id) => `${root}/projects/${enc(id)}`;
// Wizz chat / rewrite can take up to ~2 minutes (Hermes); exports render documents on the server.
const LONG = { timeout: 125000 };

// ------------------------------------------------------------------ me & profile

/** `{ partner:{id,name,email}, profile, onboardingComplete, templates:[{key,name,description}], detections:[name] }` */
export const getSiPartnerMe = async () => unwrap(await api.get(`${root}/me`, { skipAuthRedirect: true }));

export const getProfile = async (signal) => unwrap(await api.get(`${root}/profile`, { signal }));

/** Partial profile fields and/or `preferences` (partial). */
export const updateProfile = async (body) => unwrap(await api.put(`${root}/profile`, body));

/** png/jpg ≤ 2 MB → profile with logo.status "approved" (usable at once; Marwiz may reject it later). */
export const uploadLogo = async (file, onProgress) => {
    const form = new FormData();
    form.append("file", file);
    return unwrap(
        await api.post(`${root}/profile/logo`, form, {
            headers: { "Content-Type": "multipart/form-data" },
            timeout: 60000,
            onUploadProgress: onProgress
                ? (event) => event.total && onProgress(Math.round((event.loaded / event.total) * 100))
                : undefined,
        })
    );
};

/** The partner's own logo as an object URL (revoke it when done), or null when there is none. */
export const getLogoUrl = async (signal) => {
    try {
        const res = await api.get(`${root}/profile/logo`, { responseType: "blob", signal });
        if (!res.data || /json/i.test(res.data.type || "")) return null;
        return URL.createObjectURL(res.data);
    } catch (error) {
        if (error?.response?.status === 404) return null;
        throw error;
    }
};

/** Profile, or 422 `{ code:"ONBOARDING_FIELDS", missing:[...] }` (ApiError.body.missing). */
export const completeOnboarding = async () => unwrap(await api.post(`${root}/profile/complete`));

// ------------------------------------------------------------------ projects

/** `[{ id, name, updatedAt, totalMinor, partial, ratesChanged, hasDeck, hasProposal }]` */
export const listProjects = async (search, signal) =>
    unwrap(await api.get(`${root}/projects`, { params: search ? { search } : undefined, signal })) || [];

export const createProject = async (name) => unwrap(await api.post(`${root}/projects`, { name }));

export const getProject = async (id, signal) => unwrap(await api.get(project(id), { signal }));

/** `{ revision, name?, requirements?(partial), tbc?, gst? }`; 409 STALE_REVISION when someone saved meanwhile. */
export const updateProject = async (id, body) => unwrap(await api.patch(project(id), body));

export const deleteProject = async (id) => unwrap(await api.delete(project(id)));

// ------------------------------------------------------------------ quote

/** `[{ version, createdAt, reason, totalMinor, partial }]` */
export const listQuoteVersions = async (id, signal) => unwrap(await api.get(`${project(id)}/quote/versions`, { signal })) || [];

/** `{ current, proposed, diff:[{ lineKey, label, from, to }] }` */
export const previewRefresh = async (id) => unwrap(await api.get(`${project(id)}/quote/refresh-preview`));

export const refreshQuote = async (id, revision) => unwrap(await api.post(`${project(id)}/quote/refresh`, { revision }));

/** `edits: [{ lineKey, customerUnitMinor }]`, `customerUnitMinor: null` resets the line to the master rate. */
export const editPrices = async (id, revision, edits) => unwrap(await api.patch(`${project(id)}/quote/prices`, { revision, edits }));

// ------------------------------------------------------------------ Ask Wizz

/** `{ reply, proposals, project }` */
export const sendChat = async (id, message, revision) => unwrap(await api.post(`${project(id)}/chat`, { message, revision }, LONG));

export const applyProposals = async (id, revision, proposalIds) =>
    unwrap(await api.post(`${project(id)}/chat/apply`, { revision, proposalIds }));

export const dismissProposals = async (id, proposalIds) => unwrap(await api.post(`${project(id)}/chat/dismiss`, { proposalIds }));

/** `target: "slide" | "section"` → `{ reply, proposals, project }` (a pending edit proposal is added to the chat). */
export const rewrite = async (id, target, key, instruction) =>
    unwrap(await api.post(`${project(id)}/rewrite`, { target, key, instruction }, LONG));

// ------------------------------------------------------------------ research

/** 202 → project view with research.status "running"; poll getProject until it ends. */
export const startResearch = async (id, question) => unwrap(await api.post(`${project(id)}/research`, { question }));

export const selectFindings = async (id, selectedIds) => unwrap(await api.patch(`${project(id)}/research/findings`, { selectedIds }));

// ------------------------------------------------------------------ deck & proposal

export const generateDeck = async (id, template) => unwrap(await api.post(`${project(id)}/deck`, { template }, LONG));

/** `{ revision, slides?:[{ key, title?, body? }], order?:[keys] }` */
export const updateDeck = async (id, body) => unwrap(await api.patch(`${project(id)}/deck`, body));

export const refreshSlides = async (id, revision, slideKeys) => unwrap(await api.post(`${project(id)}/deck/refresh`, { revision, slideKeys }, LONG));

// The Proposal Agent writes it: allow a few minutes.
export const generateProposal = async (id) => unwrap(await api.post(`${project(id)}/proposal`, {}, { timeout: 300000 }));

/** `{ revision, sections:[{ key, title?, markdown? }] }` */
export const updateProposal = async (id, body) => unwrap(await api.patch(`${project(id)}/proposal`, body));

export const refreshSections = async (id, revision, sectionKeys) =>
    unwrap(await api.post(`${project(id)}/proposal/refresh`, { revision, sectionKeys }, { timeout: 300000 }));

// ------------------------------------------------------------------ download

/** `{ onboardingComplete, openItems:[{ type:"tbc"|"tbq", label }], quoteVersion }` */
export const exportCheck = async (id, signal) => unwrap(await api.get(`${project(id)}/export-check`, { signal }));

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

/** Saves a Blob on the device under `name`. */
export const saveBlob = (blob, name) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
};

/**
 * Downloads the customer file (format "pptx" | "docx" | "pdf", mode "draft" | "final") and saves it.
 * 409 ONBOARDING_INCOMPLETE until onboarding is complete. Returns the file name.
 */
export const downloadExport = async (id, format, mode) => {
    let res;
    try {
        res = await api.get(`${project(id)}/export/${enc(format)}`, { params: { mode }, responseType: "blob", ...LONG });
    } catch (error) {
        throw await readBlobError(error);
    }
    if (/json/i.test(res.data?.type || "")) {
        const body = JSON.parse(await res.data.text());
        unwrap({ ...res, data: body });
        throw new ApiError({ kind: "http", status: 502, message: "The server did not return a file." });
    }
    const name = fileNameFrom(res.headers?.["content-disposition"] || "", `proposal.${format}`);
    saveBlob(res.data, name);
    return name;
};
