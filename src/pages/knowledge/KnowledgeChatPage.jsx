import { ActionIcon, Alert, Button, Group, Skeleton, Stack, Text, Tooltip } from "@mantine/core";
import { IconAlertTriangle, IconArrowDown, IconEdit, IconInfoCircle, IconMenu2, IconPaperclip } from "@tabler/icons-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import VoiceOrb from "../../components/knowledge/VoiceOrb";
import Composer from "../../components/knowledge/Composer";
import SaveToKbSheet from "../../components/knowledge/SaveToKbSheet";
import HistoryDrawer from "../../components/knowledge/HistoryDrawer";
import Welcome from "../../components/knowledge/Welcome";
import { AssistantMessage, TypingIndicator, UserMessage } from "../../components/knowledge/Message";
import ResearchStatus from "../../components/knowledge/ResearchStatus";
import { useAuth } from "../../context/AuthContext";
import { isIphone } from "../../pwa/installPrompt";
import useBranchPreference from "../../hooks/useBranchPreference";
import { getConversation, sendChat } from "../../api/wizz.api";
import { AI_NOT_CONFIGURED_MESSAGE, friendlyMessage, isRetryable, toApiError } from "../../utils/errors";
import { firstName, localId } from "../../utils/format";
import { answeredResearch, isActiveRun, isAnswered, normaliseChatResearch } from "../../utils/research";
import { APP_READ_CONFIRMED } from "../../components/knowledge/AppActionCard";

const BASE_PATH = "/knowledge";
// After a research run finishes, the server posts the answer into the conversation. If it isn't
// there yet when we look, look again after these delays before giving up.
const ANSWER_RETRY_MS = [3000, 6000, 10000];

const fromServerMessage = (m) => ({
    id: localId(),
    role: m.role === "user" ? "user" : "assistant",
    text: m.text || "",
    citations: m.citations || [],
    media: m.media || [],
    at: m.at,
    gapLogged: Boolean(m.gapLogged),
    // Web research behind this reply: { jobId, runId, reportId, status, title }, or null.
    research: normaliseChatResearch(m.research),
    // A task change waiting for confirmation (or already confirmed), and tasks the reply mentions.
    taskAction: m.taskAction && typeof m.taskAction === "object" && m.taskAction.id ? m.taskAction : null,
    taskRefs: Array.isArray(m.taskRefs) ? m.taskRefs.filter((t) => t && t._id) : [],
    // Changes Wizz prepared in the person's connected apps (an email to send, a meeting to book), each with Confirm.
    appActions: Array.isArray(m.appActions) ? m.appActions.filter((a) => a && typeof a === "object" && a.id).slice(0, 3) : [],
    // Sales: changes Wizz made (Undo), actions it prepared (nothing runs until the tap) and links to Sales screens.
    salesActions: Array.isArray(m.salesActions) ? m.salesActions.filter((a) => a && typeof a === "object" && (a.id || (a.type === "link" && a.to))).slice(0, 6) : [],
    // A document Wizz is making / made from the chat (Google Doc / Sheet, PDF, Word, Excel).
    document: m.document && typeof m.document === "object" && m.document.id ? m.document : null,
    // Voice questions only: the short version read aloud (the chat shows the full text).
    spoken: typeof m.spoken === "string" ? m.spoken : "",
    status: "sent",
});

/**
 * Chat with the Knowledge Base Agent (POST /wizz/chat, channel "pwa").
 * Route: /knowledge (new chat) and /knowledge/:conversationId.
 */
const KnowledgeChatPage = () => {
    const { conversationId: routeId } = useParams();
    const navigate = useNavigate();
    const { wizz, user, refreshWizz } = useAuth();
    const branches = wizz?.branches || [];
    const [, , branchForApi] = useBranchPreference(wizz);

    const [messages, setMessages] = useState([]);
    const [sending, setSending] = useState(false);
    const [loadingConversation, setLoadingConversation] = useState(false);
    const [loadError, setLoadError] = useState(null);
    const [aiOff, setAiOff] = useState(wizz?.aiConfigured === false);
    const [historyOpen, setHistoryOpen] = useState(false);
    // A file picked with the attach button, while the "Save to knowledge base" sheet is open.
    const [saveFile, setSaveFile] = useState(null);
    const fileInputRef = useRef(null);
    const [historyKey, setHistoryKey] = useState(0);
    // Research runs seen to finish here: runId -> { status, phase: "loading" | "missing" }.
    const [settledRuns, setSettledRuns] = useState(() => new Map());
    // The server's "this chat is long" flag (answers slow down; a new chat is suggested), and whether it was dismissed.
    const [longChat, setLongChat] = useState(false);
    const [longDismissed, setLongDismissed] = useState(false);

    const loadedIdRef = useRef(null); // conversation whose messages are in state
    // Set when the chat was busy with another message (409 CHAT_BUSY, e.g. sent from another device): the next reply
    // re-reads the conversation so that other message and its answer show here too.
    const resyncRef = useRef(false);
    const chatSeqRef = useRef(0);
    const chatAbortRef = useRef(null);
    const settledRef = useRef(new Map());
    const answerTimerRef = useRef(null);
    const answerAbortRef = useRef(null);
    const scrollRef = useRef(null);
    const composerRef = useRef(null);
    const voiceRef = useRef(null);
    // iPhone can ask for the microphone again when the address changes, so a new chat started by voice gets its own
    // address only once the voice panel closes.
    const urlAfterVoiceRef = useRef(null);
    // Follow new messages only while the reader is at (or near) the bottom of the thread.
    const stickRef = useRef(true);
    const [showJump, setShowJump] = useState(false);

    useEffect(() => {
        setAiOff(wizz?.aiConfigured === false);
    }, [wizz?.aiConfigured]);

    const setSettled = (runId, value) => {
        if (value) settledRef.current.set(runId, value);
        else settledRef.current.delete(runId);
        setSettledRuns(new Map(settledRef.current));
    };

    const cancelInFlight = () => {
        urlAfterVoiceRef.current = null; // the chat is being left
        voiceRef.current?.reset();
        chatSeqRef.current += 1;
        chatAbortRef.current?.abort();
        chatAbortRef.current = null;
        setSending(false);
        // Stop waiting for research answers of the conversation we are leaving; if it is opened
        // again, its still-running research is followed afresh.
        window.clearTimeout(answerTimerRef.current);
        answerAbortRef.current?.abort();
        answerAbortRef.current = null;
        for (const [runId, value] of settledRef.current) {
            if (value.phase === "loading") settledRef.current.delete(runId);
        }
        setSettledRuns(new Map(settledRef.current));
    };

    // Load (or reset) the conversation when the route changes.
    const loadConversation = useCallback(async (id, signal) => {
        setLoadingConversation(true);
        setLoadError(null);
        try {
            const conv = await getConversation(id, { signal });
            loadedIdRef.current = id;
            stickRef.current = true;
            setMessages((conv?.messages || []).map(fromServerMessage));
            setLongChat(Boolean(conv?.longChat));
        } catch (err) {
            if (toApiError(err).kind !== "cancelled") setLoadError(err);
        } finally {
            if (!signal?.aborted) setLoadingConversation(false);
        }
    }, []);

    useEffect(() => {
        const id = routeId || null;
        if (id === loadedIdRef.current) return undefined;
        cancelInFlight();
        setLongChat(false);
        setLongDismissed(false);
        resyncRef.current = false;
        if (!id) {
            loadedIdRef.current = null;
            setMessages([]);
            setLoadError(null);
            setLoadingConversation(false);
            return undefined;
        }
        setMessages([]);
        const controller = new AbortController();
        loadConversation(id, controller.signal);
        return () => controller.abort();
    }, [routeId, loadConversation]);

    useEffect(
        () => () => {
            chatAbortRef.current?.abort();
            answerAbortRef.current?.abort();
            window.clearTimeout(answerTimerRef.current);
        },
        []
    );

    /**
     * Re-reads the open conversation to pick up research answers the server has posted, keeping
     * any message the user couldn't send. Waits while a chat request is in flight so the two
     * don't overwrite each other, and retries a few times when an answer isn't there yet.
     */
    const fetchResearchAnswers = useCallback(async function fetchAnswers(attempt = 0) {
        window.clearTimeout(answerTimerRef.current);
        answerAbortRef.current?.abort();
        const id = loadedIdRef.current;
        if (!id) return;
        const later = (delay, nextAttempt) => {
            answerTimerRef.current = window.setTimeout(() => fetchAnswers(nextAttempt), delay);
        };
        if (chatAbortRef.current) {
            later(2000, attempt);
            return;
        }

        const controller = new AbortController();
        answerAbortRef.current = controller;
        let next = null;
        let long = false;
        try {
            const conv = await getConversation(id, { signal: controller.signal });
            next = (conv?.messages || []).map(fromServerMessage);
            long = Boolean(conv?.longChat);
        } catch (err) {
            if (toApiError(err).kind === "cancelled") return;
        }
        if (controller.signal.aborted || id !== loadedIdRef.current) return;
        answerAbortRef.current = null;
        if (chatAbortRef.current) {
            later(2000, attempt); // a message went out meanwhile; its reply isn't in `next`
            return;
        }

        if (next) {
            setMessages((list) => [
                ...next,
                // Messages the user couldn't send stay, unless the server has them after all (e.g. a send that timed out
                // here but went through). 60 s of slack for a phone clock that differs from the server's.
                ...list.filter(
                    (m) =>
                        m.role === "user" &&
                        m.status === "failed" &&
                        !next.some((n) => n.role === "user" && n.text === m.text && Date.parse(n.at) >= Date.parse(m.at) - 60000)
                ),
            ]);
            setLongChat(long);
        }
        const answered = next ? answeredResearch(next) : new Set();
        const waiting = [...settledRef.current].filter(
            ([runId, value]) => value.phase === "loading" && !isAnswered({ runId, jobId: value.jobId }, answered)
        );
        if (!waiting.length) return;
        if (attempt < ANSWER_RETRY_MS.length) {
            later(ANSWER_RETRY_MS[attempt], attempt + 1);
            return;
        }
        for (const [runId, value] of waiting) settledRef.current.set(runId, { ...value, phase: "missing" });
        setSettledRuns(new Map(settledRef.current));
    }, []);

    const onResearchFinished = useCallback(
        (research, status) => {
            if (!research.runId || settledRef.current.has(research.runId)) return;
            setSettled(research.runId, { status, jobId: research.jobId, phase: "loading" });
            fetchResearchAnswers(0);
        },
        [fetchResearchAnswers]
    );

    const showResearchAnswer = useCallback(
        (research) => {
            const value = settledRef.current.get(research.runId);
            if (!value) return;
            setSettled(research.runId, { ...value, phase: "loading" });
            fetchResearchAnswers(0);
        },
        [fetchResearchAnswers]
    );

    // Keep the newest message in view while the reader is at the bottom; otherwise offer "jump to latest".
    useLayoutEffect(() => {
        const el = scrollRef.current;
        if (!el) return;
        if (stickRef.current) el.scrollTop = el.scrollHeight;
        else setShowJump(true);
    }, [messages, sending]);

    const onScroll = useCallback(() => {
        const el = scrollRef.current;
        if (!el) return;
        const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        stickRef.current = atBottom;
        if (atBottom) setShowJump(false);
    }, []);

    const jumpToLatest = useCallback(() => {
        const el = scrollRef.current;
        if (!el) return;
        stickRef.current = true;
        setShowJump(false);
        el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }, []);

    const runChat = useCallback(
        async (userMessage, { voice = false } = {}) => {
            chatAbortRef.current?.abort();
            const controller = new AbortController();
            chatAbortRef.current = controller;
            const seq = ++chatSeqRef.current;
            setSending(true);

            try {
                const data = await sendChat(
                    { conversationId: loadedIdRef.current, message: userMessage.text, branch: branchForApi, voice },
                    { signal: controller.signal }
                );
                if (seq !== chatSeqRef.current) return;
                setAiOff(false);
                const reply = fromServerMessage({ ...(data?.reply || {}), role: "assistant", gapLogged: data?.gapLogged });
                setMessages((list) => [
                    ...list.map((m) => (m.id === userMessage.id ? { ...m, status: "sent", error: null } : m)),
                    reply,
                ]);
                setLongChat(Boolean(data?.longChat));
                const newId = data?.conversationId;
                if (newId && newId !== loadedIdRef.current) {
                    loadedIdRef.current = newId;
                    if (voice && isIphone()) urlAfterVoiceRef.current = newId;
                    else navigate(`${BASE_PATH}/${encodeURIComponent(newId)}`, { replace: true });
                    setHistoryKey((k) => k + 1);
                }
                if (resyncRef.current) {
                    // The chat was busy with another message earlier: show that message and its answer too.
                    resyncRef.current = false;
                    fetchResearchAnswers(0);
                }
                return reply;
            } catch (err) {
                if (seq !== chatSeqRef.current) return;
                const e = toApiError(err);
                if (e.kind === "cancelled" || e.status === 401) return; // 401 -> signed out globally
                if (e.code === "AI_NOT_CONFIGURED") setAiOff(true);
                if (e.code === "CHAT_BUSY") resyncRef.current = true;
                if (e.code === "WIZZ_NO_ACCESS") {
                    refreshWizz().catch(() => {});
                    return;
                }
                setMessages((list) => list.map((m) => (m.id === userMessage.id ? { ...m, status: "failed", error: e } : m)));
            } finally {
                if (seq === chatSeqRef.current) {
                    setSending(false);
                    chatAbortRef.current = null;
                }
            }
        },
        [branchForApi, navigate, refreshWizz, fetchResearchAnswers]
    );

    const send = useCallback(
        (text, { voice = false } = {}) => {
            if (chatAbortRef.current || sending || loadingConversation) return;
            stickRef.current = true;
            const userMessage = { id: localId(), role: "user", text, at: new Date().toISOString(), status: "sending" };
            setMessages((list) => [...list, userMessage]);
            return runChat(userMessage, { voice });
        },
        [sending, loadingConversation, runChat]
    );

    // A read on the person's own service was confirmed on its card: go on so Wizz answers with the result.
    useEffect(() => {
        const goOn = () => void send("Confirmed. Go on.");
        window.addEventListener(APP_READ_CONFIRMED, goOn);
        return () => window.removeEventListener(APP_READ_CONFIRMED, goOn);
    }, [send]);

    const retry = useCallback(
        (message) => {
            if (sending) return;
            setMessages((list) => list.map((m) => (m.id === message.id ? { ...m, status: "sending", error: null } : m)));
            runChat(message);
        },
        [sending, runChat]
    );

    const newChat = useCallback(() => {
        setHistoryOpen(false);
        cancelInFlight();
        loadedIdRef.current = null;
        setMessages([]);
        setLoadError(null);
        setLongChat(false);
        setLongDismissed(false);
        resyncRef.current = false;
        navigate(BASE_PATH);
        setTimeout(() => composerRef.current?.focus(), 0);
    }, [navigate]);

    const openConversation = useCallback(
        (id) => {
            setHistoryOpen(false);
            if (id !== loadedIdRef.current) navigate(`${BASE_PATH}/${encodeURIComponent(id)}`);
        },
        [navigate]
    );

    const onDeleted = useCallback(
        (id) => {
            if (id === loadedIdRef.current) {
                cancelInFlight();
                loadedIdRef.current = null;
                setMessages([]);
                setLongChat(false);
                setLongDismissed(false);
                resyncRef.current = false;
                navigate(BASE_PATH, { replace: true });
            }
        },
        [navigate]
    );

    const name = firstName(wizz?.member?.name || user?.employeeName || "");
    const empty = !messages.length && !loadingConversation && !loadError;
    // Research whose answer is already in the thread shows nothing extra.
    const answered = answeredResearch(messages);
    const researchStatusFor = (m) => {
        const r = m.research;
        if (!r?.runId || !isActiveRun(r.status) || isAnswered(r, answered)) return null;
        return (
            <ResearchStatus
                research={r}
                settled={settledRuns.get(r.runId) || null}
                onFinished={onResearchFinished}
                onShowAnswer={() => showResearchAnswer(r)}
            />
        );
    };

    return (
        <div className="page page--chat">
            {/* ChatGPT-style header: chats (with the profile at the bottom) on the left, title, new chat on the right. */}
            <header className="chat-header">
                <Tooltip label="Chats">
                    <ActionIcon onClick={() => setHistoryOpen(true)} aria-label="Open chats" color="dark" variant="subtle" size={40} radius="xl">
                        <IconMenu2 size={22} stroke={1.75} />
                    </ActionIcon>
                </Tooltip>
                <h1 className="chat-header__title">Wizz</h1>
                <Tooltip label="New chat">
                    <ActionIcon onClick={newChat} aria-label="New chat" color="dark" variant="subtle" size={40} radius="xl">
                        <IconEdit size={21} stroke={1.75} />
                    </ActionIcon>
                </Tooltip>
            </header>

            <div className="chat-scroll" ref={scrollRef} onScroll={onScroll}>
                <div className="chat-thread">
                    {loadingConversation ? (
                        <Stack gap="md" aria-label="Loading conversation" aria-busy="true">
                            <Skeleton height={38} width="62%" ml="auto" radius="lg" />
                            <Group align="flex-start" gap="xs" wrap="nowrap">
                                <Skeleton circle height={26} />
                                <Stack gap={6} style={{ flex: 1 }}>
                                    <Skeleton height={12} />
                                    <Skeleton height={12} width="90%" />
                                    <Skeleton height={12} width="70%" />
                                </Stack>
                            </Group>
                            <Skeleton height={38} width="45%" ml="auto" radius="lg" />
                        </Stack>
                    ) : null}

                    {loadError ? (
                        <Alert color="red" icon={<IconAlertTriangle size={18} />} title="Couldn't open this chat">
                            {friendlyMessage(loadError)}
                            <Group gap="xs" mt="xs">
                                {isRetryable(loadError) ? (
                                    <Button size="compact-sm" variant="light" color="red" onClick={() => loadConversation(routeId)}>
                                        Retry
                                    </Button>
                                ) : null}
                                <Button size="compact-sm" variant="subtle" color="gray" onClick={newChat}>
                                    New chat
                                </Button>
                            </Group>
                        </Alert>
                    ) : null}

                    {empty ? (
                        <Welcome name={name} />
                    ) : null}

                    {messages.map((m) =>
                        m.role === "user" ? (
                            <UserMessage key={m.id} message={m} onRetry={retry} retryDisabled={sending} />
                        ) : (
                            <AssistantMessage key={m.id} message={m} branches={branches}>
                                {researchStatusFor(m)}
                            </AssistantMessage>
                        )
                    )}

                    {sending ? <TypingIndicator /> : null}
                </div>
            </div>

            <div className="chat-footer">
                {showJump ? (
                    <ActionIcon
                        className="chat-jump"
                        variant="default"
                        radius="xl"
                        size={36}
                        onClick={jumpToLatest}
                        aria-label="Jump to latest message"
                    >
                        <IconArrowDown size={18} />
                    </ActionIcon>
                ) : null}
                {aiOff ? (
                    <Alert color="yellow" p="xs" mb={6} icon={<IconInfoCircle size={16} />}>
                        {AI_NOT_CONFIGURED_MESSAGE}
                    </Alert>
                ) : null}
                {longChat && !longDismissed && !aiOff ? (
                    <Alert
                        color="gray"
                        p="xs"
                        mb={6}
                        icon={<IconInfoCircle size={16} />}
                        withCloseButton
                        closeButtonLabel="Dismiss"
                        onClose={() => setLongDismissed(true)}
                    >
                        <Group gap="xs" justify="space-between" wrap="nowrap">
                            <Text size="sm">This chat is getting long, so answers may slow down. Start a new chat for a new topic.</Text>
                            <Button size="compact-xs" variant="light" onClick={newChat} style={{ flexShrink: 0 }}>
                                New chat
                            </Button>
                        </Group>
                    </Alert>
                ) : null}
                <input
                    ref={fileInputRef}
                    type="file"
                    hidden
                    accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt"
                    onChange={(e) => {
                        const picked = e.currentTarget.files?.[0] || null;
                        e.currentTarget.value = "";
                        if (picked) setSaveFile(picked);
                    }}
                />
                <Composer
                    ref={composerRef}
                    tools={
                        <Tooltip label="Save a file to the knowledge base">
                            <ActionIcon
                                variant="subtle"
                                color="gray"
                                radius="xl"
                                size={34}
                                aria-label="Save a file to the knowledge base"
                                disabled={loadingConversation}
                                onClick={() => fileInputRef.current?.click()}
                            >
                                <IconPaperclip size={18} />
                            </ActionIcon>
                        </Tooltip>
                    }
                    onSend={(text) => {
                        voiceRef.current?.reset();
                        return send(text);
                    }}
                    busy={sending}
                    disabled={loadingConversation}
                    voiceControl={
                        <VoiceOrb
                            ref={voiceRef}
                            onSend={(text) => send(text, { voice: true })}
                            onDraft={(text) => composerRef.current?.setVoiceDraft(text)}
                            onClosed={() => {
                                const id = urlAfterVoiceRef.current;
                                urlAfterVoiceRef.current = null;
                                if (id) navigate(`${BASE_PATH}/${encodeURIComponent(id)}`, { replace: true });
                            }}
                            onKeyboard={() => composerRef.current?.focus()}
                            busy={sending}
                            disabled={loadingConversation || aiOff}
                        />
                    }
                />
            </div>

            <SaveToKbSheet
                open={Boolean(saveFile)}
                file={saveFile}
                onClose={() => setSaveFile(null)}
                onSaved={(data) => {
                    setSaveFile(null);
                    const r = data?.result || {};
                    const where = r.savedTo === "drive_uploads" ? "Google Drive (Wizz uploads)" : "Google Drive";
                    const lines = [`✅ Saved **${r.title || data?.suggestedName || "the file"}** to ${where}: ${r.path || ""}`];
                    if (r.driveUrl) lines.push(`[Open in Drive](${r.driveUrl})`);
                    if (r.itemId) lines.push("Wizz can use it in answers now.");
                    for (const p of r.problems || []) lines.push(`_${p}_`);
                    stickRef.current = true;
                    setMessages((list) => [...list, { id: localId(), role: "assistant", text: lines.join("\n\n"), citations: [], media: [], at: new Date().toISOString(), local: true }]);
                }}
            />

            <HistoryDrawer
                open={historyOpen}
                onClose={() => setHistoryOpen(false)}
                activeId={routeId}
                onOpenConversation={openConversation}
                onNewChat={newChat}
                onDeleted={onDeleted}
                refreshKey={historyKey}
            />
        </div>
    );
};

export default KnowledgeChatPage;
