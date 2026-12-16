import { ActionIcon, Group, Loader, Text, TextInput, Tooltip, UnstyledButton } from "@mantine/core";
import { IconCheck, IconChevronRight, IconCircleCheckFilled, IconFolder, IconFolderOpen, IconFolderPlus, IconX } from "@tabler/icons-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createKbFolder, listKbFolders } from "../../api/kb.api";
import { toApiError } from "../../utils/errors";

const byLabel = (a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base", numeric: true });

/**
 * The knowledge-base folders as an expandable tree (loaded one level at a time from the server's copy of the Drive
 * tree, already limited to what the member can see). Tap a folder to pick it; the arrow opens it; the folder-plus
 * button makes a subfolder right there. Folders files can't go in directly (e.g. a top "Restricted" folder) open
 * instead of being picked.
 *
 * @param {{ selectedId: string, onSelect: (folder) => void, onMeta?: ({ treeReady, driveReady, driveProblem }) => void, onError?: (err) => void }} props
 */
const KbFolderTree = ({ selectedId, onSelect, onMeta, onError }) => {
    // parentId ("" = top) → { items, loading }
    const [levels, setLevels] = useState({});
    const [expanded, setExpanded] = useState(() => new Set());
    const [adding, setAdding] = useState(null); // parent folder id
    const [newName, setNewName] = useState("");
    const [creating, setCreating] = useState(false);
    const alive = useRef(true);
    const metaRef = useRef(onMeta);
    metaRef.current = onMeta;
    const errorRef = useRef(onError);
    errorRef.current = onError;

    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
        };
    }, []);

    const load = useCallback(async (parentId) => {
        setLevels((l) => ({ ...l, [parentId]: { items: l[parentId]?.items || null, loading: true } }));
        try {
            const data = await listKbFolders(parentId);
            if (!alive.current) return;
            const items = data?.children || [];
            setLevels((l) => ({ ...l, [parentId]: { items, loading: false } }));
            if (!parentId) {
                metaRef.current?.({ treeReady: Boolean(data?.treeReady), driveReady: Boolean(data?.driveReady), driveProblem: data?.driveProblem || "" });
                // One top folder (e.g. a branch member's own branch): open it straight away.
                if (items.length === 1) {
                    setExpanded((s) => new Set(s).add(items[0].id));
                    load(items[0].id);
                }
            }
        } catch (err) {
            if (!alive.current) return;
            setLevels((l) => ({ ...l, [parentId]: { items: l[parentId]?.items || [], loading: false } }));
            if (toApiError(err).kind !== "cancelled") errorRef.current?.(err);
        }
    }, []);

    useEffect(() => {
        load("");
    }, [load]);

    const open = (id) => {
        setExpanded((s) => new Set(s).add(id));
        if (!levels[id]) load(id);
    };
    const toggle = (id) => {
        if (expanded.has(id)) {
            setExpanded((s) => {
                const next = new Set(s);
                next.delete(id);
                return next;
            });
        } else open(id);
    };

    const pick = (f) => {
        if (f.canSave) {
            onSelect(f);
            if (f.hasChildren && !expanded.has(f.id)) open(f.id);
        } else toggle(f.id);
    };

    const startAdding = (parentId) => {
        open(parentId);
        setAdding(parentId);
        setNewName("");
    };

    const create = async () => {
        const name = newName.trim();
        if (!name || !adding) return;
        const parentId = adding;
        setCreating(true);
        try {
            const r = await createKbFolder(parentId, name);
            if (!alive.current) return;
            const folder = { ...r.folder, hasChildren: false };
            setLevels((l) => {
                const items = (l[parentId]?.items || []).filter((x) => x.id !== folder.id);
                const next = { ...l, [parentId]: { items: [...items, folder].sort(byLabel), loading: false } };
                // The parent now has a subfolder: show its arrow.
                for (const [k, v] of Object.entries(next)) {
                    if (v.items?.some((x) => x.id === parentId)) next[k] = { ...v, items: v.items.map((x) => (x.id === parentId ? { ...x, hasChildren: true } : x)) };
                }
                return next;
            });
            setAdding(null);
            setNewName("");
            if (folder.canSave) onSelect(folder);
        } catch (err) {
            errorRef.current?.(err);
        } finally {
            if (alive.current) setCreating(false);
        }
    };

    const addRow = (parentId, depth) => (
        <div className="kb-tree__add" style={{ "--depth": depth }}>
            <IconFolderPlus size={18} stroke={1.6} className="kb-tree__icon" />
            <TextInput
                size="xs"
                style={{ flex: 1 }}
                placeholder="New folder name"
                value={newName}
                maxLength={100}
                autoFocus
                disabled={creating}
                onChange={(e) => setNewName(e.currentTarget.value)}
                onKeyDown={(e) => {
                    if (e.key === "Enter") {
                        e.preventDefault();
                        create();
                    } else if (e.key === "Escape") {
                        e.preventDefault();
                        setAdding(null);
                    }
                }}
                aria-label="New folder name"
            />
            <ActionIcon size="md" variant="filled" onClick={create} loading={creating} disabled={!newName.trim()} aria-label="Create folder">
                <IconCheck size={16} />
            </ActionIcon>
            <ActionIcon size="md" variant="default" onClick={() => setAdding(null)} disabled={creating} aria-label="Cancel new folder">
                <IconX size={16} />
            </ActionIcon>
        </div>
    );

    const renderLevel = (parentId, depth) =>
        (levels[parentId]?.items || []).map((f) => {
            const isOpen = expanded.has(f.id);
            const isSelected = f.id === selectedId;
            const child = levels[f.id];
            const canOpen = f.hasChildren || Boolean(child?.items?.length) || adding === f.id;
            const FolderIcon = isOpen ? IconFolderOpen : IconFolder;
            return (
                <div key={f.id} role="treeitem" aria-level={depth + 1} aria-expanded={canOpen ? isOpen : undefined} aria-selected={isSelected}>
                    <div className={`kb-tree__row${isSelected ? " is-selected" : ""}${f.canSave ? "" : " is-browse"}`} style={{ "--depth": depth }}>
                        {canOpen ? (
                            <ActionIcon
                                size="sm"
                                variant="subtle"
                                color="gray"
                                className={`kb-tree__toggle${isOpen ? " is-open" : ""}`}
                                onClick={() => toggle(f.id)}
                                aria-label={`${isOpen ? "Close" : "Open"} ${f.label}`}
                            >
                                <IconChevronRight size={16} />
                            </ActionIcon>
                        ) : (
                            <span className="kb-tree__toggle-space" />
                        )}
                        <UnstyledButton className="kb-tree__main" onClick={() => pick(f)} title={f.canSave ? f.path : `${f.path} — open it and pick a folder inside`}>
                            <FolderIcon size={18} stroke={1.6} className="kb-tree__icon" />
                            <span className="kb-tree__label">{f.label}</span>
                            {isSelected ? <IconCircleCheckFilled size={18} className="kb-tree__check" /> : null}
                        </UnstyledButton>
                        {f.canCreate ? (
                            <Tooltip label={`New folder in ${f.label}`} openDelay={400}>
                                <ActionIcon size="sm" variant="subtle" color="gray" className="kb-tree__plus" onClick={() => startAdding(f.id)} aria-label={`New folder in ${f.label}`}>
                                    <IconFolderPlus size={16} />
                                </ActionIcon>
                            </Tooltip>
                        ) : null}
                    </div>
                    {isOpen ? (
                        <div role="group">
                            {child?.loading && !child?.items ? (
                                <div className="kb-tree__note" style={{ "--depth": depth + 1 }}>
                                    <Loader size="xs" />
                                </div>
                            ) : null}
                            {child?.items ? renderLevel(f.id, depth + 1) : null}
                            {child?.items && !child.items.length && adding !== f.id ? (
                                <div className="kb-tree__note" style={{ "--depth": depth + 1 }}>
                                    <Text size="xs" c="dimmed">
                                        No folders inside
                                    </Text>
                                </div>
                            ) : null}
                            {adding === f.id ? addRow(f.id, depth + 1) : null}
                        </div>
                    ) : null}
                </div>
            );
        });

    const root = levels[""];
    return (
        <div className="kb-tree" role="tree" aria-label="Knowledge base folders">
            {!root || (root.loading && !root.items) ? (
                <Group justify="center" gap="xs" p="md">
                    <Loader size="sm" />
                    <Text size="xs" c="dimmed">
                        Loading folders…
                    </Text>
                </Group>
            ) : root.items.length ? (
                renderLevel("", 0)
            ) : (
                <Text size="xs" c="dimmed" p="sm">
                    No folders you can save in. Ask a Wizz owner for access to a Drive folder.
                </Text>
            )}
        </div>
    );
};

export default KbFolderTree;
