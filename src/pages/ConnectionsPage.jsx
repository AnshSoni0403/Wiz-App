import { Alert, Anchor, Badge, Button, Checkbox, Collapse, Group, Loader, Paper, PasswordInput, SegmentedControl, Stack, Switch, Text, TextInput, ThemeIcon } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconAlertTriangle, IconBrandGoogle, IconCalendarEvent, IconChevronDown, IconChevronUp, IconMail, IconBrandGoogleDrive, IconPlugConnected } from "@tabler/icons-react";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import TopBar from "../components/TopBar";
import Icon from "../components/Icon";
import { addOwnService, deleteOwnService, disconnectService, getMyConnections, getServiceTools, startConnect, updateOwnService } from "../api/connections.api";
import { friendlyMessage, toApiError } from "../utils/errors";

/** Why a sign-in did not finish (?connect=error&reason=…, set by the server's callback). Same words as the Admin. */
const RESULT_MESSAGES = {
    denied: "Sign-in was cancelled.",
    scope: "The permissions were not granted. Tap Connect again and keep the boxes ticked on the sign-in page.",
    refresh: "The service did not give a lasting sign-in. Remove “Marwiz Wizz” from your account's third-party apps, then connect again.",
    expired: "The sign-in link expired. Tap Connect again.",
    exchange: "The service refused the sign-in. Try again; if it keeps failing, tell the Wizz owner.",
    service: "The service did not finish the sign-in. Try again.",
    off: "This service was switched off by the Wizz owner.",
};
const PART_ICONS = { calendar: IconCalendarEvent, gmail: IconMail, drive: IconBrandGoogleDrive };
const STATUS = {
    connected: { label: "Connected", color: "teal" },
    reconnect: { label: "Connect again", color: "orange" },
    not_connected: { label: "Not connected", color: "gray" },
    disconnected: { label: "Not connected", color: "gray" },
    pending: { label: "Not connected", color: "gray" },
};

/** What Wizz can do with a connected service: each tool, and whether it runs at once or waits for Confirm. */
const ToolList = ({ serviceKey }) => {
    const [data, setData] = useState(null);
    const [error, setError] = useState(null);
    useEffect(() => {
        const ctrl = new AbortController();
        getServiceTools(serviceKey, { signal: ctrl.signal })
            .then(setData)
            .catch((err) => !ctrl.signal.aborted && setError(err));
        return () => ctrl.abort();
    }, [serviceKey]);
    if (error) return <Alert color="red" p="xs" icon={<IconAlertTriangle size={16} />}>{friendlyMessage(error)}</Alert>;
    if (!data) return <Loader size="sm" />;
    if (!data.parts?.length) return <Text size="sm" c="dimmed">Nothing connected yet.</Text>;
    return (
        <Stack gap="sm">
            {data.parts.map((p) => (
                <div key={p.part}>
                    <Text size="sm" fw={600} mb={4}>{p.label}</Text>
                    <ul className="conn-tools">
                        {p.tools.map((t) => (
                            <li key={t.name}>
                                <Badge size="xs" variant="light" color={t.runs === "read" ? "teal" : "orange"} mr={6}>
                                    {t.runs === "read" ? "Reads" : "After Confirm"}
                                </Badge>
                                <Text span size="sm">{t.title || t.name}</Text>
                            </li>
                        ))}
                    </ul>
                </div>
            ))}
        </Stack>
    );
};

const ServiceCard = ({ service, onChanged }) => {
    const live = service.status === "connected" || service.status === "reconnect";
    const connectedParts = service.parts.filter((p) => p.connected).map((p) => p.key);
    const [parts, setParts] = useState(connectedParts.length ? connectedParts : service.parts.map((p) => p.key));
    const [busy, setBusy] = useState("");
    const [showTools, setShowTools] = useState(false);
    const status = STATUS[service.status] || STATUS.not_connected;
    const google = service.kind === "google";
    const personal = Boolean(service.personal);
    const byKey = personal && service.signIn === "token";
    const [keyOpen, setKeyOpen] = useState(false);
    const [key, setKey] = useState({ token: "", header: service.header || "" });
    const [keyError, setKeyError] = useState("");

    const setTrust = async (trustReads) => {
        setBusy("trust");
        try {
            await updateOwnService(service.key, { trustReads });
            onChanged();
        } catch (err) {
            notifications.show({ message: friendlyMessage(err), color: "red" });
        } finally {
            setBusy("");
        }
    };
    const saveKey = async () => {
        setBusy("key");
        setKeyError("");
        try {
            await updateOwnService(service.key, key);
            notifications.show({ message: "Key saved. Connected.", color: "teal", icon: <Icon name="check" size={16} /> });
            setKeyOpen(false);
            onChanged();
        } catch (err) {
            const e = toApiError(err);
            setKeyError(e.errors?.token || e.errors?.header || friendlyMessage(err));
        } finally {
            setBusy("");
        }
    };
    const remove = async () => {
        if (!window.confirm(`Remove ${service.name}? Its sign-in is deleted.`)) return;
        setBusy("remove");
        try {
            await deleteOwnService(service.key);
            notifications.show({ message: `${service.name} removed.`, color: "teal", icon: <Icon name="check" size={16} /> });
            onChanged();
        } catch (err) {
            notifications.show({ message: friendlyMessage(err), color: "red" });
            setBusy("");
        }
    };

    const connect = async () => {
        setBusy("connect");
        try {
            const { url } = await startConnect(service.key, google ? parts : undefined);
            window.location.assign(url);
        } catch (err) {
            notifications.show({ message: friendlyMessage(err), color: "red" });
            setBusy("");
        }
    };
    const disconnect = async () => {
        if (!window.confirm(`Disconnect ${service.name}? Wizz will stop using it for you.`)) return;
        setBusy("disconnect");
        try {
            await disconnectService(service.key);
            notifications.show({ message: `${service.name} disconnected.`, color: "teal", icon: <Icon name="check" size={16} /> });
            setShowTools(false);
            onChanged();
        } catch (err) {
            notifications.show({ message: friendlyMessage(err), color: "red" });
        } finally {
            setBusy("");
        }
    };

    return (
        <Paper withBorder radius="lg" p="md">
            <Group gap="sm" wrap="nowrap" mb="xs">
                <ThemeIcon size={36} radius="md" variant="outline" color="gold">
                    {google ? <IconBrandGoogle size={19} /> : <IconPlugConnected size={19} />}
                </ThemeIcon>
                <div style={{ flex: 1, minWidth: 0 }}>
                    <Group gap={6}>
                        <Text fw={600}>{service.name}</Text>
                        {personal ? <Badge size="xs" color="blue" variant="light">Only you</Badge> : null}
                    </Group>
                    {(service.account && live) || personal ? (
                        <Text size="xs" c="dimmed" truncate>{service.account || service.host}</Text>
                    ) : null}
                </div>
                <Badge color={status.color} variant="light">{status.label}</Badge>
            </Group>

            {!service.configured ? (
                <Text size="sm" c="dimmed">Your Wizz owner hasn't set this up yet.</Text>
            ) : (
                <>
                    {service.status === "reconnect" ? (
                        <Alert color="orange" p="xs" mb="xs" icon={<IconAlertTriangle size={16} />}>
                            {byKey ? "The service refused your key. Enter a new one." : "Your sign-in needs renewing. Tap Connect again."}
                        </Alert>
                    ) : null}
                    {personal ? (
                        <Stack gap={6} my="xs">
                            <Text size="xs" c="dimmed">
                                {service.trustReads ? "Wizz reads from it at once and asks you before it changes anything." : "Wizz asks you before every call, and the card shows what it will send."}
                            </Text>
                            <Switch size="sm" label="Run reads without asking" description="Only if you trust this service." checked={Boolean(service.trustReads)} disabled={Boolean(busy)} onChange={(e) => setTrust(e.currentTarget.checked)} />
                        </Stack>
                    ) : null}
                    {google ? (
                        <Stack gap={8} my="xs">
                            {service.parts.map((p) => {
                                const PartIcon = PART_ICONS[p.key] || IconPlugConnected;
                                return (
                                    <Checkbox
                                        key={p.key}
                                        checked={parts.includes(p.key)}
                                        onChange={(e) => setParts((cur) => (e.currentTarget.checked ? [...new Set([...cur, p.key])] : cur.filter((k) => k !== p.key)))}
                                        label={
                                            <Group gap={6} wrap="nowrap">
                                                <PartIcon size={16} />
                                                <span>{p.label}</span>
                                                {p.connected ? <Badge size="xs" color="teal" variant="light">On</Badge> : null}
                                            </Group>
                                        }
                                        description={p.about || undefined}
                                    />
                                );
                            })}
                        </Stack>
                    ) : null}
                    <Group gap="xs" mt="sm">
                        {byKey ? (
                            <Button variant={live ? "light" : "filled"} onClick={() => setKeyOpen((v) => !v)} disabled={Boolean(busy)}>
                                {live ? "Replace key" : "Enter key"}
                            </Button>
                        ) : !personal || service.status !== "connected" ? (
                            <Button onClick={connect} loading={busy === "connect"} disabled={Boolean(busy) || (google && !parts.length)}>
                                {service.status === "connected" ? "Update" : service.status === "reconnect" ? "Connect again" : "Connect"}
                            </Button>
                        ) : null}
                        {live ? (
                            <>
                                <Button variant="light" onClick={() => setShowTools((v) => !v)} rightSection={showTools ? <IconChevronUp size={15} /> : <IconChevronDown size={15} />}>
                                    What Wizz can do
                                </Button>
                                {!personal ? (
                                    <Button variant="subtle" color="red" onClick={disconnect} loading={busy === "disconnect"} disabled={Boolean(busy)}>
                                        Disconnect
                                    </Button>
                                ) : null}
                            </>
                        ) : null}
                        {personal ? (
                            <Button variant="subtle" color="red" onClick={remove} loading={busy === "remove"} disabled={Boolean(busy)}>
                                Remove
                            </Button>
                        ) : null}
                    </Group>
                    <Collapse in={keyOpen}>
                        <Stack gap="xs" mt="sm">
                            <PasswordInput label="Key / token" value={key.token} onChange={(e) => setKey((k) => ({ ...k, token: e.currentTarget.value }))} error={keyError || undefined} autoComplete="new-password" />
                            <TextInput label="Header (optional)" placeholder="Authorization: Bearer" value={key.header} onChange={(e) => setKey((k) => ({ ...k, header: e.currentTarget.value }))} />
                            <Button onClick={saveKey} loading={busy === "key"} disabled={!key.token.trim()}>Save key</Button>
                        </Stack>
                    </Collapse>
                    {service.lastError && live ? (
                        <Text size="xs" c="orange.8" mt="xs">Last problem: {service.lastError}</Text>
                    ) : null}
                    <Collapse in={showTools}>
                        <div className="conn-tools__wrap">{showTools ? <ToolList serviceKey={service.key} /> : null}</div>
                    </Collapse>
                </>
            )}
        </Paper>
    );
};

/** Add any MCP server for yourself: its own sign-in page, or a key / token you paste. Only you see it. */
const AddOwnService = ({ onAdded }) => {
    const empty = { name: "", url: "", signIn: "oauth", token: "", header: "" };
    const [open, setOpen] = useState(false);
    const [form, setForm] = useState(empty);
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
    const add = async () => {
        setBusy(true);
        setErrors({});
        try {
            const out = await addOwnService(form);
            if (out?.connected) {
                notifications.show({ message: `${form.name} added and connected.`, color: "teal", icon: <Icon name="check" size={16} /> });
                setForm(empty);
                setOpen(false);
                onAdded();
                return;
            }
            const { url } = await startConnect(out.key);
            window.location.assign(url);
        } catch (err) {
            const e = toApiError(err);
            setErrors(e.errors || {});
            notifications.show({ message: friendlyMessage(err), color: "red" });
            onAdded();
        } finally {
            setBusy(false);
        }
    };
    if (!open) {
        return (
            <Button variant="light" leftSection={<Icon name="plus" size={16} />} onClick={() => setOpen(true)}>
                Add your own service
            </Button>
        );
    }
    const ready = form.name.trim() && form.url.trim() && (form.signIn === "oauth" || form.token.trim());
    return (
        <Paper withBorder radius="lg" p="md">
            <Text fw={600} mb={4}>Add your own service</Text>
            <Text size="xs" c="dimmed" mb="sm">
                Any MCP server you use (its address usually ends in /mcp). Only you see it. Wizz asks you before every call until you say reads are fine.
            </Text>
            <Stack gap="xs">
                <TextInput label="Name" placeholder="Project360" value={form.name} onChange={(e) => set("name", e.currentTarget.value)} error={errors.name} />
                <TextInput label="MCP address" placeholder="https://example.com/mcp" value={form.url} onChange={(e) => set("url", e.currentTarget.value)} error={errors.url} inputMode="url" autoCapitalize="none" />
                <SegmentedControl value={form.signIn} onChange={(v) => set("signIn", v)} data={[{ value: "oauth", label: "Its sign-in page" }, { value: "token", label: "A key I paste" }]} />
                {form.signIn === "token" ? (
                    <>
                        <PasswordInput label="Key / token" value={form.token} onChange={(e) => set("token", e.currentTarget.value)} error={errors.token} autoComplete="new-password" />
                        <TextInput label="Header (optional)" placeholder="Authorization: Bearer" value={form.header} onChange={(e) => set("header", e.currentTarget.value)} error={errors.header} autoCapitalize="none" />
                    </>
                ) : null}
                <Group gap="xs" mt={4}>
                    <Button onClick={add} loading={busy} disabled={!ready}>{form.signIn === "oauth" ? "Add and sign in" : "Add"}</Button>
                    <Anchor component="button" type="button" size="sm" c="dimmed" onClick={() => setOpen(false)}>Cancel</Anchor>
                </Group>
            </Stack>
        </Paper>
    );
};

/**
 * Your connected apps (Profile → Connections): connect your own Google account (Calendar + Meet, Gmail, Drive) or
 * another service so Wizz can read and, after your Confirm, act in it. The connection is yours only.
 */
const ConnectionsPage = () => {
    const [params, setParams] = useSearchParams();
    const [data, setData] = useState(null);
    const [error, setError] = useState(null);

    const load = useCallback(async () => {
        setError(null);
        try {
            setData(await getMyConnections());
        } catch (err) {
            setError(err);
        }
    }, []);
    useEffect(() => {
        void load();
    }, [load]);

    // Back from the sign-in page: show the result once, then clean the address.
    useEffect(() => {
        const result = params.get("connect");
        if (!result) return;
        if (result === "connected") notifications.show({ message: "Connected.", color: "teal", icon: <Icon name="check" size={16} /> });
        else notifications.show({ message: RESULT_MESSAGES[params.get("reason")] || "The sign-in did not complete.", color: "red" });
        setParams({}, { replace: true });
    }, [params, setParams]);

    return (
        <div className="page">
            <TopBar title="Connections" back="/profile" />
            <div className="page__body">
                <Text size="sm" c="dimmed" mb="md">
                    Connect your own accounts so Wizz can use them for you: check your calendar, book meetings with Google Meet, find emails and files.
                    Reading happens straight away; sending an email or creating an event always waits for your Confirm.
                </Text>
                {error ? (
                    <Alert color="red" icon={<IconAlertTriangle size={16} />} mb="md">
                        {friendlyMessage(error)}{" "}
                        <Button size="compact-xs" variant="subtle" onClick={load}>Try again</Button>
                    </Alert>
                ) : null}
                {!data && !error ? <Loader size="sm" /> : null}
                <Stack gap="md">
                    {(data?.services || []).filter((s) => !s.personal).map((s) => (
                        <ServiceCard key={`${s.key}-${s.status}-${(s.parts || []).filter((p) => p.connected).length}`} service={s} onChanged={load} />
                    ))}
                    {data && !data.services?.some((s) => !s.personal) ? <Text size="sm" c="dimmed">No company services are on for your role yet.</Text> : null}
                </Stack>
                {data ? (
                    <>
                        <Text size="xs" fw={600} c="dimmed" tt="uppercase" mt="xl" mb="xs">Your own services</Text>
                        <Stack gap="md">
                            {data.services.filter((s) => s.personal).map((s) => (
                                <ServiceCard key={`${s.key}-${s.status}-${s.trustReads}`} service={s} onChanged={load} />
                            ))}
                            <AddOwnService onAdded={load} />
                        </Stack>
                    </>
                ) : null}
            </div>
        </div>
    );
};

export default ConnectionsPage;
