/**
 * Requirements form. The same project the chat edits: saving sends the revision it was loaded at (409 → reload).
 * Every field can be marked "To be confirmed" (project.tbc); those show as such in every output.
 */
import { ActionIcon, Button, Group, MultiSelect, NumberInput, Paper, SegmentedControl, Select, Stack, Switch, Text, TextInput, Textarea } from "@mantine/core";
import { useEffect, useMemo, useState } from "react";
import Icon from "../../../components/Icon";
import * as api from "../../../api/siPartner.api";
import { Block, DEPLOYMENT_TYPES, REQUIREMENT_LABELS, RESOLUTIONS, SCOPES } from "../shared";

const num = (v) => (v === "" || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));

const fromProject = (project) => {
    const r = project.requirements || {};
    return {
        sites: (r.sites?.length ? r.sites : [{ name: "", cameras: null }]).map((s) => ({ name: s.name || "", cameras: s.cameras ?? "" })),
        resolution: r.resolution || null,
        analysisFps: r.analysisFps ?? "",
        detections: (r.detections || []).map((d) => ({ name: d.name, cameras: d.cameras ?? "" })),
        existingEquipment: { cameras: r.existingEquipment?.cameras || "", nvr: r.existingEquipment?.nvr || "", network: r.existingEquipment?.network || "" },
        deploymentType: r.deploymentType || null,
        retentionDays: r.retentionDays ?? "",
        installationScope: r.installationScope || "included",
        cablingScope: r.cablingScope || "included",
        amcYears: r.amcYears ?? "",
        notes: r.notes || "",
    };
};

const toBody = (form) => ({
    sites: form.sites
        .filter((s) => s.name.trim() || num(s.cameras) !== null)
        .map((s, i) => ({ name: s.name.trim() || `Site ${i + 1}`, cameras: num(s.cameras) ?? 0 })),
    resolution: form.resolution || null,
    analysisFps: num(form.analysisFps),
    // Blank cameras = all cameras (the server defaults a detection to the total).
    detections: form.detections.map((d) => (num(d.cameras) === null ? { name: d.name } : { name: d.name, cameras: num(d.cameras) })),
    existingEquipment: {
        cameras: form.existingEquipment.cameras.trim(),
        nvr: form.existingEquipment.nvr.trim(),
        network: form.existingEquipment.network.trim(),
    },
    deploymentType: form.deploymentType || null,
    retentionDays: num(form.retentionDays),
    installationScope: form.installationScope,
    cablingScope: form.cablingScope,
    amcYears: num(form.amcYears),
    notes: form.notes,
});

/** Field heading with its "To be confirmed" switch. */
const Field = ({ id, tbc, onTbc, children, hint }) => (
    <Paper withBorder p="sm" className={`sip-field${tbc.includes(id) ? " sip-field--tbc" : ""}`}>
        <Group justify="space-between" gap="xs" mb={6} wrap="nowrap">
            <Text size="sm" fw={600}>
                {REQUIREMENT_LABELS[id]}
            </Text>
            <Switch size="xs" label="To be confirmed" checked={tbc.includes(id)} onChange={(e) => onTbc(id, e.currentTarget.checked)} />
        </Group>
        {hint ? (
            <Text size="xs" c="dimmed" mb={6}>
                {hint}
            </Text>
        ) : null}
        {children}
    </Paper>
);

export default function RequirementsTab({ project, me, busy, run }) {
    const [form, setForm] = useState(() => fromProject(project));
    const [tbc, setTbc] = useState(() => project.tbc || []);
    const [dirty, setDirty] = useState(false);
    const [savedAt, setSavedAt] = useState(null);

    // A change made elsewhere (chat apply, another tab): take it, unless there are unsaved edits here.
    useEffect(() => {
        if (!dirty) {
            setForm(fromProject(project));
            setTbc(project.tbc || []);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [project.revision]);

    const totalCameras = form.sites.reduce((sum, s) => sum + (num(s.cameras) || 0), 0);
    const detectionOptions = useMemo(() => {
        const names = new Set([...(me?.detections || []), ...form.detections.map((d) => d.name)]);
        return [...names].map((n) => ({ value: n, label: n }));
    }, [me?.detections, form.detections]);

    const update = (patch) => {
        setForm((f) => ({ ...f, ...patch }));
        setDirty(true);
    };
    const setSite = (i, patch) => update({ sites: form.sites.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
    const onTbc = (id, on) => {
        setTbc((list) => (on ? [...new Set([...list, id])] : list.filter((k) => k !== id)));
        setDirty(true);
    };
    const pickDetections = (names) =>
        update({ detections: names.map((n) => form.detections.find((d) => d.name === n) || { name: n, cameras: "" }) });

    const save = async () => {
        const ok = await run("Saving requirements…", () => api.updateProject(project.id, { revision: project.revision, requirements: toBody(form), tbc }));
        if (ok) {
            setDirty(false);
            setSavedAt(Date.now());
        }
    };
    const discard = () => {
        setForm(fromProject(project));
        setTbc(project.tbc || []);
        setDirty(false);
    };

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                save();
            }}
        >
            <fieldset disabled={busy} className="sip-fieldset">
                <Stack gap="sm">
                    <Field id="sites" tbc={tbc} onTbc={onTbc} hint={`${totalCameras} camera${totalCameras === 1 ? "" : "s"} in total`}>
                        <Stack gap={6}>
                            {form.sites.map((site, i) => (
                                <Group key={i} gap={6} wrap="nowrap" align="flex-end">
                                    <TextInput
                                        aria-label={`Site ${i + 1} name`}
                                        placeholder={`Site ${i + 1} name`}
                                        value={site.name}
                                        onChange={(e) => setSite(i, { name: e.currentTarget.value })}
                                        style={{ flex: 1 }}
                                        maxLength={120}
                                    />
                                    <NumberInput
                                        aria-label={`Site ${i + 1} cameras`}
                                        placeholder="Cameras"
                                        min={0}
                                        max={100000}
                                        allowDecimal={false}
                                        value={site.cameras}
                                        onChange={(v) => setSite(i, { cameras: v })}
                                        w={110}
                                    />
                                    <ActionIcon
                                        aria-label={`Remove site ${i + 1}`}
                                        disabled={form.sites.length === 1}
                                        onClick={() => update({ sites: form.sites.filter((_, j) => j !== i) })}
                                    >
                                        <Icon name="trash" size={16} />
                                    </ActionIcon>
                                </Group>
                            ))}
                            <Button variant="subtle" size="compact-sm" leftSection={<Icon name="plus" size={14} />} w="fit-content" onClick={() => update({ sites: [...form.sites, { name: "", cameras: "" }] })}>
                                Add site
                            </Button>
                        </Stack>
                    </Field>

                    <div className="sip-grid">
                        <Field id="resolution" tbc={tbc} onTbc={onTbc}>
                            <Select aria-label="Resolution" placeholder="Choose" data={RESOLUTIONS} value={form.resolution} onChange={(v) => update({ resolution: v })} clearable />
                        </Field>
                        <Field id="analysisFps" tbc={tbc} onTbc={onTbc}>
                            <NumberInput aria-label="Analysis FPS" placeholder="e.g. 5" min={1} max={60} allowDecimal={false} suffix=" FPS" value={form.analysisFps} onChange={(v) => update({ analysisFps: v })} />
                        </Field>
                    </div>

                    <Field id="detections" tbc={tbc} onTbc={onTbc} hint="Cameras per detection: leave blank for all cameras.">
                        <MultiSelect
                            aria-label="Detections"
                            placeholder={detectionOptions.length ? "Pick detections" : "No detections available"}
                            data={detectionOptions}
                            value={form.detections.map((d) => d.name)}
                            onChange={pickDetections}
                            searchable
                            clearable
                        />
                        {form.detections.length ? (
                            <Stack gap={4} mt={6}>
                                {form.detections.map((d) => (
                                    <Group key={d.name} justify="space-between" wrap="nowrap" className="sip-detection">
                                        <Text size="sm" truncate>
                                            {d.name}
                                        </Text>
                                        <NumberInput
                                            aria-label={`${d.name} cameras`}
                                            placeholder={`All (${totalCameras})`}
                                            min={1}
                                            max={100000}
                                            allowDecimal={false}
                                            value={d.cameras}
                                            onChange={(v) => update({ detections: form.detections.map((x) => (x.name === d.name ? { ...x, cameras: v } : x)) })}
                                            w={120}
                                        />
                                    </Group>
                                ))}
                            </Stack>
                        ) : null}
                    </Field>

                    <Field id="existingEquipment" tbc={tbc} onTbc={onTbc}>
                        <div className="sip-grid sip-grid--3">
                            {[
                                ["cameras", "Cameras", "e.g. 40 × Hikvision 2 MP bullet"],
                                ["nvr", "NVR", "e.g. 2 × 32-channel NVR"],
                                ["network", "Network", "e.g. 1 Gbps LAN, PoE switches"],
                            ].map(([key, label, ph]) => (
                                <TextInput
                                    key={key}
                                    label={label}
                                    placeholder={ph}
                                    value={form.existingEquipment[key]}
                                    onChange={(e) => update({ existingEquipment: { ...form.existingEquipment, [key]: e.currentTarget.value } })}
                                    maxLength={300}
                                />
                            ))}
                        </div>
                    </Field>

                    <div className="sip-grid">
                        <Field id="deploymentType" tbc={tbc} onTbc={onTbc}>
                            <SegmentedControl aria-label="Deployment type" data={DEPLOYMENT_TYPES} value={form.deploymentType || ""} onChange={(v) => update({ deploymentType: v })} />
                        </Field>
                        <Field id="retentionDays" tbc={tbc} onTbc={onTbc}>
                            <NumberInput aria-label="Retention days" placeholder="e.g. 30" min={0} max={3650} allowDecimal={false} suffix=" days" value={form.retentionDays} onChange={(v) => update({ retentionDays: v })} />
                        </Field>
                        <Field id="installationScope" tbc={tbc} onTbc={onTbc}>
                            <SegmentedControl aria-label="Installation scope" data={SCOPES} value={form.installationScope} onChange={(v) => update({ installationScope: v })} />
                        </Field>
                        <Field id="cablingScope" tbc={tbc} onTbc={onTbc}>
                            <SegmentedControl aria-label="Cabling scope" data={SCOPES} value={form.cablingScope} onChange={(v) => update({ cablingScope: v })} />
                        </Field>
                        <Field id="amcYears" tbc={tbc} onTbc={onTbc}>
                            <NumberInput aria-label="AMC years" placeholder="e.g. 1" min={0} max={10} allowDecimal={false} suffix=" years" value={form.amcYears} onChange={(v) => update({ amcYears: v })} />
                        </Field>
                    </div>

                    <Field id="notes" tbc={tbc} onTbc={onTbc}>
                        <Textarea aria-label="Notes" minRows={2} maxRows={8} placeholder="Anything else about this customer's needs" value={form.notes} onChange={(e) => update({ notes: e.currentTarget.value })} maxLength={4000} />
                    </Field>
                </Stack>
                <div className="sip-actionbar sip-actionbar--sticky">
                    <Text size="xs" c="dimmed" mr="auto" className="sip-actionbar__status">
                        {dirty ? "Unsaved changes" : savedAt ? "Saved — sizing and quote updated" : `Revision ${project.revision}`}
                    </Text>
                    {dirty ? (
                        <Button variant="default" onClick={discard}>
                            Discard
                        </Button>
                    ) : null}
                    <Button type="submit" className="sip-actionbar__primary" disabled={!dirty} leftSection={<Icon name="check" size={16} />}>
                        Save requirements
                    </Button>
                </div>
            </fieldset>
        </form>
    );
}
