/**
 * Download: open items ("To be confirmed" / "To be quoted"), onboarding status, Draft (watermarked) or Final, the three
 * customer files, and the export history. Exports are customer-safe (built by the server from the customer view).
 */
import { Alert, Badge, Button, Group, List, Paper, Radio, SimpleGrid, Skeleton, Stack, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../../components/Icon";
import * as api from "../../../api/siPartner.api";
import { friendlyMessage, toApiError } from "../../../utils/errors";
import { Block, formatDateTime } from "../shared";

const FORMATS = [
    { format: "pptx", label: "Deck", ext: ".pptx", needs: "deck" },
    { format: "docx", label: "Proposal", ext: ".docx", needs: "proposal" },
    { format: "pdf", label: "Proposal", ext: ".pdf", needs: "proposal" },
];

export default function DownloadTab({ project, me, busy, reload }) {
    const [check, setCheck] = useState(null);
    const [checkError, setCheckError] = useState("");
    const [mode, setMode] = useState(null);
    const [downloading, setDownloading] = useState("");
    const [problem, setProblem] = useState("");
    const [done, setDone] = useState("");

    useEffect(() => {
        const abort = new AbortController();
        setCheckError("");
        api.exportCheck(project.id, abort.signal)
            .then((c) => {
                if (abort.signal.aborted) return;
                setCheck(c);
                setMode((m) => m || (c?.openItems?.length ? "draft" : "final"));
            })
            .catch((e) => !abort.signal.aborted && setCheckError(friendlyMessage(e)));
        return () => abort.abort();
    }, [project.id, project.revision]);

    const onboarded = check ? check.onboardingComplete : Boolean(me?.onboardingComplete);
    const openItems = check?.openItems || [];
    const tbc = openItems.filter((i) => i.type === "tbc");
    const tbq = openItems.filter((i) => i.type === "tbq");

    const download = async (format) => {
        setProblem("");
        setDone("");
        setDownloading(format);
        try {
            const name = await api.downloadExport(project.id, format, mode || "draft");
            setDone(`Downloaded ${name}`);
            // The server logged the export: show it in the history.
            reload?.();
        } catch (error) {
            const e = toApiError(error);
            setProblem(e.code === "ONBOARDING_INCOMPLETE" ? "Finish onboarding first — downloads are locked until your company profile is complete." : friendlyMessage(error));
        } finally {
            setDownloading("");
        }
    };

    const exportsList = [...(project.exports || [])].reverse();

    return (
        <Stack gap="lg">
            {!onboarded ? (
                <Alert color="yellow" icon={<Icon name="alert" size={18} />}>
                    <Group justify="space-between" gap="xs">
                        <Text size="sm">Downloads are locked until onboarding is complete.</Text>
                        <Button size="compact-sm" variant="light" color="yellow" component={Link} to="/si-partner/profile">
                            Finish onboarding
                        </Button>
                    </Group>
                </Alert>
            ) : null}
            {checkError ? <Alert color="red">{checkError}</Alert> : null}

            <Block title={`Open items${check ? ` · ${openItems.length}` : ""}`}>
                {!check && !checkError ? (
                    <Skeleton height={60} radius="lg" />
                ) : openItems.length === 0 ? (
                    <Paper withBorder p="sm">
                        <Group gap="xs">
                            <Icon name="done" size={18} className="text-success" />
                            <Text size="sm">Nothing open — every fact is confirmed and every line is priced.</Text>
                        </Group>
                    </Paper>
                ) : (
                    <Paper withBorder p="sm">
                        <Text size="sm" mb={6}>
                            These show as “To be confirmed” / “To be quoted” in the files:
                        </Text>
                        {tbc.length ? (
                            <>
                                <Text size="xs" fw={600} c="dimmed" tt="uppercase">
                                    To be confirmed
                                </Text>
                                <List size="sm" mb={6}>
                                    {tbc.map((i, n) => (
                                        <List.Item key={`c${n}`}>{i.label}</List.Item>
                                    ))}
                                </List>
                            </>
                        ) : null}
                        {tbq.length ? (
                            <>
                                <Text size="xs" fw={600} c="dimmed" tt="uppercase">
                                    To be quoted
                                </Text>
                                <List size="sm">
                                    {tbq.map((i, n) => (
                                        <List.Item key={`q${n}`}>{i.label}</List.Item>
                                    ))}
                                </List>
                            </>
                        ) : null}
                    </Paper>
                )}
            </Block>

            <Block title={`Files${check?.quoteVersion ? ` · quote v${check.quoteVersion}` : ""}`}>
                <Radio.Group value={mode || "draft"} onChange={setMode} name="export-mode" label="Version" description="Draft adds a DRAFT watermark.">
                    <Group mt={6}>
                        <Radio value="draft" label="Draft" />
                        <Radio value="final" label="Final" />
                    </Group>
                </Radio.Group>
                {mode === "final" && openItems.length ? (
                    <Text size="xs" c="orange">
                        Final files will still show the open items above.
                    </Text>
                ) : null}
                <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="xs">
                    {FORMATS.map((f) => {
                        const missing = !project[f.needs];
                        return (
                            <Button
                                key={f.format}
                                variant={f.format === "pdf" ? "filled" : "light"}
                                leftSection={<Icon name="download" size={16} />}
                                loading={downloading === f.format}
                                disabled={busy || !onboarded || Boolean(downloading) || missing}
                                onClick={() => download(f.format)}
                                title={missing ? `Generate the ${f.needs} first` : undefined}
                            >
                                {f.label} {f.ext}
                            </Button>
                        );
                    })}
                </SimpleGrid>
                {!project.deck || !project.proposal ? (
                    <Text size="xs" c="dimmed">
                        {!project.deck ? "Generate the deck in the Deck tab to download the .pptx. " : ""}
                        {!project.proposal ? "Generate the proposal in the Proposal tab to download .docx / .pdf." : ""}
                    </Text>
                ) : null}
                {problem ? (
                    <Alert color="red" role="alert">
                        {problem}
                    </Alert>
                ) : null}
                {done ? (
                    <Alert color="teal" withCloseButton onClose={() => setDone("")}>
                        {done}
                    </Alert>
                ) : null}
            </Block>

            <Block title="Export history">
                {exportsList.length === 0 ? (
                    <Text size="sm" c="dimmed">
                        No downloads yet.
                    </Text>
                ) : (
                    <ul className="sip-versions">
                        {exportsList.map((x, i) => (
                            <li key={`${x.at}-${i}`}>
                                <Badge color="gray">.{x.format}</Badge>
                                <Text size="sm" style={{ flex: 1 }}>
                                    {x.mode === "final" ? "Final" : "Draft"}
                                    {x.template ? ` · ${x.template.replace(/_/g, " ")}` : ""}
                                    {x.quoteVersion ? ` · quote v${x.quoteVersion}` : ""}
                                </Text>
                                <Text size="xs" c="dimmed">
                                    {formatDateTime(x.at)}
                                </Text>
                            </li>
                        ))}
                    </ul>
                )}
            </Block>
        </Stack>
    );
}
