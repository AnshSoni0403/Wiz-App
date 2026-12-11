/**
 * Proposal draft → "Presentation (PPT)": a one-line prompt → a customer deck in the Marwiz sample-deck style
 * (server docs/marwiz-deck-contract.md). Options: length, background theme, accent colour, prices, and the customer
 * logo for the co-branded "Marwiz × Customer" cover.
 * "Make PPT" answers at once (202, deckWriting.status "running"); ProposalsPage checks the draft every few seconds
 * until it ends (see its poller), so this panel only shows the progress.
 */
import {
    Alert,
    Badge,
    Button,
    Card,
    ColorInput,
    FileButton,
    Group,
    Loader,
    SegmentedControl,
    Select,
    Stack,
    Switch,
    Text,
    Textarea,
    ThemeIcon,
} from "@mantine/core";
import { IconAlertTriangle, IconDownload, IconPhoto, IconPresentation, IconRefresh, IconTrash, IconUpload } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import * as api from "../../api/proposals.api";
import { friendlyMessage, toApiError } from "../../utils/errors";
import { relativeTime } from "../../utils/format";

const LENGTHS = [
    { value: "short", label: "Short", hint: "6–8 slides" },
    { value: "standard", label: "Standard", hint: "10–14 slides" },
    { value: "detailed", label: "Detailed", hint: "16–22 slides" },
];
// Labels for the server's THEMES (services/deck/spec.js).
const THEMES = [
    { value: "auto", label: "Auto", hint: "Wizz picks from the customer's industry" },
    { value: "classic", label: "Plain", hint: "Plain Marwiz ivory (any industry)" },
    { value: "lab", label: "Lab", hint: "Research, testing and electrical laboratories" },
    { value: "manufacturing", label: "Manufacturing", hint: "Factories, plants, warehouses, cable and wire" },
    { value: "city", label: "City", hint: "Government, smart city, police, traffic, public infrastructure" },
];
const themeLabel = (value) => THEMES.find((t) => t.value === value)?.label || value || "—";
const DEFAULT_ACCENT = "C08A2E";
const PROMPT_MAX = 2000;
const LOGO_MAX = 2 * 1024 * 1024;
const HEX = /^#?([0-9a-f]{6})$/i;

export const isMakingDeck = (draft) => draft?.deckWriting?.status === "running";

const elapsed = (since, now) => {
    const s = Math.max(0, Math.round((now - new Date(since).getTime()) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Starts the deck; when one is already being made (another device, or a double tap) follows that one instead. */
const startDeck = async (id, body, onAlready) => {
    try {
        return await api.makeDeck(id, body);
    } catch (error) {
        if (toApiError(error).code === "DECK_RUNNING") {
            onAlready();
            return api.getProposal(id);
        }
        throw error;
    }
};

function CustomerLogo({ draft, locked, run }) {
    const logo = draft.customerLogo;
    const [thumb, setThumb] = useState(null);
    const [error, setError] = useState("");
    const id = draft.id;
    useEffect(() => {
        if (!logo) {
            setThumb(null);
            return undefined;
        }
        const abort = new AbortController();
        let url = null;
        api.getCustomerLogoUrl(id, abort.signal)
            .then((next) => {
                if (abort.signal.aborted) {
                    if (next) URL.revokeObjectURL(next);
                    return;
                }
                url = next;
                setThumb(next);
            })
            .catch(() => {
                if (!abort.signal.aborted) setThumb(null);
            });
        return () => {
            abort.abort();
            if (url) URL.revokeObjectURL(url);
        };
    }, [id, logo?.uploadedAt]); // eslint-disable-line react-hooks/exhaustive-deps

    const pick = (file) => {
        setError("");
        if (!file) return;
        if (!["image/png", "image/jpeg"].includes(file.type) && !/\.(png|jpe?g)$/i.test(file.name)) {
            setError("Choose a PNG or JPG image.");
            return;
        }
        if (file.size > LOGO_MAX) {
            setError("The logo must be 2 MB or smaller.");
            return;
        }
        run("Uploading the customer logo…", () => api.uploadCustomerLogo(id, file));
    };

    return (
        <Stack gap={6}>
            <Text size="sm" fw={500}>
                Customer logo{" "}
                <Text span size="xs" c="dimmed">
                    co-branded cover: Marwiz × Customer
                </Text>
            </Text>
            <Group gap="sm" wrap="nowrap" align="center">
                <div className="deck-logo" aria-hidden={!thumb}>
                    {thumb ? (
                        <img src={thumb} alt={`Customer logo${logo?.name ? `: ${logo.name}` : ""}`} />
                    ) : logo ? (
                        <Loader size={16} />
                    ) : (
                        <IconPhoto size={22} stroke={1.5} />
                    )}
                </div>
                <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
                    <Text size="xs" c="dimmed" truncate>
                        {logo ? logo.name || "Customer logo" : "PNG or JPG, up to 2 MB"}
                    </Text>
                    <Group gap={6}>
                        <FileButton onChange={pick} accept="image/png,image/jpeg" disabled={locked}>
                            {(props) => (
                                <Button {...props} size="compact-sm" variant="default" leftSection={<IconUpload size={14} />} disabled={locked}>
                                    {logo ? "Replace" : "Upload logo"}
                                </Button>
                            )}
                        </FileButton>
                        {logo ? (
                            <Button
                                size="compact-sm"
                                variant="subtle"
                                color="red"
                                leftSection={<IconTrash size={14} />}
                                disabled={locked}
                                aria-label="Remove customer logo"
                                onClick={() => run("Removing the customer logo…", () => api.deleteCustomerLogo(id))}
                            >
                                Remove
                            </Button>
                        ) : null}
                    </Group>
                </Stack>
            </Group>
            {error ? (
                <Text size="xs" c="red" role="alert">
                    {error}
                </Text>
            ) : null}
        </Stack>
    );
}

export default function DeckPanel({ draft, busy, run }) {
    const deck = draft.deck;
    const writing = draft.deckWriting;
    const running = isMakingDeck(draft);
    const [prompt, setPrompt] = useState(deck?.prompt || "");
    const [length, setLength] = useState(deck?.length || "standard");
    const [theme, setTheme] = useState(THEMES.some((t) => t.value === deck?.theme) ? deck.theme : "auto");
    const [colour, setColour] = useState(HEX.test(deck?.accent || "") ? `#${HEX.exec(deck.accent)[1].toUpperCase()}` : "");
    const [withPrices, setWithPrices] = useState(Boolean(deck?.withPrices));
    const [notice, setNotice] = useState("");
    const [downloadError, setDownloadError] = useState("");
    const [downloading, setDownloading] = useState(false);
    const [now, setNow] = useState(Date.now());
    const locked = busy || running;

    useEffect(() => {
        if (!running) {
            setNotice("");
            return undefined;
        }
        const tick = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(tick);
    }, [running]);

    const colourOk = !colour.trim() || HEX.test(colour.trim());
    const accent = colour.trim() && colourOk ? HEX.exec(colour.trim())[1].toUpperCase() : "";
    const tooLong = prompt.length > PROMPT_MAX;
    const canMake = Boolean(prompt.trim()) && !tooLong && colourOk && !locked;
    // The latest make failed, and no newer deck was made since.
    const failed =
        !running && writing?.status === "failed" && (!deck || new Date(writing.finishedAt || writing.startedAt) > new Date(deck.createdAt));

    const make = () => {
        if (!canMake) return;
        setNotice("");
        setDownloadError("");
        run("Starting the presentation…", () =>
            startDeck(draft.id, { prompt: prompt.trim(), length, theme, accent, withPrices }, () =>
                setNotice("A presentation is already being made for this draft. Showing its progress.")
            )
        );
    };
    const download = async () => {
        setDownloading(true);
        setDownloadError("");
        try {
            await api.downloadPptx(draft.id, deck?.title);
        } catch (error) {
            setDownloadError(friendlyMessage(error));
        } finally {
            setDownloading(false);
        }
    };

    return (
        <Stack gap="sm">
            <Card>
                <Group gap="xs" mb="xs" wrap="nowrap">
                    <ThemeIcon variant="light" radius="md" size={26}>
                        <IconPresentation size={15} stroke={1.75} />
                    </ThemeIcon>
                    <Text fw={600} size="sm" style={{ flex: 1 }}>
                        Presentation (PPT)
                    </Text>
                </Group>
                <Text size="xs" c="dimmed" mb="sm">
                    Describe it in a line or two. Wizz designs the slides in the Marwiz deck style, using only your facts and the Detection Master.
                </Text>
                <Stack gap="sm">
                    <div>
                        <Textarea
                            label="What should the presentation cover?"
                            placeholder="Describe the presentation — e.g. PPT for ERDA, an electrical research lab: PPE, fire & smoke, restricted areas, ANPR"
                            autosize
                            minRows={3}
                            maxRows={8}
                            maxLength={PROMPT_MAX}
                            value={prompt}
                            disabled={locked}
                            error={tooLong ? "Keep it to 2000 characters." : null}
                            aria-describedby="deck-prompt-count"
                            onChange={(event) => setPrompt(event.currentTarget.value)}
                        />
                        <Text id="deck-prompt-count" size="xs" c={tooLong ? "red" : "dimmed"} ta="right" mt={2} aria-live="polite">
                            {prompt.length}/{PROMPT_MAX}
                        </Text>
                    </div>

                    <div>
                        <Text size="sm" fw={500} mb={4} id="deck-length-label">
                            Length
                        </Text>
                        <SegmentedControl
                            fullWidth
                            aria-labelledby="deck-length-label"
                            value={length}
                            onChange={setLength}
                            disabled={locked}
                            data={LENGTHS.map((l) => ({
                                value: l.value,
                                label: (
                                    <span className="deck-length">
                                        <span>{l.label}</span>
                                        <small>{l.hint}</small>
                                    </span>
                                ),
                            }))}
                        />
                    </div>

                    <div className="deck-options">
                        <Select
                            label="Background theme"
                            data={THEMES.map((t) => ({ value: t.value, label: t.label }))}
                            value={theme}
                            onChange={(v) => v && setTheme(v)}
                            allowDeselect={false}
                            disabled={locked}
                            description={THEMES.find((t) => t.value === theme)?.hint}
                        />
                        <ColorInput
                            label="Accent colour"
                            format="hex"
                            placeholder={`#${DEFAULT_ACCENT} (Marwiz gold)`}
                            value={colour}
                            onChange={setColour}
                            disabled={locked}
                            swatches={[`#${DEFAULT_ACCENT}`, "#0B1B3F", "#1F6FB2", "#C62828", "#2E7D32", "#6A1B9A"]}
                            description={accent && accent !== DEFAULT_ACCENT ? "Customer brand colour" : "Empty = Marwiz gold. Pick the customer brand colour."}
                            error={colourOk ? null : "Use a colour like #C08A2E."}
                        />
                    </div>

                    <Switch
                        label="Include prices"
                        description="A commercials slide from Price Master, when quantities are complete"
                        checked={withPrices}
                        disabled={locked}
                        onChange={(event) => setWithPrices(event.currentTarget.checked)}
                    />

                    <CustomerLogo draft={draft} locked={locked} run={run} />

                    <Button fullWidth leftSection={running ? <Loader size={14} color="white" /> : <IconPresentation size={17} />} disabled={!canMake} onClick={make}>
                        {running ? "Making…" : deck ? "Re-make PPT" : "Make PPT"}
                    </Button>
                    {!prompt.trim() && !locked ? (
                        <Text size="xs" c="dimmed" ta="center">
                            Describe the presentation first.
                        </Text>
                    ) : null}

                    {running ? (
                        <Alert color="blue" p="xs" icon={<Loader size={14} />} role="status">
                            Wizz is designing your slides…{writing.startedAt ? ` (${elapsed(writing.startedAt, now)})` : ""} This usually takes 1–3 minutes.
                            You can leave this page: the presentation appears here when it is ready.
                        </Alert>
                    ) : null}
                    {notice ? (
                        <Alert color="blue" p="xs" role="status">
                            {notice}
                        </Alert>
                    ) : null}
                    {failed && !busy ? (
                        <Alert color="red" p="xs" icon={<IconAlertTriangle size={16} />} role="alert">
                            <Text size="sm">The presentation could not be made: {writing.error || "Wizz could not make the slides."}</Text>
                            <Button size="compact-sm" mt={6} variant="light" color="red" leftSection={<IconRefresh size={14} />} onClick={make} disabled={!canMake}>
                                Retry
                            </Button>
                        </Alert>
                    ) : null}
                </Stack>
            </Card>

            {deck ? (
                <Card aria-label="Made presentation">
                    <Group gap="xs" wrap="nowrap" align="flex-start" mb="xs">
                        <ThemeIcon variant="light" color="teal" radius="md" size={26}>
                            <IconPresentation size={15} stroke={1.75} />
                        </ThemeIcon>
                        <div style={{ flex: 1, minWidth: 0 }}>
                            <Text fw={600} size="sm" style={{ overflowWrap: "anywhere" }}>
                                {deck.title || "Presentation"}
                            </Text>
                            <Text size="xs" c="dimmed">
                                {deck.slideCount} slide{deck.slideCount === 1 ? "" : "s"} · {themeLabel(deck.theme)}
                                {deck.withPrices ? " · with prices" : ""} · made {relativeTime(deck.createdAt)}
                            </Text>
                        </div>
                    </Group>
                    <Group gap="xs" grow mb="sm">
                        <Button leftSection={<IconDownload size={16} />} loading={downloading} disabled={running} onClick={download}>
                            Download .pptx
                        </Button>
                        <Button variant="default" leftSection={<IconRefresh size={16} />} disabled={!canMake} onClick={make}>
                            Re-make
                        </Button>
                    </Group>
                    {downloadError ? (
                        <Alert color="red" p="xs" mb="sm" role="alert">
                            {downloadError}
                        </Alert>
                    ) : null}
                    {deck.review?.length ? (
                        <Alert color="yellow" p="xs" mb="sm" icon={<IconAlertTriangle size={16} />} title="Check before sending">
                            <ul className="proposal-notes">
                                {deck.review.map((note, index) => (
                                    <li key={index}>{note}</li>
                                ))}
                            </ul>
                        </Alert>
                    ) : null}
                    <Text size="xs" c="dimmed" fw={600} tt="uppercase" mb={4}>
                        Outline
                    </Text>
                    {deck.outline?.length ? (
                        <ol className="deck-outline">
                            {deck.outline.map((slide) => (
                                <li key={slide.n}>
                                    <span className="deck-outline__n">{slide.n}.</span>
                                    <span className="deck-outline__text">
                                        {slide.section ? <span className="deck-outline__section">{slide.section} · </span> : null}
                                        {slide.title || "Untitled slide"}
                                    </span>
                                    <Badge size="xs" variant="light" color="gold" tt="none">
                                        {slide.layout}
                                    </Badge>
                                </li>
                            ))}
                        </ol>
                    ) : (
                        <Text size="sm" c="dimmed">
                            No outline.
                        </Text>
                    )}
                </Card>
            ) : !running ? (
                <Stack align="center" gap="xs" py={28}>
                    <ThemeIcon variant="light" radius="xl" size={48}>
                        <IconPresentation size={24} stroke={1.5} />
                    </ThemeIcon>
                    <Text size="sm" c="dimmed" ta="center" maw={300}>
                        The slide outline appears here, ready to download as a PowerPoint file.
                    </Text>
                </Stack>
            ) : null}
        </Stack>
    );
}
