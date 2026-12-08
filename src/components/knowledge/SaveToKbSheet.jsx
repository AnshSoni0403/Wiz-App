import { Alert, Anchor, Breadcrumbs, Button, Group, Loader, Progress, SegmentedControl, Stack, Text, TextInput, Textarea, UnstyledButton } from "@mantine/core";
import { IconBrandGoogleDrive, IconChevronRight, IconDatabase, IconFile, IconFolder, IconFolderPlus, IconMovie, IconPhoto, IconSearch } from "@tabler/icons-react";
import { useCallback, useEffect, useRef, useState } from "react";
import Sheet from "../Sheet";
import { cancelKbUpload, commitKbUpload, createKbFolder, listKbFolders, searchKbFolders, startKbUpload } from "../../api/kb.api";
import { friendlyMessage, toApiError } from "../../utils/errors";

const sizeLabel = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const fileIcon = (type) => (type?.startsWith("image/") ? IconPhoto : type?.startsWith("video/") ? IconMovie : IconFile);
const MAX_BYTES = 200 * 1024 * 1024;

/**
 * "Save to knowledge base" for a file attached in chat. The file is sent at once (with progress) while the member
 * picks: Google Drive or knowledge base only → a folder from the knowledge-base tree (browse, search, or make a new
 * subfolder) → the file name → an optional description. A file with the same name already in that folder asks:
 * replace it, or keep both. Closing without saving discards the uploaded file.
 */
const SaveToKbSheet = ({ open, file, onClose, onSaved }) => {
    const [upload, setUpload] = useState(null);
    const [progress, setProgress] = useState(0);
    const [destination, setDestination] = useState("drive");
    const [level, setLevel] = useState(null);
    const [folderId, setFolderId] = useState("");
    const [loadingLevel, setLoadingLevel] = useState(false);
    const [query, setQuery] = useState("");
    const [results, setResults] = useState(null);
    const [newFolder, setNewFolder] = useState(null);
    const [name, setName] = useState("");
    const [description, setDescription] = useState("");
    const [conflict, setConflict] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const uploadRef = useRef(null);
    const savedRef = useRef(false);

    const media = /^(image|video|audio)\//.test(file?.type || "");
    const tooBig = (file?.size || 0) > MAX_BYTES;

    // Send the file as soon as the sheet opens.
    useEffect(() => {
        if (!open || !file) return undefined;
        setUpload(null);
        setProgress(0);
        setFolderId("");
        setQuery("");
        setResults(null);
        setNewFolder(null);
        setDescription("");
        setConflict(null);
        setError(null);
        setName(file.name || "");
        savedRef.current = false;
        if (tooBig) return undefined;
        const controller = new AbortController();
        startKbUpload(file, { onProgress: setProgress, signal: controller.signal })
            .then((u) => {
                uploadRef.current = u;
                setUpload(u);
                setName(u?.suggestedName || file.name || "");
            })
            .catch((err) => {
                if (toApiError(err).kind !== "cancelled") setError(err);
            });
        return () => {
            controller.abort();
            // Closed without saving: drop the uploaded file on the server.
            const u = uploadRef.current;
            uploadRef.current = null;
            if (u?.id && !savedRef.current) cancelKbUpload(u.id).catch(() => {});
        };
    }, [open, file, tooBig]);

    const loadLevel = useCallback((id) => {
        const controller = new AbortController();
        setLoadingLevel(true);
        listKbFolders(id, { signal: controller.signal })
            .then((data) => {
                setLevel(data);
                if (!data?.driveReady) setDestination("kb");
            })
            .catch((err) => {
                if (toApiError(err).kind !== "cancelled") setError(err);
            })
            .finally(() => {
                if (!controller.signal.aborted) setLoadingLevel(false);
            });
        return controller;
    }, []);

    useEffect(() => {
        if (!open) return undefined;
        const c = loadLevel(folderId);
        return () => c.abort();
    }, [open, folderId, loadLevel]);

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

    const openFolder = (id) => {
        setFolderId(id || "");
        setQuery("");
        setResults(null);
        setNewFolder(null);
        setConflict(null);
    };

    const makeFolder = async () => {
        const n = (newFolder || "").trim();
        if (!n) return;
        setBusy(true);
        setError(null);
        try {
            const r = await createKbFolder(folderId, n);
            openFolder(r?.folder?.id);
        } catch (err) {
            setError(err);
        } finally {
            setBusy(false);
        }
    };

    const canSave = Boolean(upload?.id && level?.canSaveHere && name.trim() && !busy);

    const save = async (onConflict) => {
        if (!canSave) return;
        setBusy(true);
        setError(null);
        try {
            const data = await commitKbUpload(upload.id, {
                destination,
                folderId,
                name: onConflict === "keep_both" && conflict?.freeName ? conflict.freeName : name.trim(),
                description: description.trim(),
                ...(onConflict ? { onConflict } : {}),
            });
            savedRef.current = true;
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
    const here = level?.folder;
    const rows = results || (loadingLevel ? [] : level?.children) || [];

    return (
        <Sheet
            open={open}
            title="Save to knowledge base"
            onClose={onClose}
            busy={busy}
            footer={
                <Group justify="flex-end" gap="sm">
                    <Button variant="default" onClick={onClose} disabled={busy}>
                        Cancel
                    </Button>
                    <Button onClick={() => save(null)} loading={busy} disabled={!canSave || Boolean(conflict)}>
                        Save
                    </Button>
                </Group>
            }
        >
            <Stack gap="md">
                <Group gap="sm" wrap="nowrap" className="kb-save__file">
                    <FileIcon size={28} stroke={1.5} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                        <Text size="sm" fw={600} truncate>
                            {file?.name || "File"}
                        </Text>
                        <Text size="xs" c="dimmed">
                            {sizeLabel(file?.size || 0)}
                            {upload ? " · uploaded" : tooBig ? "" : ` · uploading ${progress}%`}
                        </Text>
                        {!upload && !tooBig && !error ? <Progress value={progress} size="xs" mt={4} aria-label="Upload progress" /> : null}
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
                        value={destination}
                        onChange={(v) => {
                            setDestination(v);
                            setConflict(null);
                        }}
                        data={[
                            {
                                value: "drive",
                                disabled: level ? !level.driveReady : false,
                                label: (
                                    <Group gap={6} justify="center" wrap="nowrap">
                                        <IconBrandGoogleDrive size={16} /> Google Drive
                                    </Group>
                                ),
                            },
                            {
                                value: "kb",
                                label: (
                                    <Group gap={6} justify="center" wrap="nowrap">
                                        <IconDatabase size={16} /> Knowledge base only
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

                <Stack gap={6}>
                    <Text size="sm" fw={500}>
                        Folder
                    </Text>
                    <Breadcrumbs separator="›" separatorMargin={4} className="kb-save__crumbs">
                        <Anchor component="button" type="button" size="sm" onClick={() => openFolder("")}>
                            Knowledge base
                        </Anchor>
                        {(level?.breadcrumb || []).map((b) => (
                            <Anchor key={b.id} component="button" type="button" size="sm" onClick={() => openFolder(b.id)}>
                                {b.label}
                            </Anchor>
                        ))}
                    </Breadcrumbs>
                    <TextInput
                        size="sm"
                        leftSection={<IconSearch size={14} />}
                        placeholder="Search folders"
                        value={query}
                        onChange={(e) => setQuery(e.currentTarget.value)}
                        aria-label="Search folders"
                    />
                    <div className="kb-save__list" role="list">
                        {loadingLevel && !results ? (
                            <Group justify="center" p="sm">
                                <Loader size="sm" />
                            </Group>
                        ) : null}
                        {rows.map((f) => (
                            <UnstyledButton key={f.id} className="kb-save__row" role="listitem" onClick={() => openFolder(f.id)}>
                                <IconFolder size={18} stroke={1.6} />
                                <span className="kb-save__label">{results ? f.path : f.label}</span>
                                {f.hasChildren || results ? <IconChevronRight size={16} className="kb-save__chev" /> : null}
                            </UnstyledButton>
                        ))}
                        {!loadingLevel && !results && level && !level.children.length ? (
                            <Text size="xs" c="dimmed" p="xs">
                                {level.treeReady ? "No folders inside." : "The folder list isn't ready yet. Ask the Wizz owner to run a Drive sync."}
                            </Text>
                        ) : null}
                        {results && !results.length ? (
                            <Text size="xs" c="dimmed" p="xs">
                                No folder matches “{query.trim()}”.
                            </Text>
                        ) : null}
                    </div>
                    {level?.canCreateHere && !results ? (
                        newFolder === null ? (
                            <Button variant="subtle" size="xs" leftSection={<IconFolderPlus size={14} />} onClick={() => setNewFolder("")} style={{ alignSelf: "flex-start" }}>
                                New folder in {here?.label}
                            </Button>
                        ) : (
                            <Group gap="xs" wrap="nowrap">
                                <TextInput
                                    size="sm"
                                    style={{ flex: 1 }}
                                    placeholder="Folder name"
                                    value={newFolder}
                                    maxLength={100}
                                    autoFocus
                                    onChange={(e) => setNewFolder(e.currentTarget.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                            e.preventDefault();
                                            makeFolder();
                                        }
                                    }}
                                    aria-label="New folder name"
                                />
                                <Button size="sm" onClick={makeFolder} disabled={!newFolder.trim() || busy}>
                                    Create
                                </Button>
                                <Button size="sm" variant="default" onClick={() => setNewFolder(null)} aria-label="Cancel new folder">
                                    ✕
                                </Button>
                            </Group>
                        )
                    ) : null}
                    <Text size="xs" c={level?.canSaveHere ? "teal" : "dimmed"}>
                        {level?.canSaveHere ? `Saving in ${here?.path}${here?.classification ? ` · ${here.classification}` : ""}` : "Open the folder the file belongs in."}
                    </Text>
                </Stack>

                <TextInput
                    label="File name"
                    value={name}
                    maxLength={180}
                    onChange={(e) => {
                        setName(e.currentTarget.value);
                        setConflict(null);
                    }}
                    description="The file type is kept automatically."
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
