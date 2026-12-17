/**
 * The written proposal exactly as the client gets it: the server's PDF (Marwiz letterhead, diagrams, page breaks), its
 * pages drawn one under the other by pdf.js, with Word and PDF downloads. (An iPhone home-screen app shows only the
 * first page of a PDF in a frame, so the pages are drawn here.) pdf.js loads on first use. Fetched again when the text or
 * the watermark changes; if the PDF cannot be made or shown, `fallback` (the plain text) shows instead.
 */
import { ActionIcon, Alert, Button, Group, Loader, Text } from "@mantine/core";
import { IconFileTypeDocx, IconFileTypePdf, IconRefresh, IconZoomIn, IconZoomOut } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import * as api from "../../api/proposals.api";
import { friendlyMessage } from "../../utils/errors";

const ZOOMS = [1, 1.5, 2, 2.5];
const MAX_PIXELS = 6e6; // per page: phones have little memory for drawings

/** One page: drawn while it is on or near the screen, freed when it is far away. */
function Page({ page, number, total, zoom }) {
    const box = useRef(null);
    const canvas = useRef(null);
    const [near, setNear] = useState(false);
    const [width, setWidth] = useState(0);
    const { width: w, height: h } = page.getViewport({ scale: 1 });

    useEffect(() => {
        const seen = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { root: box.current.closest(".page__body"), rootMargin: "100% 0px" });
        const sized = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
        seen.observe(box.current);
        sized.observe(box.current);
        return () => {
            seen.disconnect();
            sized.disconnect();
        };
    }, []);

    useEffect(() => {
        const el = canvas.current;
        if (!near || !width) return undefined;
        const dpr = Math.min(window.devicePixelRatio || 1, 3, Math.sqrt(MAX_PIXELS / ((width * width * h) / w)));
        const viewport = page.getViewport({ scale: (width * dpr) / w });
        // Drawn aside first, so the page on screen never goes blank while it is drawn again (zoom, turned phone).
        const draft = document.createElement("canvas");
        draft.width = Math.floor(viewport.width);
        draft.height = Math.floor(viewport.height);
        const task = page.render({ canvas: draft, viewport });
        task.promise
            .then(() => {
                el.width = draft.width;
                el.height = draft.height;
                el.getContext("2d").drawImage(draft, 0, 0);
            })
            .catch(() => {}) // cancelled
            .finally(() => {
                draft.width = 0;
            });
        return () => task.cancel();
    }, [near, width, page, w, h]);

    useEffect(() => {
        if (!near && canvas.current) canvas.current.width = 0;
    }, [near]);

    return (
        <div ref={box} className="proposal-page-sheet" style={{ width: `${zoom * 100}%`, aspectRatio: `${w} / ${h}` }}>
            <canvas ref={canvas} role="img" aria-label={`Page ${number} of ${total}`} />
        </div>
    );
}

export default function ProposalPreview({ draft, fallback }) {
    const { createdAt, editedAt, watermark } = draft.generated;
    const [pages, setPages] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [again, setAgain] = useState(0);
    const [zoom, setZoom] = useState(0); // index in ZOOMS
    const [saving, setSaving] = useState("");
    const [saveError, setSaveError] = useState("");
    const shown = useRef(null); // the pdf.js document on screen

    useEffect(() => {
        const abort = new AbortController();
        let task = null;
        setLoading(true);
        setError("");
        (async () => {
            const [pdfjs, data] = await Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"), api.getProposalPdf(draft.id, abort.signal)]);
            if (abort.signal.aborted) return;
            pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
            task = pdfjs.getDocument({ data, isEvalSupported: false, verbosity: pdfjs.VerbosityLevel.ERRORS });
            const doc = await task.promise;
            const next = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1)));
            if (abort.signal.aborted) return;
            const old = shown.current;
            shown.current = task;
            task = null;
            setPages(next);
            old?.destroy();
        })()
            .catch((problem) => {
                if (!abort.signal.aborted) setError(friendlyMessage(problem));
            })
            .finally(() => {
                if (!abort.signal.aborted) setLoading(false);
            });
        return () => {
            abort.abort();
            task?.destroy();
        };
    }, [draft.id, createdAt, editedAt, watermark, again]);
    useEffect(
        () => () => {
            shown.current?.destroy();
            shown.current = null;
        },
        []
    );

    const save = async (type) => {
        setSaving(type);
        setSaveError("");
        try {
            await api.downloadProposal(draft.id, type);
        } catch (problem) {
            setSaveError(friendlyMessage(problem));
        } finally {
            setSaving("");
        }
    };

    return (
        <section className="proposal-preview" aria-label="Proposal preview">
            <Group gap="xs" grow>
                <Button leftSection={<IconFileTypePdf size={17} />} loading={saving === "pdf"} disabled={Boolean(saving)} onClick={() => save("pdf")}>
                    PDF
                </Button>
                <Button variant="default" leftSection={<IconFileTypeDocx size={17} />} loading={saving === "docx"} disabled={Boolean(saving)} onClick={() => save("docx")}>
                    Word
                </Button>
            </Group>
            {saveError ? (
                <Alert color="red" p="xs" role="alert">
                    Could not download: {saveError}
                </Alert>
            ) : null}
            {error ? (
                <Alert color="orange" p="xs" role="alert">
                    <Group justify="space-between" gap="xs">
                        <Text size="sm">
                            The page preview could not be shown: {error} {pages.length ? "" : "Here is the text instead."}
                        </Text>
                        <Button size="compact-sm" variant="light" color="orange" onClick={() => setAgain((n) => n + 1)}>
                            Try again
                        </Button>
                    </Group>
                </Alert>
            ) : null}
            {error && !pages.length ? (
                fallback
            ) : (
                <div className="proposal-viewer">
                    <div className="proposal-viewer__bar">
                        <Text size="xs" c="dimmed" role="status" style={{ flex: 1 }}>
                            {loading ? (pages.length ? "Updating…" : "Making the preview…") : `${pages.length} page${pages.length === 1 ? "" : "s"}, as the client gets it`}
                        </Text>
                        <ActionIcon onClick={() => setZoom(zoom - 1)} disabled={!pages.length || zoom === 0} aria-label="Zoom out">
                            <IconZoomOut size={18} stroke={1.75} />
                        </ActionIcon>
                        <ActionIcon onClick={() => setZoom(zoom + 1)} disabled={!pages.length || zoom === ZOOMS.length - 1} aria-label="Zoom in">
                            <IconZoomIn size={18} stroke={1.75} />
                        </ActionIcon>
                        <ActionIcon onClick={() => setAgain((n) => n + 1)} disabled={loading} aria-label="Refresh the preview">
                            <IconRefresh size={18} stroke={1.75} />
                        </ActionIcon>
                    </div>
                    <div className="proposal-viewer__pages" tabIndex={0} aria-label="Proposal pages">
                        {pages.length ? (
                            pages.map((page, i) => <Page key={i} page={page} number={i + 1} total={pages.length} zoom={ZOOMS[zoom]} />)
                        ) : (
                            <Loader size={26} m="auto" />
                        )}
                    </div>
                </div>
            )}
        </section>
    );
}
