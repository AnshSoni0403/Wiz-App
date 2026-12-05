/**
 * Wizz self-service + chat API (see the shared contract, "HTTP API").
 */
import api, { unwrap } from "./client";
import { ENDPOINTS } from "./endpoints";
import config from "../config";

/** `{ member, branches, canManage, isOwner, aiConfigured, telegramBotUsername }` */
export const getWizzMe = async () => unwrap(await api.get(ENDPOINTS.WIZZ.ME, { skipAuthRedirect: true }));

/** `{ code, expiresAt, botUsername }` */
export const createTelegramCode = async () => unwrap(await api.post(ENDPOINTS.WIZZ.TELEGRAM_CODE));

export const unlinkTelegram = async () => unwrap(await api.delete(ENDPOINTS.WIZZ.TELEGRAM));

/** `{ code, expiresAt }` — the user sends "@wizz link <code>" to the Wizz WhatsApp number. */
export const createWhatsappCode = async () => unwrap(await api.post(ENDPOINTS.WIZZ.WHATSAPP_CODE));

export const unlinkWhatsapp = async () => unwrap(await api.delete(ENDPOINTS.WIZZ.WHATSAPP));

/** `[{ id, title, updatedAt }]` newest first. */
export const listConversations = async ({ signal } = {}) =>
    unwrap(await api.get(ENDPOINTS.WIZZ.CONVERSATIONS, { params: { channel: config.channel }, signal })) || [];

/** `{ id, title, channel, messages }` */
export const getConversation = async (id, { signal } = {}) =>
    unwrap(await api.get(ENDPOINTS.WIZZ.CONVERSATION(id), { signal }));

export const deleteConversation = async (id) => unwrap(await api.delete(ENDPOINTS.WIZZ.CONVERSATION(id)));

/** A document Wizz is making / made from chat: `{ id, kind, format, status, title, google, downloads, … }`. */
export const getDocument = async (id, { signal } = {}) => unwrap(await api.get(ENDPOINTS.WIZZ.DOCUMENT(id), { signal }));

/** Downloads one file of a chat document (type: "pdf" | "docx" | "xlsx") and saves it on the device. */
export const downloadDocument = async (id, type) => {
    let res;
    try {
        res = await api.get(ENDPOINTS.WIZZ.DOCUMENT_FILE(id), { params: { type }, responseType: "blob", timeout: 120000 });
    } catch (error) {
        // A failed request's JSON envelope also arrives as a blob: read it so the server's message and code are shown.
        const data = error?.response?.data;
        if (typeof Blob !== "undefined" && data instanceof Blob && /json/i.test(data.type || "")) {
            try {
                error.response.data = JSON.parse(await data.text());
            } catch {
                // not readable: the generic message is shown
            }
        }
        throw error;
    }
    // An error comes back as a JSON envelope inside the blob.
    if (res.data?.type?.includes("application/json")) unwrap({ ...res, data: JSON.parse(await res.data.text()) });
    const disposition = res.headers?.["content-disposition"] || "";
    const name = decodeURIComponent(disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1] || "") || disposition.match(/filename="([^"]+)"/i)?.[1] || `wizz-document.${type}`;
    const url = URL.createObjectURL(res.data);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
};

/**
 * Ask the Knowledge Base Agent.
 * @returns `{ conversationId, reply: { role, text, citations, media, at }, gapLogged }`
 */
export const sendChat = async ({ conversationId, message, branch, voice = false }, { signal } = {}) => {
    const body = { message, channel: config.channel };
    if (conversationId) body.conversationId = conversationId;
    if (branch) body.branch = branch;
    // Asked by voice: the reply also carries a short `spoken` version to read aloud.
    if (voice) body.voice = true;
    return unwrap(await api.post(ENDPOINTS.WIZZ.CHAT, body, { timeout: config.chatTimeoutMs, signal }));
};
