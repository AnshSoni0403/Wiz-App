/**
 * Shared editor for deck slides and proposal sections: edit title + text, reorder (slides), stale badges with
 * "Refresh selected", and "Rewrite with Wizz" (the rewrite comes back as a pending change to Apply or Dismiss).
 */
import { ActionIcon, Alert, Badge, Button, Checkbox, Group, Modal, Paper, SegmentedControl, Stack, Text, TextInput, Textarea, Tooltip } from "@mantine/core";
import { useEffect, useState } from "react";
import Icon from "../../../components/Icon";
import Markdown from "../../../components/Markdown";
import * as api from "../../../api/siPartner.api";
import { ProposalCard } from "../shared";

function ItemCard({ item, index, count, textKey, textLabel, markdown, busy, checked, onCheck, onSave, onMove, onRewrite }) {
    const [title, setTitle] = useState(item.title || "");
    const [text, setText] = useState(item[textKey] || "");
    const [view, setView] = useState("edit");
    const dirty = title !== (item.title || "") || text !== (item[textKey] || "");
    // Server changes (refresh, apply, another device) replace the text unless it is being edited here.
    useEffect(() => {
        if (!dirty) {
            setTitle(item.title || "");
            setText(item[textKey] || "");
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [item.title, item[textKey]]);

    return (
        <Paper withBorder p="sm" className={`sip-item${item.stale ? " sip-item--stale" : ""}`}>
            <Group justify="space-between" gap={6} wrap="nowrap" mb={6}>
                <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
                    {item.stale ? <Checkbox size="xs" checked={checked} onChange={(e) => onCheck(e.currentTarget.checked)} aria-label={`Select “${item.title}” to refresh`} /> : null}
                    <Text size="xs" c="dimmed" fw={600}>
                        {index + 1}.
                    </Text>
                    {item.kind ? <Badge color="gray">{String(item.kind).replace(/_/g, " ")}</Badge> : null}
                    {item.stale ? <Badge color="orange">Needs refresh</Badge> : null}
                    {item.edited ? <Badge color="blue">Edited</Badge> : null}
                </Group>
                <Group gap={0} wrap="nowrap">
                    {onMove ? (
                        <>
                            <ActionIcon size="sm" aria-label="Move up" disabled={busy || index === 0} onClick={() => onMove(-1)}>
                                <Icon name="chevron-down" size={15} className="sip-rot180" />
                            </ActionIcon>
                            <ActionIcon size="sm" aria-label="Move down" disabled={busy || index === count - 1} onClick={() => onMove(1)}>
                                <Icon name="chevron-down" size={15} />
                            </ActionIcon>
                        </>
                    ) : null}
                    <Tooltip label="Rewrite with Wizz">
                        <ActionIcon size="sm" aria-label={`Rewrite “${item.title}” with Wizz`} disabled={busy} onClick={onRewrite}>
                            <Icon name="sparkle" size={15} />
                        </ActionIcon>
                    </Tooltip>
                </Group>
            </Group>
            <TextInput aria-label="Title" value={title} onChange={(e) => setTitle(e.currentTarget.value)} maxLength={200} disabled={busy} fw={600} mb={6} />
            {markdown ? (
                <SegmentedControl
                    size="xs"
                    fullWidth={false}
                    mb={6}
                    value={view}
                    onChange={setView}
                    data={[
                        { value: "edit", label: "Edit" },
                        { value: "preview", label: "Preview" },
                    ]}
                />
            ) : null}
            {markdown && view === "preview" ? (
                <div className="sip-preview">
                    <Markdown text={text} />
                </div>
            ) : (
                <Textarea aria-label={textLabel} value={text} onChange={(e) => setText(e.currentTarget.value)} minRows={3} maxRows={14} maxLength={20000} disabled={busy} className={markdown ? "sip-mono" : ""} />
            )}
            {dirty ? (
                <Group justify="flex-end" gap="xs" mt={6}>
                    <Button
                        size="compact-sm"
                        variant="default"
                        onClick={() => {
                            setTitle(item.title || "");
                            setText(item[textKey] || "");
                        }}
                        disabled={busy}
                    >
                        Undo
                    </Button>
                    <Button size="compact-sm" onClick={() => onSave({ key: item.key, title, [textKey]: text })} disabled={busy || !title.trim()}>
                        Save
                    </Button>
                </Group>
            ) : null}
        </Paper>
    );
}

/** Modal: instruction → POST /rewrite → the pending change(s) Wizz made, with Apply / Dismiss. */
function RewriteModal({ project, target, item, onClose, run }) {
    const [instruction, setInstruction] = useState("");
    const [result, setResult] = useState(null);
    const [working, setWorking] = useState(false);
    const [problem, setProblem] = useState("");
    useEffect(() => {
        setInstruction("");
        setResult(null);
        setProblem("");
    }, [item?.key]);
    const ask = async () => {
        setWorking(true);
        setProblem("");
        const res = await run("Wizz is rewriting… (up to two minutes)", () => api.rewrite(project.id, target, item.key, instruction.trim()));
        setWorking(false);
        if (res && res !== true) setResult(res);
        else if (!res) setProblem("Wizz couldn't rewrite this now. Please try again, or edit the text yourself.");
    };
    // The proposal's live status comes from the project chat (it changes after Apply / Dismiss).
    const ids = new Set((result?.proposals || []).map((p) => p.id));
    const live = (project.chat || []).flatMap((m) => m.proposals || []).filter((p) => ids.has(p.id));
    const cards = live.length ? live : result?.proposals || [];
    const apply = (p) => run("Applying…", () => api.applyProposals(project.id, project.revision, [p.id]));
    const dismiss = (p) => run("Dismissing…", () => api.dismissProposals(project.id, [p.id]), { quiet: true });
    return (
        <Modal opened={Boolean(item)} onClose={onClose} size="lg" title={<Text fw={600}>Rewrite “{item?.title}” with Wizz</Text>}>
            <Stack gap="sm">
                {!result ? (
                    <>
                        <Textarea
                            label="What should change?"
                            placeholder="e.g. Shorter, friendlier, and mention 24×7 monitoring"
                            value={instruction}
                            onChange={(e) => setInstruction(e.currentTarget.value)}
                            minRows={2}
                            maxLength={1000}
                            data-autofocus
                        />
                        {problem ? <Alert color="red">{problem}</Alert> : null}
                        <Group justify="flex-end">
                            <Button variant="default" onClick={onClose}>
                                Cancel
                            </Button>
                            <Button onClick={ask} loading={working} disabled={!instruction.trim()} leftSection={<Icon name="sparkle" size={16} />}>
                                Rewrite
                            </Button>
                        </Group>
                    </>
                ) : (
                    <>
                        {result.reply ? (
                            <div className="sip-preview">
                                <Markdown text={result.reply} />
                            </div>
                        ) : null}
                        {cards.length ? (
                            cards.map((p) => <ProposalCard key={p.id} proposal={p} quote={project.quote} busy={false} onApply={apply} onDismiss={dismiss} />)
                        ) : (
                            <Text size="sm" c="dimmed">
                                Wizz did not suggest a change.
                            </Text>
                        )}
                        <Group justify="flex-end">
                            <Button variant="default" onClick={onClose}>
                                Close
                            </Button>
                        </Group>
                    </>
                )}
            </Stack>
        </Modal>
    );
}

/**
 * items: [{ key, title, <textKey>, kind, edited, stale }] already in display order.
 * onSave({key,title,<textKey>}), onMove?(fromIndex, delta), onRefresh(keys), target "slide" | "section".
 */
export default function EditableItems({ project, items, textKey, textLabel, markdown = false, target, busy, run, onSave, onMove, onRefresh }) {
    const [picked, setPicked] = useState([]);
    const [rewriting, setRewriting] = useState(null);
    const staleKeys = items.filter((i) => i.stale).map((i) => i.key);
    const selected = picked.filter((k) => staleKeys.includes(k));

    return (
        <Stack gap="sm">
            {staleKeys.length ? (
                <Alert color="orange" icon={<Icon name="refresh" size={18} />}>
                    <Stack gap={6}>
                        <Text size="sm">
                            {staleKeys.length} {target === "slide" ? "slide" : "section"}
                            {staleKeys.length === 1 ? "" : "s"} no longer match the requirements or quote. Refreshing rewrites only the ones you
                            select; your other edits stay.
                        </Text>
                        <Group gap="xs">
                            <Button size="compact-sm" variant="subtle" color="orange" onClick={() => setPicked(selected.length === staleKeys.length ? [] : staleKeys)} disabled={busy}>
                                {selected.length === staleKeys.length ? "Clear selection" : "Select all stale"}
                            </Button>
                            <Button
                                size="compact-sm"
                                color="orange"
                                leftSection={<Icon name="refresh" size={14} />}
                                disabled={busy || selected.length === 0}
                                onClick={async () => {
                                    if (await onRefresh(selected)) setPicked([]);
                                }}
                            >
                                Refresh selected ({selected.length})
                            </Button>
                        </Group>
                    </Stack>
                </Alert>
            ) : null}
            {items.map((item, index) => (
                <ItemCard
                    key={item.key}
                    item={item}
                    index={index}
                    count={items.length}
                    textKey={textKey}
                    textLabel={textLabel}
                    markdown={markdown}
                    busy={busy}
                    checked={picked.includes(item.key)}
                    onCheck={(on) => setPicked((list) => (on ? [...new Set([...list, item.key])] : list.filter((k) => k !== item.key)))}
                    onSave={onSave}
                    onMove={onMove ? (delta) => onMove(index, delta) : null}
                    onRewrite={() => setRewriting(item)}
                />
            ))}
            <RewriteModal project={project} target={target} item={rewriting} onClose={() => setRewriting(null)} run={run} />
        </Stack>
    );
}
