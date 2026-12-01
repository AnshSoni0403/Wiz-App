import { ActionIcon, Badge, Button, Card, Group, Menu, Progress, Skeleton, Stack, Text, UnstyledButton } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../components/Icon";
import { AssigneeAvatars, PriorityTag } from "./TaskCard";
import { BOARD_COLUMNS, CLOSED_STATUSES, boardColumnOf, dueLabel } from "../../utils/tasks";

/** Which columns this card may move to (the server's allowedStatuses decides). */
export const movesFor = (task) => {
    const allowed = task?.permissions?.allowedStatuses || [];
    const here = boardColumnOf(task);
    return BOARD_COLUMNS.filter((c) => c.key !== here && allowed.includes(c.status));
};

/** A move needs a reason when it blocks the task or reopens finished work. */
export const moveNeedsReason = (task, col) => col.status === "blocked" || (CLOSED_STATUSES.includes(task.status) && col.key !== "done");

/** The obvious next step for a card in each column (phone one-tap button), if the user may take it. */
const NEXT_STEP = {
    todo: { to: "doing", label: "Start", icon: "start" },
    doing: { to: "done", label: "Mark done", icon: "check" },
    blocked: { to: "doing", label: "Unblock", icon: "start" },
};
const nextStepFor = (task) => {
    const step = NEXT_STEP[boardColumnOf(task)];
    if (!step) return null;
    const col = movesFor(task).find((c) => c.key === step.to);
    return col ? { ...step, col } : null;
};

const MoveMenu = ({ task, moves, onMove, size = "sm" }) => (
    <Menu position="bottom-end" withinPortal shadow="md" width={190}>
        <Menu.Target>
            <ActionIcon variant="subtle" color="gray" size={size} radius="xl" aria-label={`Move "${task.title}"`} onClick={(e) => e.stopPropagation()}>
                <Icon name="more" size={size === "lg" ? 18 : 15} />
            </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
            <Menu.Label>Move to</Menu.Label>
            {moves.map((c) => (
                <Menu.Item key={c.key} onClick={() => onMove(task, c)} leftSection={<span className={`tk-dot tk-dot--${c.key}`} />}>
                    {CLOSED_STATUSES.includes(task.status) && c.key !== "done" ? `Reopen in ${c.label}` : c.label}
                </Menu.Item>
            ))}
        </Menu.Dropdown>
    </Menu>
);

const BoardCard = ({ task, to, showAssignees, onMove, dragging, onDragStart, onDragEnd, phone }) => {
    const due = dueLabel(task);
    const total = Number(task.checklistTotal) || 0;
    const done = Number(task.checklistDone) || 0;
    const moves = movesFor(task);
    const next = phone ? nextStepFor(task) : null;
    const others = next ? moves.filter((c) => c.key !== next.col.key) : moves;
    const showFoot = task.priority === "high" || task.priority === "urgent" || showAssignees;
    return (
        <Card
            padding={phone ? "sm" : "xs"}
            className={`tk-bcard ${phone ? "tk-bcard--phone" : ""} ${task.isOverdue ? "tk-card--overdue" : ""} ${dragging ? "tk-bcard--dragging" : ""}`}
            draggable={!phone && moves.length > 0}
            onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", task._id);
                onDragStart(task._id);
            }}
            onDragEnd={onDragEnd}
        >
            <Group justify="space-between" wrap="nowrap" gap={4} align="flex-start">
                <Text component={Link} to={to} fw={600} size="sm" lineClamp={2} className="tk-bcard__title" draggable={false}>
                    {task.title}
                </Text>
                {others.length ? <MoveMenu task={task} moves={others} onMove={onMove} size={phone ? "lg" : "sm"} /> : null}
            </Group>
            <Group gap={8} mt={6} className="tk-meta" wrap="wrap">
                {due ? (
                    <span className={task.isOverdue ? "tk-meta__item tk-meta__item--danger" : "tk-meta__item"}>
                        <Icon name="due" size={12} /> {due.replace(/^Due /, "")}
                    </span>
                ) : null}
                {total ? (
                    <span className="tk-meta__item">
                        <Icon name="tasks" size={12} /> {done}/{total}
                    </span>
                ) : null}
                {task.needsFollowUp ? (
                    <span className="tk-meta__item" title="Update requested">
                        <Icon name="flag" size={12} /> {phone ? "Update asked" : ""}
                    </span>
                ) : null}
            </Group>
            {task.status === "blocked" && task.blockedReason ? (
                <Text size="xs" c="red.7" mt={4} lineClamp={2}>
                    {task.blockedReason}
                </Text>
            ) : null}
            {total ? <Progress value={(done / total) * 100} size={3} mt={6} color="teal" aria-hidden="true" /> : null}
            {showFoot || next ? (
                <Group justify="space-between" mt={8} gap={6} wrap="nowrap" align="center">
                    <Group gap={6} wrap="nowrap">
                        <PriorityTag priority={task.priority} size="xs" />
                        {showAssignees ? <AssigneeAvatars task={task} size={22} /> : null}
                    </Group>
                    {next ? (
                        <Button size="compact-sm" radius="xl" variant="light" color={next.col.key === "done" ? "teal" : "gold"} leftSection={<Icon name={next.icon} size={14} />} onClick={() => onMove(task, next.col)}>
                            {next.label}
                        </Button>
                    ) : null}
                </Group>
            ) : null}
        </Card>
    );
};

const EmptyColumn = ({ col, droppable }) => (
    <Text size="xs" c="dimmed" ta="center" className="tk-col__empty">
        {droppable ? "Drop here" : col.key === "done" ? "Nothing finished yet" : col.key === "blocked" ? "Nothing blocked" : "No tasks"}
    </Text>
);

/**
 * Phone board: a sticky switcher (each column with its count), one full-width column at a time, swipe left/right
 * to change column, and a one-tap next step on every card (Start, Mark done, Unblock) plus a "Move to" menu.
 */
const PhoneBoard = ({ items, loading, basePath, showAssignees, onMove }) => {
    const [active, setActive] = useState("todo");
    const touch = useRef(null);
    const index = BOARD_COLUMNS.findIndex((c) => c.key === active);
    const col = BOARD_COLUMNS[index] || BOARD_COLUMNS[0];
    const cards = items.filter((t) => col.statuses.includes(t.status));
    const go = (step) => {
        const next = BOARD_COLUMNS[index + step];
        if (next) setActive(next.key);
    };

    return (
        <div className="tk-pboard">
            <div className="tk-pboard__tabs" role="tablist" aria-label="Board columns">
                {BOARD_COLUMNS.map((c) => {
                    const count = items.filter((t) => c.statuses.includes(t.status)).length;
                    const on = c.key === col.key;
                    return (
                        <UnstyledButton key={c.key} role="tab" aria-selected={on} className={`tk-pboard__tab ${on ? "tk-pboard__tab--on" : ""}`} onClick={() => setActive(c.key)}>
                            <span className={`tk-dot tk-dot--${c.key}`} aria-hidden="true" />
                            <span className="tk-pboard__label">{c.label}</span>
                            <span className="tk-pboard__count">{loading ? "·" : count}</span>
                        </UnstyledButton>
                    );
                })}
            </div>
            <section
                className="tk-pboard__col"
                role="tabpanel"
                aria-label={`${col.label}, ${cards.length} tasks`}
                onTouchStart={(e) => {
                    const t = e.touches[0];
                    touch.current = { x: t.clientX, y: t.clientY };
                }}
                onTouchEnd={(e) => {
                    const start = touch.current;
                    touch.current = null;
                    if (!start) return;
                    const t = e.changedTouches[0];
                    const dx = t.clientX - start.x;
                    const dy = t.clientY - start.y;
                    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
                }}
            >
                <Stack gap={10}>
                    {loading ? (
                        <>
                            <Skeleton height={92} radius="md" />
                            <Skeleton height={92} radius="md" />
                            <Skeleton height={92} radius="md" />
                        </>
                    ) : cards.length ? (
                        cards.map((t) => (
                            <BoardCard key={t._id} phone task={t} to={`${basePath}/${encodeURIComponent(t._id)}`} showAssignees={showAssignees} onMove={onMove} onDragStart={() => {}} onDragEnd={() => {}} />
                        ))
                    ) : (
                        <EmptyColumn col={col} />
                    )}
                </Stack>
                <Group justify="space-between" mt="sm" className="tk-pboard__pager">
                    {index > 0 ? (
                        <Button variant="subtle" color="gray" size="compact-sm" leftSection={<Icon name="back" size={14} />} onClick={() => go(-1)}>
                            {BOARD_COLUMNS[index - 1].label}
                        </Button>
                    ) : (
                        <span />
                    )}
                    {index < BOARD_COLUMNS.length - 1 ? (
                        <Button variant="subtle" color="gray" size="compact-sm" rightSection={<Icon name="chevron-right" size={14} />} onClick={() => go(1)}>
                            {BOARD_COLUMNS[index + 1].label}
                        </Button>
                    ) : null}
                </Group>
            </section>
        </div>
    );
};

/**
 * Kanban board: To do · In progress · Blocked · Done. Desktop: four columns, drag a card to another column (or use its
 * menu). Phone: one column at a time (see PhoneBoard). `onMove(task, column)` does the server call and asks for a
 * reason when one is needed.
 */
const TaskBoard = ({ items, loading, basePath, showAssignees, onMove }) => {
    const phone = useMediaQuery("(max-width: 899px)");
    const [dragId, setDragId] = useState(null);
    const [over, setOver] = useState(null);
    // Any drag that ends anywhere (or is cancelled) clears the board's drag state.
    useEffect(() => {
        const clear = () => {
            window.setTimeout(() => {
                setDragId(null);
                setOver(null);
            }, 0);
        };
        window.addEventListener("dragend", clear);
        window.addEventListener("drop", clear);
        return () => {
            window.removeEventListener("dragend", clear);
            window.removeEventListener("drop", clear);
        };
    }, []);

    if (phone) return <PhoneBoard items={items} loading={loading} basePath={basePath} showAssignees={showAssignees} onMove={onMove} />;

    const dragTask = items.find((t) => t._id === dragId) || null;
    const canDropOn = (col) => Boolean(dragTask && movesFor(dragTask).some((c) => c.key === col.key));

    return (
        <div className="tk-board" role="list" aria-label="Task board">
            {BOARD_COLUMNS.map((col) => {
                const cards = items.filter((t) => col.statuses.includes(t.status));
                const droppable = canDropOn(col);
                const muted = dragTask && !droppable && boardColumnOf(dragTask) !== col.key;
                return (
                    <section
                        key={col.key}
                        role="listitem"
                        aria-label={`${col.label}, ${cards.length} tasks`}
                        className={`tk-col ${over === col.key && droppable ? "tk-col--over" : ""} ${muted ? "tk-col--muted" : ""}`}
                        onDragOver={(e) => {
                            if (!droppable) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = "move";
                            if (over !== col.key) setOver(col.key);
                        }}
                        onDragLeave={(e) => {
                            if (!e.currentTarget.contains(e.relatedTarget)) setOver(null);
                        }}
                        onDrop={(e) => {
                            e.preventDefault();
                            setOver(null);
                            // Only a drag that started on this board counts: the dropped id must match the card being
                            // dragged (a stale or foreign drag never moves anything).
                            const id = e.dataTransfer.getData("text/plain");
                            const active = dragId;
                            setDragId(null);
                            if (!active || id !== active) return;
                            const task = items.find((t) => t._id === id);
                            if (task && movesFor(task).some((c) => c.key === col.key)) onMove(task, col);
                        }}
                    >
                        <Group justify="space-between" className="tk-col__head" wrap="nowrap">
                            <Group gap={6} wrap="nowrap">
                                <span className={`tk-dot tk-dot--${col.key}`} aria-hidden="true" />
                                <Text size="sm" fw={700}>
                                    {col.label}
                                </Text>
                            </Group>
                            <Badge size="sm" variant="light" color={col.color} radius="sm">
                                {loading ? "…" : cards.length}
                            </Badge>
                        </Group>
                        <Stack gap={8} className="tk-col__body">
                            {loading ? (
                                <>
                                    <Skeleton height={70} radius="md" />
                                    <Skeleton height={70} radius="md" />
                                </>
                            ) : cards.length ? (
                                cards.map((t) => (
                                    <BoardCard
                                        key={t._id}
                                        task={t}
                                        to={`${basePath}/${encodeURIComponent(t._id)}`}
                                        showAssignees={showAssignees}
                                        onMove={onMove}
                                        dragging={dragId === t._id}
                                        onDragStart={setDragId}
                                        onDragEnd={() => {
                                            setDragId(null);
                                            setOver(null);
                                        }}
                                    />
                                ))
                            ) : (
                                <EmptyColumn col={col} droppable={droppable} />
                            )}
                        </Stack>
                    </section>
                );
            })}
        </div>
    );
};

export default TaskBoard;
