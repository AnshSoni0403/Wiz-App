/**
 * SI Partner Workspace — shared helpers and small components (money, labels, proposal cards, sections).
 */
import { Badge, Button, Card, Group, List, Stack, Text } from "@mantine/core";
import Icon from "../../components/Icon";

// ------------------------------------------------------------------ money (integer paise, INR, en-IN)

const INR = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "₹1,23,456.00" from paise; "—" when there is no amount. */
export const money = (minor) => (typeof minor === "number" && Number.isFinite(minor) ? INR.format(minor / 100) : "—");

/** Rupees typed by the partner → integer paise. */
export const toMinor = (rupees) => Math.round(Number(rupees) * 100);

/** Paise → rupees for an input. */
export const toRupees = (minor) => (typeof minor === "number" ? minor / 100 : "");

// ------------------------------------------------------------------ labels

export const RESOLUTIONS = [
    { value: "2MP", label: "2 MP (1080p)" },
    { value: "4MP", label: "4 MP" },
    { value: "5MP", label: "5 MP" },
    { value: "8MP", label: "8 MP (4K)" },
];

export const DEPLOYMENT_TYPES = [
    { value: "on_prem", label: "On-prem" },
    { value: "edge", label: "Edge" },
    { value: "hybrid", label: "Hybrid" },
];

export const SCOPES = [
    { value: "included", label: "Included" },
    { value: "excluded", label: "Excluded" },
    { value: "tbc", label: "To be confirmed" },
];

export const GST_MODES = [
    { value: "separate", label: "Separate line" },
    { value: "extra_note", label: "“GST extra” note" },
    { value: "none", label: "No GST text" },
];

export const TONES = [
    { value: "formal", label: "Formal" },
    { value: "friendly", label: "Friendly" },
    { value: "technical", label: "Technical" },
];

export const REQUIREMENT_LABELS = {
    sites: "Sites & cameras",
    resolution: "Resolution",
    analysisFps: "Analysis FPS",
    detections: "Detections",
    existingEquipment: "Existing equipment",
    deploymentType: "Deployment type",
    retentionDays: "Retention",
    installationScope: "Installation scope",
    cablingScope: "Cabling scope",
    amcYears: "AMC term",
    notes: "Notes",
};

export const PROFILE_LABELS = {
    displayName: "Company display name",
    contactPerson: "Contact person",
    phone: "Phone",
    email: "Email",
    "phone|email": "Phone or email",
    phoneOrEmail: "Phone or email",
    address: "Address",
    gstin: "GSTIN",
};

export const QUOTE_REASONS = {
    initial: "First quote",
    requirements: "Requirements changed",
    price_edit: "Price edited",
    refresh: "Rates refreshed",
    gst: "GST changed",
};

const labelOf = (list, value) => list.find((o) => o.value === value)?.label || value;

/** A short, readable value for a proposal / requirement field. */
export const describeValue = (key, value) => {
    if (value === null || value === undefined || value === "") return "—";
    if (key === "resolution") return labelOf(RESOLUTIONS, value);
    if (key === "deploymentType") return labelOf(DEPLOYMENT_TYPES, value);
    if (key === "installationScope" || key === "cablingScope") return labelOf(SCOPES, value);
    if (key === "gstMode" || key === "mode") return labelOf(GST_MODES, value);
    if (key === "retentionDays") return `${value} days`;
    if (key === "amcYears") return `${value} year${Number(value) === 1 ? "" : "s"}`;
    if (key === "customerUnitMinor") return money(value);
    if (Array.isArray(value)) {
        return value
            .map((item) =>
                item && typeof item === "object"
                    ? item.name
                        ? `${item.name}${item.cameras ? ` × ${item.cameras}` : ""}`
                        : Object.values(item).join(" ")
                    : String(item)
            )
            .join(", ");
    }
    if (typeof value === "object") {
        return Object.entries(value)
            .filter(([, v]) => v !== null && v !== undefined && v !== "")
            .map(([k, v]) => `${k}: ${describeValue(k, v)}`)
            .join(" · ");
    }
    if (typeof value === "boolean") return value ? "Yes" : "No";
    return String(value);
};

// ------------------------------------------------------------------ error codes

export const isStale = (error) => error?.code === "STALE_REVISION" || (error?.status === 409 && error?.body?.code === "STALE_REVISION");

// ------------------------------------------------------------------ proposals (Wizz suggested changes)

const PROPOSAL_TYPES = {
    set_requirements: "Requirements",
    set_price: "Customer price",
    set_gst: "GST",
    save_preference: "Save as preference",
    edit_slide: "Slide text",
    edit_section: "Proposal section",
};

const proposalDetails = (proposal, quote) => {
    const p = proposal.payload || {};
    switch (proposal.type) {
        case "set_requirements": {
            const rows = Object.entries(p.fields || {}).map(([k, v]) => `${REQUIREMENT_LABELS[k] || k}: ${describeValue(k, v)}`);
            if (p.tbc?.length) rows.push(`To be confirmed: ${p.tbc.map((k) => REQUIREMENT_LABELS[k] || k).join(", ")}`);
            return rows;
        }
        case "set_price": {
            const line = quote?.lines?.find((l) => l.key === p.lineKey);
            return [`${line?.label || p.lineKey}: ${p.customerUnitMinor === null ? "back to the list price" : `${money(p.customerUnitMinor)} per unit`}`];
        }
        case "set_gst":
            return [`${describeValue("mode", p.mode)}${p.mode === "separate" && p.percent !== undefined ? ` at ${p.percent}%` : ""}`];
        case "save_preference":
            return [`${p.key}: ${describeValue(p.key, p.value)}`];
        case "edit_slide":
        case "edit_section": {
            const rows = [];
            if (p.title) rows.push(`Title: ${p.title}`);
            const text = p.body ?? p.markdown;
            if (text) rows.push(String(text).length > 280 ? `${String(text).slice(0, 280)}…` : String(text));
            return rows;
        }
        default:
            return Object.entries(p).map(([k, v]) => `${k}: ${describeValue(k, v)}`);
    }
};

/** One change Wizz suggested: label, what it would change, Apply / Dismiss while pending. */
export const ProposalCard = ({ proposal, quote, busy, onApply, onDismiss }) => {
    const rows = proposalDetails(proposal, quote);
    const pending = proposal.status === "pending";
    return (
        <Card className={`sip-proposal sip-proposal--${proposal.status}`} padding="sm">
            <Group justify="space-between" gap={6} wrap="nowrap" mb={4}>
                <Text size="sm" fw={600} className="sip-proposal__label">
                    {proposal.label || PROPOSAL_TYPES[proposal.type] || "Suggested change"}
                </Text>
                <Badge color={pending ? "gold" : proposal.status === "applied" ? "teal" : "gray"}>
                    {pending ? PROPOSAL_TYPES[proposal.type] || "Pending" : proposal.status === "applied" ? "Applied" : "Dismissed"}
                </Badge>
            </Group>
            {rows.length ? (
                <List size="sm" spacing={2} className="sip-proposal__rows">
                    {rows.map((row, i) => (
                        <List.Item key={i}>{row}</List.Item>
                    ))}
                </List>
            ) : null}
            {pending ? (
                <Group gap="xs" mt="xs" justify="flex-end">
                    <Button size="compact-sm" variant="subtle" color="gray" disabled={busy} onClick={() => onDismiss(proposal)}>
                        Dismiss
                    </Button>
                    <Button size="compact-sm" leftSection={<Icon name="check" size={14} />} disabled={busy} onClick={() => onApply(proposal)}>
                        Apply
                    </Button>
                </Group>
            ) : null}
        </Card>
    );
};

/** A titled block inside a tab. */
export const Block = ({ title, right = null, children, className = "" }) => (
    <section className={`sip-block ${className}`.trim()}>
        {title || right ? (
            <Group justify="space-between" gap="xs" mb={8} wrap="nowrap">
                {title ? (
                    <Text component="h2" size="xs" fw={600} c="dimmed" tt="uppercase" className="sip-block__title">
                        {title}
                    </Text>
                ) : (
                    <span />
                )}
                {right}
            </Group>
        ) : null}
        <Stack gap="sm">{children}</Stack>
    </section>
);

/** Centred empty state. */
export const Empty = ({ icon = "info", title, children }) => (
    <Stack align="center" gap={6} py={32} className="sip-empty">
        <span className="sip-empty__icon">
            <Icon name={icon} size={24} />
        </span>
        <Text fw={600}>{title}</Text>
        {children ? (
            <Text size="sm" c="dimmed" ta="center" maw={320} component="div">
                {children}
            </Text>
        ) : null}
    </Stack>
);

export const formatDate = (value) => {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};

export const formatDateTime = (value) => {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return "";
    return date.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
