/**
 * Server & Quote: the automatic sizing (with its working), the customer quote (customer prices editable per line),
 * GST presentation, a separate partner-only panel (partner rates, margin), quote versions and "rates changed".
 * The backend does every calculation; this screen only sends edits in paise.
 */
import { ActionIcon, Alert, Badge, Button, Group, List, Modal, NumberInput, Paper, SegmentedControl, Stack, Table, Text, Tooltip } from "@mantine/core";
import { useEffect, useState } from "react";
import Icon from "../../../components/Icon";
import * as api from "../../../api/siPartner.api";
import { friendlyMessage } from "../../../utils/errors";
import { Block, Empty, formatDateTime, GST_MODES, money, QUOTE_REASONS, toMinor, toRupees } from "../shared";

const SPEC_LABELS = { cpu: "CPU", ramGb: "RAM (GB)", gpu: "GPU", gpuCount: "GPUs", storageTb: "Storage (TB)", network: "Network", formFactor: "Form factor", notes: "Notes" };

function SizingCard({ sizing, goTab }) {
    if (!sizing) {
        return <Empty icon="info" title="No sizing yet">Add the camera count in Requirements to size the server.</Empty>;
    }
    if (sizing.status === "insufficient_input") {
        return (
            <Alert color="yellow" icon={<Icon name="info" size={18} />}>
                <Group justify="space-between" gap="xs">
                    <Text size="sm">Wizz needs the number of cameras to pick a server.</Text>
                    <Button size="compact-sm" variant="light" color="yellow" onClick={() => goTab("requirements")}>
                        Go to Requirements
                    </Button>
                </Group>
            </Alert>
        );
    }
    const spec = Object.entries(sizing.spec || {}).filter(([, v]) => v !== null && v !== undefined && v !== "");
    return (
        <Paper withBorder p="sm" className="sip-sizing">
            <Group justify="space-between" gap="xs" wrap="nowrap">
                <div style={{ minWidth: 0 }}>
                    <Text fw={600}>{sizing.configName || sizing.configCode}</Text>
                    <Text size="xs" c="dimmed">
                        Picked automatically from the Server Master{sizing.configVersion ? ` · version ${sizing.configVersion}` : ""}
                    </Text>
                </div>
                <Badge size="lg" color="gold" variant="outline">
                    × {sizing.units || 1}
                </Badge>
            </Group>
            {spec.length ? (
                <dl className="sip-spec">
                    {spec.map(([k, v]) => (
                        <div key={k}>
                            <dt>{SPEC_LABELS[k] || k}</dt>
                            <dd>{String(v)}</dd>
                        </div>
                    ))}
                </dl>
            ) : null}
            {sizing.assumptions?.length ? (
                <>
                    <Text size="xs" fw={600} c="dimmed" tt="uppercase" mt="sm" mb={4}>
                        Assumptions
                    </Text>
                    <List size="sm" spacing={2}>
                        {sizing.assumptions.map((a, i) => (
                            <List.Item key={i}>{a}</List.Item>
                        ))}
                    </List>
                </>
            ) : null}
            {sizing.calculations?.length ? (
                <>
                    <Text size="xs" fw={600} c="dimmed" tt="uppercase" mt="sm" mb={4}>
                        Calculation
                    </Text>
                    <div className="sip-table-wrap">
                        <Table fz="sm" verticalSpacing={4} className="sip-table">
                            <Table.Tbody>
                                {sizing.calculations.map((c, i) => (
                                    <Table.Tr key={i}>
                                        <Table.Td>{c.label}</Table.Td>
                                        <Table.Td className="sip-formula">{c.formula}</Table.Td>
                                        <Table.Td ta="right" className="sip-nowrap">
                                            {c.value} {c.unit || ""}
                                        </Table.Td>
                                    </Table.Tr>
                                ))}
                            </Table.Tbody>
                        </Table>
                    </div>
                </>
            ) : null}
            {sizing.benchmarkNote ? (
                <Alert color="blue" variant="light" mt="sm" p="xs" icon={<Icon name="flag" size={16} />}>
                    <Text size="sm">{sizing.benchmarkNote}</Text>
                </Alert>
            ) : null}
        </Paper>
    );
}

/** Customer unit price: shows the value; edit → number input in ₹ (Enter / blur saves). */
function PriceCell({ line, disabled, onSave, onReset }) {
    const [editing, setEditing] = useState(false);
    const [value, setValue] = useState(toRupees(line.customerUnitMinor));
    useEffect(() => setValue(toRupees(line.customerUnitMinor)), [line.customerUnitMinor]);
    const commit = () => {
        setEditing(false);
        if (value === "" || value === null) return;
        const minor = toMinor(value);
        if (minor !== line.customerUnitMinor) onSave(minor);
    };
    if (editing) {
        return (
            <NumberInput
                aria-label={`Customer price for ${line.label}`}
                size="xs"
                min={0}
                decimalScale={2}
                thousandSeparator=","
                thousandsGroupStyle="lakh"
                prefix="₹"
                value={value}
                onChange={setValue}
                onBlur={commit}
                onKeyDown={(e) => {
                    if (e.key === "Enter") {
                        e.preventDefault();
                        commit();
                    }
                    if (e.key === "Escape") {
                        setValue(toRupees(line.customerUnitMinor));
                        setEditing(false);
                    }
                }}
                autoFocus
                w={140}
            />
        );
    }
    return (
        <Group gap={2} justify="flex-end" wrap="nowrap">
            {line.status === "to_be_quoted" && line.customerUnitMinor == null ? (
                <Badge color="orange">To be quoted</Badge>
            ) : (
                <Text size="sm" className="sip-money">
                    {money(line.customerUnitMinor)}
                </Text>
            )}
            <Tooltip label={line.status === "to_be_quoted" ? "Enter a price" : "Edit customer price"}>
                <ActionIcon size="sm" aria-label={`Edit price of ${line.label}`} disabled={disabled} onClick={() => setEditing(true)}>
                    <Icon name="edit" size={14} />
                </ActionIcon>
            </Tooltip>
            {line.priceEdited ? (
                <Tooltip label={`Reset to list price${line.masterCustomerUnitMinor != null ? ` (${money(line.masterCustomerUnitMinor)})` : ""}`}>
                    <ActionIcon size="sm" aria-label={`Reset price of ${line.label}`} disabled={disabled} onClick={onReset}>
                        <Icon name="refresh" size={14} />
                    </ActionIcon>
                </Tooltip>
            ) : null}
        </Group>
    );
}

function GstControl({ project, busy, run }) {
    const gst = project.gst || { mode: "separate", percent: 18 };
    const [percent, setPercent] = useState(gst.percent ?? 18);
    useEffect(() => setPercent(gst.percent ?? 18), [gst.percent]);
    const save = (next) => run("Updating GST…", () => api.updateProject(project.id, { revision: project.revision, gst: next }));
    return (
        <Stack gap={6}>
            <SegmentedControl aria-label="GST presentation" data={GST_MODES} value={gst.mode} disabled={busy} onChange={(mode) => save({ mode, percent: Number(percent) || 0 })} />
            <Group gap="xs" align="flex-end">
                {gst.mode === "separate" ? (
                    <NumberInput
                        label="GST %"
                        size="xs"
                        min={0}
                        max={28}
                        w={100}
                        value={percent}
                        onChange={setPercent}
                        disabled={busy}
                        onBlur={() => Number(percent) !== gst.percent && save({ mode: "separate", percent: Number(percent) || 0 })}
                    />
                ) : null}
                <Text size="xs" c="dimmed" style={{ flex: 1 }}>
                    {project.gstSource === "project" ? "Set for this project." : "From your preferences."}
                </Text>
                {project.gstSource === "project" ? (
                    <Button size="compact-xs" variant="subtle" disabled={busy} onClick={() => save(null)}>
                        Use my preference
                    </Button>
                ) : null}
            </Group>
        </Stack>
    );
}

function RefreshPreview({ project, opened, onClose, run }) {
    const [preview, setPreview] = useState(null);
    const [problem, setProblem] = useState("");
    useEffect(() => {
        if (!opened) return;
        setPreview(null);
        setProblem("");
        api.previewRefresh(project.id)
            .then(setPreview)
            .catch((e) => setProblem(friendlyMessage(e)));
    }, [opened, project.id]);
    const fmt = (v) => (typeof v === "number" ? money(v) : v ?? "—");
    const refresh = async () => {
        const ok = await run("Refreshing rates…", () => api.refreshQuote(project.id, project.revision));
        if (ok) onClose();
    };
    return (
        <Modal opened={opened} onClose={onClose} size="lg" title={<Text fw={600}>Rates changed — preview</Text>}>
            {problem ? <Alert color="red">{problem}</Alert> : null}
            {!preview && !problem ? <Text size="sm">Loading…</Text> : null}
            {preview ? (
                <Stack gap="sm">
                    <Text size="sm" c="dimmed">
                        Your current quote stays as it is. Refreshing makes a new quote version with today's approved rates; your price
                        edits are kept.
                    </Text>
                    {preview.diff?.length ? (
                        <div className="sip-table-wrap">
                            <Table fz="sm" className="sip-table">
                                <Table.Thead>
                                    <Table.Tr>
                                        <Table.Th>Line</Table.Th>
                                        <Table.Th ta="right">Now</Table.Th>
                                        <Table.Th ta="right">After refresh</Table.Th>
                                    </Table.Tr>
                                </Table.Thead>
                                <Table.Tbody>
                                    {preview.diff.map((d) => (
                                        <Table.Tr key={d.lineKey}>
                                            <Table.Td>{d.label || d.lineKey}</Table.Td>
                                            <Table.Td ta="right" className="sip-nowrap">{fmt(d.from)}</Table.Td>
                                            <Table.Td ta="right" className="sip-nowrap">{fmt(d.to)}</Table.Td>
                                        </Table.Tr>
                                    ))}
                                </Table.Tbody>
                            </Table>
                        </div>
                    ) : (
                        <Text size="sm">No line changes.</Text>
                    )}
                    <Group justify="space-between">
                        <Text size="sm">
                            Total: <b>{money(preview.current?.totalMinor)}</b> → <b>{money(preview.proposed?.totalMinor)}</b>
                        </Text>
                        <Group gap="xs">
                            <Button variant="default" onClick={onClose}>
                                Keep current
                            </Button>
                            <Button onClick={refresh} leftSection={<Icon name="refresh" size={16} />}>
                                Refresh quote
                            </Button>
                        </Group>
                    </Group>
                </Stack>
            ) : null}
        </Modal>
    );
}

export default function QuoteTab({ project, busy, run, goTab }) {
    const quote = project.quote;
    const [versions, setVersions] = useState(null);
    const [previewOpen, setPreviewOpen] = useState(false);

    useEffect(() => {
        const abort = new AbortController();
        api.listQuoteVersions(project.id, abort.signal)
            .then((v) => !abort.signal.aborted && setVersions(v))
            .catch(() => !abort.signal.aborted && setVersions([]));
        return () => abort.abort();
    }, [project.id, project.revision]);

    const editPrice = (line, customerUnitMinor) =>
        run(customerUnitMinor === null ? "Resetting price…" : "Saving price…", () =>
            api.editPrices(project.id, project.revision, [{ lineKey: line.key, customerUnitMinor }])
        );

    const lines = quote?.lines || [];
    const gstText =
        quote?.gst?.mode === "separate"
            ? `GST ${quote.gst.percent}%`
            : quote?.gst?.mode === "extra_note"
              ? "GST extra as applicable"
              : null;

    return (
        <Stack gap="lg">
            {project.ratesChanged ? (
                <Alert color="red" icon={<Icon name="alert" size={18} />}>
                    <Group justify="space-between" gap="xs">
                        <Text size="sm">Approved rates changed since this quote. The current version is unchanged.</Text>
                        <Button size="compact-sm" variant="light" color="red" onClick={() => setPreviewOpen(true)}>
                            Preview & refresh
                        </Button>
                    </Group>
                </Alert>
            ) : null}

            <Block title="Server">
                <SizingCard sizing={project.sizing} goTab={goTab} />
            </Block>

            <Block
                title={`Customer quote${quote?.version ? ` · v${quote.version}` : ""}`}
                right={quote?.partial ? <Badge color="orange">Partial total</Badge> : null}
            >
                {!quote ? (
                    <Empty icon="list" title="No quote yet">
                        The quote appears once the requirements have cameras.
                    </Empty>
                ) : (
                    <>
                        <div className="sip-table-wrap">
                            <Table fz="sm" verticalSpacing={6} className="sip-table sip-quote">
                                <Table.Thead>
                                    <Table.Tr>
                                        <Table.Th>Item</Table.Th>
                                        <Table.Th ta="right">Qty</Table.Th>
                                        <Table.Th ta="right">Unit price</Table.Th>
                                        <Table.Th ta="right">Amount</Table.Th>
                                    </Table.Tr>
                                </Table.Thead>
                                <Table.Tbody>
                                    {lines.map((line) => (
                                        <Table.Tr key={line.key} className={line.status === "to_be_quoted" ? "sip-quote__tbq" : ""}>
                                            <Table.Td>
                                                <Text size="sm">{line.label}</Text>
                                                <Group gap={4}>
                                                    {line.priceEdited ? <Badge size="xs" color="blue">Price edited</Badge> : null}
                                                    {line.status === "to_be_quoted" ? <Badge size="xs" color="orange">To be quoted</Badge> : null}
                                                </Group>
                                            </Table.Td>
                                            <Table.Td ta="right" className="sip-nowrap">
                                                {line.qty} {line.unit ? <Text span size="xs" c="dimmed">{String(line.unit).replace(/_/g, " ")}</Text> : null}
                                            </Table.Td>
                                            <Table.Td ta="right">
                                                <PriceCell line={line} disabled={busy} onSave={(m) => editPrice(line, m)} onReset={() => editPrice(line, null)} />
                                            </Table.Td>
                                            <Table.Td ta="right" className="sip-nowrap sip-money">
                                                {line.status === "to_be_quoted" ? "—" : money(line.amountMinor)}
                                            </Table.Td>
                                        </Table.Tr>
                                    ))}
                                </Table.Tbody>
                            </Table>
                        </div>
                        <dl className="sip-totals">
                            <div>
                                <dt>Subtotal</dt>
                                <dd>{money(quote.subtotalMinor)}</dd>
                            </div>
                            {gstText ? (
                                <div>
                                    <dt>{gstText}</dt>
                                    <dd>{quote.gst.mode === "separate" ? money(quote.gst.amountMinor) : "—"}</dd>
                                </div>
                            ) : null}
                            <div className="sip-totals__grand">
                                <dt>Total{quote.partial ? " (partial — excludes “To be quoted” lines)" : ""}</dt>
                                <dd>{money(quote.totalMinor)}</dd>
                            </div>
                        </dl>
                        <Paper withBorder p="sm">
                            <Text size="sm" fw={600} mb={6}>
                                GST on this quote
                            </Text>
                            <GstControl project={project} busy={busy} run={run} />
                        </Paper>
                    </>
                )}
            </Block>

            {quote ? (
                <section className="sip-private" aria-label="Only you see this">
                    <Group gap={6} mb={8}>
                        <Icon name="eye" size={16} />
                        <Text size="sm" fw={700}>
                            Only you see this
                        </Text>
                        <Text size="xs" c="dimmed">
                            — never in customer documents
                        </Text>
                    </Group>
                    <div className="sip-table-wrap">
                        <Table fz="sm" verticalSpacing={4} className="sip-table">
                            <Table.Thead>
                                <Table.Tr>
                                    <Table.Th>Item</Table.Th>
                                    <Table.Th ta="right">Your rate</Table.Th>
                                    <Table.Th ta="right">Your cost</Table.Th>
                                    <Table.Th ta="right">Margin</Table.Th>
                                </Table.Tr>
                            </Table.Thead>
                            <Table.Tbody>
                                {lines.map((line) => {
                                    const margin =
                                        line.status === "priced" && typeof line.partnerAmountMinor === "number" && typeof line.amountMinor === "number"
                                            ? line.amountMinor - line.partnerAmountMinor
                                            : null;
                                    return (
                                        <Table.Tr key={line.key}>
                                            <Table.Td>{line.label}</Table.Td>
                                            <Table.Td ta="right" className="sip-nowrap">{line.partnerUnitMinor == null ? "No partner rate" : money(line.partnerUnitMinor)}</Table.Td>
                                            <Table.Td ta="right" className="sip-nowrap">{money(line.partnerAmountMinor)}</Table.Td>
                                            <Table.Td ta="right" className={`sip-nowrap${margin < 0 ? " sip-negative" : ""}`}>{margin == null ? "—" : money(margin)}</Table.Td>
                                        </Table.Tr>
                                    );
                                })}
                            </Table.Tbody>
                        </Table>
                    </div>
                    <dl className="sip-totals">
                        <div>
                            <dt>Your total cost</dt>
                            <dd>{money(quote.partnerTotalMinor)}</dd>
                        </div>
                        <div className="sip-totals__grand">
                            <dt>Your margin</dt>
                            <dd className={quote.marginMinor < 0 ? "sip-negative" : ""}>{quote.marginMinor == null ? "—" : money(quote.marginMinor)}</dd>
                        </div>
                    </dl>
                    {quote.marginMinor == null ? (
                        <Text size="xs" c="dimmed">
                            Margin can't be worked out while a priced line has no partner rate.
                        </Text>
                    ) : null}
                </section>
            ) : null}

            <Block title="Quote versions">
                {!versions ? (
                    <Text size="sm" c="dimmed">
                        Loading…
                    </Text>
                ) : versions.length === 0 ? (
                    <Text size="sm" c="dimmed">
                        No versions yet.
                    </Text>
                ) : (
                    <ul className="sip-versions">
                        {[...versions]
                            .sort((a, b) => b.version - a.version)
                            .map((v) => (
                                <li key={v.version}>
                                    <Badge color={v.version === quote?.version ? "gold" : "gray"} variant={v.version === quote?.version ? "filled" : "light"}>
                                        v{v.version}
                                    </Badge>
                                    <Text size="sm" style={{ flex: 1 }}>
                                        {QUOTE_REASONS[v.reason] || v.reason}
                                        <Text span size="xs" c="dimmed">
                                            {" "}
                                            · {formatDateTime(v.createdAt)}
                                        </Text>
                                    </Text>
                                    <Text size="sm" className="sip-money">
                                        {money(v.totalMinor)}
                                        {v.partial ? "*" : ""}
                                    </Text>
                                </li>
                            ))}
                    </ul>
                )}
            </Block>
            <RefreshPreview project={project} opened={previewOpen} onClose={() => setPreviewOpen(false)} run={run} />
        </Stack>
    );
}
