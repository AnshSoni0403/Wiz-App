/**
 * Cited research from public sources. Runs in the background (the workspace re-reads the project every 4 s while
 * research.status is "running"). The partner ticks the findings that go into the deck and proposal.
 */
import { Alert, Anchor, Badge, Button, Checkbox, Group, Loader, Paper, Stack, Text, Textarea } from "@mantine/core";
import { useState } from "react";
import Icon from "../../../components/Icon";
import * as api from "../../../api/siPartner.api";
import { Block, Empty, formatDate } from "../shared";

const hostOf = (url) => {
    try {
        return new URL(url).hostname.replace(/^www\./, "");
    } catch {
        return url;
    }
};
const safeHref = (url) => (/^https?:\/\//i.test(url || "") ? url : null);

export default function ResearchTab({ project, busy, run }) {
    const research = project.research || { status: "idle", findings: [] };
    const [question, setQuestion] = useState(research.question || "");
    const running = research.status === "running";
    const findings = research.findings || [];
    const selected = findings.filter((f) => f.selected).map((f) => f.id);

    const start = () => question.trim() && run("Starting research…", () => api.startResearch(project.id, question.trim()));
    const toggle = (id, on) =>
        run("Saving selection…", () => api.selectFindings(project.id, on ? [...new Set([...selected, id])] : selected.filter((x) => x !== id)), { quiet: true });

    return (
        <Stack gap="lg">
            <Block title="Research question">
                <Text size="sm" c="dimmed">
                    Ask about the customer's industry, a competitor or a camera model. Wizz searches public sources (manufacturer
                    documentation first) and cites each finding. Research is optional — it never blocks downloads.
                </Text>
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        start();
                    }}
                >
                    <Textarea
                        aria-label="Research question"
                        placeholder="e.g. Typical PPE compliance rules for warehouses in India"
                        value={question}
                        onChange={(e) => setQuestion(e.currentTarget.value)}
                        minRows={2}
                        maxRows={5}
                        maxLength={1000}
                        disabled={running}
                    />
                    <Group justify="flex-end" mt="xs">
                        <Button type="submit" leftSection={running ? <Loader size={14} color="white" /> : <Icon name="search" size={16} />} disabled={busy || running || !question.trim()}>
                            {running ? "Researching…" : findings.length ? "Run new research" : "Run research"}
                        </Button>
                    </Group>
                </form>
                {running ? (
                    <Alert color="gold" variant="light" icon={<Loader size={16} />}>
                        Researching “{research.question}”. This usually takes a minute or two — you can keep working in other tabs.
                    </Alert>
                ) : null}
                {research.status === "failed" ? (
                    <Alert color="red" icon={<Icon name="alert" size={18} />} title="Research failed">
                        {research.error || "Research could not be completed. Please try again later."}
                    </Alert>
                ) : null}
            </Block>

            <Block title={`Findings${findings.length ? ` · ${selected.length} of ${findings.length} selected` : ""}`}>
                {findings.length === 0 ? (
                    <Empty icon="book" title="No findings yet">
                        Run research to collect cited findings for your deck and proposal.
                    </Empty>
                ) : (
                    findings.map((f) => (
                        <Paper key={f.id} withBorder p="sm" className={`sip-finding${f.selected ? " sip-finding--on" : ""}`}>
                            <Group align="flex-start" gap="sm" wrap="nowrap">
                                <Checkbox
                                    mt={2}
                                    checked={Boolean(f.selected)}
                                    onChange={(e) => toggle(f.id, e.currentTarget.checked)}
                                    disabled={busy}
                                    aria-label={`Use this finding: ${f.statement}`}
                                />
                                <Stack gap={4} style={{ minWidth: 0, flex: 1 }}>
                                    <Text size="sm">{f.statement}</Text>
                                    <Group gap={6}>
                                        <Badge color={f.kind === "fact" ? "teal" : "violet"}>{f.kind === "fact" ? "Fact" : "Interpretation"}</Badge>
                                        {safeHref(f.sourceUrl) ? (
                                            <Anchor href={safeHref(f.sourceUrl)} target="_blank" rel="noopener noreferrer" size="xs" className="sip-source">
                                                <Icon name="external" size={12} className="inline-icon" /> {f.sourceTitle || hostOf(f.sourceUrl)}
                                            </Anchor>
                                        ) : f.sourceTitle ? (
                                            <Text size="xs" c="dimmed">
                                                {f.sourceTitle}
                                            </Text>
                                        ) : null}
                                        {f.checkedAt ? (
                                            <Text size="xs" c="dimmed">
                                                Checked {formatDate(f.checkedAt)}
                                            </Text>
                                        ) : null}
                                    </Group>
                                </Stack>
                            </Group>
                        </Paper>
                    ))
                )}
            </Block>
        </Stack>
    );
}
