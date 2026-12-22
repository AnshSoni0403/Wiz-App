/**
 * Wizz → Connections (the same API the Admin uses). Every connection belongs to the signed-in person; the server never
 * returns tokens. A change Wizz prepared (send an email, book a meeting) runs only on Confirm.
 */
import api, { unwrap } from "./client";
import { ENDPOINTS } from "./endpoints";

const C = ENDPOINTS.CONNECTIONS;

/** `{ services: [{ key, name, kind, configured, status, account, parts: [{ key, label, about, connected }], lastError }] }` */
export const getMyConnections = async ({ signal } = {}) => unwrap(await api.get(C.MINE, { signal }));

/** → `{ url }`: the service's sign-in page. `from: "app"` brings the browser back to the app's Connections screen. */
export const startConnect = async (key, parts) => unwrap(await api.post(C.CONNECT(key), { parts, from: "app" }));

export const disconnectService = async (key) => unwrap(await api.delete(C.ONE(key)));

/** `{ key, parts: [{ part, label, tools: [{ name, title, does, runs: "read" | "confirm" }] }] }` */
export const getServiceTools = async (key, { signal } = {}) => unwrap(await api.get(C.TOOLS(key), { signal }));

/** Add your own service. body: `{ name, url, signIn: "oauth" | "token", token?, header? }` → `{ key, connected }` */
export const addOwnService = async (body) => unwrap(await api.post(C.OWN, body));

/** body: `{ name?, trustReads?, token?, header? }` */
export const updateOwnService = async (key, body) => unwrap(await api.put(C.OWN_ONE(key), body));

export const deleteOwnService = async (key) => unwrap(await api.delete(C.OWN_ONE(key)));

/** → `{ card, ok, message }` */
export const confirmConnectionAction = async (actionId) => unwrap(await api.post(C.ACTION_CONFIRM(actionId)));

/** → `{ card }` */
export const cancelConnectionAction = async (actionId) => unwrap(await api.post(C.ACTION_CANCEL(actionId)));
