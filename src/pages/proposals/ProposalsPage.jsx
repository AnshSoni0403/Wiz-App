import {
    Accordion,
    ActionIcon,
    Alert,
    Badge,
    Button,
    Card,
    Chip,
    Drawer,
    Group,
    Loader,
    Modal,
    NumberInput,
    Paper,
    SegmentedControl,
    Select,
    Skeleton,
    Stack,
    Table,
    Text,
    Textarea,
    ThemeIcon,
    Title,
    UnstyledButton,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import {
    IconAlertTriangle,
    IconArrowUp,
    IconBrandGoogleDrive,
    IconChevronRight,
    IconReceipt2,
    IconExternalLink,
    IconFileDescription,
    IconFileExport,
    IconListDetails,
    IconMessageChatbot,
    IconPencil,
    IconPlus,
    IconPresentation,
    IconRefresh,
    IconWand,
} from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import * as api from "../../api/proposals.api";
import Markdown from "../../components/Markdown";
import TopBar from "../../components/TopBar";
import { useAuth } from "../../context/AuthContext";
import { friendlyMessage, toApiError } from "../../utils/errors";
import { relativeTime } from "../../utils/format";
import DeckPanel, { isMakingDeck } from "./DeckPanel";
import "../../styles/proposals.css";

const MODES = [
    { value: "full", label: "Full proposal" },
    { value: "technical", label: "Technical" },
    { value: "commercial", label: "Commercial" },
    { value: "short", label: "Short quotation" },
];
const BRANCHES = { IN: "India", UK: "United Kingdom", KE: "Kenya" };
const titleOf = (draft) => draft.answers?.title || draft.answers?.customer || draft.deck?.title || draft.deck?.customer || "Untitled proposal";
const answerText = (value) => {
    if (Array.isArray(value)) return value.join(", ");
    if (value && typeof value === "object") return Object.entries(value).map(([name, qty]) => `${name} × ${qty}`).join(", ");
    return value ?? "To confirm";
};
const docsLink = (value) => {
    try {
        const url = new URL(value);
        return url.origin === "https://docs.google.com" && url.pathname.startsWith("/document/") ? url.href : null;
    } catch {
        return null;
    }
};
// Wizz writes a proposal in the background (the write answers at once); the open draft is checked this often until it ends.
const POLL_MS = 4000;
// draft.writing: { status: "running" | "done" | "failed", mode, style, startedAt, finishedAt, error?, docError? }.
const isWriting = (draft) => draft?.writing?.status === "running";
/** Starts a write; when one is already running (another device, or a double tap) follows that one instead. */
const startWrite = async (id, mode) => {
    try {
        return await api.writeProposal(id, mode);
    } catch (error) {
        if (toApiError(error).code === "WRITE_RUNNING") return api.getProposal(id);
        throw error;
    }
};
// The writer's ```cover block fills the Doc / Word cover page and its ```architecture / ```workflow blocks are drawn
// there as diagrams. The preview leaves them out as Admin does (WriteStep.jsx, ProposalMarkdown) instead of raw code.
const DIAGRAM_NOTES = { architecture: "Solution architecture diagram", workflow: "Workflow diagram" };
const previewMarkdown = (markdown) =>
    String(markdown || "").replace(/^[ \t]*```[ \t]*(cover|architecture|workflow)[ \t]*\r?\n[\s\S]*?^[ \t]*```[ \t]*$/gim, (_, kind) => {
        const label = DIAGRAM_NOTES[kind.toLowerCase()];
        return label ? `\n\n*${label}: drawn in the Google Doc and the Word file.*\n\n` : "";
    });
const stageOf = (item) =>
    isWriting(item)
        ? { label: "Writing…", color: "gold" }
        : isMakingDeck(item)
          ? { label: "Making PPT…", color: "gold" }
          : item.googleDoc?.current
            ? { label: "Google Doc ready", color: "teal" }
            : item.generated
              ? { label: "Written", color: "blue" }
              : item.deck
                ? { label: "PPT ready", color: "teal" }
                : { label: "Draft", color: "gray" };
// Wizz makes a deck in the background too (POST deck answers 202); the draft is checked this often until it ends.
const DECK_POLL_MS = 3000;
/** Section to open a draft on: ?panel=ppt (from "New presentation"), a deck being made, or a presentation-only draft. */
const initialSection = (draft, panel) => {
    if (["details", "chat", "review", "ppt"].includes(panel)) return panel;
    if (isMakingDeck(draft) && !isWriting(draft)) return "ppt";
    return draft.deck && !draft.generated && !draft.answered?.length ? "ppt" : "details";
};

// ------------------------------------------------------------------ question form

function AnswerForm({ question, initial, busy, onSave, onCancel }) {
    const [text, setText] = useState(Array.isArray(initial) ? initial.join(", ") : typeof initial === "object" ? "" : initial ?? "");
    const [picked, setPicked] = useState(Array.isArray(initial) ? initial : []);
    const [counts, setCounts] = useState(initial && typeof initial === "object" && !Array.isArray(initial) ? initial : {});
    const { type, options = [], items = [] } = question;
    const quantities = Object.fromEntries(items.filter((name) => counts[name]).map((name) => [name, Number(counts[name])]));
    const single = type === "single" && options.length > 0;
    const multi = type === "multi" && options.length > 0;
    const value = multi
        ? picked
        : type === "quantities"
          ? quantities
          : type === "integer"
            ? Number(text)
            : type === "text-list" || type === "multi"
              ? String(text)
                    .split(",")
                    .map((part) => part.trim())
                    .filter(Boolean)
              : text;
    const ready = Array.isArray(value) ? value.length > 0 : type === "quantities" ? Object.keys(quantities).length > 0 : String(text).trim().length > 0;

    const pickMulti = (next) => {
        // "None" / "Unknown" exclude every other option.
        const added = next.find((o) => !picked.includes(o));
        if (added && ["None", "Unknown"].includes(added)) setPicked([added]);
        else setPicked(next.filter((o) => !["None", "Unknown"].includes(o) || next.length === 1));
    };

    return (
        <form
            onSubmit={(event) => {
                event.preventDefault();
                if (ready) onSave(value, false);
            }}
        >
            <fieldset disabled={busy} className="proposal-question">
                <Text component="legend" fw={600} size="md" mb="sm">
                    {question.label}
                </Text>
                {single ? (
                    <Chip.Group value={text} onChange={setText}>
                        <Group gap={6}>
                            {options.map((option) => (
                                <Chip key={option} value={option} radius="md" variant="outline">
                                    {option}
                                </Chip>
                            ))}
                        </Group>
                    </Chip.Group>
                ) : multi ? (
                    <Chip.Group multiple value={picked} onChange={pickMulti}>
                        <Group gap={6}>
                            {options.map((option) => (
                                <Chip key={option} value={option} radius="md" variant="outline">
                                    {option}
                                </Chip>
                            ))}
                        </Group>
                    </Chip.Group>
                ) : type === "quantities" ? (
                    <Stack gap={6}>
                        {items.map((name) => (
                            <Group key={name} justify="space-between" wrap="nowrap" className="proposal-qty">
                                <Text size="sm">{name}</Text>
                                <NumberInput
                                    aria-label={name}
                                    min={1}
                                    step={1}
                                    allowDecimal={false}
                                    w={110}
                                    placeholder="0"
                                    value={counts[name] ?? ""}
                                    onChange={(v) => setCounts({ ...counts, [name]: v === "" ? "" : String(v) })}
                                />
                            </Group>
                        ))}
                    </Stack>
                ) : type === "integer" ? (
                    <NumberInput aria-label={question.label} min={1} step={1} allowDecimal={false} value={text} onChange={(v) => setText(v === "" ? "" : String(v))} />
                ) : (
                    <Textarea
                        aria-label={question.label}
                        minRows={3}
                        maxRows={8}
                        maxLength={1000}
                        placeholder={type === "text-list" || type === "multi" ? "Separate items with commas" : "Type your answer"}
                        value={text}
                        onChange={(event) => setText(event.currentTarget.value)}
                    />
                )}
                <div className="proposal-actionbar">
                    {onCancel ? (
                        <Button variant="subtle" color="gray" onClick={onCancel}>
                            Cancel
                        </Button>
                    ) : null}
                    <Button variant="default" onClick={() => onSave(null, true)}>
                        Answer later
                    </Button>
                    <Button type="submit" disabled={!ready} className="proposal-actionbar__primary">
                        {onCancel ? "Save changes" : "Save & continue"}
                    </Button>
                </div>
            </fieldset>
        </form>
    );
}

// ------------------------------------------------------------------ review & export

function Review({ draft, busy, run }) {
    const [mode, setMode] = useState(draft.generated?.mode || "full");
    const [pricing, setPricing] = useState(null);
    const [pricingError, setPricingError] = useState("");
    useEffect(() => {
        const abort = new AbortController();
        setPricing(null);
        setPricingError("");
        api.getProposalPricing(draft.id, abort.signal)
            .then(setPricing)
            .catch((error) => {
                if (!abort.signal.aborted) setPricingError(friendlyMessage(error));
            });
        return () => abort.abort();
    }, [draft.id, draft.revision]);
    const generated = draft.generated;
    const doc = draft.googleDoc;
    const url = docsLink(doc?.url);
    const writing = draft.writing;
    const running = isWriting(draft);
    // While Wizz writes, the server refuses other changes to the proposal and its Google Doc.
    const locked = busy || running;
    // The latest write failed, and nothing newer has been written since.
    const lastFailed =
        writing?.status === "failed" && (!generated || new Date(writing.finishedAt || writing.startedAt) > new Date(generated.createdAt));
    // The latest write finished, but its Google Doc could not be made or updated (the Doc does not hold this version).
    const docFresh = Boolean(doc && doc.source === "generated" && generated && String(doc.generatedAt) === String(generated.createdAt));
    const docFailed = writing?.status === "done" && Boolean(writing.docError) && !docFresh;
    return (
        <Stack gap="sm">
            <Card>
                <SectionTitle icon={IconReceipt2} title="Licence prices" />
                {pricingError ? (
                    <Alert color="red" p="xs" role="alert">
                        {pricingError}
                    </Alert>
                ) : !pricing ? (
                    <Stack gap={6} role="status" aria-label="Checking licence prices">
                        <Skeleton height={14} />
                        <Skeleton height={14} width="80%" />
                    </Stack>
                ) : pricing.lines?.length ? (
                    <Table verticalSpacing={6} fz="sm" className="proposal-prices">
                        <Table.Tbody>
                            {pricing.lines.map((line) => (
                                <Table.Tr key={line.detectionId}>
                                    <Table.Td>{line.detection}</Table.Td>
                                    <Table.Td ta="right" fw={600}>
                                        {line.unitPriceText}
                                    </Table.Td>
                                </Table.Tr>
                            ))}
                        </Table.Tbody>
                    </Table>
                ) : (
                    <Text size="sm" c="dimmed">
                        No licence prices yet for this draft.
                    </Text>
                )}
                {pricing?.unpriced?.length ? (
                    <Text size="xs" c="orange.8" mt={6}>
                        Missing prices for {pricing.unpriced.join(", ")}.
                    </Text>
                ) : null}
            </Card>

            <Card>
                <SectionTitle icon={IconWand} title="Write the proposal" />
                <Group align="flex-end" gap="xs" wrap="nowrap">
                    <Select label="Format" data={MODES} value={mode} onChange={(v) => v && setMode(v)} disabled={locked} allowDeselect={false} style={{ flex: 1 }} />
                    <Button leftSection={<IconWand size={16} />} disabled={locked} onClick={() => run("Starting to write…", () => startWrite(draft.id, mode))}>
                        {running ? "Writing…" : generated ? "Rewrite" : "Write"}
                    </Button>
                </Group>
                {running ? (
                    <Alert color="blue" p="xs" mt="xs" icon={<Loader size={14} />} role="status">
                        Wizz is writing the proposal and putting it into {doc ? "its Google Doc" : "a Google Doc"}
                        {writing.startedAt ? ` (started ${relativeTime(writing.startedAt)})` : ""}.{" "}
                        {writing.style === "descriptive" && writing.mode === "full" ? "A descriptive proposal takes several minutes." : "This usually takes 1–2 minutes."} You
                        can leave this page: Wizz keeps writing, and the proposal appears here when it is ready.
                    </Alert>
                ) : null}
                {lastFailed && !busy ? (
                    <Alert color="red" p="xs" mt="xs" role="alert">
                        The last write did not finish: {writing.error || "Wizz could not write the proposal."} Write it again.
                    </Alert>
                ) : null}
                {docFailed && !busy ? (
                    <Alert color="orange" p="xs" mt="xs">
                        The proposal is written, but its Google Doc could not be {doc ? "updated" : "made"}: {writing.docError}
                    </Alert>
                ) : null}
                {generated && !generated.current ? (
                    <Alert color="yellow" p="xs" mt="xs">
                        Details changed after this version was written.
                    </Alert>
                ) : null}
                {generated?.checks?.length > 0 ? (
                    <Accordion variant="contained" mt="xs" radius="md">
                        <Accordion.Item value="notes">
                            <Accordion.Control>Review notes ({generated.checks.length})</Accordion.Control>
                            <Accordion.Panel>
                                <ul className="proposal-notes">
                                    {generated.checks.map((check, index) => (
                                        <li key={index}>{check.message || check.label || check.text}</li>
                                    ))}
                                </ul>
                            </Accordion.Panel>
                        </Accordion.Item>
                    </Accordion>
                ) : null}
                {generated?.markdown ? (
                    <Paper withBorder p="sm" mt="xs" radius="md" className="proposal-document">
                        <Markdown text={previewMarkdown(generated.markdown)} />
                    </Paper>
                ) : null}
            </Card>

            <Card>
                <SectionTitle icon={IconBrandGoogleDrive} title="Google Docs" />
                {doc && !doc.current ? (
                    <Text size="sm" c="orange.8">
                        Details changed since this Doc was created.
                    </Text>
                ) : null}
                {doc?.remaining?.length ? (
                    <Text size="sm" c="dimmed">
                        {doc.remaining.length} fields still need to be filled in the Doc.
                    </Text>
                ) : null}
                <Stack gap="xs" mt="xs">
                    {url ? (
                        <Button component="a" href={url} target="_blank" rel="noreferrer" rightSection={<IconExternalLink size={15} />} fullWidth>
                            Open Google Doc
                        </Button>
                    ) : null}
                    {!doc?.current || doc.source !== "template" ? (
                        <Button variant="default" leftSection={<IconFileDescription size={16} />} disabled={locked} fullWidth onClick={() => run("Creating Google Doc…", () => api.createProposalDoc(draft.id, "template"))}>
                            Create from template
                        </Button>
                    ) : null}
                    {generated?.current && !docFresh ? (
                        <Button variant="default" leftSection={<IconFileExport size={16} />} disabled={locked} fullWidth onClick={() => run("Creating Google Doc…", () => api.createProposalDoc(draft.id, "generated"))}>
                            Export written draft
                        </Button>
                    ) : null}
                </Stack>
            </Card>
        </Stack>
    );
}

const SectionTitle = ({ icon: SIcon, title, right = null }) => (
    <Group gap="xs" mb="xs" wrap="nowrap">
        <ThemeIcon variant="light" radius="md" size={26}>
            <SIcon size={15} stroke={1.75} />
        </ThemeIcon>
        <Text fw={600} size="sm" style={{ flex: 1 }}>
            {title}
        </Text>
        {right}
    </Group>
);

// ------------------------------------------------------------------ draft workspace

function DraftChat({ draft, busy, run, onDone }) {
    const [message, setMessage] = useState("");
    // The server refuses chat edits while Wizz writes this proposal.
    const running = isWriting(draft);
    const locked = busy || running;
    const send = () => {
        if (message.trim() && !locked)
            run("Wizz is working…", () => api.chatProposal(draft.id, { message: message.trim(), revision: draft.revision }), () => {
                setMessage("");
                onDone?.();
            });
    };
    return (
        <Card>
            <SectionTitle icon={IconMessageChatbot} title="Ask Wizz about this draft" />
            {running ? (
                <Alert color="blue" p="xs" mb="sm" role="status">
                    Wizz is writing this proposal. You can ask about it when it is ready.
                </Alert>
            ) : null}
            {!draft.chat?.length ? (
                <Text size="sm" c="dimmed" mb="sm">
                    Paste a brief or ask Wizz to update a detail — for example “Set the site count to two and add email alerts.”
                </Text>
            ) : null}
            <ol className="proposal-chat" aria-label="Draft conversation">
                {draft.chat?.map((turn, index) => (
                    <li key={`${turn.at}-${index}`} className={turn.role === "user" ? "proposal-chat__user" : "proposal-chat__wizz"}>
                        <span className="sr-only">{turn.role === "user" ? "You" : "Wizz"}: </span>
                        <Markdown text={turn.text} />
                    </li>
                ))}
            </ol>
            <form
                className="composer"
                onSubmit={(event) => {
                    event.preventDefault();
                    send();
                }}
            >
                <div className="composer__box">
                    <Textarea
                        className="composer__input"
                        variant="unstyled"
                        autosize
                        minRows={1}
                        maxRows={6}
                        maxLength={8000}
                        placeholder="Message Wizz…"
                        aria-label="Message"
                        value={message}
                        disabled={locked}
                        onChange={(event) => setMessage(event.currentTarget.value)}
                        onKeyDown={(event) => {
                            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                                event.preventDefault();
                                send();
                            }
                        }}
                    />
                    <ActionIcon type="submit" variant="filled" radius="xl" size={36} disabled={locked || !message.trim()} aria-label="Send">
                        <IconArrowUp size={19} stroke={2.2} />
                    </ActionIcon>
                </div>
            </form>
        </Card>
    );
}

function DraftView({ draft, busy, run }) {
    const [params] = useSearchParams();
    const [section, setSection] = useState(() => initialSection(draft, params.get("panel")));
    const [edit, setEdit] = useState(null);
    const current = edit || draft.question;
    const answered = draft.answered || [];
    const deferred = answered.filter((question) => draft.answers[question.id] == null).length;
    const save = (value, defer) =>
        run("Saving answer…", () => api.answerProposal(draft.id, { revision: draft.revision, questionId: current.id, value, defer }), () => setEdit(null));
    return (
        <Stack gap="sm">
            <Group gap={6}>
                <Badge variant="light" color="gold">
                    {BRANCHES[draft.branch] || draft.branch}
                </Badge>
                {isMakingDeck(draft) ? (
                    <Badge variant="light" color="blue">
                        Making PPT…
                    </Badge>
                ) : null}
                <Badge variant="light" color="teal">
                    {answered.length - deferred} answered
                </Badge>
                {deferred ? (
                    <Badge variant="light" color="orange">
                        {deferred} to confirm
                    </Badge>
                ) : null}
                {isWriting(draft) ? (
                    <Badge variant="light" color="blue">
                        Writing…
                    </Badge>
                ) : null}
                {draft.updatedAt ? (
                    <Text size="xs" c="dimmed">
                        Updated {relativeTime(draft.updatedAt)}
                    </Text>
                ) : null}
            </Group>

            <SegmentedControl
                className="proposal-steps"
                fullWidth
                aria-label="Proposal steps"
                value={section}
                onChange={setSection}
                disabled={busy}
                size="sm"
                data={[
                    { value: "details", label: <StepLabel icon={IconListDetails} text="Details" /> },
                    { value: "chat", label: <StepLabel icon={IconMessageChatbot} text="Ask Wizz" /> },
                    { value: "review", label: <StepLabel icon={IconFileExport} text="Export" /> },
                    { value: "ppt", label: <StepLabel icon={IconPresentation} text="PPT" /> },
                ]}
            />

            {section === "details" ? (
                <Stack gap="sm">
                    <Card>
                        {current ? (
                            <AnswerForm
                                key={`${draft.revision}-${current.id}`}
                                question={current}
                                initial={draft.answers[current.id]}
                                busy={busy}
                                onSave={save}
                                onCancel={edit ? () => setEdit(null) : null}
                            />
                        ) : (
                            <Stack gap="xs" align="flex-start">
                                <Title order={3}>Brief complete</Title>
                                <Text size="sm" c="dimmed">
                                    {deferred ? "You can fill in deferred answers below." : "Your brief is ready to review."}
                                </Text>
                                <Button rightSection={<IconChevronRight size={16} />} onClick={() => setSection("review")} disabled={busy}>
                                    Review & export
                                </Button>
                            </Stack>
                        )}
                    </Card>
                    {answered.length > 0 ? (
                        <Accordion variant="contained" radius="lg" defaultValue={edit ? "answers" : null} className="proposal-answers">
                            <Accordion.Item value="answers">
                                <Accordion.Control>
                                    <Text size="sm" fw={600}>
                                        Saved answers ({answered.length})
                                    </Text>
                                </Accordion.Control>
                                <Accordion.Panel>
                                    <ul className="proposal-answer-list">
                                        {answered.map((question) => (
                                            <li key={question.id}>
                                                <div className="proposal-answer-list__text">
                                                    <Text size="xs" c="dimmed">
                                                        {question.label}
                                                    </Text>
                                                    <Text size="sm" fw={500}>
                                                        {answerText(draft.answers[question.id])}
                                                    </Text>
                                                </div>
                                                <ActionIcon onClick={() => setEdit(question)} disabled={busy} aria-label={`Edit ${question.label}`}>
                                                    <IconPencil size={16} stroke={1.75} />
                                                </ActionIcon>
                                            </li>
                                        ))}
                                    </ul>
                                </Accordion.Panel>
                            </Accordion.Item>
                        </Accordion>
                    ) : null}
                </Stack>
            ) : null}
            {section === "chat" ? <DraftChat draft={draft} busy={busy} run={run} onDone={() => setEdit(null)} /> : null}
            {section === "review" ? <Review draft={draft} busy={busy} run={run} /> : null}
            {section === "ppt" ? <DeckPanel draft={draft} busy={busy} run={run} /> : null}
        </Stack>
    );
}

const StepLabel = ({ icon: SIcon, text }) => (
    <span className="step-label">
        <SIcon size={15} stroke={1.75} />
        <span>{text}</span>
    </span>
);

// ------------------------------------------------------------------ list & new proposal

/** kind "ppt": "New presentation" (the new draft opens on its PPT section: a one-line prompt is enough). */
function NewProposal({ opened, onClose, branches, busy, onCreate, kind = "proposal" }) {
    const ppt = kind === "ppt";
    const heading = ppt ? "New presentation" : "New proposal";
    const desktop = useMediaQuery("(min-width: 768px)");
    const [branch, setBranch] = useState(branches.length === 1 ? branches[0] : "");
    useEffect(() => {
        if (opened) setBranch(branches.length === 1 ? branches[0] : "");
    }, [opened, branches]);
    const body = (
        <Stack gap="md">
            <Text size="sm" c="dimmed">
                {ppt
                    ? "Describe the presentation in a line or two and Wizz makes the PPT. No proposal questions needed."
                    : "Capture the brief, review licence prices and prepare a Google Doc."}
            </Text>
            {branches.length ? (
                <SegmentedControl
                    aria-label="Branch"
                    value={branch}
                    onChange={setBranch}
                    size="sm"
                    data={branches.map((code) => ({ value: code, label: BRANCHES[code] }))}
                />
            ) : (
                <Alert color="yellow" p="xs">
                    No branches are available for proposals on your account.
                </Alert>
            )}
            <Button
                fullWidth
                leftSection={ppt ? <IconPresentation size={17} /> : <IconPlus size={17} />}
                disabled={busy || !branch}
                loading={busy}
                onClick={() => onCreate(branch)}
            >
                {ppt ? "Create presentation" : "Create proposal"}
            </Button>
        </Stack>
    );
    return desktop ? (
        <Modal opened={opened} onClose={onClose} title={<Text fw={600}>{heading}</Text>}>
            {body}
        </Modal>
    ) : (
        <Drawer opened={opened} onClose={onClose} position="bottom" size="auto" title={<Text fw={600}>{heading}</Text>} className="sheet-drawer">
            {body}
        </Drawer>
    );
}

function NewPresentationEntry({ onClick, disabled }) {
    return (
        <UnstyledButton className="proposal-row proposal-ppt-entry" onClick={onClick} disabled={disabled} aria-label="New presentation">
            <ThemeIcon variant="light" radius="md" size={38}>
                <IconPresentation size={20} stroke={1.6} />
            </ThemeIcon>
            <div className="proposal-row__text">
                <Text fw={600} size="sm">
                    New presentation
                </Text>
                <Text size="xs" c="dimmed">
                    From a one-line prompt to a PPT
                </Text>
            </div>
            <IconChevronRight size={16} className="proposal-row__chevron" />
        </UnstyledButton>
    );
}

function DraftList({ drafts, onNewPresentation, busy }) {
    const entry = <NewPresentationEntry onClick={onNewPresentation} disabled={busy} />;
    if (!drafts.length) {
        return (
            <Stack gap="xs">
            {entry}
            <Stack align="center" gap="xs" py={48}>
                <ThemeIcon variant="light" radius="xl" size={52}>
                    <IconFileDescription size={26} stroke={1.5} />
                </ThemeIcon>
                <Text fw={600}>No proposals yet</Text>
                <Text size="sm" c="dimmed" ta="center" maw={280}>
                    Tap the + button to start your first proposal.
                </Text>
            </Stack>
            </Stack>
        );
    }
    return (
        <Stack gap="xs">
            {entry}
            <Text size="xs" c="dimmed" fw={600} tt="uppercase">
                Your drafts
            </Text>
            {drafts.map((item) => {
                const stage = stageOf(item);
                return (
                    <UnstyledButton key={item.id} component={Link} to={`/proposals/${item.id}`} className="proposal-row">
                        <ThemeIcon variant="light" radius="md" size={38}>
                            <IconFileDescription size={20} stroke={1.6} />
                        </ThemeIcon>
                        <div className="proposal-row__text">
                            <Text fw={600} size="sm" truncate>
                                {titleOf(item)}
                            </Text>
                            <Text size="xs" c="dimmed" truncate>
                                {[BRANCHES[item.branch] || item.branch, item.updatedAt ? relativeTime(item.updatedAt) : null].filter(Boolean).join(" · ")}
                            </Text>
                        </div>
                        <Badge color={stage.color}>{stage.label}</Badge>
                        <IconChevronRight size={16} className="proposal-row__chevron" />
                    </UnstyledButton>
                );
            })}
        </Stack>
    );
}

export default function ProposalsPage() {
    const { wizz } = useAuth();
    const { draftId } = useParams();
    const navigate = useNavigate();
    const [drafts, setDrafts] = useState(null);
    const [problem, setProblem] = useState("");
    const [busy, setBusy] = useState("");
    const [reload, setReload] = useState(0);
    const [conflict, setConflict] = useState(false);
    // false | "proposal" | "ppt"
    const [creating, setCreating] = useState(false);
    const branches = (wizz?.branches || []).map((item) => (typeof item === "string" ? item : item.code)).filter((code) => Object.hasOwn(BRANCHES, code));
    const draft = drafts?.find((item) => item.id === draftId);
    useEffect(() => {
        const abort = new AbortController();
        api.listProposals(abort.signal)
            .then(setDrafts)
            .catch((error) => {
                if (!abort.signal.aborted) {
                    setProblem(friendlyMessage(error));
                    setDrafts([]);
                }
            });
        return () => abort.abort();
    }, [reload]);
    // A fetched draft replaces the one in state, unless state already holds a newer revision (a save that finished
    // meanwhile; a background write never changes the revision, so the next check still picks its end up).
    const mergeDraft = (fresh) =>
        setDrafts((items) => (items || []).map((item) => (item.id === fresh.id && !(item.revision > fresh.revision) ? fresh : item)));
    // Every draft Wizz is writing in the background (the open one, or rows in the list): check them every few seconds
    // until each write ends.
    // (A deck being made is checked the same way, a little more often.)
    const pollDrafts = (drafts || []).filter((item) => isWriting(item) || isMakingDeck(item));
    const writingIds = pollDrafts
        .map((item) => item.id)
        .sort()
        .join(",");
    const pollMs = pollDrafts.some(isMakingDeck) ? DECK_POLL_MS : POLL_MS;
    useEffect(() => {
        if (!writingIds) return undefined;
        const ids = writingIds.split(",");
        const abort = new AbortController();
        let timer = 0;
        const check = async () => {
            await Promise.all(
                ids.map(async (id) => {
                    try {
                        const fresh = await api.getProposal(id, abort.signal);
                        if (!abort.signal.aborted && fresh?.id) mergeDraft(fresh);
                    } catch (error) {
                        // Deleted meanwhile: drop it. Anything else (a passing network problem): try again on the next tick.
                        if (!abort.signal.aborted && toApiError(error).status === 404) setDrafts((items) => (items || []).filter((item) => item.id !== id));
                    }
                })
            );
            if (!abort.signal.aborted) timer = window.setTimeout(check, pollMs);
        };
        timer = window.setTimeout(check, pollMs);
        return () => {
            abort.abort();
            window.clearTimeout(timer);
        };
    }, [writingIds, pollMs]);
    const run = async (label, operation, onDone) => {
        if (busy || conflict) return;
        setBusy(label);
        setProblem("");
        try {
            const saved = await operation();
            setDrafts((items) => [saved, ...(items || []).filter((item) => item.id !== saved.id)]);
            onDone?.(saved);
        } catch (error) {
            const e = toApiError(error);
            if (e.code === "WRITE_RUNNING" && draftId) {
                // Wizz is writing this draft (started on another device or in Admin): follow that write instead, so the
                // page locks and shows its progress.
                try {
                    const fresh = await api.getProposal(draftId);
                    if (fresh?.id) mergeDraft(fresh);
                    if (isWriting(fresh)) return;
                } catch {
                    // could not read it: show the message below
                }
            }
            setProblem(friendlyMessage(error));
            // 409 WRITE_RUNNING is Wizz still writing this draft (try again when it is ready), not an edit conflict.
            setConflict(e.status === 409 && e.code !== "WRITE_RUNNING" && e.code !== "DECK_RUNNING");
        } finally {
            setBusy("");
        }
    };
    const refresh = () => {
        setConflict(false);
        setProblem("");
        setDrafts(null);
        setReload((value) => value + 1);
    };

    const inDraft = Boolean(draftId);
    const topTitle = inDraft ? (draft ? titleOf(draft) : "Proposal") : "Proposals";

    return (
        <div className="page proposal-page">
            <TopBar title={topTitle} subtitle={inDraft ? "Proposal draft" : null} back={inDraft ? "/proposals" : null}>
                {!inDraft ? (
                    <ActionIcon onClick={refresh} aria-label="Reload drafts" color="dark" disabled={Boolean(busy) || !drafts}>
                        <IconRefresh size={19} stroke={1.75} />
                    </ActionIcon>
                ) : null}
            </TopBar>
            <div className="page__body" aria-busy={Boolean(busy) || !drafts}>
                {problem ? (
                    <Alert color="red" icon={<IconAlertTriangle size={18} />} role="alert">
                        <Group justify="space-between" gap="xs">
                            <Text size="sm">{problem}</Text>
                            <Button size="compact-sm" variant="light" color="red" onClick={refresh} disabled={Boolean(busy)}>
                                Reload
                            </Button>
                        </Group>
                    </Alert>
                ) : null}
                {busy ? (
                    <Paper withBorder radius="md" px="sm" py={8} className="proposal-busy" role="status">
                        <Group gap="xs">
                            <Loader size={16} />
                            <Text size="sm">{busy}</Text>
                        </Group>
                    </Paper>
                ) : null}

                {!drafts ? (
                    <Stack gap="xs" role="status" aria-label="Loading drafts">
                        {[1, 2, 3].map((k) => (
                            <Skeleton key={k} height={62} radius="lg" />
                        ))}
                    </Stack>
                ) : inDraft ? (
                    draft ? (
                        <DraftView key={draft.id} draft={draft} busy={Boolean(busy) || conflict} run={run} />
                    ) : (
                        <Stack align="center" gap="xs" py={48}>
                            <Text fw={600}>Draft unavailable</Text>
                            <Button component={Link} to="/proposals" variant="light">
                                Back to your drafts
                            </Button>
                        </Stack>
                    )
                ) : (
                    <DraftList drafts={drafts} busy={Boolean(busy)} onNewPresentation={() => setCreating("ppt")} />
                )}
            </div>

            {!inDraft ? (
                <ActionIcon className="fab" size={54} radius="xl" variant="filled" aria-label="New proposal" onClick={() => setCreating("proposal")} disabled={Boolean(busy)}>
                    <IconPlus size={24} stroke={2} />
                </ActionIcon>
            ) : null}
            <NewProposal
                opened={Boolean(creating)}
                kind={creating === "ppt" ? "ppt" : "proposal"}
                onClose={() => setCreating(false)}
                branches={branches}
                busy={Boolean(busy)}
                onCreate={(branch) => {
                    const ppt = creating === "ppt";
                    run("Creating draft…", () => api.startProposal(branch), (saved) => {
                        setCreating(false);
                        navigate(ppt ? `/proposals/${saved.id}?panel=ppt` : `/proposals/${saved.id}`);
                    });
                }}
            />
        </div>
    );
}
