import { Alert, Button, Card, Group, Loader, Text, ThemeIcon } from "@mantine/core";
import { IconAlertTriangle, IconBrandGoogleDrive, IconDownload, IconFileTypeDocx, IconFileTypePdf, IconFileTypeXls, IconFileText, IconTable } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { downloadDocument, getDocument } from "../../api/wizz.api";
import { friendlyMessage } from "../../utils/errors";

const POLL_MS = 3000;
const POLL_LIMIT_MS = 6 * 60 * 1000;
const FILE = {
    pdf: { label: "PDF", icon: IconFileTypePdf },
    docx: { label: "Word", icon: IconFileTypeDocx },
    xlsx: { label: "Excel", icon: IconFileTypeXls },
};

/**
 * A document Wizz is making from the chat ("make this a Google Doc / PDF / Sheet"). While it is being written the card
 * follows it (GET /wizz/documents/:id); when ready it offers the Google Doc / Sheet and the downloads.
 */
const DocumentCard = ({ document: initial }) => {
    const [doc, setDoc] = useState(initial);
    const [busy, setBusy] = useState("");
    const [error, setError] = useState(null);

    useEffect(() => setDoc(initial), [initial]);

    // Follow the document while it is being written.
    useEffect(() => {
        if (!doc?.id || doc.status !== "writing") return undefined;
        const controller = new AbortController();
        const started = Date.now();
        let timer = 0;
        const poll = async () => {
            try {
                const next = await getDocument(doc.id, { signal: controller.signal });
                if (next) setDoc(next);
                if (next?.status !== "writing") return;
            } catch {
                if (controller.signal.aborted) return;
            }
            if (Date.now() - started < POLL_LIMIT_MS) timer = window.setTimeout(poll, POLL_MS);
        };
        timer = window.setTimeout(poll, POLL_MS);
        return () => {
            controller.abort();
            window.clearTimeout(timer);
        };
    }, [doc?.id, doc?.status]);

    if (!doc?.id) return null;
    const sheet = doc.kind === "sheet";
    const KindIcon = sheet ? IconTable : IconFileText;

    const download = async (type) => {
        setBusy(type);
        setError(null);
        try {
            await downloadDocument(doc.id, type);
        } catch (err) {
            setError(err);
        } finally {
            setBusy("");
        }
    };

    return (
        <Card className={`doc-card doc-card--${doc.status}`} padding="sm" role="group" aria-label={`${doc.formatLabel || "Document"}: ${doc.title || "being written"}`}>
            <Group gap="sm" wrap="nowrap" align="flex-start">
                <ThemeIcon variant="light" color="gold" radius="md" size={38}>
                    {doc.status === "writing" ? <Loader size={18} color="gold" /> : <KindIcon size={20} stroke={1.7} />}
                </ThemeIcon>
                <div className="doc-card__main">
                    <Text fw={600} size="sm" lineClamp={2}>
                        {doc.status === "writing" ? `Making your ${doc.formatLabel || "document"}…` : doc.title || doc.formatLabel}
                    </Text>
                    <Text size="xs" c="dimmed">
                        {doc.status === "writing"
                            ? sheet
                                ? "Putting the data into sheets"
                                : "Writing it on the Marwiz letterhead"
                            : doc.status === "failed"
                              ? "Couldn't make this document"
                              : sheet
                                ? "Spreadsheet · Marwiz format"
                                : "Document · Marwiz letterhead"}
                    </Text>
                </div>
            </Group>

            {doc.status === "failed" ? (
                <Text size="sm" c="red.7" mt="xs" role="alert">
                    {doc.error || "Something went wrong. Ask again."}
                </Text>
            ) : null}

            {doc.status === "ready" ? (
                <>
                    <Group gap={6} mt="sm" className="doc-card__actions">
                        {doc.google?.url ? (
                            <Button component="a" href={doc.google.url} target="_blank" rel="noopener noreferrer" size="xs" radius="xl" color="gold" leftSection={<IconBrandGoogleDrive size={15} />}>
                                Open {sheet ? "Google Sheet" : "Google Doc"}
                            </Button>
                        ) : null}
                        {(doc.downloads || []).map((type) => {
                            const f = FILE[type];
                            if (!f) return null;
                            const FIcon = f.icon;
                            return (
                                <Button
                                    key={type}
                                    size="xs"
                                    radius="xl"
                                    variant="light"
                                    color="gold"
                                    loading={busy === type}
                                    disabled={Boolean(busy) && busy !== type}
                                    leftSection={<FIcon size={15} />}
                                    rightSection={<IconDownload size={13} />}
                                    onClick={() => download(type)}
                                >
                                    {f.label}
                                </Button>
                            );
                        })}
                    </Group>
                    {doc.googleNote ? (
                        <Text size="xs" c="dimmed" mt={6}>
                            {doc.googleNote}
                        </Text>
                    ) : null}
                    {doc.problems?.length ? (
                        <Text size="xs" c="orange.8" mt={6}>
                            {doc.problems[0]}
                        </Text>
                    ) : null}
                </>
            ) : null}

            {error ? (
                <Alert color="red" mt="xs" p="xs" icon={<IconAlertTriangle size={16} />} role="alert">
                    {friendlyMessage(error)}
                </Alert>
            ) : null}
        </Card>
    );
};

export default DocumentCard;
