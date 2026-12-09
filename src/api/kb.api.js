/**
 * "Save to knowledge base": folder menu, new subfolders and saving an attached file (server:
 * controllers/v1/wizzKbUpload.controller.js). Folders come from the server's copy of the Drive tree and are already
 * limited to what the member can see.
 *
 * The app reaches the API through a Vercel proxy that refuses request bodies over ~4.5 MB: files up to ONE_SHOT_MAX go
 * in one request, bigger ones in pieces (each retried a few times), with one progress figure for the whole file.
 */
import api, { unwrap } from "./client";
import { ENDPOINTS } from "./endpoints";
import { toApiError } from "../utils/errors";

const W = ENDPOINTS.WIZZ;
const ONE_SHOT_MAX = 3 * 1024 * 1024;
const PART_RETRIES = 3;

/** One level: `{ folder, breadcrumb, children: [{ id, label, path, canSave, canCreate, hasChildren, classification }], canSaveHere, canCreateHere, treeReady, driveReady }` */
export const listKbFolders = async (parentId = "", { signal } = {}) =>
    unwrap(await api.get(W.KB_FOLDERS, { params: parentId ? { parentId } : {}, signal, timeout: 60 * 1000 }));

/** `{ results: [folder…] }` — folders whose name matches. */
export const searchKbFolders = async (q, { signal } = {}) => unwrap(await api.get(W.KB_FOLDERS, { params: { q }, signal }));

/** `{ folder, existed }` */
export const createKbFolder = async (parentId, name) => unwrap(await api.post(W.KB_FOLDERS, { parentId, name }, { timeout: 60 * 1000 }));

const wait = (ms) => new Promise((r) => window.setTimeout(r, ms));

const sendInPieces = async (file, { onProgress, signal }) => {
    const { key, partBytes } = unwrap(await api.post(W.KB_UPLOAD_PARTS, { fileName: file.name, mimeType: file.type, size: file.size }, { signal }));
    const step = Math.max(256 * 1024, Math.min(Number(partBytes) || ONE_SHOT_MAX, ONE_SHOT_MAX));
    let offset = 0;
    while (offset < file.size) {
        const piece = file.slice(offset, offset + step);
        let tries = 0;
        for (;;) {
            try {
                const r = unwrap(
                    await api.put(W.KB_UPLOAD_PART(key), piece, {
                        params: { offset },
                        headers: { "Content-Type": "application/octet-stream" },
                        signal,
                        timeout: 2 * 60 * 1000,
                        onUploadProgress: (e) => onProgress?.(Math.min(99, Math.round(((offset + (e.loaded || 0)) / file.size) * 100))),
                    }),
                );
                offset = Number(r?.received) || offset + piece.size;
                break;
            } catch (err) {
                const e = toApiError(err);
                if (e.kind === "cancelled") throw err;
                // Out of order (an answer got lost): carry on from what the server has.
                if (e.code === "PART_OFFSET" && Number.isFinite(e.data?.received)) {
                    offset = e.data.received;
                    break;
                }
                tries += 1;
                if (tries > PART_RETRIES || (e.status && e.status < 500 && e.status !== 408 && e.status !== 429)) throw err;
                await wait(1000 * tries);
            }
        }
        onProgress?.(Math.min(99, Math.round((offset / file.size) * 100)));
    }
    const upload = unwrap(await api.post(W.KB_UPLOAD_PARTS_FINISH(key), {}, { signal, timeout: 2 * 60 * 1000 }));
    onProgress?.(100);
    return upload;
};

/** Sends the file; `{ id, fileName, mimeType, size, suggestedName, … }`. */
export const startKbUpload = async (file, { onProgress, signal } = {}) => {
    if (file.size > ONE_SHOT_MAX) return sendInPieces(file, { onProgress, signal });
    const body = new FormData();
    body.append("file", file, file.name);
    return unwrap(
        await api.post(W.KB_UPLOADS, body, {
            // The client defaults to JSON, which makes axios turn FormData into JSON text (no file arrives). As
            // multipart, the browser sends the file and sets the boundary itself.
            headers: { "Content-Type": "multipart/form-data" },
            timeout: 5 * 60 * 1000,
            signal,
            onUploadProgress: (e) => (onProgress && e.total ? onProgress(Math.round((e.loaded / e.total) * 100)) : undefined),
        })
    );
};

export const getKbUpload = async (uploadId) => unwrap(await api.get(W.KB_UPLOAD(uploadId)));

/**
 * Save it: `{ destination: "drive"|"kb", folderId, name, description?, onConflict?: "replace"|"keep_both" }`.
 * A same-named file throws code NAME_EXISTS with `error.data = { name, freeName }`.
 * A big file can take longer to reach Drive than the proxy waits: when the answer is lost, the save is looked up until
 * it is finished.
 */
export const commitKbUpload = async (uploadId, choice) => {
    try {
        return unwrap(await api.post(W.KB_UPLOAD_COMMIT(uploadId), choice, { timeout: 10 * 60 * 1000 }));
    } catch (err) {
        const e = toApiError(err);
        if (e.status && e.status < 500 && e.status !== 408) throw err;
        for (let i = 0; i < 60; i += 1) {
            await wait(3000);
            const s = await getKbUpload(uploadId).catch(() => null);
            if (s?.status === "saved") return s;
            if (s && s.status !== "saving") break;
        }
        throw err;
    }
};

export const cancelKbUpload = async (uploadId) => unwrap(await api.delete(W.KB_UPLOAD(uploadId)));
