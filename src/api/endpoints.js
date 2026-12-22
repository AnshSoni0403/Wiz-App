/**
 * API endpoint constants (same paths the Admin uses for auth; Wizz paths per the shared contract).
 */
const V1 = "/api/v1";
const id = (value) => encodeURIComponent(value);

export const ENDPOINTS = {
    AUTH: {
        COMPANY_LOGIN: `${V1}/auth/company/login`,
        ME: `${V1}/auth/me`,
        LOGOUT: `${V1}/auth/logout`,
    },
    WIZZ: {
        ME: `${V1}/wizz/me`,
        TELEGRAM_CODE: `${V1}/wizz/me/telegram-code`,
        TELEGRAM: `${V1}/wizz/me/telegram`,
        WHATSAPP_CODE: `${V1}/wizz/me/whatsapp-code`,
        WHATSAPP: `${V1}/wizz/me/whatsapp`,
        CONVERSATIONS: `${V1}/wizz/conversations`,
        CONVERSATION: (cid) => `${V1}/wizz/conversations/${id(cid)}`,
        CHAT: `${V1}/wizz/chat`,
        DOCUMENT: (did) => `${V1}/wizz/documents/${id(did)}`,
        DOCUMENT_FILE: (did) => `${V1}/wizz/documents/${id(did)}/file`,
        KB_FOLDERS: `${V1}/wizz/kb-folders`,
        KB_UPLOADS: `${V1}/wizz/kb-uploads`,
        KB_UPLOAD: (uid) => `${V1}/wizz/kb-uploads/${id(uid)}`,
        KB_UPLOAD_PARTS: `${V1}/wizz/kb-uploads/parts`,
        KB_UPLOAD_PART: (key) => `${V1}/wizz/kb-uploads/parts/${encodeURIComponent(key)}`,
        KB_UPLOAD_PARTS_FINISH: (key) => `${V1}/wizz/kb-uploads/parts/${encodeURIComponent(key)}/finish`,
        KB_UPLOAD_COMMIT: (uid) => `${V1}/wizz/kb-uploads/${id(uid)}/commit`,
        TASK_ACTION: (aid) => `${V1}/wizz/tasks/actions/${id(aid)}`,
        TASK_ACTION_CONFIRM: (aid) => `${V1}/wizz/tasks/actions/${id(aid)}/confirm`,
        TASK_ACTION_CANCEL: (aid) => `${V1}/wizz/tasks/actions/${id(aid)}/cancel`,
    },
    // Wizz → Connections: each person's own Google (Calendar + Meet, Gmail, Drive) and other services.
    CONNECTIONS: {
        MINE: `${V1}/wizz/connections`,
        CONNECT: (key) => `${V1}/wizz/connections/${id(key)}/connect`,
        ONE: (key) => `${V1}/wizz/connections/${id(key)}`,
        TOOLS: (key) => `${V1}/wizz/connections/${id(key)}/tools`,
        OWN: `${V1}/wizz/connections/own`,
        OWN_ONE: (key) => `${V1}/wizz/connections/own/${id(key)}`,
        ACTION_CONFIRM: (aid) => `${V1}/wizz/connections/actions/${id(aid)}/confirm`,
        ACTION_CANCEL: (aid) => `${V1}/wizz/connections/actions/${id(aid)}/cancel`,
    },
    TASKS: {
        LIST: `${V1}/tasks`,
        ACCESS: `${V1}/tasks/access`,
        DIRECTORY: `${V1}/tasks/directory`,
        SUMMARY: `${V1}/tasks/summary`,
        WORKLOAD: `${V1}/tasks/workload`,
        TEAMS: `${V1}/tasks/teams`,
        ONE: (tid) => `${V1}/tasks/${id(tid)}`,
        STATUS: (tid) => `${V1}/tasks/${id(tid)}/status`,
        REVIEW: (tid) => `${V1}/tasks/${id(tid)}/review`,
        COMMENTS: (tid) => `${V1}/tasks/${id(tid)}/comments`,
        FOLLOW_UP: (tid) => `${V1}/tasks/${id(tid)}/follow-up`,
        CHECKLIST: (tid) => `${V1}/tasks/${id(tid)}/checklist`,
        CHECKLIST_ITEM: (tid, itemId) => `${V1}/tasks/${id(tid)}/checklist/${id(itemId)}`,
        ATTACHMENTS: (tid) => `${V1}/tasks/${id(tid)}/attachments`,
        ATTACHMENT: (tid, attId) => `${V1}/tasks/${id(tid)}/attachments/${id(attId)}`,
        WATCH: (tid) => `${V1}/tasks/${id(tid)}/watch`,
    },
    NOTIFICATIONS: {
        LIST: `${V1}/notifications`,
        UNREAD_COUNT: `${V1}/notifications/unread-count`,
        READ: (nid) => `${V1}/notifications/${id(nid)}/read`,
        READ_ALL: `${V1}/notifications/read-all`,
        PUSH_CONFIG: `${V1}/notifications/push/config`,
        PUSH_SUBSCRIBE: `${V1}/notifications/push/subscribe`,
        PUSH_UNSUBSCRIBE: `${V1}/notifications/push/unsubscribe`,
    },
};

export default ENDPOINTS;
