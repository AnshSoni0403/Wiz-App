/**
 * Sales Agent: the campaigns (lead search + email outreach), one campaign's numbers, emails and mailboxes, and the Sales
 * chat. Routes: /sales (campaigns), /sales/<campaignId> (one campaign), /sales/chat[?campaign=<id>] (the chat).
 * Reading only here: every change goes through the chat, where a start, an approval or a send waits for the person's tap.
 */
import { Accordion, ActionIcon, Alert, Badge, Button, Card, Group, SegmentedControl, SimpleGrid, Skeleton, Stack, Text, ThemeIcon, UnstyledButton } from "@mantine/core";
import { IconAlertTriangle, IconChevronRight, IconMail, IconMessageChatbot, IconRefresh, IconSend2, IconTargetArrow } from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import * as api from "../../api/sales.api";
import TopBar from "../../components/TopBar";
import { friendlyMessage, toApiError } from "../../utils/errors";
import { relativeTime } from "../../utils/format";
import SalesChat from "./SalesChat";
import "../../styles/proposals.css";
import "../../styles/sales.css";

const REFRESH_MS = 30000;
const PAGE_SIZE = 50;

const OUTREACH_COLORS = { sending: "teal", paused: "orange", stopped: "gray", finished: "blue", draft: "yellow", ready: "gold" };
const outreachColor = (status) => OUTREACH_COLORS[status] || "gray";

/** Lead search state of a campaign row. */
const leadBadge = (row) => {
    if (row.searching) return { label: "Finding leads…", color: "blue" };
    if (row.leadStatus === "failed") return { label: "Search failed", color: "red" };
    if (row.leadStatus === "paused") return { label: "Search paused", color: "orange" };
    if (row.leadStatus === "stopped") return { label: "Search stopped", color: "gray" };
    return null;
};

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** An email template (HTML) as plain text for reading on the phone; never rendered as HTML. */
const htmlToText = (html) => {
    const marked = String(html || "")
        .replace(/<\s*br\s*\/?>/gi, "\n")
        .replace(/<\s*\/\s*(p|div|li|h[1-6])\s*>/gi, "\n")
        .replace(/<\s*li[^>]*>/gi, "• ");
    const doc = new DOMParser().parseFromString(marked, "text/html");
    return (doc.body.textContent || "").replace(/\n{3,}/g, "\n\n").trim();
};

const dateTime = (value) => {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

// ------------------------------------------------------------------ campaigns

function AskCard({ needsReply }) {
    const navigate = useNavigate();
    return (
        <Stack gap="xs">
            <UnstyledButton component={Link} to="/sales/chat" className="sales-ask">
                <ThemeIcon variant="filled" radius="xl" size={40}>
                    <IconMessageChatbot size={22} stroke={1.75} />
                </ThemeIcon>
                <div className="sales-ask__text">
                    <Text fw={600} size="sm">
                        Ask Wizz
                    </Text>
                    <Text size="xs" c="dimmed">
                        Create campaigns, write emails, change settings, check replies
                    </Text>
                </div>
                <IconChevronRight size={18} className="proposal-row__chevron" />
            </UnstyledButton>
            {needsReply > 0 ? (
                <Alert color="orange" p="xs" icon={<IconMail size={16} />}>
                    <Group justify="space-between" gap="xs" wrap="nowrap">
                        <Text size="sm">{plural(needsReply, "reply needs", "replies need")} an answer</Text>
                        <Button size="compact-sm" variant="light" color="orange" onClick={() => navigate("/sales/chat", { state: { prefill: "Who replied and needs an answer?" } })}>
                            Ask Wizz
                        </Button>
                    </Group>
                </Alert>
            ) : null}
        </Stack>
    );
}

function CampaignRow({ row }) {
    const lead = leadBadge(row);
    const o = row.outreach || {};
    const numbers = [
        row.leadsWithEmail ? plural(row.leadsWithEmail, "lead") + " with email" : row.ready ? "No leads with email" : null,
        o.sent ? `${o.sent} sent` : null,
        o.replied ? plural(o.replied, "reply", "replies") : null,
    ].filter(Boolean);
    return (
        <UnstyledButton component={Link} to={`/sales/${row.id}`} className="proposal-row sales-row">
            <ThemeIcon variant="light" radius="md" size={38}>
                <IconTargetArrow size={20} stroke={1.6} />
            </ThemeIcon>
            <div className="proposal-row__text">
                <Text fw={600} size="sm" truncate>
                    {row.name || "Untitled campaign"}
                </Text>
                <Text size="xs" c="dimmed" truncate>
                    {[row.city, row.mine ? "You" : row.createdBy, row.createdAt ? relativeTime(row.createdAt) : null].filter(Boolean).join(" · ")}
                </Text>
                {numbers.length ? (
                    <Text size="xs" truncate className="sales-row__numbers">
                        {numbers.join(" · ")}
                    </Text>
                ) : null}
            </div>
            <Stack gap={4} align="flex-end">
                {lead ? <Badge color={lead.color} variant="light">{lead.label}</Badge> : null}
                {o.status && o.status !== "not_started" ? (
                    <Badge color={outreachColor(o.status)} variant="light">
                        {o.label || o.status}
                    </Badge>
                ) : null}
            </Stack>
            <IconChevronRight size={16} className="proposal-row__chevron" />
        </UnstyledButton>
    );
}

function CampaignList() {
    const [data, setData] = useState(null);
    const [summary, setSummary] = useState(null);
    const [problem, setProblem] = useState(null);
    const [filter, setFilter] = useState("all");
    const [limit, setLimit] = useState(PAGE_SIZE);
    const [reload, setReload] = useState(0);

    useEffect(() => {
        const abort = new AbortController();
        const fetchAll = async () => {
            try {
                const [list, inbox] = await Promise.all([api.listSalesCampaigns({ limit }, abort.signal), api.getSalesInboxSummary(abort.signal).catch(() => null)]);
                setData(list);
                setSummary(inbox);
                setProblem(null);
            } catch (err) {
                if (toApiError(err).kind !== "cancelled") setProblem(err);
            }
        };
        void fetchAll();
        // Lead searches and sending move on by themselves: refresh now and then while the screen is open.
        const timer = window.setInterval(fetchAll, REFRESH_MS);
        return () => {
            abort.abort();
            window.clearInterval(timer);
        };
    }, [reload, limit]);

    const rows = useMemo(() => {
        const all = data?.rows || [];
        if (filter === "mine") return all.filter((r) => r.mine);
        if (filter === "sending") return all.filter((r) => ["sending", "paused"].includes(r.outreach?.status) || r.searching);
        return all;
    }, [data, filter]);

    return (
        <div className="page sales-page">
            <TopBar title="Sales">
                <ActionIcon onClick={() => setReload((v) => v + 1)} aria-label="Reload campaigns" color="dark" disabled={!data && !problem}>
                    <IconRefresh size={19} stroke={1.75} />
                </ActionIcon>
            </TopBar>
            <div className="page__body" aria-busy={!data}>
                <Stack gap="sm">
                    <AskCard needsReply={summary?.needsReply || 0} />
                    {problem ? (
                        <Alert color="red" icon={<IconAlertTriangle size={18} />} role="alert">
                            <Group justify="space-between" gap="xs">
                                <Text size="sm">{friendlyMessage(problem)}</Text>
                                <Button size="compact-sm" variant="light" color="red" onClick={() => setReload((v) => v + 1)}>
                                    Reload
                                </Button>
                            </Group>
                        </Alert>
                    ) : null}
                    <SegmentedControl
                        aria-label="Which campaigns"
                        value={filter}
                        onChange={setFilter}
                        size="sm"
                        data={[
                            { value: "all", label: "All" },
                            { value: "mine", label: "Mine" },
                            { value: "sending", label: "Active" },
                        ]}
                    />
                    {!data && !problem ? (
                        <Stack gap="xs" role="status" aria-label="Loading campaigns">
                            {[1, 2, 3, 4].map((k) => (
                                <Skeleton key={k} height={70} radius="lg" />
                            ))}
                        </Stack>
                    ) : null}
                    {data && !rows.length ? (
                        <Stack align="center" gap="xs" py={40}>
                            <ThemeIcon variant="light" radius="xl" size={52}>
                                <IconTargetArrow size={26} stroke={1.5} />
                            </ThemeIcon>
                            <Text fw={600}>{filter === "all" ? "No campaigns yet" : "Nothing here"}</Text>
                            <Text size="sm" c="dimmed" ta="center" maw={290}>
                                {filter === "all" ? "Ask Wizz to make one, for example “Make a campaign for hospitals in Surat”." : "Try All to see every campaign."}
                            </Text>
                        </Stack>
                    ) : null}
                    {rows.length ? (
                        <Stack gap="xs">
                            {rows.map((row) => (
                                <CampaignRow key={row.id} row={row} />
                            ))}
                        </Stack>
                    ) : null}
                    {data && data.total > (data.rows || []).length ? (
                        <Button variant="subtle" onClick={() => setLimit((n) => n + PAGE_SIZE)}>
                            Show more ({data.total - data.rows.length} more)
                        </Button>
                    ) : null}
                </Stack>
            </div>
        </div>
    );
}

// ------------------------------------------------------------------ one campaign

const Stat = ({ label, value, tone }) => (
    <div className={`sales-stat${tone ? ` sales-stat--${tone}` : ""}`}>
        <Text className="sales-stat__value">{value}</Text>
        <Text size="xs" c="dimmed">
            {label}
        </Text>
    </div>
);

function CampaignView({ campaignId }) {
    const [data, setData] = useState(null);
    const [problem, setProblem] = useState(null);
    const [reload, setReload] = useState(0);

    const fetchOne = useCallback(
        async (signal) => {
            try {
                setData(await api.getSalesCampaign(campaignId, signal));
                setProblem(null);
            } catch (err) {
                if (toApiError(err).kind !== "cancelled") setProblem(err);
            }
        },
        [campaignId]
    );
    useEffect(() => {
        const abort = new AbortController();
        void fetchOne(abort.signal);
        const timer = window.setInterval(() => fetchOne(abort.signal), REFRESH_MS);
        return () => {
            abort.abort();
            window.clearInterval(timer);
        };
    }, [fetchOne, reload]);

    const c = data?.campaign || {};
    const o = data?.outreach || {};
    const counts = o.counts || {};
    const steps = data?.sequence?.steps || [];
    const mailboxes = (data?.mailboxes || []).filter((m) => m.selected);
    const missing = toApiError(problem || {}).status === 404;

    return (
        <div className="page sales-page">
            <TopBar title={c.name || "Campaign"} subtitle={c.city || null} back="/sales">
                <ActionIcon onClick={() => setReload((v) => v + 1)} aria-label="Reload campaign" color="dark">
                    <IconRefresh size={19} stroke={1.75} />
                </ActionIcon>
            </TopBar>
            <div className="page__body sales-campaign" aria-busy={!data}>
                {problem && !missing ? (
                    <Alert color="red" icon={<IconAlertTriangle size={18} />} role="alert" mb="sm">
                        {friendlyMessage(problem)}
                    </Alert>
                ) : null}
                {missing ? (
                    <Stack align="center" gap="xs" py={48}>
                        <Text fw={600}>Campaign unavailable</Text>
                        <Button component={Link} to="/sales" variant="light">
                            Back to campaigns
                        </Button>
                    </Stack>
                ) : !data ? (
                    <Stack gap="sm" role="status" aria-label="Loading the campaign">
                        <Skeleton height={90} radius="lg" />
                        <Skeleton height={140} radius="lg" />
                        <Skeleton height={120} radius="lg" />
                    </Stack>
                ) : (
                    <Stack gap="sm">
                        <Group gap={6}>
                            {c.searching ? (
                                <Badge color="blue" variant="light">
                                    Finding leads…
                                </Badge>
                            ) : null}
                            <Badge color={outreachColor(o.status)} variant="light">
                                {o.label || "Emails not started"}
                            </Badge>
                            {data.sequence ? (
                                <Badge color={data.sequence.status === "approved" ? "teal" : "yellow"} variant="light">
                                    Emails {data.sequence.status === "approved" ? "approved" : "draft"}
                                </Badge>
                            ) : null}
                        </Group>

                        <Card>
                            <SimpleGrid cols={3} spacing="xs" verticalSpacing="sm">
                                <Stat label="Leads with email" value={data.leads?.selected ?? 0} />
                                <Stat label="Addresses" value={data.leads?.addresses ?? 0} />
                                <Stat label="Sent" value={counts.sent ?? 0} />
                                <Stat label="Opened" value={counts.opened ?? 0} />
                                <Stat label="Replied" value={counts.replied ?? 0} tone={counts.replied ? "good" : ""} />
                                <Stat label="Bounced" value={counts.bounced ?? 0} tone={counts.bounced ? "bad" : ""} />
                            </SimpleGrid>
                            {data.live?.nextDueAt ? (
                                <Text size="xs" c="dimmed" mt="sm">
                                    Next email: {dateTime(data.live.nextDueAt)}
                                </Text>
                            ) : null}
                            {o.pause?.message ? (
                                <Text size="xs" c="orange" mt="sm">
                                    {o.pause.message}
                                </Text>
                            ) : null}
                            {data.leads?.excluded ? (
                                <Text size="xs" c="dimmed" mt={4}>
                                    {plural(data.leads.excluded, "company", "companies")} left out of the emails
                                </Text>
                            ) : null}
                        </Card>

                        <Card>
                            <Group gap="xs" mb="xs" wrap="nowrap">
                                <ThemeIcon variant="light" radius="md" size={26}>
                                    <IconMail size={15} stroke={1.75} />
                                </ThemeIcon>
                                <Text fw={600} size="sm" style={{ flex: 1 }}>
                                    Emails
                                </Text>
                            </Group>
                            {steps.length ? (
                                <Accordion variant="separated" radius="md" className="sales-steps">
                                    {steps.map((s) => (
                                        <Accordion.Item key={s.index} value={String(s.index)}>
                                            <Accordion.Control>
                                                <Text size="xs" c="dimmed">
                                                    {s.index === 0 ? "First email" : `Follow-up ${s.index}`} · day {s.day}
                                                </Text>
                                                <Text size="sm" fw={500} lineClamp={1}>
                                                    {s.subject || (s.index > 0 ? "Reply in the same thread" : "No subject")}
                                                </Text>
                                            </Accordion.Control>
                                            <Accordion.Panel>
                                                <Text size="sm" className="sales-step__text">
                                                    {htmlToText(s.html)}
                                                </Text>
                                                {s.attachments?.length ? (
                                                    <Text size="xs" c="dimmed" mt={6}>
                                                        {plural(s.attachments.length, "attachment")}
                                                    </Text>
                                                ) : null}
                                            </Accordion.Panel>
                                        </Accordion.Item>
                                    ))}
                                </Accordion>
                            ) : (
                                <Text size="sm" c="dimmed">
                                    No emails written yet. Ask Wizz to write them.
                                </Text>
                            )}
                            {steps.length ? (
                                <Text size="xs" c="dimmed" mt="xs">
                                    {"{{company}}"}-style words are filled in for each lead when the email goes out.
                                </Text>
                            ) : null}
                        </Card>

                        <Card>
                            <Group gap="xs" mb="xs" wrap="nowrap">
                                <ThemeIcon variant="light" radius="md" size={26}>
                                    <IconSend2 size={15} stroke={1.75} />
                                </ThemeIcon>
                                <Text fw={600} size="sm" style={{ flex: 1 }}>
                                    Sending from
                                </Text>
                            </Group>
                            {mailboxes.length ? (
                                <Stack gap={6}>
                                    {mailboxes.map((m) => (
                                        <div key={m.id} className="sales-mailbox">
                                            <Text size="sm" fw={500} truncate>
                                                {m.fromName ? `${m.fromName} · ` : ""}
                                                {m.email}
                                            </Text>
                                            <Text size="xs" c="dimmed">
                                                {m.warmup?.enabled && !m.warmup?.full ? `Warming up: ${m.warmup.todayCap} a day` : `Up to ${m.limits?.dailyCap ?? "?"} a day`}
                                                {m.health?.state && m.health.state !== "active" ? ` · ${m.health.message || m.health.state}` : ""}
                                            </Text>
                                        </div>
                                    ))}
                                </Stack>
                            ) : (
                                <Text size="sm" c="dimmed">
                                    No mailbox chosen yet.
                                </Text>
                            )}
                        </Card>

                        {o.startedBy || o.startedAt ? (
                            <Text size="xs" c="dimmed" ta="center">
                                {[o.startedAt ? `Started ${dateTime(o.startedAt)}` : null, o.startedBy ? `by ${o.startedBy}` : null].filter(Boolean).join(" ")}
                                {o.stoppedAt ? ` · stopped ${dateTime(o.stoppedAt)}` : ""}
                            </Text>
                        ) : null}
                        <div className="sales-campaign__spacer" />
                    </Stack>
                )}
            </div>
            {data ? (
                <div className="sales-campaign__ask">
                    <Button component={Link} to={`/sales/chat?campaign=${campaignId}`} fullWidth size="md" radius="xl" leftSection={<IconMessageChatbot size={19} />}>
                        Ask Wizz about this campaign
                    </Button>
                </div>
            ) : null}
        </div>
    );
}

// ------------------------------------------------------------------ routes

export default function SalesPage() {
    const { campaignId } = useParams();
    const [search] = useSearchParams();
    if (campaignId === "chat") {
        const about = search.get("campaign") || "";
        return <SalesChat key={about} campaignId={/^[a-f\d]{24}$/i.test(about) ? about : ""} />;
    }
    if (campaignId) return /^[a-f\d]{24}$/i.test(campaignId) ? <CampaignView key={campaignId} campaignId={campaignId} /> : <CampaignList />;
    return <CampaignList />;
}
