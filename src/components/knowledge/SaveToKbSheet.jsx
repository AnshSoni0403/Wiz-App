import { Alert, Badge, Button, Group, Progress, SegmentedControl, Stack, Text, TextInput, Textarea, UnstyledButton } from "@mantine/core";
import { IconBrandGoogleDrive, IconClock, IconDatabase, IconFile, IconFolder, IconFolderCheck, IconFolderQuestion, IconMovie, IconPhoto, IconSearch, IconX } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import Sheet from "../Sheet";
import KbFolderTree from "./KbFolderTree";
import { cancelKbUpload, commitKbUpload, searchKbFolders, startKbUpload } from "../../api/kb.api";
import { friendlyMessage, toApiError } from "../../utils/errors";

const sizeLabel = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const fileIcon = (type) => (type?.startsWith("image/") ? IconPhoto : type?.startsWith("video/") ? IconMovie : IconFile);
const MAX_BYTES = 200 * 1024 * 1024;

// Folders this browser saved into last (shortcuts only: the server checks access again on save).
const RECENT_KEY = "wizz.kb.recentFolders";
const RECENT_MAX = 4;
const readRecent = () => {
    try {
        const list = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]");
        return Array.isArray(list) ? list.filter((f) => f && typeof f.id === "string" && f.canSave).slice(0, RECENT_MAX) : [];
    } catch {
        return [];
    }
};
const rememberFolder = (f) => {
    try {
        const keep = { id: f.id, label: f.label, path: f.path, classification: f.classification || "", canSave: true, canCreate: Boolean(f.canCreate) };
        const list = [keep, ...readRecent().filter((x) => x.id !== f.id)].slice(0, RECENT_MAX);
        window.localStorage.setItem(RECENT_KEY, JSON.stringify(list));
    } catch {
        /* private mode / storage full: no shortcuts */
    }
};

/**
 * "Save to knowledge base" for a file attached in chat. The file is sent at once (with progress) while the member
 * picks: Google Drive or knowledge base only → a folder from the knowledge-base tree (expand, tap to pick, make a
 * subfolder in place, recent folders, search) → the file name → an optional description. A file with the same name
 * already in that folder asks: replace it, or keep both. Closing without saving discards the uploaded file.
 */
const SaveToKbSheet = ({ open, file, onClose, onSaved }) => {
    const [upload, setUpload] = useState(null);
    const [progress, setProgress] = useState(0);
    const [destination, setDestination] = useState("drive");
    const [meta, setMeta] = useState(null);
    const [selected, setSelected] = useState(null);
    const [recent, setRecent] = useState([]);
    const [query, setQuery] = useState("");
    const [results, setResults] = useState(null);
    const [name, setName] = useState("");
    const [description, setDescription] = useState("");
    const [conflict, setConflict] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [treeKey, setTreeKey] = useState(0);
    const [uploadError, setUploadError] = useState(null);
    const uploadRef = useRef(null);
    const sendingRef = useRef(null); // the running upload: a promise of the upload (null when it failed)
    const controllerRef = useRef(null);
    const savedRef = useRef(false);
    const nameTouchedRef = useRef(false);

    const media = /^(image|video|audio)\//.test(file?.type || "");
    const tooBig = (file?.size || 0) > MAX_BYTES;

    const send = () => {
        controllerRef.current?.abort();
        const controller = new AbortController();
        controllerRef.current = controller;
        setUpload(null);
        setUploadError(null);
        setProgress(0);
        sendingRef.current = startKbUpload(file, { onProgress: setProgress, signal: controller.signal })
            .then((u) => {
                if (controller.signal.aborted) return null;
                uploadRef.current = u;
                setUpload(u);
                if (!nameTouchedRef.current) setName(u?.suggestedName || file.name || "");
                return u;
            })
            .catch((err) => {
                if (toApiError(err).kind !== "cancelled" && !controller.signal.aborted) setUploadError(err);
                return null;
            });
    };

    // Send the file as soon as the sheet opens.
    useEffect(() => {
        if (!open || !file) return undefined;
        setSelected(null);
        setRecent(readRecent());
        setQuery("");
        setResults(null);
        setDescription("");
        setConflict(null);
        setError(null);
        setName(file.name || "");
        setTreeKey((k) => k + 1);
        savedRef.current = false;
        nameTouchedRef.current = false;
        uploadRef.current = null;
        sendingRef.current = null;
        if (tooBig) return undefined;
        send();
        return () => {
            controllerRef.current?.abort();
            controllerRef.current = null;
            // Closed without saving: drop the uploaded file on the server.
            const u = uploadRef.current;
            uploadRef.current = null;
            if (u?.id && !savedRef.current) cancelKbUpload(u.id).catch(() => {});
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, file, tooBig]);

    // Folder search (debounced).
    useEffect(() => {
        const q = query.trim();
        if (!open || q.length < 2) {
            setResults(null);
            return undefined;
        }
        const controller = new AbortController();
        const t = window.setTimeout(() => {
            searchKbFolders(q, { signal: controller.signal })
                .then((data) => setResults(data?.results || []))
                .catch(() => {});
        }, 250);
        return () => {
            window.clearTimeout(t);
            controller.abort();
        };
    }, [open, query]);

    const onMeta = (m) => {
        setMeta(m);
        if (!m.driveReady) setDestination("kb");
    };

    const select = (f) => {
        if (!f?.canSave) return;
        setSelected(f);
        setConflict(null);
        setQuery("");
        setResults(null);
    };

    // Save works while the file is still uploading: it waits for the upload, then saves.
    const canSave = Boolean(selected?.canSave && name.trim() && !busy && !tooBig && !uploadError);
    const waiting = busy && !upload;

    const save = async (onConflict) => {
        if (!canSave) return;
        setBusy(true);
        setError(null);
        try {
            const u = uploadRef.current || (await sendingRef.current);
            if (!u?.id) return; // upload failed or was stopped: the footer offers "Upload again"
            const data = await commitKbUpload(u.id, {
                destination,
                folderId: selected.id,
                name: onConflict === "keep_both" && conflict?.freeName ? conflict.freeName : name.trim(),
                description: description.trim(),
                ...(onConflict ? { onConflict } : {}),
            });
            savedRef.current = true;
            rememberFolder(selected);
            onSaved?.(data);
        } catch (err) {
            const e = toApiError(err);
            if (e.code === "NAME_EXISTS") setConflict({ name: e.data?.name || name, freeName: e.data?.freeName || "" });
            else setError(err);
        } finally {
            setBusy(false);
        }
    };

    const FileIcon = fileIcon(file?.type);
    const shortcuts = recent.filter((f) => f.id !== selected?.id);

    return (
        <Sheet
            open={open}
            title="Save to knowledge base"
            onClose={onClose}
            busy={busy}
            footer={
                <Stack gap={6}>
                    {uploadError ? (
                        <Text size="xs" c="red">
                            The file didn’t upload: {friendlyMessage(uploadError)}
                        </Text>
                    ) : null}
                    <Group justify="space-between" gap="sm" wrap="nowrap">
                        <Text size="xs" c="dimmed" truncate style={{ minWidth: 0, flex: 1 }}>
                            {!selected
                                ? "Pick a folder above"
                                : !name.trim()
                                  ? "Type a file name"
                                  : upload || tooBig || uploadError
                                  ? `→ ${selected.path}`
                                  : `Uploading ${progress}% · → ${selected.path}`}
                        </Text>
                        <Group gap="sm" wrap="nowrap" style={{ flexShrink: 0 }}>
                            <Button variant="default" onClick={onClose} disabled={busy}>
                                Cancel
                            </Button>
                            {uploadError ? (
                                <Button onClick={send}>Upload again</Button>
                            ) : (
                                <Button onClick={() => save(null)} loading={busy && !waiting} disabled={(!canSave && !waiting) || Boolean(conflict)}>
                                    {waiting ? `Uploading ${progress}%…` : "Save"}
                                </Button>
                            )}
                        </Group>
                    </Group>
                </Stack>
            }
        >
            <Stack gap="md" className="kb-save">
                <Group gap="sm" wrap="nowrap" className="kb-save__file">
                    <FileIcon size={28} stroke={1.5} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                        <Text size="sm" fw={600} truncate>
                            {file?.name || "File"}
                        </Text>
                        <Text size="xs" c="dimmed">
                            {sizeLabel(file?.size || 0)}
                            {upload ? " · uploaded" : tooBig ? "" : uploadError ? " · upload failed" : ` · uploading ${progress}%`}
                        </Text>
                        {!upload && !tooBig && !uploadError ? <Progress value={progress} size="xs" mt={4} aria-label="Upload progress" /> : null}
                    </div>
                </Group>

                {tooBig ? <Alert color="red">This file is larger than 200 MB. Put it in Drive directly instead.</Alert> : null}
                {error ? (
                    <Alert color="red" withCloseButton onClose={() => setError(null)}>
                        {friendlyMessage(error)}
                    </Alert>
                ) : null}

                <Stack gap={6}>
                    <Text size="sm" fw={500}>
                        Save to
                    </Text>
                    <SegmentedControl
                        fullWidth
                        className="kb-save__dest"
                        value={destination}
                        onChange={(v) => {
                            setDestination(v);
                            setConflict(null);
                        }}
                        data={[
                            {
                                value: "drive",
                                disabled: meta ? !meta.driveReady : false,
                                label: (
                                    <Group gap={6} justify="center" wrap="nowrap">
                                        <IconBrandGoogleDrive size={16} /> <span>Google Drive</span>
                                    </Group>
                                ),
                            },
                            {
                                value: "kb",
                                label: (
                                    <Group gap={6} justify="center" wrap="nowrap">
                                        <IconDatabase size={16} /> <span>Wizz only</span>
                                    </Group>
                                ),
                            },
                        ]}
                    />
                    <Text size="xs" c="dimmed">
                        {destination === "drive"
                            ? "Goes into the company Drive folder; Wizz uses it in answers right away."
                            : "Kept on the Wizz server only; Wizz uses it in answers right away."}
                    </Text>
                </Stack>

                <Stack gap={8}>
                    <Text size="sm" fw={500}>
                        Folder
                    </Text>

                    <div className={`kb-save__target${selected ? " is-set" : ""}`} aria-live="polite">
                        {selected ? <IconFolderCheck size={22} stroke={1.6} /> : <IconFolderQuestion size={22} stroke={1.6} />}
                        <div style={{ minWidth: 0, flex: 1 }}>
                            <Text size="sm" fw={600} truncate>
                                {selected ? selected.label : "No folder picked yet"}
                            </Text>
                            <Text size="xs" c="dimmed" truncate>
                                {selected ? selected.path : "Tap a folder below. Use the folder-plus button to make a new one."}
                            </Text>
                        </div>
                        {selected?.classification ? (
                            <Badge size="sm" variant="light" className="kb-save__badge">
                                {selected.classification}
                            </Badge>
                        ) : null}
                    </div>

                    {shortcuts.length && !results ? (
                        <Group gap={6} wrap="wrap">
                            <IconClock size={14} className="kb-save__recent-icon" aria-hidden />
                            {shortcuts.map((f) => (
                                <Button key={f.id} size="compact-xs" variant="light" color="gray" leftSection={<IconFolder size={12} />} onClick={() => select(f)} title={f.path}>
                                    {f.label}
                                </Button>
                            ))}
                        </Group>
                    ) : null}

                    <TextInput
                        size="sm"
                        leftSection={<IconSearch size={14} />}
                        rightSection={
                            query ? (
                                <UnstyledButton onClick={() => setQuery("")} aria-label="Clear search" style={{ display: "flex" }}>
                                    <IconX size={14} />
                                </UnstyledButton>
                            ) : null
                        }
                        placeholder="Find a folder by name"
                        value={query}
                        onChange={(e) => setQuery(e.currentTarget.value)}
                        aria-label="Find a folder by name"
                    />

                    {results ? (
                        <div className="kb-save__list" role="list">
                            {results.map((f) => (
                                <UnstyledButton
                                    key={f.id}
                                    className={`kb-save__row${f.canSave ? "" : " is-disabled"}`}
                                    role="listitem"
                                    onClick={() => select(f)}
                                    disabled={!f.canSave}
                                    title={f.canSave ? f.path : "Files go in a folder inside this one"}
                                >
                                    <IconFolder size={18} stroke={1.6} />
                                    <span className="kb-save__label">
                                        <Text span size="sm" fw={500}>
                                            {f.label}
                                        </Text>
                                        <Text span size="xs" c="dimmed" display="block" truncate>
                                            {f.path}
                                        </Text>
                                    </span>
                                </UnstyledButton>
                            ))}
                            {!results.length ? (
                                <Text size="xs" c="dimmed" p="xs">
                                    No folder matches “{query.trim()}”.
                                </Text>
                            ) : null}
                        </div>
                    ) : (
                        <KbFolderTree key={treeKey} selectedId={selected?.id || ""} onSelect={select} onMeta={onMeta} onError={setError} />
                    )}
                </Stack>

                <TextInput
                    label="File name"
                    value={name}
                    maxLength={180}
                    onChange={(e) => {
                        nameTouchedRef.current = true;
                        setName(e.currentTarget.value);
                        setConflict(null);
                    }}
                    description="Already filled in; change it only if you want. The file type is kept."
                />
                <Textarea
                    label="Description"
                    autosize
                    minRows={2}
                    maxRows={5}
                    maxLength={2000}
                    value={description}
                    onChange={(e) => setDescription(e.currentTarget.value)}
                    placeholder={media ? "What is in this photo / video? Wizz finds it by this text." : "Optional: a line about what this is"}
                />

                {conflict ? (
                    <Alert color="yellow" title={`“${conflict.name}” is already in this folder`}>
                        <Group gap="xs" mt={4}>
                            <Button size="xs" color="yellow" onClick={() => save("replace")} loading={busy}>
                                Replace it
                            </Button>
                            {conflict.freeName ? (
                                <Button size="xs" variant="default" onClick={() => save("keep_both")} disabled={busy}>
                                    Keep both ({conflict.freeName})
                                </Button>
                            ) : null}
                        </Group>
                    </Alert>
                ) : null}
            </Stack>
        </Sheet>
    );
};

export default SaveToKbSheet;
