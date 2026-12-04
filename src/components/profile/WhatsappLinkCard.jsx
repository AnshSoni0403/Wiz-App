import { Alert, Badge, Button, Code, CopyButton, Drawer, Group, Modal, Paper, Stack, Text, ThemeIcon } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { useCallback, useEffect, useState } from "react";
import Icon from "../Icon";
import SettingsRow from "./SettingsRow";
import { useAuth } from "../../context/AuthContext";
import { createWhatsappCode, unlinkWhatsapp } from "../../api/wizz.api";
import { friendlyMessage } from "../../utils/errors";
import { countdown } from "../../utils/format";

const POLL_MS = 5000;
const NUMBER_RE = /^[1-9]\d{7,14}$/;

/**
 * WhatsApp settings row + sheet, like Telegram. POST /wizz/me/whatsapp-code returns a single-use code the user
 * sends to the Wizz WhatsApp number as "@wizz link <CODE>" (in a direct chat only: the backend refuses a code sent in a group). While the
 * code is valid we re-check /wizz/me to detect the link. Shown only while the server has WhatsApp switched on
 * (it then reports whatsappBotNumber) or when the member is already linked.
 */
const WhatsappLinkCard = () => {
    const { wizz, refreshWizz } = useAuth();
    const desktop = useMediaQuery("(min-width: 768px)");
    const linked = Boolean(wizz?.member?.whatsapp?.linked);
    const phoneTail = wizz?.member?.whatsapp?.phoneTail;
    const botNumber = NUMBER_RE.test(String(wizz?.whatsappBotNumber || "")) ? wizz.whatsappBotNumber : "";

    const [open, setOpen] = useState(false);
    const [code, setCode] = useState(null); // { code, expiresAt }
    const [now, setNow] = useState(Date.now());
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [confirmUnlink, setConfirmUnlink] = useState(false);

    const expiresAt = code ? new Date(code.expiresAt).getTime() : 0;
    const msLeft = code ? expiresAt - now : 0;
    const expired = Boolean(code) && (!Number.isFinite(msLeft) || msLeft <= 0);
    const message = code ? `@wizz link ${code.code}` : "";
    const chatUrl = botNumber && message ? `https://wa.me/${botNumber}?text=${encodeURIComponent(message)}` : "";

    useEffect(() => {
        if (!code || expired) return undefined;
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, [code, expired]);

    useEffect(() => {
        if (!code || expired || linked) return undefined;
        const id = setInterval(() => {
            if (document.visibilityState === "visible" && navigator.onLine) refreshWizz().catch(() => {});
        }, POLL_MS);
        return () => clearInterval(id);
    }, [code, expired, linked, refreshWizz]);

    useEffect(() => {
        if (linked && code) {
            setCode(null);
            notifications.show({ message: "WhatsApp linked.", color: "teal", icon: <Icon name="check" size={16} /> });
        }
    }, [linked, code]);

    const requestCode = useCallback(async () => {
        setBusy(true);
        setError("");
        try {
            const data = await createWhatsappCode();
            setCode(data);
            setNow(Date.now());
        } catch (err) {
            setError(friendlyMessage(err));
        } finally {
            setBusy(false);
        }
    }, []);

    const unlink = useCallback(async () => {
        setBusy(true);
        setError("");
        try {
            await unlinkWhatsapp();
            await refreshWizz();
            setConfirmUnlink(false);
            notifications.show({ message: "WhatsApp unlinked.", color: "teal", icon: <Icon name="check" size={16} /> });
        } catch (err) {
            setError(friendlyMessage(err));
        } finally {
            setBusy(false);
        }
    }, [refreshWizz]);

    const checkNow = async () => {
        setBusy(true);
        setError("");
        try {
            const me = await refreshWizz();
            if (!me?.member?.whatsapp?.linked) setError("Not linked yet. Send the message from your WhatsApp, then check again.");
        } catch (err) {
            setError(friendlyMessage(err));
        } finally {
            setBusy(false);
        }
    };

    const close = () => {
        setOpen(false);
        setConfirmUnlink(false);
        setError("");
    };

    if (!botNumber && !linked) return null;

    const content = (
        <Stack gap="md">
            {linked ? (
                <>
                    <Group gap="sm" wrap="nowrap">
                        <ThemeIcon size={40} radius="xl" variant="light" color="teal">
                            <Icon name="check" size={20} />
                        </ThemeIcon>
                        <div>
                            <Text fw={600} size="sm">
                                Linked{phoneTail ? ` (number ending ${phoneTail})` : ""}
                            </Text>
                            <Text size="xs" c="dimmed">
                                Message Wizz directly, or write @wizz in a WhatsApp group where Wizz is registered.
                            </Text>
                        </div>
                    </Group>
                    {confirmUnlink ? (
                        <Alert color="red" icon={<Icon name="alert" size={16} />}>
                            <Text size="sm">You won't be able to use Wizz from WhatsApp until you link again.</Text>
                            <Group gap="xs" mt="sm">
                                <Button size="xs" color="red" loading={busy} onClick={unlink}>
                                    Unlink
                                </Button>
                                <Button size="xs" variant="subtle" color="gray" onClick={() => setConfirmUnlink(false)}>
                                    Keep linked
                                </Button>
                            </Group>
                        </Alert>
                    ) : (
                        <Button variant="light" color="red" onClick={() => setConfirmUnlink(true)} fullWidth>
                            Unlink WhatsApp
                        </Button>
                    )}
                </>
            ) : code && !expired ? (
                <>
                    <Text size="sm">
                        From your own WhatsApp, send this message in a private chat with the Wizz number (not in a group){botNumber ? <> (+{botNumber})</> : null}:
                    </Text>
                    <Paper withBorder p="sm" radius="md" bg="var(--brand-soft)">
                        <Group justify="space-between" wrap="nowrap">
                            <Code fz="lg" fw={700} bg="transparent">
                                {message}
                            </Code>
                            <CopyButton value={message} timeout={2000}>
                                {({ copied, copy }) => (
                                    <Button size="xs" variant={copied ? "light" : "filled"} color={copied ? "teal" : "gold"} onClick={copy} leftSection={<Icon name={copied ? "check" : "copy"} size={14} />}>
                                        {copied ? "Copied" : "Copy"}
                                    </Button>
                                )}
                            </CopyButton>
                        </Group>
                    </Paper>
                    <Group gap={6}>
                        <Icon name="clock" size={14} />
                        <Text size="xs" c="dimmed">
                            Expires in <b>{countdown(msLeft)}</b> · works once
                        </Text>
                    </Group>
                    <Stack gap="xs">
                        {chatUrl ? (
                            <Button component="a" href={chatUrl} target="_blank" rel="noopener noreferrer" leftSection={<Icon name="message" size={16} />} fullWidth>
                                Open WhatsApp
                            </Button>
                        ) : null}
                        <Button variant="light" onClick={checkNow} loading={busy} fullWidth>
                            I've sent it
                        </Button>
                    </Stack>
                </>
            ) : (
                <>
                    <Text size="sm" c="dimmed">
                        {expired
                            ? "That code has expired. Get a new one to link your WhatsApp number."
                            : "Link your WhatsApp number to ask Wizz, assign tasks and get task updates in WhatsApp groups."}
                    </Text>
                    <Button onClick={requestCode} loading={busy} leftSection={<Icon name="message" size={16} />} fullWidth>
                        {expired ? "Get a new code" : "Get a link code"}
                    </Button>
                </>
            )}
            {error ? (
                <Alert color="red" icon={<Icon name="alert" size={16} />} role="alert" py="xs">
                    {error}
                </Alert>
            ) : null}
        </Stack>
    );

    const title = (
        <Group gap="xs">
            <Icon name="message" size={18} />
            <Text fw={600}>WhatsApp</Text>
        </Group>
    );

    return (
        <>
            <SettingsRow
                icon="message"
                iconColor="teal"
                label="WhatsApp"
                description={linked ? `Linked${phoneTail ? ` (…${phoneTail})` : ""}` : "Use Wizz from WhatsApp"}
                right={
                    <Group gap={4} wrap="nowrap">
                        {linked ? (
                            <Badge color="teal" variant="light">
                                Linked
                            </Badge>
                        ) : null}
                        <Icon name="chevron-right" size={16} className="settings-row__chevron" />
                    </Group>
                }
                onClick={() => setOpen(true)}
                aria-haspopup="dialog"
            />
            {desktop ? (
                <Modal opened={open} onClose={close} title={title} size="sm">
                    {content}
                </Modal>
            ) : (
                <Drawer opened={open} onClose={close} title={title} position="bottom" size="auto" classNames={{ content: "sheet-content" }}>
                    {content}
                </Drawer>
            )}
        </>
    );
};

export default WhatsappLinkCard;
