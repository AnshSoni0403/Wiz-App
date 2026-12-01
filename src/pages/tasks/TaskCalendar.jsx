import { ActionIcon, Alert, Button, Group, Skeleton, Stack, Text, UnstyledButton } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../components/Icon";
import TaskCard from "./TaskCard";
import { listTasks } from "../../api/tasks.api";
import { friendlyMessage, toApiError } from "../../utils/errors";
import { CLOSED_STATUSES, localYmd } from "../../utils/tasks";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const dayKeyOf = (task) => (task.dueDate ? String(task.dueDate).slice(0, 10) : null);

/** The 6×7 grid of days (Monday first) that shows `month` (a Date on its first day). */
const gridDays = (month) => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const start = new Date(first);
    start.setDate(first.getDate() - ((first.getDay() + 6) % 7));
    return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
};

const tone = (task) => (CLOSED_STATUSES.includes(task.status) ? "done" : task.isOverdue ? "overdue" : task.status === "blocked" ? "blocked" : "open");

/**
 * Calendar of tasks by due date. Phones: a compact month with dots per day and the chosen day's tasks below.
 * Desktop: a month grid showing up to three task titles per day (tap a day for the full list below).
 * `query` carries the screen's filters (scope, team, person, status, priority, search); the month sets the dates.
 */
const TaskCalendar = ({ query, basePath, showAssignees, reloadKey }) => {
    const wide = useMediaQuery("(min-width: 900px)");
    const [month, setMonth] = useState(() => {
        const d = new Date();
        return new Date(d.getFullYear(), d.getMonth(), 1);
    });
    const [selected, setSelected] = useState(() => localYmd(new Date()));
    const [items, setItems] = useState([]);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const days = useMemo(() => gridDays(month), [month]);
    const from = localYmd(days[0]);
    const to = localYmd(days[41]);

    useEffect(() => {
        const controller = new AbortController();
        setLoading(true);
        setError(null);
        // Every task due in the visible weeks (open and done); the month decides the dates, not the list's date filter.
        const rest = { ...query };
        delete rest.dueFrom;
        delete rest.dueTo;
        delete rest.noDue;
        listTasks(
            { ...rest, quick: rest.quick === "overdue" ? "overdue" : undefined, dueFrom: from, dueTo: to, sorton: "dueDate", sortdir: "asc", per_page: 100 },
            { signal: controller.signal }
        )
            .then((data) => {
                setItems(Array.isArray(data?.items) ? data.items : []);
                setTotal(Number(data?.total) || 0);
            })
            .catch((err) => {
                if (toApiError(err).kind !== "cancelled") setError(err);
            })
            .finally(() => {
                if (!controller.signal.aborted) setLoading(false);
            });
        return () => controller.abort();
    }, [query, from, to, reloadKey]);

    const byDay = useMemo(() => {
        const map = new Map();
        for (const t of items) {
            const k = dayKeyOf(t);
            if (!k) continue;
            if (!map.has(k)) map.set(k, []);
            map.get(k).push(t);
        }
        return map;
    }, [items]);

    const today = localYmd(new Date());
    const monthLabel = month.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    const shift = (n) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
    const goToday = () => {
        const d = new Date();
        setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
        setSelected(localYmd(d));
    };
    const dayTasks = byDay.get(selected) || [];
    const selectedLabel = new Date(`${selected}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

    return (
        <div className={`tk-cal ${wide ? "tk-cal--wide" : ""}`}>
            <Group justify="space-between" wrap="nowrap" className="tk-cal__head">
                <Text fw={700} size="lg">
                    {monthLabel}
                </Text>
                <Group gap={4} wrap="nowrap">
                    <Button variant="default" size="compact-sm" radius="xl" onClick={goToday}>
                        Today
                    </Button>
                    <ActionIcon variant="subtle" color="dark" radius="xl" onClick={() => shift(-1)} aria-label="Previous month">
                        <Icon name="back" size={18} />
                    </ActionIcon>
                    <ActionIcon variant="subtle" color="dark" radius="xl" onClick={() => shift(1)} aria-label="Next month">
                        <Icon name="chevron-right" size={18} />
                    </ActionIcon>
                </Group>
            </Group>

            {error ? (
                <Alert color="red" icon={<Icon name="alert" size={16} />} mb="sm">
                    <Text size="sm">{friendlyMessage(error)}</Text>
                </Alert>
            ) : null}

            <div className="tk-cal__grid" role="grid" aria-label={monthLabel} aria-busy={loading}>
                {WEEKDAYS.map((d) => (
                    <div key={d} className="tk-cal__wd" role="columnheader">
                        {wide ? d : d[0]}
                    </div>
                ))}
                {days.map((d) => {
                    const key = localYmd(d);
                    const list = byDay.get(key) || [];
                    const out = d.getMonth() !== month.getMonth();
                    const cls = ["tk-cal__day", out ? "is-out" : "", key === today ? "is-today" : "", key === selected ? "is-selected" : ""].filter(Boolean).join(" ");
                    return (
                        <UnstyledButton
                            key={key}
                            role="gridcell"
                            aria-selected={key === selected}
                            className={cls}
                            onClick={() => setSelected(key)}
                            aria-label={`${d.toDateString()}, ${list.length} task${list.length === 1 ? "" : "s"}`}
                        >
                            <span className="tk-cal__num">{d.getDate()}</span>
                            {loading ? null : wide ? (
                                <span className="tk-cal__items">
                                    {list.slice(0, 3).map((t) => (
                                        <Link
                                            key={t._id}
                                            to={`${basePath}/${encodeURIComponent(t._id)}`}
                                            className={`tk-cal__chip tk-cal__chip--${tone(t)}`}
                                            onClick={(e) => e.stopPropagation()}
                                            title={t.title}
                                        >
                                            {t.title}
                                        </Link>
                                    ))}
                                    {list.length > 3 ? <span className="tk-cal__more">+{list.length - 3} more</span> : null}
                                </span>
                            ) : list.length ? (
                                <span className="tk-cal__dots" aria-hidden="true">
                                    {list.slice(0, 3).map((t) => (
                                        <span key={t._id} className={`tk-cal__dot tk-cal__dot--${tone(t)}`} />
                                    ))}
                                </span>
                            ) : null}
                        </UnstyledButton>
                    );
                })}
            </div>

            <Group gap={12} mt={8} aria-hidden="true">
                {[
                    ["open", "Open"],
                    ["overdue", "Overdue"],
                    ["blocked", "Blocked"],
                    ["done", "Done"],
                ].map(([k, label]) => (
                    <Group key={k} gap={4} wrap="nowrap">
                        <span className={`tk-cal__dot tk-cal__dot--${k}`} />
                        <Text size="xs" c="dimmed">
                            {label}
                        </Text>
                    </Group>
                ))}
            </Group>

            <section className="tk-cal__agenda" aria-label={`Tasks due ${selectedLabel}`}>
                <Group justify="space-between" mb={8}>
                    <Text fw={600} size="sm">
                        {selected === today ? `Today · ${selectedLabel}` : selectedLabel}
                    </Text>
                    <Text size="xs" c="dimmed">
                        {dayTasks.length} task{dayTasks.length === 1 ? "" : "s"}
                    </Text>
                </Group>
                {loading ? (
                    <Stack gap="xs">
                        <Skeleton height={64} radius="md" />
                        <Skeleton height={64} radius="md" />
                    </Stack>
                ) : dayTasks.length ? (
                    <Stack gap="xs">
                        {dayTasks.map((t) => (
                            <TaskCard key={t._id} task={t} to={`${basePath}/${encodeURIComponent(t._id)}`} showAssignees={showAssignees} />
                        ))}
                    </Stack>
                ) : (
                    <Text size="sm" c="dimmed" ta="center" className="tk-cal__empty">
                        Nothing due this day.
                    </Text>
                )}
                {!loading && total > items.length ? (
                    <Text size="xs" c="dimmed" ta="center" mt="xs">
                        Showing the first {items.length} of {total} tasks in these weeks. Use filters to narrow it.
                    </Text>
                ) : null}
            </section>
        </div>
    );
};

export default TaskCalendar;
