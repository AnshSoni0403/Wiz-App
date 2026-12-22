import { Alert, Badge, Button, Card, Group, Text, ThemeIcon } from "@mantine/core";
import { IconAlertTriangle, IconArrowUpRight, IconCheck, IconPlugConnected } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { cancelConnectionAction, confirmConnectionAction } from "../../api/connections.api";
import { friendlyMessage } from "../../utils/errors";

/** Sent when the person confirmed a read: the open chat goes on with "Confirmed. Go on." */
export const APP_READ_CONFIRMED = "wizz:app-read-confirmed";

const STATE = {
    pending: { label: "Needs your OK", color: "orange" },
    running: { label: "Working…", color: "blue" },
    done: { label: "Done", color: "teal" },
    failed: { label: "Failed", color: "red" },
    cancelled: { label: "Cancelled", color: "gray" },
    expired: { label: "Expired: ask again", color: "gray" },
};

/**
 * A change Wizz prepared in one of the person's connected apps (send an email from their Gmail, add a Calendar event
 * with Google Meet…): what will happen, Confirm / Cancel, and a link to the result. Nothing happens until Confirm; a
 * second Confirm does nothing (the server claims the card once).
 */
const AppActionCard = ({ action: initial }) => {
    const [card, setCard] = useState(initial);
    const [busy, setBusy] = useState("");
    const [error, setError] = useState(null);

    useEffect(() => setCard(initial), [initial]);
    if (!card?.id) return null;
    const pending = card.state === "pending";
    const state = STATE[card.state] || STATE.expired;

    const act = async (label, work) => {
        setBusy(label);
        setError(null);
        try {
            const data = await work();
            const next = data?.card || (data?.id ? data : null);
            if (next) setCard(next);
            // A read the person confirmed (their own service): the chat goes on so Wizz answers with the result.
            if (next?.read && next.state === "done") window.dispatchEvent(new CustomEvent(APP_READ_CONFIRMED, { detail: { id: next.id } }));
        } catch (err) {
            setError(err);
        } finally {
            setBusy("");
        }
    };

    return (
        <Card className={`task-card task-card--${pending ? "pending" : card.state}`} role="group" aria-label={card.title} padding="sm">
            <Group gap="xs" wrap="nowrap" mb={6}>
                <ThemeIcon variant="light" color="gold" radius="md" size={26}>
                    <IconPlugConnected size={15} stroke={1.75} />
                </ThemeIcon>
                <Text fw={600} size="sm" style={{ flex: 1 }}>
                    {card.title}
                </Text>
                <Badge color={state.color} variant="light">
                    {state.label}
                </Badge>
            </Group>

            {card.lines?.length ? (
                <ul className="app-card__lines">
                    {card.lines.map((line, n) => (
                        <li key={n}>{line}</li>
                    ))}
                </ul>
            ) : null}

            {card.message && card.state === "failed" ? (
                <Text size="xs" c="red" mt={6}>
                    {card.message}
                </Text>
            ) : null}

            {error ? (
                <Alert color="red" mt="xs" p="xs" icon={<IconAlertTriangle size={16} />} role="alert">
                    {friendlyMessage(error)}
                </Alert>
            ) : null}

            {pending ? (
                <>
                    <Text size="xs" c="dimmed" mt={6}>
                        Nothing happens until you tap Confirm.
                    </Text>
                    <Group gap="xs" mt="sm" grow>
                        <Button leftSection={<IconCheck size={16} />} loading={busy === "confirm"} disabled={Boolean(busy) && busy !== "confirm"} onClick={() => act("confirm", () => confirmConnectionAction(card.id))}>
                            {card.confirmLabel || "Confirm"}
                        </Button>
                        <Button variant="default" disabled={Boolean(busy)} loading={busy === "cancel"} onClick={() => act("cancel", () => cancelConnectionAction(card.id))}>
                            Cancel
                        </Button>
                    </Group>
                </>
            ) : null}

            {card.state === "done" && card.link?.url ? (
                <Group justify="flex-end" mt={8}>
                    <Button component="a" href={card.link.url} target="_blank" rel="noopener noreferrer" size="compact-sm" variant="light" rightSection={<IconArrowUpRight size={15} />}>
                        {card.link.label || "Open"}
                    </Button>
                </Group>
            ) : null}
            <span className="sr-only" aria-live="polite">
                {card.state === "done" ? "Done." : card.state === "cancelled" ? "Cancelled." : ""}
            </span>
        </Card>
    );
};

export default AppActionCard;
