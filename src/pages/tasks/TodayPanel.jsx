import { Button, Card, Group, Skeleton, Stack, Text, ThemeIcon, UnstyledButton } from "@mantine/core";
import { useEffect, useState } from "react";
import Icon from "../../components/Icon";
import TaskCard from "./TaskCard";
import { getTaskSummary, listTasks } from "../../api/tasks.api";

const TILES = [
    { key: "today", label: "Due today", hint: "on your list", tone: "gold", seg: "todo" },
    { key: "overdue", label: "Overdue", hint: "need attention", tone: "red", seg: "overdue" },
    { key: "week", label: "This week", hint: "due by Sunday", tone: "blue", seg: "todo" },
    { key: "followUp", label: "Updates asked", hint: "reply to manager", tone: "orange", seg: "updates" },
];

const n = (v) => Number(v) || 0;

/**
 * "Today" — the first thing staff see in Tasks: four tappable counts (each opens the matching list), the next tasks
 * by due date with a one-tap "done" circle, and (managers) a team pulse card that opens the Team tab.
 */
const TodayPanel = ({ basePath, manager, reloadKey, onOpenList, onOpenTab, onComplete, onNew }) => {
    const [summary, setSummary] = useState(null);
    const [team, setTeam] = useState(null);
    const [next, setNext] = useState(null);

    useEffect(() => {
        const controller = new AbortController();
        const opts = { signal: controller.signal };
        getTaskSummary({ scope: "mine" }, opts).then(setSummary).catch(() => {});
        listTasks({ scope: "mine", quick: "open", sorton: "dueDate", sortdir: "asc", per_page: 6 }, opts)
            .then((d) => setNext(Array.isArray(d?.items) ? d.items : []))
            .catch(() => setNext([]));
        if (manager) getTaskSummary({ scope: "all" }, opts).then(setTeam).catch(() => {});
        return () => controller.abort();
    }, [manager, reloadKey]);

    const complete = async (task) => {
        await onComplete(task);
        // The row has already animated out; drop it and refresh the counts.
        setNext((list) => (list || []).filter((t) => t._id !== task._id));
        getTaskSummary({ scope: "mine" }).then(setSummary).catch(() => {});
    };

    return (
        <Stack gap="lg" className="tk-today">
            <div className="tk-tiles" role="list" aria-label="Your tasks at a glance">
                {TILES.map((t, i) => {
                    const value = n(summary?.[t.key]);
                    return (
                        <UnstyledButton
                            key={t.key}
                            role="listitem"
                            className={`tk-tile tk-tile--${t.tone} ${t.key === "overdue" && value ? "tk-tile--hot" : ""}`}
                            style={{ "--i": i }}
                            onClick={() => onOpenList(t.seg)}
                            aria-label={`${t.label}: ${summary ? value : "loading"}`}
                        >
                            <span className="tk-tile__value">{summary ? value : <Skeleton height={22} width={22} />}</span>
                            <span className="tk-tile__label">{t.label}</span>
                            <span className="tk-tile__hint">{t.hint}</span>
                        </UnstyledButton>
                    );
                })}
            </div>

            <section aria-labelledby="tk-upnext">
                <Group justify="space-between" mb={8}>
                    <Text id="tk-upnext" fw={700} size="md">
                        Up next
                    </Text>
                    <Button variant="subtle" size="compact-sm" color="gold" onClick={() => onOpenList("todo")}>
                        View all
                    </Button>
                </Group>
                {next === null ? (
                    <Stack gap="xs">
                        <Skeleton height={64} radius="md" />
                        <Skeleton height={64} radius="md" />
                    </Stack>
                ) : next.length ? (
                    <Stack gap="xs" className="tk-stagger">
                        {next.map((t, i) => (
                            <TaskCard key={t._id} task={t} to={`${basePath}/${encodeURIComponent(t._id)}`} onComplete={complete} style={{ "--i": i }} />
                        ))}
                    </Stack>
                ) : (
                    <Card padding="lg" className="tk-free">
                        <Stack align="center" gap={6}>
                            <ThemeIcon size={44} radius="xl" variant="light" color="gold">
                                <Icon name="done" size={22} />
                            </ThemeIcon>
                            <Text fw={600}>All clear</Text>
                            <Text size="sm" c="dimmed" ta="center">
                                Nothing open on your list. New assignments appear here.
                            </Text>
                            {onNew ? (
                                <Button size="xs" radius="xl" variant="light" color="gold" leftSection={<Icon name="plus" size={14} />} onClick={onNew} mt={4}>
                                    New task
                                </Button>
                            ) : null}
                        </Stack>
                    </Card>
                )}
            </section>

            {manager ? (
                <UnstyledButton className="tk-pulse" onClick={() => onOpenTab("team")} aria-label="Open team workload">
                    <ThemeIcon size={40} radius="xl" variant="light" color="gold">
                        <Icon name="team" size={20} />
                    </ThemeIcon>
                    <div className="tk-pulse__main">
                        <Text fw={600} size="sm">
                            Team pulse
                        </Text>
                        <Text size="xs" c="dimmed">
                            {team ? `${n(team.open)} open · ${n(team.overdue)} overdue · ${n(team.followUp)} follow-ups` : "Loading…"}
                        </Text>
                    </div>
                    <Icon name="chevron-right" size={18} />
                </UnstyledButton>
            ) : null}
        </Stack>
    );
};

export default TodayPanel;
