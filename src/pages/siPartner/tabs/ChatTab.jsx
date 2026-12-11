/**
 * Ask Wizz about this project. Wizz answers with text and suggested changes (pending proposals): nothing changes
 * until the partner taps Apply. Answers can take up to ~2 minutes. Without AI the server still answers with a
 * "use the form" message (and simple rule-based suggestions).
 */
import { Alert, Button, Group, Loader, Stack, Text, Textarea } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import Icon from "../../../components/Icon";
import Markdown from "../../../components/Markdown";
import * as api from "../../../api/siPartner.api";
import { friendlyMessage, toApiError } from "../../../utils/errors";
import { formatDateTime, isStale, ProposalCard } from "../shared";

const AI_DOWN = /not available/i;
const STARTERS = [
    "3 sites with 20, 12 and 8 cameras, 4 MP, 30 days retention",
    "Add PPE detection on 10 cameras",
    "Show GST as extra as applicable",
    "Give a 10% discount on the server",
];

export default function ChatTab({ project, busy: projectBusy, run, setProject, reload, goTab }) {
    const [text, setText] = useState("");
    const [pending, setPending] = useState(null); // the message being answered
    const [problem, setProblem] = useState("");
    const endRef = useRef(null);
    const chat = project.chat || [];

    useEffect(() => {
        endRef.current?.scrollIntoView?.({ block: "end" });
    }, [chat.length, pending]);

    const send = async (message) => {
        const body = (message ?? text).trim();
        if (!body || pending) return;
        setProblem("");
        setPending(body);
        setText("");
        try {
            const res = await api.sendChat(project.id, body, project.revision);
            if (res?.project) setProject(res.project);
        } catch (error) {
            const e = toApiError(error);
            if (isStale(e)) {
                await reload();
                setProblem("This project changed meanwhile — the latest version is loaded. Please send your message again.");
            } else if (e.status === 503 || AI_DOWN.test(e.serverMessage)) {
                setProblem("Wizz AI is not available right now — use the Requirements form instead.");
            } else {
                setProblem(friendlyMessage(error));
            }
            setText(body);
        } finally {
            setPending(null);
        }
    };

    const apply = (proposal) => run("Applying change…", () => api.applyProposals(project.id, project.revision, [proposal.id]));
    const dismiss = (proposal) => run("Dismissing…", () => api.dismissProposals(project.id, [proposal.id]), { quiet: true });
    const lastAssistant = [...chat].reverse().find((m) => m.role === "assistant");
    const aiDown = lastAssistant && AI_DOWN.test(lastAssistant.text || "");

    return (
        <div className="sip-chat">
            {aiDown ? (
                <Alert color="yellow" mb="sm" icon={<Icon name="info" size={18} />}>
                    <Group justify="space-between" gap="xs">
                        <Text size="sm">Wizz AI is not available — use the form. Simple facts (cameras, FPS, retention, resolution) still work here.</Text>
                        <Button size="compact-sm" variant="light" color="yellow" onClick={() => goTab("requirements")}>
                            Open the form
                        </Button>
                    </Group>
                </Alert>
            ) : null}
            {chat.length === 0 && !pending ? (
                <Stack gap="xs" py="md" className="sip-chat__intro">
                    <Text size="sm" c="dimmed">
                        Tell Wizz about the customer's needs in your own words. Wizz suggests changes to the requirements, prices, GST,
                        slides or proposal — you confirm each one before it is saved.
                    </Text>
                    <Group gap={6}>
                        {STARTERS.map((s) => (
                            <Button key={s} size="compact-sm" variant="light" radius="xl" onClick={() => send(s)} disabled={projectBusy}>
                                {s}
                            </Button>
                        ))}
                    </Group>
                </Stack>
            ) : null}
            <ol className="sip-thread" aria-live="polite">
                {chat.map((m, i) => (
                    <li key={`${m.at || ""}-${i}`} className={`sip-msg sip-msg--${m.role === "user" ? "user" : "wizz"}`}>
                        <div className="sip-msg__bubble">
                            {m.role === "user" ? <Text size="sm" className="sip-msg__text">{m.text}</Text> : <Markdown text={m.text || ""} />}
                        </div>
                        {m.proposals?.length ? (
                            <Stack gap={6} mt={6} className="sip-msg__proposals">
                                {m.proposals.map((p) => (
                                    <ProposalCard key={p.id} proposal={p} quote={project.quote} busy={projectBusy || Boolean(pending)} onApply={apply} onDismiss={dismiss} />
                                ))}
                            </Stack>
                        ) : null}
                        {m.at ? (
                            <Text size="xs" c="dimmed" mt={2} className="sip-msg__time">
                                {formatDateTime(m.at)}
                            </Text>
                        ) : null}
                    </li>
                ))}
                {pending ? (
                    <>
                        <li className="sip-msg sip-msg--user">
                            <div className="sip-msg__bubble">
                                <Text size="sm" className="sip-msg__text">
                                    {pending}
                                </Text>
                            </div>
                        </li>
                        <li className="sip-msg sip-msg--wizz" role="status">
                            <div className="sip-msg__bubble sip-typing">
                                <Loader type="dots" size="sm" />
                                <Text size="xs" c="dimmed">
                                    Wizz is thinking… this can take up to two minutes.
                                </Text>
                            </div>
                        </li>
                    </>
                ) : null}
            </ol>
            <div ref={endRef} />
            {problem ? (
                <Alert color="red" mt="sm" withCloseButton onClose={() => setProblem("")} role="alert">
                    {problem}
                </Alert>
            ) : null}
            <form
                className="sip-composer"
                onSubmit={(e) => {
                    e.preventDefault();
                    send();
                }}
            >
                <Textarea
                    aria-label="Message to Wizz"
                    placeholder="Ask Wizz or describe a change…"
                    value={text}
                    onChange={(e) => setText(e.currentTarget.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            send();
                        }
                    }}
                    minRows={1}
                    maxRows={5}
                    maxLength={4000}
                    disabled={Boolean(pending)}
                    style={{ flex: 1 }}
                />
                <Button type="submit" aria-label="Send" disabled={!text.trim() || Boolean(pending) || projectBusy} loading={Boolean(pending)}>
                    <Icon name="send" size={18} />
                </Button>
            </form>
        </div>
    );
}
