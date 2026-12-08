/**
 * "Save to knowledge base": folder menu, new subfolders and saving an attached file (server:
 * controllers/v1/wizzKbUpload.controller.js). Folders come from the server's copy of the Drive tree and are already
 * limited to what the member can see.
 */
import api, { unwrap } from "./client";
import { ENDPOINTS } from "./endpoints";

const W = ENDPOINTS.WIZZ;

/** One level: `{ folder, breadcrumb, children: [{ id, label, path, canSave, canCreate, hasChildren, classification }], canSaveHere, canCreateHere, treeReady, driveReady }` */
export const listKbFolders = async (parentId = "", { signal } = {}) =>
    unwrap(await api.get(W.KB_FOLDERS, { params: parentId ? { parentId } : {}, signal }));

/** `{ results: [folder…] }` — folders whose name matches. */
export const searchKbFolders = async (q, { signal } = {}) => unwrap(await api.get(W.KB_FOLDERS, { params: { q }, signal }));

/** `{ folder, existed }` */
export const createKbFolder = async (parentId, name) => unwrap(await api.post(W.KB_FOLDERS, { parentId, name }));

/** Sends the file; `{ id, fileName, mimeType, size, suggestedName, … }`. */
export const startKbUpload = async (file, { onProgress, signal } = {}) => {
    const body = new FormData();
    body.append("file", file, file.name);
    return unwrap(
        await api.post(W.KB_UPLOADS, body, {
            timeout: 10 * 60 * 1000,
            signal,
            onUploadProgress: (e) => (onProgress && e.total ? onProgress(Math.round((e.loaded / e.total) * 100)) : undefined),
        })
    );
};

/**
 * Save it: `{ destination: "drive"|"kb", folderId, name, description?, onConflict?: "replace"|"keep_both" }`.
 * A same-named file throws code NAME_EXISTS with `error.data = { name, freeName }`.
 */
export const commitKbUpload = async (uploadId, choice) => unwrap(await api.post(W.KB_UPLOAD_COMMIT(uploadId), choice, { timeout: 10 * 60 * 1000 }));

export const cancelKbUpload = async (uploadId) => unwrap(await api.delete(W.KB_UPLOAD(uploadId)));
