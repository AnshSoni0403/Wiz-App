/**
 * Cards of the Sales chat, also shown in Ask Wizz: a change Wizz made (with Undo), and something it only prepared
 * (nothing happens until the person taps its button). Owner rule: "last send and start is always user click".
 */
import { Alert, Badge, Button, Card, Group, Text, ThemeIcon } from "@mantine/core";
import { IconAlertTriangle, IconArrowBackUp, IconArrowUpRight, IconHandClick, IconPencil } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as api from "../../api/sales.api";
import { friendlyMessage } from "../../utils/errors";
import "../../styles/sales.css";

/** A chat link ("/wizz/sales?campaign=<id>", "/wizz/sales/email?campaign=<id>&…") → the app's own screen. */
export const appPathOf = (to) => {
    if (typeof to !== "string" || !to.startsWith("/wizz/")) return "/sales";
    const q = to.indexOf("?");
    const campaign = q >= 0 ? new URLSearchParams(to.slice(q + 1)).get("campaign") : "";
    return /^[a-f\d]{24}$/i.test(campaign || "") ? `/sales/${campaign}` : "/sales";
};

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
export function ChangeCard({ card, busy, onUndo }) {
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
export function ActionCard({ card, busy, onConfirm, onCancel, onOpen }) {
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
                    {card.link?.url ? (
                        // A connected app's result (the sent email, the Calendar event, the Meet link): opens outside the app.
                        <Group justify="flex-end" mt={8}>
                            <Button component="a" href={card.link.url} target="_blank" rel="noopener noreferrer" size="compact-sm" variant="light" rightSection={<IconArrowUpRight size={15} />}>
                                {card.link.label || "Open"}
                            </Button>
                        </Group>
                    ) : card.link ? (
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

/** One Sales card or link under an Ask Wizz reply. It keeps its own state: Ask Wizz holds only what the server sent. */
export function AskSalesCard({ card: initial }) {
    const navigate = useNavigate();
    const [card, setCard] = useState(initial);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => setCard(initial), [initial]);
    const onOpen = (to) => navigate(appPathOf(to));

    if (card.type === "link") {
        return (
            <Button variant="light" size="compact-sm" className="sales-link" rightSection={<IconArrowUpRight size={15} />} onClick={() => onOpen(card.to)}>
                {card.label}
            </Button>
        );
    }
    const act = (fn) => async () => {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
            const data = await fn(card.id);
            if (data?.card) setCard((cur) => ({ ...cur, ...data.card }));
            else if (data?.ok === false && data.message) setError(data.message);
        } catch (err) {
            setError(friendlyMessage(err));
        } finally {
            setBusy(false);
        }
    };
    return (
        <>
            {card.kind === "change" ? (
                <ChangeCard card={card} busy={busy} onUndo={act(api.undoSalesChatChange)} />
            ) : (
                <ActionCard card={card} busy={busy} onConfirm={act(api.confirmSalesChatAction)} onCancel={act(api.cancelSalesChatAction)} onOpen={onOpen} />
            )}
            {error ? (
                <Alert color="red" p="xs" mt={6} icon={<IconAlertTriangle size={16} />} role="alert">
                    {error}
                </Alert>
            ) : null}
        </>
    );
}
