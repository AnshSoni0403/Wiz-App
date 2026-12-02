import { ActionIcon, Alert, Badge, Button, Chip, CloseButton, Collapse, Group, Indicator, ScrollArea, SegmentedControl, Select, SimpleGrid, Stack, Text, TextInput, ThemeIcon, UnstyledButton } from "@mantine/core";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Icon from "../../components/Icon";
import Sheet from "../../components/Sheet";
import LiveToast from "../../components/LiveToast";
import UserMenu from "../../components/UserMenu";
import NotificationBell from "../../components/NotificationBell";
import TaskCard, { TaskCardSkeleton } from "./TaskCard";
import TaskBoard, { moveNeedsReason } from "./TaskBoard";
import TaskCalendar from "./TaskCalendar";
import TeamOverview from "./TeamOverview";
import TodayPanel from "./TodayPanel";
import NewTaskSheet from "./NewTaskSheet";
import TextSheet from "./TextSheet";
import { getTaskSummary, listTasks, listTeams, setTaskStatus } from "../../api/tasks.api";
import { useNotifications } from "../../context/NotificationsContext";
import useToast from "../../hooks/useToast";
import { friendlyMessage, isRetryable, toApiError } from "../../utils/errors";
import { CLOSED_STATUSES, DATE_PRESETS, FILTER_STATUSES, PRIORITY_LABELS, dateFilterLabel, dateParams, isManagerAccess } from "../../utils/tasks";

const PER_PAGE = 20;
const BOARD_PAGE = 100;
const TAB_KEY = "wizz.tasks.tab";

/** The Tasks sub-tabs (swipe or tap). Team is for managers only. */
const TABS = [
    { key: "today", label: "Today" },
    { key: "list", label: "Tasks" },
    { key: "board", label: "Board" },
    { key: "calendar", label: "Calendar" },
    { key: "team", label: "Team", manager: true },
];

/** My-work segments (scope "mine": assigned to me or shared with my team). */
const MY_SEGMENTS = [
    { key: "todo", label: "To do", quick: "open", count: "open" },
    { key: "updates", label: "Updates asked", quick: "followUp", count: "followUp" },
    { key: "overdue", label: "Overdue", quick: "overdue", count: "overdue", alert: true },
    { key: "done", label: "Done", quick: "completed", count: null },
];

/** Team lists (managers): everything the server lets them see. */
const TEAM_VIEWS = [
    { key: "open", label: "All open", quick: "open", count: "open" },
    { key: "overdue", label: "Overdue", quick: "overdue", count: "overdue", alert: true },
    { key: "followUp", label: "Follow-ups", quick: "followUp", count: "followUp" },
    { key: "blocked", label: "Blocked", quick: "blocked", count: "blocked", alert: true },
    { key: "done", label: "Done", quick: "completed", count: null },
];

const SCOPES = [
    { value: "mine", label: "Mine" },
    { value: "created", label: "Created by me" },
    { value: "watching", label: "Watching" },
    { value: "all", label: "Everything" },
];

const SORTS = [
    { value: "", label: "Recommended" },
    { value: "dueDate:asc", label: "Due soonest" },
    { value: "createdAt:desc", label: "Newest" },
    { value: "priority:desc", label: "Priority" },
];

const NO_FILTERS = { status: "", priority: "", scope: "mine", sort: "", date: "", from: "", to: "" };

const readTab = () => {
    try {
        const v = window.localStorage.getItem(TAB_KEY);
        return TABS.some((t) => t.key === v) ? v : "today";
    } catch {
        return "today";
    }
};

const emptyText = (segment, filtered) => {
    if (filtered) return { icon: "search", title: "No tasks match", body: "Try another search or clear the filters." };
    switch (segment) {
        case "updates":
            return { icon: "flag", title: "No update requests", body: "When your manager asks for an update it shows here." };
        case "overdue":
            return { icon: "done", title: "Nothing overdue", body: "You're on top of your deadlines." };
        case "done":
            return { icon: "done", title: "No finished tasks yet", body: "Completed tasks are kept here with their history." };
        case "followUp":
            return { icon: "flag", title: "No open follow-ups", body: "Update requests you've sent appear here until answered." };
        case "blocked":
            return { icon: "done", title: "Nothing blocked", body: "Blocked tasks appear here with the reason." };
        default:
            return { icon: "tasks", title: "You're all clear", body: "New assignments appear here and in your notifications." };
    }
};

const FilterGroup = ({ label, children }) => (
    <div className="tk-fgroup">
        <Text size="xs" fw={700} c="dimmed" tt="uppercase" mb={8}>
            {label}
        </Text>
        {children}
    </div>
);

const ChipRow = ({ value, onChange, options }) => (
    <Chip.Group value={value} onChange={onChange}>
        <Group gap={6}>
            {options.map((o) => (
                <Chip key={o.value || "_any"} value={o.value} size="sm" radius="xl" color="gold" variant="light">
                    {o.label}
                </Chip>
            ))}
        </Group>
    </Chip.Group>
);

/** Tab strip with a sliding underline (transform-only, so it never re-lays out the page). */
const TabStrip = ({ tabs, active, onChange }) => {
    const refs = useRef({});
    const [bar, setBar] = useState({ x: 0, w: 0 });
    const measure = useCallback(() => {
        const el = refs.current[active];
        if (el) setBar({ x: el.offsetLeft, w: el.offsetWidth });
    }, [active]);
    useLayoutEffect(() => {
        measure();
        window.addEventListener("resize", measure);
        return () => window.removeEventListener("resize", measure);
    }, [measure, tabs.length]);
    return (
        <div className="tk-tabstrip" role="tablist" aria-label="Task views">
            {tabs.map((t) => (
                <button
                    key={t.key}
                    ref={(el) => {
                        refs.current[t.key] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`tk-tab-${t.key}`}
                    aria-selected={active === t.key}
                    aria-controls="tk-tabpanel"
                    className={`tk-tabstrip__tab ${active === t.key ? "is-active" : ""}`}
                    onClick={() => onChange(t.key)}
                >
                    {t.label}
                </button>
            ))}
            <span className="tk-tabstrip__bar" aria-hidden="true" style={{ transform: `translateX(${bar.x}px) scaleX(${bar.w / 100})` }} />
        </div>
    );
};

/**
 * Tasks, laid out like a native app: a brand header band (avatar, title, search / filters / bell), sub-tabs with a
 * sliding underline — Today · Tasks · Board · Calendar (· Team for managers) — that also switch by swiping, and
 * panels that slide in from the side they come from. State lives in the URL (?tab, ?view, ?seg …).
 */
const TaskListScreen = ({ access, basePath }) => {
    const manager = isManagerAccess(access);
    const [params, setParams] = useSearchParams();
    const tabs = useMemo(() => TABS.filter((t) => !t.manager || manager), [manager]);
    const tab = tabs.some((t) => t.key === params.get("tab")) ? params.get("tab") : tabs.some((t) => t.key === readTab()) ? readTab() : "today";
    const [dir, setDir] = useState("none"); // slide direction of the incoming panel
    const mode = manager && params.get("view") === "team" ? "team" : "mine";
    const segments = mode === "team" ? TEAM_VIEWS : MY_SEGMENTS;
    const segment = params.get("seg") || segments[0].key;
    const teamId = params.get("team") || "";
    const assignee = params.get("assignee") || "";
    const [q, setQ] = useState(params.get("q") || "");
    const [query, setQuery] = useState(params.get("q") || "");
    const [searchOpen, setSearchOpen] = useState(Boolean(params.get("q")));
    const [filters, setFilters] = useState(NO_FILTERS);
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [draftFilters, setDraftFilters] = useState(filters);
    const [newOpen, setNewOpen] = useState(false);
    const [reasonFor, setReasonFor] = useState(null);

    const [items, setItems] = useState([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState(null);
    const [summary, setSummary] = useState(null);
    const [teams, setTeams] = useState([]);
    const [reloadKey, setReloadKey] = useState(0);
    const [toast, showToast, clearToast] = useToast();
    const notifications = useNotifications();
    const seq = useRef(0);
    const searchRef = useRef(null);
    const touch = useRef(null);

    const board = tab === "board";
    const listTab = tab === "list" || tab === "board" || tab === "calendar";

    const setParam = useCallback(
        (patch) => {
            const next = new URLSearchParams(params);
            for (const [k, v] of Object.entries(patch)) {
                if (v === null || v === undefined || v === "") next.delete(k);
                else next.set(k, v);
            }
            setParams(next, { replace: true });
        },
        [params, setParams]
    );

    const goTab = useCallback(
        (key, extra = {}) => {
            const from = tabs.findIndex((t) => t.key === tab);
            const to = tabs.findIndex((t) => t.key === key);
            if (to < 0) return;
            setDir(to === from ? "none" : to > from ? "left" : "right");
            try {
                window.localStorage.setItem(TAB_KEY, key);
            } catch {
                /* private mode */
            }
            setParam({ tab: key, ...extra });
        },
        [tabs, tab, setParam]
    );

    // Swipe left/right on the panel switches tab — not inside the board (it scrolls sideways) or text fields.
    const onTouchStart = (e) => {
        if (e.target.closest?.(".tk-board, .tk-chips, input, textarea, [role='slider'], .mantine-ScrollArea-viewport")) {
            touch.current = null;
            return;
        }
        const t = e.touches[0];
        touch.current = { x: t.clientX, y: t.clientY, at: Date.now() };
    };
    const onTouchEnd = (e) => {
        const start = touch.current;
        touch.current = null;
        if (!start) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - start.x;
        const dy = t.clientY - start.y;
        if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6 || Date.now() - start.at > 700) return;
        const i = tabs.findIndex((x) => x.key === tab);
        const next = tabs[i + (dx < 0 ? 1 : -1)];
        if (next) goTab(next.key);
    };

    // Debounced search.
    useEffect(() => {
        const t = window.setTimeout(() => {
            setQuery(q.trim());
            if ((params.get("q") || "") !== q.trim()) setParam({ q: q.trim() });
        }, 350);
        return () => window.clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [q]);

    useEffect(() => {
        if (searchOpen) window.setTimeout(() => searchRef.current?.focus(), 60);
    }, [searchOpen]);

    useEffect(() => {
        if (!manager) return undefined;
        const controller = new AbortController();
        listTeams({ signal: controller.signal })
            .then((list) => setTeams(Array.isArray(list) ? list.filter((t) => t.active !== false) : []))
            .catch(() => {});
        return () => controller.abort();
    }, [manager]);

    const current = segments.find((s) => s.key === segment) || segments[0];
    const dates = useMemo(() => dateParams(filters.date, filters.from, filters.to), [filters.date, filters.from, filters.to]);

    const baseQuery = useMemo(() => {
        const [sorton, sortdir] = (filters.sort || "").split(":");
        const scope = mode === "team" ? "all" : filters.scope || "mine";
        return {
            scope,
            quick: dates.quick || (board ? undefined : current.quick),
            status: filters.status,
            priority: filters.priority,
            teamId: mode === "team" ? teamId : "",
            assignee: mode === "team" ? assignee : "",
            q: query,
            sorton,
            sortdir,
            dueFrom: dates.dueFrom,
            dueTo: dates.dueTo,
            noDue: dates.noDue,
        };
    }, [mode, board, current.quick, filters, dates, teamId, assignee, query]);

    // Counts for the chips (and the Team tab tiles).
    useEffect(() => {
        if (tab === "today") return undefined;
        const controller = new AbortController();
        const dateQ = { dueFrom: dates.dueFrom, dueTo: dates.dueTo, noDue: dates.noDue };
        const teamView = mode === "team" || tab === "team";
        const sumQuery = teamView ? { scope: "all", teamId, ...dateQ } : { scope: filters.scope || "mine", ...dateQ };
        getTaskSummary(sumQuery, { signal: controller.signal })
            .then(setSummary)
            .catch(() => {});
        return () => controller.abort();
    }, [tab, mode, teamId, filters.scope, dates, reloadKey]);

    const showList = tab === "list" || tab === "board";
    const load = useCallback(
        async (nextPage = 1) => {
            const run = ++seq.current;
            if (nextPage === 1) setLoading(true);
            else setLoadingMore(true);
            setError(null);
            try {
                const data = await listTasks({ ...baseQuery, page: nextPage, per_page: board ? BOARD_PAGE : PER_PAGE });
                if (run !== seq.current) return;
                const list = Array.isArray(data?.items) ? data.items : [];
                setItems((prev) => (nextPage === 1 ? list : [...prev, ...list.filter((t) => !prev.some((p) => p._id === t._id))]));
                setTotal(Number(data?.total) || 0);
                setPage(nextPage);
            } catch (err) {
                if (run !== seq.current || toApiError(err).kind === "cancelled") return;
                setError(err);
            } finally {
                if (run === seq.current) {
                    setLoading(false);
                    setLoadingMore(false);
                }
            }
        },
        [baseQuery, board]
    );

    useEffect(() => {
        if (!showList) return;
        load(1);
    }, [load, showList, reloadKey]);

    const refreshAll = () => {
        setReloadKey((k) => k + 1);
        notifications?.refresh();
    };

    /** One-tap done (assignee). The row animates out, then leaves the list. */
    const completeTask = async (task) => {
        try {
            await setTaskStatus(task._id, "completed");
            showToast("Marked done");
            window.setTimeout(() => {
                setItems((list) => list.filter((t) => t._id !== task._id));
                setTotal((n) => Math.max(0, n - 1));
            }, 380);
            notifications?.refresh();
        } catch (err) {
            showToast(friendlyMessage(err), "danger");
            throw err;
        }
    };

    // Board move: optimistic, rolled back (with a message) when the server refuses.
    const commitMove = async (task, col, reason) => {
        const before = items;
        setItems((list) => list.map((t) => (t._id === task._id ? { ...t, status: col.status } : t)));
        try {
            const saved = await setTaskStatus(task._id, col.status, reason);
            if (saved?._id) setItems((list) => list.map((t) => (t._id === saved._id ? saved : t)));
            showToast(CLOSED_STATUSES.includes(task.status) && col.key !== "done" ? "Task reopened" : `Moved to ${col.label}`);
        } catch (err) {
            setItems(before);
            showToast(friendlyMessage(err), "danger");
            throw err;
        }
    };
    const onMove = (task, col) => {
        if (moveNeedsReason(task, col)) setReasonFor({ task, col });
        else commitMove(task, col).catch(() => {});
    };

    const dateLabel = dateFilterLabel(filters.date, filters.from, filters.to);
    const filtered = Boolean(query || filters.status || filters.priority || filters.date || (mode === "mine" && filters.scope !== "mine") || assignee);
    const activeFilterCount = [filters.status, filters.priority, filters.sort, filters.date, mode === "mine" && filters.scope !== "mine" ? "x" : ""].filter(Boolean).length;
    const empty = emptyText(current.key, filtered);
    const countFor = (s) => (s.count && summary && Number(summary[s.count]) ? Number(summary[s.count]) : 0);
    const clearAll = () => {
        setQ("");
        setFilters(NO_FILTERS);
        setParam({ assignee: null, q: null });
    };

    const onCreated = (data) => {
        setNewOpen(false);
        const created = data?.createdTasks?.length || 1;
        showToast(created > 1 ? `${created} tasks created` : "Task created");
        refreshAll();
    };

    const scopeLabel = SCOPES.find((s) => s.value === filters.scope)?.label;
    const subtitle =
        tab === "today"
            ? new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })
            : tab === "team"
              ? teams.find((t) => t._id === teamId)?.name || "Team workload"
              : mode === "team"
                ? teams.find((t) => t._id === teamId)?.name || "Team"
                : scopeLabel === "Mine"
                  ? "My tasks"
                  : scopeLabel;
    const statusLabelOf = (v) => FILTER_STATUSES.find((s) => s.value === v)?.label;
    const customInvalid = Boolean(draftFilters.date === "custom" && draftFilters.from && draftFilters.to && draftFilters.from > draftFilters.to);
    const removable = (label, onClear, icon) => (
        <Badge variant="light" color="gold" leftSection={icon ? <Icon name={icon} size={12} /> : null} rightSection={<CloseButton size="xs" aria-label={`Clear ${label}`} onClick={onClear} />}>
            {label}
        </Badge>
    );
    const showAssignees = mode === "team" || filters.scope !== "mine";

    return (
        <div className="page tk-app">
            {/* Brand header band: who you are, where you are, and the screen's tools. */}
            <header className="tk-band">
                <div className="tk-band__row">
                    <span className="tk-band__avatar">
                        <UserMenu size={40} />
                    </span>
                    <div className="tk-band__titles">
                        <h1 className="tk-band__title">Tasks</h1>
                        <span className="tk-band__subtitle">{subtitle}</span>
                    </div>
                    <Group gap={2} wrap="nowrap" className="tk-band__actions">
                        {listTab ? (
                            <>
                                <ActionIcon
                                    variant="subtle"
                                    className="tk-band__btn"
                                    onClick={() => {
                                        if (searchOpen && q) setQ("");
                                        setSearchOpen((v) => !v);
                                    }}
                                    aria-label={searchOpen ? "Close search" : "Search tasks"}
                                    aria-expanded={searchOpen}
                                >
                                    <Icon name="search" size={20} />
                                </ActionIcon>
                                <Indicator label={activeFilterCount} disabled={!activeFilterCount} size={15} offset={5} color="dark">
                                    <ActionIcon
                                        variant="subtle"
                                        className="tk-band__btn"
                                        onClick={() => {
                                            setDraftFilters(filters);
                                            setFiltersOpen(true);
                                        }}
                                        aria-label={activeFilterCount ? `Filters, ${activeFilterCount} active` : "Filters"}
                                    >
                                        <Icon name="adjust" size={20} />
                                    </ActionIcon>
                                </Indicator>
                            </>
                        ) : null}
                        <span className="tk-band__btn tk-band__bell">
                            <NotificationBell />
                        </span>
                    </Group>
                </div>
            </header>

            <div className="tk-sheet-top">
                <TabStrip tabs={tabs} active={tab} onChange={(k) => goTab(k)} />
                {listTab ? (
                    <div className="tk-subbar">
                        <Collapse in={searchOpen} transitionDuration={150}>
                            <TextInput
                                ref={searchRef}
                                type="search"
                                aria-label="Search tasks"
                                placeholder="Search tasks"
                                radius="xl"
                                leftSection={<Icon name="search" size={15} />}
                                rightSection={q ? <CloseButton size="sm" aria-label="Clear search" onClick={() => setQ("")} /> : null}
                                value={q}
                                onChange={(e) => setQ(e.target.value)}
                                mb={8}
                            />
                        </Collapse>
                        {manager ? (
                            <SegmentedControl
                                aria-label="Whose tasks"
                                value={mode}
                                fullWidth
                                radius="xl"
                                size="xs"
                                data={[
                                    { value: "mine", label: "Mine" },
                                    { value: "team", label: "Team" },
                                ]}
                                onChange={(view) => setParam(view === "mine" ? { view: null, seg: null, team: null, assignee: null } : { view: "team", seg: null })}
                                mb={8}
                            />
                        ) : null}
                        {tab === "list" ? (
                            <ScrollArea type="never" offsetScrollbars={false}>
                                <Group gap={6} wrap="nowrap" role="tablist" aria-label="Task lists" className="tk-chips">
                                    {segments.map((s) => {
                                        const count = countFor(s);
                                        const active = current.key === s.key;
                                        return (
                                            <UnstyledButton
                                                key={s.key}
                                                role="tab"
                                                aria-selected={active}
                                                className={`tk-chip ${active ? "tk-chip--active" : ""} ${s.alert && count && !active ? "tk-chip--alert" : ""}`}
                                                onClick={() => setParam({ seg: s.key, assignee: null })}
                                            >
                                                {s.label}
                                                {count ? <span className="tk-chip__count">{count > 99 ? "99+" : count}</span> : null}
                                            </UnstyledButton>
                                        );
                                    })}
                                </Group>
                            </ScrollArea>
                        ) : null}
                        {mode === "team" && teams.length > 1 ? (
                            <Select
                                mt={8}
                                size="xs"
                                radius="xl"
                                aria-label="Team"
                                leftSection={<Icon name="team" size={14} />}
                                data={[{ value: "all", label: "All my teams" }, ...teams.map((t) => ({ value: t._id, label: `${t.name}${t.branch ? ` (${t.branch})` : ""}` }))]}
                                value={teamId || "all"}
                                onChange={(v) => setParam({ team: v && v !== "all" ? v : null })}
                                allowDeselect={false}
                                comboboxProps={{ withinPortal: true }}
                            />
                        ) : null}
                    </div>
                ) : tab === "team" && teams.length > 1 ? (
                    <div className="tk-subbar">
                        <Select
                            size="xs"
                            radius="xl"
                            aria-label="Team"
                            leftSection={<Icon name="team" size={14} />}
                            data={[{ value: "all", label: "All my teams" }, ...teams.map((t) => ({ value: t._id, label: `${t.name}${t.branch ? ` (${t.branch})` : ""}` }))]}
                            value={teamId || "all"}
                            onChange={(v) => setParam({ team: v && v !== "all" ? v : null })}
                            allowDeselect={false}
                            comboboxProps={{ withinPortal: true }}
                        />
                    </div>
                ) : null}
            </div>

            <div className={`page__body tk-body ${board ? "tk-body--board" : ""}`} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
                <LiveToast toast={toast} onClose={clearToast} />

                <div key={tab} id="tk-tabpanel" role="tabpanel" aria-labelledby={`tk-tab-${tab}`} className={`tk-panel tk-panel--${dir}`}>
                    {listTab && ((assignee && mode === "team") || dateLabel || filters.status || filters.priority) ? (
                        <Group gap={6} mb="xs">
                            {assignee && mode === "team" ? removable("One person's tasks", () => setParam({ assignee: null })) : null}
                            {dateLabel ? removable(dateLabel, () => setFilters({ ...filters, date: "", from: "", to: "" }), "calendar") : null}
                            {filters.status ? removable(statusLabelOf(filters.status), () => setFilters({ ...filters, status: "" })) : null}
                            {filters.priority ? removable(`${PRIORITY_LABELS[filters.priority]} priority`, () => setFilters({ ...filters, priority: "" })) : null}
                        </Group>
                    ) : null}

                    {tab === "today" ? (
                        <TodayPanel
                            basePath={basePath}
                            manager={manager}
                            reloadKey={reloadKey}
                            onOpenList={(seg) => goTab("list", { view: null, seg })}
                            onOpenTab={(k) => goTab(k)}
                            onComplete={async (task) => {
                                await setTaskStatus(task._id, "completed");
                                showToast("Marked done");
                                notifications?.refresh();
                            }}
                            onNew={access?.enabled !== false ? () => setNewOpen(true) : null}
                        />
                    ) : null}

                    {tab === "team" ? (
                        <TeamOverview
                            summary={summary}
                            teamId={teamId}
                            reloadKey={reloadKey}
                            onOpenList={(seg) => goTab("list", { view: "team", seg })}
                            onOpenPerson={(id) => goTab("list", { view: "team", seg: "open", assignee: id })}
                        />
                    ) : null}

                    {tab === "calendar" ? <TaskCalendar query={baseQuery} basePath={basePath} showAssignees={showAssignees} reloadKey={reloadKey} /> : null}

                    {showList ? (
                        <section aria-label={board ? "Task board" : `${current.label} tasks`} aria-busy={loading}>
                            {error ? (
                                <Alert color="red" icon={<Icon name="alert" size={16} />} mb="sm">
                                    <Text size="sm">{friendlyMessage(error)}</Text>
                                    {isRetryable(error) || toApiError(error).kind !== "http" || toApiError(error).status >= 500 ? (
                                        <Button size="xs" variant="light" color="red" mt={6} onClick={() => load(1)} leftSection={<Icon name="refresh" size={14} />}>
                                            Retry
                                        </Button>
                                    ) : null}
                                </Alert>
                            ) : null}

                            {board ? (
                                <>
                                    <TaskBoard items={items} loading={loading} basePath={basePath} showAssignees={showAssignees} onMove={onMove} />
                                    {!loading && total > items.length ? (
                                        <Text size="xs" c="dimmed" ta="center" mt="xs">
                                            Showing the {items.length} most recently active of {total} tasks. Use filters to narrow the board.
                                        </Text>
                                    ) : null}
                                </>
                            ) : (
                                <>
                                    {loading ? (
                                        <Stack gap="xs">
                                            <TaskCardSkeleton />
                                            <TaskCardSkeleton />
                                            <TaskCardSkeleton />
                                            <span className="sr-only" role="status">
                                                Loading tasks…
                                            </span>
                                        </Stack>
                                    ) : null}

                                    {!loading && !error && !items.length ? (
                                        <Stack align="center" gap={6} className="tk-empty">
                                            <ThemeIcon size={52} radius="xl" variant="light" color="gold">
                                                <Icon name={empty.icon} size={26} />
                                            </ThemeIcon>
                                            <Text fw={600} mt={4}>
                                                {empty.title}
                                            </Text>
                                            <Text size="sm" c="dimmed" ta="center" maw={280}>
                                                {empty.body}
                                            </Text>
                                            {filtered ? (
                                                <Button variant="subtle" size="xs" mt={4} onClick={clearAll}>
                                                    Clear filters
                                                </Button>
                                            ) : null}
                                        </Stack>
                                    ) : null}

                                    {!loading && items.length ? (
                                        <Stack gap="xs" className="tk-stagger">
                                            {items.map((t, i) => (
                                                <TaskCard
                                                    key={t._id}
                                                    task={t}
                                                    style={{ "--i": Math.min(i, 8) }}
                                                    to={`${basePath}/${encodeURIComponent(t._id)}`}
                                                    showAssignees={showAssignees}
                                                    onComplete={CLOSED_STATUSES.includes(t.status) ? null : completeTask}
                                                />
                                            ))}
                                        </Stack>
                                    ) : null}

                                    {!loading && items.length < total ? (
                                        <Button variant="subtle" fullWidth mt="sm" onClick={() => load(page + 1)} loading={loadingMore}>
                                            Load more ({total - items.length})
                                        </Button>
                                    ) : null}
                                </>
                            )}
                        </section>
                    ) : null}
                </div>
                <div className="tk-fab-spacer" aria-hidden="true" />
            </div>

            {access?.enabled !== false ? (
                <ActionIcon className="fab" size={56} radius="xl" variant="filled" color="gold" c="white" style={{ color: "#fff" }} onClick={() => setNewOpen(true)} aria-label="New task">
                    <Icon name="plus" size={26} stroke={2} />
                </ActionIcon>
            ) : null}

            <Sheet
                open={filtersOpen}
                title="Filters"
                alwaysBottom
                onClose={() => setFiltersOpen(false)}
                footer={
                    <Group grow>
                        <Button variant="default" onClick={() => setDraftFilters(NO_FILTERS)}>
                            Reset
                        </Button>
                        <Button
                            disabled={customInvalid}
                            onClick={() => {
                                const none = draftFilters.date === "custom" && !draftFilters.from && !draftFilters.to;
                                setFilters(none ? { ...draftFilters, date: "" } : draftFilters);
                                setFiltersOpen(false);
                            }}
                        >
                            Show tasks
                        </Button>
                    </Group>
                }
            >
                <Stack gap="lg">
                    {mode === "mine" ? (
                        <FilterGroup label="Show">
                            <ChipRow value={draftFilters.scope} onChange={(scope) => setDraftFilters({ ...draftFilters, scope })} options={SCOPES} />
                        </FilterGroup>
                    ) : null}
                    <FilterGroup label="Due date">
                        <ChipRow value={draftFilters.date} onChange={(date) => setDraftFilters({ ...draftFilters, date })} options={DATE_PRESETS} />
                        <Collapse in={draftFilters.date === "custom"} transitionDuration={150}>
                            <SimpleGrid cols={2} spacing="xs" mt="sm">
                                <TextInput
                                    type="date"
                                    label="From"
                                    size="sm"
                                    leftSection={<Icon name="calendar" size={14} />}
                                    value={draftFilters.from}
                                    max={draftFilters.to || undefined}
                                    onChange={(e) => setDraftFilters({ ...draftFilters, from: e.target.value })}
                                />
                                <TextInput
                                    type="date"
                                    label="To"
                                    size="sm"
                                    leftSection={<Icon name="calendar" size={14} />}
                                    value={draftFilters.to}
                                    min={draftFilters.from || undefined}
                                    onChange={(e) => setDraftFilters({ ...draftFilters, to: e.target.value })}
                                    error={customInvalid ? "Ends before it starts" : null}
                                />
                            </SimpleGrid>
                        </Collapse>
                    </FilterGroup>
                    <FilterGroup label="Status">
                        <ChipRow value={draftFilters.status} onChange={(status) => setDraftFilters({ ...draftFilters, status })} options={[{ value: "", label: "Any" }, ...FILTER_STATUSES]} />
                    </FilterGroup>
                    <FilterGroup label="Priority">
                        <ChipRow
                            value={draftFilters.priority}
                            onChange={(priority) => setDraftFilters({ ...draftFilters, priority })}
                            options={[{ value: "", label: "Any" }, ...Object.entries(PRIORITY_LABELS).map(([value, label]) => ({ value, label }))]}
                        />
                    </FilterGroup>
                    <FilterGroup label="Sort by">
                        <ChipRow value={draftFilters.sort} onChange={(sort) => setDraftFilters({ ...draftFilters, sort })} options={SORTS} />
                    </FilterGroup>
                </Stack>
            </Sheet>

            <TextSheet
                open={Boolean(reasonFor)}
                title={reasonFor?.col.status === "blocked" ? "Mark blocked" : "Reopen task"}
                label={reasonFor?.col.status === "blocked" ? "What is blocking it?" : "Why reopen it?"}
                submitLabel={reasonFor?.col.status === "blocked" ? "Mark blocked" : "Reopen"}
                onClose={() => setReasonFor(null)}
                onSubmit={async (reason) => {
                    await commitMove(reasonFor.task, reasonFor.col, reason);
                    setReasonFor(null);
                }}
            />

            <NewTaskSheet open={newOpen} access={access} onClose={() => setNewOpen(false)} onCreated={onCreated} />
        </div>
    );
};

export default TaskListScreen;
