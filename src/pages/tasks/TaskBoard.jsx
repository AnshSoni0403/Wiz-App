import { ActionIcon, Badge, Card, Group, Menu, Progress, ScrollArea, Skeleton, Stack, Text } from "@mantine/core";
import { useEffect, useState } from "react";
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

const BoardCard = ({ task, to, showAssignees, onMove, dragging, onDragStart, onDragEnd }) => {
    const due = dueLabel(task);
    const total = Number(task.checklistTotal) || 0;
    const done = Number(task.checklistDone) || 0;
    const moves = movesFor(task);
    return (
        <Card
            padding="xs"
            className={`tk-bcard ${task.isOverdue ? "tk-card--overdue" : ""} ${dragging ? "tk-bcard--dragging" : ""}`}
            draggable={moves.length > 0}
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
                {moves.length ? (
                    <Menu position="bottom-end" withinPortal shadow="md">
                        <Menu.Target>
                            <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Move "${task.title}"`}>
                                <Icon name="more" size={15} />
                            </ActionIcon>
                        </Menu.Target>
                        <Menu.Dropdown>
                            <Menu.Label>Move to</Menu.Label>
                            {moves.map((c) => (
                                <Menu.Item key={c.key} onClick={() => onMove(task, c)} leftSection={<span className={`tk-dot tk-dot--${c.key}`} />}>
                                    {c.label}
                                </Menu.Item>
                            ))}
                        </Menu.Dropdown>
                    </Menu>
                ) : null}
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
                        <Icon name="flag" size={12} />
                    </span>
                ) : null}
            </Group>
            {task.status === "blocked" && task.blockedReason ? (
                <Text size="xs" c="red.7" mt={4} lineClamp={2}>
                    {task.blockedReason}
                </Text>
            ) : null}
            {(task.priority === "high" || task.priority === "urgent" || showAssignees) ? (
                <Group justify="space-between" mt={6} gap={4} wrap="nowrap">
                    <PriorityTag priority={task.priority} size="xs" />
                    {showAssignees ? <AssigneeAvatars task={task} size={20} /> : <span />}
                </Group>
            ) : null}
            {total ? <Progress value={(done / total) * 100} size={3} mt={6} color="teal" aria-hidden="true" /> : null}
        </Card>
    );
};

/**
 * Kanban board: To do · In progress · Blocked · Done. Drag a card to another column (desktop) or use its "Move to"
 * menu (touch). `onMove(task, column)` does the server call (and asks for a reason when one is needed).
 */
const TaskBoard = ({ items, loading, basePath, showAssignees, onMove }) => {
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
    const dragTask = items.find((t) => t._id === dragId) || null;
    const canDropOn = (col) => Boolean(dragTask && movesFor(dragTask).some((c) => c.key === col.key));

    return (
        <ScrollArea type="never" className="tk-board-scroll">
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
                                // Only a drag that started on this board counts: the dropped id must match the card
                                // being dragged (a stale or foreign drag never moves anything).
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
                                    <Text size="xs" c="dimmed" ta="center" className="tk-col__empty">
                                        {droppable ? "Drop here" : col.key === "done" ? "Nothing finished yet" : "No tasks"}
                                    </Text>
                                )}
                            </Stack>
                        </section>
                    );
                })}
            </div>
        </ScrollArea>
    );
};

export default TaskBoard;
