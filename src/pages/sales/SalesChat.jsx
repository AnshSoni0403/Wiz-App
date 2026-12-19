/**
 * The Sales chat (Wizz), full screen: ask about any campaign and have Wizz do the work: it reads campaigns, leads,
 * emails and replies, changes settings, writes and edits the emails, chooses mailboxes. Owner rule: "last send and
 * start is always user click", so
 *  - a change Wizz made shows what changed, with Undo;
 *  - starting a lead search, approving emails, starting / resuming / stopping sending, test emails, Safe mode off,
 *    deleting a campaign and Do-not-contact removals only come as a card: nothing happens until the person taps it.
 * One chat per person, kept on the server (the same chat as the Admin's Sales side box). A message is answered in the
 * background: the screen checks every 2 s until the reply is in, so the person can leave and come back.
 *
 * campaignId: the campaign the chat was opened from ("this campaign" then means it), or "" for any campaign.
 */
import { ActionIcon, Alert, Avatar, Badge, Button, Card, Group, Skeleton, Stack, Text, ThemeIcon, Tooltip } from "@mantine/core";
import { IconAlertTriangle, IconArrowBackUp, IconArrowUpRight, IconEdit, IconHandClick, IconPencil } from "@tabler/icons-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import * as api from "../../api/sales.api";
import markUrl from "../../assets/images/marwiz-mark.png";
import Markdown from "../../components/Markdown";
import TopBar from "../../components/TopBar";
import Composer from "../../components/knowledge/Composer";
import { friendlyMessage, toApiError } from "../../utils/errors";
import "../../styles/chat.css";
import "../../styles/sales.css";

const POLL_MS = 2000;
const SUGGESTIONS = {
    any: ["How are my campaigns doing?", "Who replied this week?", "Make a campaign for hospitals in Surat", "Which campaign has the most owner emails?"],
    campaign: ["What should I do next for this campaign?", "Write the emails for this campaign", "Who replied?", "Send me a test email"],
};

const timeOf = (at) => {
    const d = new Date(at);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

/** A chat link ("/wizz/sales?campaign=<id>", "/wizz/sales/email?campaign=<id>&…") → the app's own screen. */
const appPathOf = (to) => {
    if (typeof to !== "string" || !to.startsWith("/wizz/")) return "/sales";
    const q = to.indexOf("?");
    const campaign = q >= 0 ? new URLSearchParams(to.slice(q + 1)).get("campaign") : "";
    return /^[a-f\d]{24}$/i.test(campaign || "") ? `/sales/${campaign}` : "/sales";
};

const WizzAvatar = () => (
    <Avatar src={markUrl} size={26} radius="xl" className="msg__avatar" alt="" aria-hidden="true">
        W
    </Avatar>
);

const CARD_STATE = {
    done: { label: "Done", color: "teal" },
    failed: { label: "Failed", color: "red" },
    cancelled: { label: "Cancelled", color: "gray" },
    expired: { label: "Expired: ask again", color: "gray" },
    undone: { label: "Undone", color: "gray" },
    running: { label: "Working…", color: "blue" },
    pending: { label: "Needs your tap", color: "orange" },
};

/** A change Wizz made: what changed (old → new) and Undo while it can still be undone. */
function ChangeCard({ card, busy, onUndo }) {
    const state = card.state === "done" ? { label: "Saved", color: "teal" } : CARD_STATE[card.state] || CARD_STATE.expired;
    return (
        <Card className={`task-card sales-card${card.state === "undone" ? " sales-card--muted" : ""}`} padding="sm" role="group" aria-label={card.title}>
            <Group gap="xs" wrap="nowrap" mb={6}>
                <ThemeIcon variant="light" color="gold" radius="md" size={26}>
                    <IconPencil size={15} stroke={1.75} />
                </ThemeIcon>
                <Text fw={600} size="sm" style={{ flex: 1 }}>
                    {card.title}
                </Text>
                <Badge color={state.color} variant="light">
                    {state.label}
                </Badge>
            </Group>
            {card.items?.length ? (
                <ul className="sales-card__items">
                    {card.items.map((item, n) => (
                        <li key={`${item.label}-${n}`}>
                            <Text size="xs" c="dimmed">
                                {item.label}
                            </Text>
                            {item.from || item.to ? (
                                <Text size="sm">
                                    {item.from ? (
                                        <>
                                            <span className="sales-card__old">{item.from}</span> →{" "}
                                        </>
                                    ) : null}
                                    <strong>{item.to}</strong>
                                </Text>
                            ) : null}
                        </li>
                    ))}
                </ul>
            ) : null}
            {card.message && /^Undo failed/.test(card.message) ? (
                <Text size="xs" c="red" mt={6}>
                    {card.message}
                </Text>
            ) : null}
            {card.canUndo ? (
                <Group justify="flex-end" mt={8}>
                    <Button size="compact-sm" variant="light" color="gray" leftSection={<IconArrowBackUp size={15} />} loading={busy} onClick={() => onUndo(card)}>
                        Undo
                    </Button>
                </Group>
            ) : null}
        </Card>
    );
}

/** Something Wizz only prepared: nothing happens until the person taps its button. */
function ActionCard({ card, busy, onConfirm, onCancel, onOpen }) {
    const pending = card.state === "pending";
    const state = CARD_STATE[card.state] || { label: card.message || card.state, color: "gray" };
    return (
        <Card className={`task-card sales-card${pending ? " task-card--pending" : ""}${card.danger ? " sales-card--danger" : ""}`} padding="sm" role="group" aria-label={card.title}>
            <Group gap="xs" wrap="nowrap" mb={6}>
                <ThemeIcon variant="light" color={card.danger ? "red" : "gold"} radius="md" size={26}>
                    {card.danger ? <IconAlertTriangle size={15} stroke={1.75} /> : <IconHandClick size={15} stroke={1.75} />}
                </ThemeIcon>
                <Text fw={600} size="sm" style={{ flex: 1 }}>
                    {card.title}
                </Text>
                <Badge color={state.color} variant="light">
                    {state.label}
                </Badge>
            </Group>
            {card.lines?.length ? (
                <ul className="sales-card__lines">
                    {card.lines.map((line, n) => (
                        <li key={n}>{line}</li>
                    ))}
                </ul>
            ) : null}
            {pending ? (
                <>
                    <Text size="xs" c="dimmed" mt={6}>
                        Nothing happens until you tap it.
                    </Text>
                    <Group justify="flex-end" gap="xs" mt={8}>
                        <Button size="compact-sm" variant="subtle" color="gray" onClick={() => onCancel(card)} disabled={busy}>
                            Cancel
                        </Button>
                        <Button size="compact-sm" color={card.danger ? "red" : undefined} loading={busy} onClick={() => onConfirm(card)}>
                            {card.confirmLabel || "Confirm"}
                        </Button>
                    </Group>
                </>
            ) : (
                <>
                    {card.message && !["done", "cancelled", "expired"].includes(card.state) ? (
                        <Text size="xs" c={card.state === "failed" ? "red" : "dimmed"} mt={6}>
                            {card.message}
                        </Text>
                    ) : null}
                    {card.link ? (
                        <Group justify="flex-end" mt={8}>
                            <Button size="compact-sm" variant="light" rightSection={<IconArrowUpRight size={15} />} onClick={() => onOpen(card.link.to)}>
                                {card.link.label}
                            </Button>
                        </Group>
                    ) : null}
                </>
            )}
        </Card>
    );
}

function Message({ m, busyCard, onUndo, onConfirm, onCancel, onOpen }) {
    if (m.role === "user") {
        return (
            <div className="msg msg--user">
                <div className="bubble bubble--user">{m.text}</div>
                {m.at ? <span className="sales-time">{timeOf(m.at)}</span> : null}
            </div>
        );
    }
    return (
        <div className="msg msg--assistant">
            <WizzAvatar />
            <div className="msg__body">
                {m.failed ? (
                    <Alert color="red" p="xs" icon={<IconAlertTriangle size={16} />}>
                        {m.text}
                    </Alert>
                ) : m.text ? (
                    <Markdown text={m.text} />
                ) : null}
                {(m.cards || []).map((c, n) =>
                    c.type === "link" ? (
                        <Button key={`l${n}`} variant="light" size="compact-sm" className="sales-link" rightSection={<IconArrowUpRight size={15} />} onClick={() => onOpen(c.to)}>
                            {c.label}
                        </Button>
                    ) : c.kind === "action" ? (
                        <ActionCard key={c.id} card={c} busy={busyCard === c.id} onConfirm={onConfirm} onCancel={onCancel} onOpen={onOpen} />
                    ) : (
                        <ChangeCard key={c.id} card={c} busy={busyCard === c.id} onUndo={onUndo} />
                    )
                )}
                {m.at ? <span className="sales-time">{timeOf(m.at)}</span> : null}
            </div>
        </div>
    );
}

export default function SalesChat({ campaignId = "" }) {
    const navigate = useNavigate();
    const location = useLocation();
    const [chat, setChat] = useState(null); // { messages, running }
    const [loadError, setLoadError] = useState(null);
    const [sending, setSending] = useState("");
    const [error, setError] = useState("");
    const [busyCard, setBusyCard] = useState("");
    const [campaignName, setCampaignName] = useState("");
    const scrollRef = useRef(null);
    const composerRef = useRef(null);

    const running = Boolean(chat?.running);
    const busy = Boolean(sending) || running;
    const messages = chat?.messages || [];
    const page = { area: "email", campaignId, view: "app" };

    const load = useCallback(async (signal) => {
        try {
            const data = await api.getSalesChat(signal);
            setChat(data);
            setLoadError(null);
            return data;
        } catch (err) {
            if (toApiError(err).kind !== "cancelled") setLoadError(err);
            return null;
        }
    }, []);

    useEffect(() => {
        const abort = new AbortController();
        void load(abort.signal);
        return () => abort.abort();
    }, [load]);

    // The campaign the chat is about, for the header.
    useEffect(() => {
        if (!campaignId) {
            setCampaignName("");
            return undefined;
        }
        const abort = new AbortController();
        api.getSalesCampaign(campaignId, abort.signal)
            .then((data) => setCampaignName(data?.campaign?.name || ""))
            .catch(() => setCampaignName(""));
        return () => abort.abort();
    }, [campaignId]);

    // A question handed over from another screen (e.g. "Who replied?") waits in the composer: the person sends it.
    useEffect(() => {
        const prefill = location.state?.prefill;
        if (typeof prefill === "string" && prefill) composerRef.current?.setText(prefill);
    }, [location.state]);

    // While Wizz works on a message: check every 2 s until the reply is in.
    useEffect(() => {
        if (!running) return undefined;
        let stop = false;
        const timer = window.setInterval(async () => {
            if (!stop) await load();
        }, POLL_MS);
        return () => {
            stop = true;
            window.clearInterval(timer);
        };
    }, [running, load]);

    // Keep the newest message in view.
    useEffect(() => {
        const el = scrollRef.current;
        if (el) el.scrollTop = el.scrollHeight;
    }, [messages.length, sending, running, chat?.running?.step]);

    const send = async (text) => {
        const message = String(text || "").trim();
        if (!message || busy) return;
        setError("");
        setSending(message);
        try {
            setChat(await api.sendSalesChatMessage(message, page));
        } catch (err) {
            composerRef.current?.setText(message);
            setError(toApiError(err).code === "BUSY" ? "Wizz is still answering your last message. Send this one when its reply is in." : friendlyMessage(err));
            void load();
        } finally {
            setSending("");
        }
    };

    const replaceCard = (card) =>
        setChat((cur) => (cur ? { ...cur, messages: cur.messages.map((m) => ({ ...m, cards: (m.cards || []).map((c) => (c.id === card.id ? { ...c, ...card } : c)) })) } : cur));

    const cardCall = async (card, fn) => {
        if (busyCard) return;
        setBusyCard(card.id);
        setError("");
        try {
            const data = await fn(card.id);
            if (data?.card) replaceCard(data.card);
            if (data?.ok === false && data.message) setError(data.message);
        } catch (err) {
            setError(friendlyMessage(err));
            void load();
        } finally {
            setBusyCard("");
        }
    };
    const onConfirm = (card) => cardCall(card, api.confirmSalesChatAction);
    const onCancel = (card) => cardCall(card, api.cancelSalesChatAction);
    const onUndo = (card) => cardCall(card, api.undoSalesChatChange);
    const onOpen = (to) => navigate(appPathOf(to));

    const newChat = async () => {
        if (busy) return;
        setError("");
        try {
            setChat(await api.clearSalesChat());
        } catch (err) {
            setError(friendlyMessage(err));
        }
    };

    const suggestions = SUGGESTIONS[campaignId ? "campaign" : "any"];
    return (
        <div className="page page--chat sales-chat">
            <TopBar title="Sales chat" subtitle={campaignId ? campaignName || "This campaign" : "Any campaign"} back={campaignId ? `/sales/${campaignId}` : "/sales"} bell={false}>
                <Tooltip label="New chat">
                    <ActionIcon onClick={newChat} aria-label="New chat" color="dark" variant="subtle" disabled={busy || !messages.length}>
                        <IconEdit size={20} stroke={1.75} />
                    </ActionIcon>
                </Tooltip>
            </TopBar>

            <div className="chat-scroll" ref={scrollRef}>
                <div className="chat-thread">
                    {!chat && !loadError ? (
                        <Stack gap="md" aria-label="Loading the chat" aria-busy="true">
                            <Skeleton height={38} width="62%" ml="auto" radius="lg" />
                            <Skeleton height={60} radius="lg" />
                        </Stack>
                    ) : null}
                    {loadError && !chat ? (
                        <Alert color="red" icon={<IconAlertTriangle size={18} />} title="The chat did not load">
                            {friendlyMessage(loadError)}
                            <Group mt="xs">
                                <Button size="compact-sm" variant="light" color="red" onClick={() => void load()}>
                                    Try again
                                </Button>
                            </Group>
                        </Alert>
                    ) : null}
                    {chat && !messages.length && !sending ? (
                        <div className="welcome sales-welcome">
                            <ThemeIcon variant="light" radius="xl" size={52}>
                                <IconHandClick size={26} stroke={1.5} />
                            </ThemeIcon>
                            <Text fw={600} mt="xs">
                                What should I do?
                            </Text>
                            <Text size="sm" c="dimmed" ta="center" maw={320}>
                                Ask about {campaignId ? "this campaign" : "any campaign"}, its leads, emails or replies. I can change settings, write and edit the emails and choose
                                mailboxes. Starting a search, approving and sending always wait for your tap.
                            </Text>
                        </div>
                    ) : null}
                    {messages.map((m) => (
                        <Message key={m.id} m={m} busyCard={busyCard} onUndo={onUndo} onConfirm={onConfirm} onCancel={onCancel} onOpen={onOpen} />
                    ))}
                    {sending ? <Message m={{ id: "sending", role: "user", text: sending }} /> : null}
                    {busy ? (
                        <div className="msg msg--assistant" aria-live="polite">
                            <WizzAvatar />
                            <div className="msg__body msg__body--typing">
                                <span className="typing" aria-hidden="true">
                                    <i />
                                    <i />
                                    <i />
                                </span>
                                <Text size="xs" c="dimmed">
                                    {chat?.running?.step && chat.running.step !== "Thinking" ? `${chat.running.step}…` : "Wizz is working…"}
                                </Text>
                            </div>
                        </div>
                    ) : null}
                </div>
            </div>

            <div className="chat-footer">
                {error ? (
                    <Alert color="red" p="xs" mb={6} icon={<IconAlertTriangle size={16} />} withCloseButton closeButtonLabel="Dismiss" onClose={() => setError("")}>
                        {error}
                    </Alert>
                ) : null}
                {chat && !messages.length ? (
                    <div className="sales-suggest" role="group" aria-label="Suggestions">
                        {suggestions.map((s) => (
                            <Button key={s} size="compact-md" variant="default" radius="xl" fw={500} onClick={() => send(s)} disabled={busy}>
                                {s}
                            </Button>
                        ))}
                    </div>
                ) : null}
                <Composer ref={composerRef} onSend={send} disabled={!chat} busy={busy} placeholder={running ? "Wizz is working on your message…" : "Message Wizz…"} />
                {running ? (
                    <Text size="xs" c="dimmed" ta="center" mt={4}>
                        You can leave this screen: the reply waits here.
                    </Text>
                ) : null}
            </div>
        </div>
    );
}
