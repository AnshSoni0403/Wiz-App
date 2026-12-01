import { Alert, Avatar, Badge, Button, Card, Group, Progress, RingProgress, SimpleGrid, Skeleton, Stack, Text, ThemeIcon, Tooltip, UnstyledButton } from "@mantine/core";
import { useEffect, useState } from "react";
import Icon from "../../components/Icon";
import { getWorkload } from "../../api/tasks.api";
import { friendlyMessage, toApiError } from "../../utils/errors";
import { initials } from "../../utils/format";

const TILES = [
    { key: "open", label: "Open", seg: "open", icon: "progress", color: "gold" },
    { key: "overdue", label: "Overdue", seg: "overdue", icon: "alert", color: "red", alert: true },
    { key: "week", label: "Due this week", seg: "open", icon: "due", color: "blue" },
    { key: "followUp", label: "Follow-ups", seg: "followUp", icon: "flag", color: "orange" },
    { key: "blocked", label: "Blocked", seg: "blocked", icon: "blocked", color: "red", alert: true },
    { key: "completed", label: "Done", seg: "done", icon: "done", color: "teal" },
];

/** Load badge (server-computed: free / ok / busy / overloaded). */
const LOAD = {
    free: { label: "Free", color: "teal" },
    ok: { label: "On track", color: "blue" },
    busy: { label: "Busy", color: "orange" },
    overloaded: { label: "Overloaded", color: "red" },
};

const n = (v) => Number(v) || 0;

/** Bar segments (each task once): blocked, in progress, to do, then done this week. Overdue is shown as text. */
const segmentsOf = (p) => {
    const blocked = n(p.blocked);
    const inProgress = n(p.inProgress);
    const todo = Math.max(0, n(p.open) - blocked - inProgress);
    return [
        { key: "blocked", value: blocked, color: "red", label: "blocked" },
        { key: "doing", value: inProgress, color: "blue", label: "in progress" },
        { key: "todo", value: todo, color: "gray.4", label: "to do" },
        { key: "done", value: n(p.completedThisWeek), color: "teal", label: "done this week" },
    ];
};

/** One segmented bar scaled to the busiest person, so rows compare at a glance. */
const LoadBar = ({ person, scale }) => (
    <Progress.Root size={8} radius="xl" mt={6} aria-hidden="true">
        {segmentsOf(person)
            .filter((s) => s.value > 0)
            .map((s) => (
                <Tooltip key={s.key} label={`${s.value} ${s.label}`} withArrow>
                    <Progress.Section value={(s.value / scale) * 100} color={s.color} />
                </Tooltip>
            ))}
    </Progress.Root>
);

const LEGEND = [
    ["red-6", "Blocked"],
    ["blue-6", "In progress"],
    ["gray-4", "To do"],
    ["teal-6", "Done this week"],
];

/** Managers' overview: counts that open the matching list, the week's progress, then each person's workload. */
const TeamOverview = ({ summary, teamId, reloadKey, onOpenList, onOpenPerson }) => {
    const [workload, setWorkload] = useState(null);
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(true);
    const [retry, setRetry] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        setLoading(true);
        setError(null);
        getWorkload({ teamId }, { signal: controller.signal })
            .then((data) => setWorkload(data || { people: [], teams: [] }))
            .catch((err) => {
                if (toApiError(err).kind !== "cancelled") setError(err);
            })
            .finally(() => {
                if (!controller.signal.aborted) setLoading(false);
            });
        return () => controller.abort();
    }, [teamId, reloadKey, retry]);

    const rank = { overloaded: 0, busy: 1, ok: 2, free: 3 };
    const people = (workload?.people || [])
        .slice()
        .sort((a, b) => (rank[a.load] ?? 2) - (rank[b.load] ?? 2) || n(b.overdue) - n(a.overdue) || n(b.open) - n(a.open) || String(a.name).localeCompare(String(b.name)));
    const scale = Math.max(1, ...people.map((p) => n(p.open) + n(p.completedThisWeek)));
    const totals = workload?.totals || null;
    const totalScale = totals ? Math.max(1, n(totals.open) + n(totals.completedThisWeek)) : 1;

    return (
        <Stack gap="md">
            <SimpleGrid cols={{ base: 3, sm: 6 }} spacing="xs">
                {TILES.map((t) => {
                    const value = n(summary?.[t.key]);
                    const hot = t.alert && value > 0;
                    return (
                        <UnstyledButton key={t.key} className={`tk-kpi ${hot ? "tk-kpi--alert" : ""}`} onClick={() => onOpenList(t.seg)} aria-label={`${t.label}: ${summary ? value : "loading"}`}>
                            <ThemeIcon size={26} radius="md" variant="light" color={hot ? "red" : t.color}>
                                <Icon name={t.icon} size={15} />
                            </ThemeIcon>
                            <span className="tk-kpi__value">{summary ? value : <Skeleton height={18} width={24} />}</span>
                            <span className="tk-kpi__label">{t.label}</span>
                        </UnstyledButton>
                    );
                })}
            </SimpleGrid>

            {totals ? (
                <Card padding="md" aria-label={`This week's progress: ${n(totals.progress)}%`}>
                    <Group wrap="nowrap" gap="md">
                        <RingProgress
                            size={76}
                            thickness={8}
                            roundCaps
                            sections={[{ value: n(totals.progress), color: "teal" }]}
                            label={
                                <Text ta="center" fw={700} size="sm">
                                    {n(totals.progress)}%
                                </Text>
                            }
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                            <Text fw={600} size="sm">
                                This week's progress
                            </Text>
                            <Text size="xs" c="dimmed">
                                {n(totals.completedThisWeek)} done · {n(totals.open)} open
                                {n(totals.overdue) ? ` · ${n(totals.overdue)} overdue` : ""}
                            </Text>
                            <Progress.Root size={8} radius="xl" mt={8} aria-hidden="true">
                                {segmentsOf(totals)
                                    .filter((s) => s.value > 0)
                                    .map((s) => (
                                        <Progress.Section key={s.key} value={(s.value / totalScale) * 100} color={s.color} />
                                    ))}
                            </Progress.Root>
                        </div>
                    </Group>
                </Card>
            ) : null}

            <section aria-labelledby="workload-title" aria-busy={loading}>
                <Group justify="space-between" mb={6}>
                    <Text id="workload-title" size="xs" c="dimmed" fw={600} tt="uppercase">
                        Workload
                    </Text>
                    {people.length ? (
                        <Text size="xs" c="dimmed">
                            {people.length} {people.length === 1 ? "person" : "people"}
                        </Text>
                    ) : null}
                </Group>
                {error ? (
                    <Alert color="red" icon={<Icon name="alert" size={16} />}>
                        <Text size="sm">{friendlyMessage(error)}</Text>
                        <Button size="xs" variant="light" color="red" mt={6} onClick={() => setRetry((x) => x + 1)}>
                            Retry
                        </Button>
                    </Alert>
                ) : null}
                {loading ? (
                    <Stack gap={6}>
                        {[0, 1, 2].map((i) => (
                            <Skeleton key={i} height={64} />
                        ))}
                    </Stack>
                ) : null}
                {!loading && !error && !people.length ? (
                    <Text size="sm" c="dimmed">
                        No team members to show yet.
                    </Text>
                ) : null}
                {!loading && people.length ? (
                    <>
                        <Group gap={10} mb={8} aria-hidden="true">
                            {LEGEND.map(([color, label]) => (
                                <Group key={label} gap={4} wrap="nowrap">
                                    <span className="tk-legend__dot" style={{ background: `var(--mantine-color-${color})` }} />
                                    <Text size="xs" c="dimmed">
                                        {label}
                                    </Text>
                                </Group>
                            ))}
                        </Group>
                        <Card padding={0}>
                            {people.map((p, i) => {
                                const load = LOAD[p.load] || LOAD.ok;
                                return (
                                    <UnstyledButton
                                        key={p._id}
                                        className={`tk-person ${i ? "tk-person--divided" : ""}`}
                                        onClick={() => onOpenPerson(p._id)}
                                        aria-label={`${p.name}: ${n(p.open)} open, ${n(p.overdue)} overdue, ${n(p.progress)}% done this week, ${load.label}. Show their tasks`}
                                    >
                                        <Avatar size={34} radius="xl" color="gold" variant="light">
                                            {initials(p.name)}
                                        </Avatar>
                                        <div className="tk-person__main">
                                            <Group justify="space-between" wrap="nowrap" gap="xs">
                                                <Text size="sm" fw={600} truncate>
                                                    {p.name}
                                                </Text>
                                                <Badge size="xs" variant="light" color={load.color} style={{ flexShrink: 0 }}>
                                                    {load.label}
                                                </Badge>
                                            </Group>
                                            <LoadBar person={p} scale={scale} />
                                            <Group justify="space-between" wrap="nowrap" gap={6} mt={5}>
                                                <Group gap={8} className="tk-meta" wrap="wrap">
                                                    <span className="tk-meta__item">{n(p.open)} open</span>
                                                    {p.overdue ? <span className="tk-meta__item tk-meta__item--danger">{p.overdue} overdue</span> : null}
                                                    {p.dueToday ? <span className="tk-meta__item">{p.dueToday} due today</span> : null}
                                                    {p.blocked ? <span className="tk-meta__item">{p.blocked} blocked</span> : null}
                                                    {p.teams?.length ? <span className="tk-meta__item">{p.teams.join(", ")}</span> : null}
                                                </Group>
                                                <Text size="xs" fw={600} c={n(p.progress) ? "teal" : "dimmed"} style={{ flexShrink: 0 }}>
                                                    {n(p.progress)}% done
                                                </Text>
                                            </Group>
                                        </div>
                                        <Icon name="chevron-right" size={16} className="tk-person__chev" />
                                    </UnstyledButton>
                                );
                            })}
                        </Card>
                    </>
                ) : null}
            </section>
        </Stack>
    );
};

export default TeamOverview;
