/**
 * Display helpers for tasks. Labels follow the shared contract; the server's statusLabel wins when present.
 */
// Simple flow: To do → In progress → Done (or Blocked / Cancelled). No accept/decline step and no manager review;
// legacy "accepted"/"verified"/"declined" rows are shown as To do / Done / Cancelled.
export const STATUS_LABELS = {
    pending: "To do",
    accepted: "To do",
    in_progress: "In progress",
    blocked: "Blocked",
    completed: "Done",
    verified: "Done",
    declined: "Cancelled",
    cancelled: "Cancelled",
};

/** Statuses offered in filters (legacy ones are folded into these). */
export const FILTER_STATUSES = [
    { value: "pending,accepted", label: "To do" },
    { value: "in_progress", label: "In progress" },
    { value: "blocked", label: "Blocked" },
    { value: "completed,verified", label: "Done" },
    { value: "cancelled,declined", label: "Cancelled" },
];

/** Button text for moving a task to a status. */
export const STATUS_ACTIONS = {
    in_progress: "Start",
    blocked: "Mark blocked",
    completed: "Mark done",
    cancelled: "Cancel task",
    pending: "Move to To do",
};

/** Statuses never offered as buttons (old workflow steps). */
export const HIDDEN_STATUS_ACTIONS = ["accepted", "declined", "verified"];

export const CLOSED_STATUSES = ["completed", "verified", "declined", "cancelled"];
export const REASON_STATUSES = ["blocked"];

/** Kanban columns: the status a card gets when dropped, and the statuses each column shows. */
export const BOARD_COLUMNS = [
    { key: "todo", label: "To do", status: "pending", statuses: ["pending", "accepted"], color: "gray" },
    { key: "doing", label: "In progress", status: "in_progress", statuses: ["in_progress"], color: "blue" },
    { key: "blocked", label: "Blocked", status: "blocked", statuses: ["blocked", "on_hold"], color: "red" },
    { key: "done", label: "Done", status: "completed", statuses: ["completed", "verified"], color: "green" },
];
export const boardColumnOf = (task) => BOARD_COLUMNS.find((c) => c.statuses.includes(task?.status))?.key || null;

export const PRIORITY_LABELS = { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };

export const statusLabel = (task) => {
    if (!task) return "";
    return STATUS_LABELS[task.status] || task.statusLabel || task.status || "";
};

// ------------------------------------------------------------------ date filter

const pad = (n) => String(n).padStart(2, "0");
/** Local calendar day as YYYY-MM-DD (not UTC). */
export const localYmd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const plusDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

export const DATE_PRESETS = [
    { value: "", label: "Any time" },
    { value: "overdue", label: "Overdue" },
    { value: "today", label: "Today" },
    { value: "tomorrow", label: "Tomorrow" },
    { value: "this_week", label: "This week" },
    { value: "next_7", label: "Next 7 days" },
    { value: "this_month", label: "This month" },
    { value: "none", label: "No due date" },
    { value: "custom", label: "Custom" },
];

/** A date preset (+ custom from/to) → list query params { dueFrom, dueTo, noDue, quick }. */
export const dateParams = (preset, from = "", to = "", now = new Date()) => {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    switch (preset) {
        case "overdue":
            return { quick: "overdue" };
        case "today":
            return { dueFrom: localYmd(today), dueTo: localYmd(today) };
        case "tomorrow":
            return { dueFrom: localYmd(plusDays(today, 1)), dueTo: localYmd(plusDays(today, 1)) };
        case "this_week": {
            const monday = plusDays(today, -((today.getDay() + 6) % 7));
            return { dueFrom: localYmd(monday), dueTo: localYmd(plusDays(monday, 6)) };
        }
        case "next_7":
            return { dueFrom: localYmd(today), dueTo: localYmd(plusDays(today, 6)) };
        case "this_month":
            return { dueFrom: localYmd(new Date(today.getFullYear(), today.getMonth(), 1)), dueTo: localYmd(new Date(today.getFullYear(), today.getMonth() + 1, 0)) };
        case "none":
            return { noDue: "1" };
        case "custom":
            return { dueFrom: from || undefined, dueTo: to || undefined };
        default:
            return {};
    }
};

const shortDay = (ymd) => (ymd ? new Date(`${ymd}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "");
export const dateFilterLabel = (preset, from, to) => {
    if (!preset) return "";
    if (preset !== "custom") return DATE_PRESETS.find((p) => p.value === preset)?.label || "";
    if (from && to) return from === to ? shortDay(from) : `${shortDay(from)} – ${shortDay(to)}`;
    if (from) return `From ${shortDay(from)}`;
    if (to) return `Until ${shortDay(to)}`;
    return "";
};

/** Moving a closed task back to work is a reopen and needs a reason. */
export const isReopen = (task, status) => CLOSED_STATUSES.includes(task?.status) && !CLOSED_STATUSES.includes(status);

export const needsReason = (task, status) => REASON_STATUSES.includes(status) || isReopen(task, status);

export const actionLabel = (task, status) =>
    isReopen(task, status) ? "Reopen" : STATUS_ACTIONS[status] || STATUS_LABELS[status] || status;

const dayKey = (d) => d.toISOString().slice(0, 10);

/** "Due Fri 4 Dec" / "Due today" / "Overdue · Mon 30 Nov", with a time when one is set. */
export const dueLabel = (task) => {
    if (!task?.dueDate && !task?.dueAt) return "";
    const raw = task.dueDate ? String(task.dueDate).slice(0, 10) : null;
    // dueDate is a calendar day stored at midnight UTC: read it as that day, not in local time.
    const day = raw ? new Date(`${raw}T12:00:00Z`) : new Date(task.dueAt);
    if (Number.isNaN(day.getTime())) return "";
    const key = raw || dayKey(day);
    const now = new Date();
    const todayKey = dayKey(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
    const tomorrow = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + 1));
    let text;
    if (key === todayKey) text = "today";
    else if (key === dayKey(tomorrow)) text = "tomorrow";
    else text = day.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
    if (task.dueTime) text += ` ${task.dueTime}`;
    return task.isOverdue ? `Overdue · ${text}` : `Due ${text}`;
};

export const dateTimeLabel = (value) => {
    const d = value ? new Date(value) : null;
    if (!d || Number.isNaN(d.getTime())) return "";
    return d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

export const assigneeNames = (task) => {
    const list = task?.assignees?.length ? task.assignees : task?.assignedTo ? [task.assignedTo] : [];
    return list.map((a) => a?.employeeName || a?.name || "").filter(Boolean);
};

/** Short "Rahul, Priya +2". */
export const assigneeSummary = (task, max = 2) => {
    const names = assigneeNames(task);
    if (!names.length) return "";
    return names.length > max ? `${names.slice(0, max).join(", ")} +${names.length - max}` : names.join(", ");
};

/** Unique key per user action, so a retried request never creates a second task or comment. */
export const newIdempotencyKey = () => {
    try {
        if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    } catch {
        // fall through
    }
    return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};

export const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;

/** Reads a File as base64 (without the data: prefix). */
export const fileToBase64 = (file) =>
    new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const result = String(reader.result || "");
            resolve(result.slice(result.indexOf(",") + 1));
        };
        reader.onerror = () => reject(reader.error || new Error("Could not read the file"));
        reader.readAsDataURL(file);
    });

export const formatBytes = (n) => {
    const size = Number(n) || 0;
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

const MANAGER_ROLES = ["owner", "branch_head", "team_lead"];

/** Owner, branch head, team lead, or anyone the server lets assign to others. */
export const isManagerAccess = (access) => Boolean(access && (MANAGER_ROLES.includes(access.role) || access.canAssignOthers));

/** Today's date as YYYY-MM-DD in the device's time zone (for date inputs). */
export const todayInput = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
