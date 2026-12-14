/**
 * Onboarding (first use) and "Profile" (later): 1 company profile, 2 logo and co-branding.
 * Finish → POST /profile/complete (422 ONBOARDING_FIELDS lists what is missing). Until onboarding is complete the
 * partner can browse projects but cannot export.
 */
import {
    Alert,
    Badge,
    Button,
    FileButton,
    Group,
    Loader,
    Paper,
    Progress,
    Skeleton,
    Stack,
    Stepper,
    Switch,
    Text,
    TextInput,
    Textarea,
} from "@mantine/core";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import TopBar from "../../components/TopBar";
import Icon from "../../components/Icon";
import { useAuth } from "../../context/AuthContext";
import * as api from "../../api/siPartner.api";
import { friendlyMessage, toApiError } from "../../utils/errors";
import { PROFILE_LABELS } from "./shared";

const PROFILE_FIELDS = ["displayName", "contactPerson", "phone", "email", "address", "gstin"];
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

// Document defaults (GST, tone, scopes, terms) are no longer edited by the partner; only co-branding is.
const DEFAULT_PREFS = { coBranding: false };

const LOGO_STATUS = {
    none: { label: "No logo", color: "gray" },
    pending: { label: "Logo in use", color: "teal" },
    approved: { label: "Logo in use", color: "teal" },
    rejected: { label: "Rejected", color: "red" },
};

const profileForm = (profile) => Object.fromEntries(PROFILE_FIELDS.map((k) => [k, profile?.[k] || ""]));
const prefsForm = (profile) => ({ coBranding: Boolean(profile?.preferences?.coBranding) });

/** What the 422 `missing` list says, in words. */
const missingText = (missing) => (missing || []).map((k) => PROFILE_LABELS[k] || k).join(", ");

function LogoStep({ profile, onUploaded }) {
    const [logoUrl, setLogoUrl] = useState(null);
    const [progress, setProgress] = useState(null);
    const [problem, setProblem] = useState("");
    const status = profile?.logo?.status || "none";
    const uploadedAt = profile?.logo?.uploadedAt;

    useEffect(() => {
        if (status === "none") return undefined;
        const abort = new AbortController();
        let url = null;
        api.getLogoUrl(abort.signal)
            .then((u) => {
                url = u;
                if (!abort.signal.aborted) setLogoUrl(u);
                else if (u) URL.revokeObjectURL(u);
            })
            .catch(() => {});
        return () => {
            abort.abort();
            if (url) URL.revokeObjectURL(url);
        };
    }, [status, uploadedAt]);

    const pick = async (file) => {
        if (!file) return;
        setProblem("");
        if (!/^image\//.test(file.type)) {
            setProblem("Please choose an image (PNG, JPG or WebP).");
            return;
        }
        if (file.size > MAX_LOGO_BYTES) {
            setProblem("The logo must be 2 MB or smaller.");
            return;
        }
        setProgress(0);
        try {
            const saved = await api.uploadLogo(file, setProgress);
            onUploaded(saved);
        } catch (error) {
            setProblem(friendlyMessage(error));
        } finally {
            setProgress(null);
        }
    };

    const badge = LOGO_STATUS[status] || LOGO_STATUS.none;
    return (
        <Stack gap="sm">
            <Text size="sm" c="dimmed">
                Upload your company logo for co-branded decks and proposals. Marwiz checks every logo first: it is used in
                exports as soon as it is uploaded, when co-branding is on below.
            </Text>
            <Paper withBorder p="sm" className="sip-logo">
                <div className="sip-logo__preview">
                    {logoUrl ? <img src={logoUrl} alt="Your logo" /> : <Icon name="image" size={32} />}
                </div>
                <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
                    <Group gap={6}>
                        <Badge color={badge.color}>{badge.label}</Badge>
                    </Group>
                    {profile?.logo?.note ? (
                        <Text size="sm" c={status === "rejected" ? "red" : "dimmed"}>
                            Marwiz note: {profile.logo.note}
                        </Text>
                    ) : null}
                    <Text size="xs" c="dimmed">
                        PNG, JPG or WebP, up to 2 MB. A new upload replaces the current logo straight away.
                    </Text>
                    <FileButton onChange={pick} accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml">
                        {(props) => (
                            <Button {...props} variant="light" size="compact-sm" leftSection={<Icon name="image" size={14} />} disabled={progress !== null} w="fit-content">
                                {status === "none" ? "Upload logo" : "Replace logo"}
                            </Button>
                        )}
                    </FileButton>
                    {progress !== null ? <Progress value={progress} size="sm" animated aria-label="Upload progress" /> : null}
                </Stack>
            </Paper>
            {problem ? (
                <Alert color="red" p="xs" role="alert">
                    {problem}
                </Alert>
            ) : null}
        </Stack>
    );
}

export default function OnboardingWizard({ firstRun = false, onSkip }) {
    const { wizz, refreshSiPartner } = useAuth();
    const navigate = useNavigate();
    const me = wizz?.siPartner;
    const [profile, setProfile] = useState(null);
    const [step, setStep] = useState(0);
    const [form, setForm] = useState(profileForm(null));
    const [prefs, setPrefs] = useState(DEFAULT_PREFS);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState("");
    const [missing, setMissing] = useState([]);
    const [saved, setSaved] = useState("");

    useEffect(() => {
        const abort = new AbortController();
        api.getProfile(abort.signal)
            .then((p) => {
                if (abort.signal.aborted) return;
                setProfile(p || {});
                setForm(profileForm(p));
                setPrefs(prefsForm(p));
            })
            .catch((error) => {
                if (abort.signal.aborted) return;
                // Fall back to what /si-partner/me carried.
                const p = me?.profile || {};
                setProfile(p);
                setForm(profileForm(p));
                setPrefs(prefsForm(p));
                if (toApiError(error).status !== 404) setProblem(friendlyMessage(error));
            });
        return () => abort.abort();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const complete = Boolean(profile?.onboardingComplete || me?.onboardingComplete);
    const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
    const setPref = (key) => (value) => setPrefs((p) => ({ ...p, [key]: value }));
    const gstinBad = form.gstin && !GSTIN_RE.test(form.gstin.trim().toUpperCase());
    const emailBad = form.email && !/^\S+@\S+\.\S+$/.test(form.email.trim());

    const save = async (body) => {
        setBusy(true);
        setProblem("");
        try {
            const p = await api.updateProfile(body);
            setProfile(p);
            return p;
        } catch (error) {
            setProblem(friendlyMessage(error));
            return null;
        } finally {
            setBusy(false);
        }
    };

    const profileBody = () => {
        const body = Object.fromEntries(PROFILE_FIELDS.map((k) => [k, (form[k] || "").trim()]));
        body.gstin = body.gstin.toUpperCase();
        return body;
    };

    const saveProfileStep = async () => {
        if (await save(profileBody())) setStep(1);
    };

    const preferencesBody = () => ({ preferences: { ...prefs } });

    const finish = async () => {
        setMissing([]);
        // Profile fields too: they may have been changed without "Save & continue" (steps can be clicked).
        const p = await save({ ...profileBody(), ...preferencesBody() });
        if (!p) return;
        if (complete) {
            await refreshSiPartner().catch(() => {});
            setSaved("Profile saved.");
            return;
        }
        setBusy(true);
        try {
            const done = await api.completeOnboarding();
            setProfile(done);
            await refreshSiPartner().catch(() => {});
            navigate("/si-partner", { replace: true });
        } catch (error) {
            const e = toApiError(error);
            if (e.code === "ONBOARDING_FIELDS" || e.status === 422) {
                const list = e.body?.missing || e.data?.missing || [];
                setMissing(list);
                setProblem(list.length ? `Please fill in: ${missingText(list)}.` : friendlyMessage(error));
                if (list.some((k) => PROFILE_FIELDS.includes(k) || k === "phone|email" || k === "phoneOrEmail")) setStep(0);
            } else setProblem(friendlyMessage(error));
        } finally {
            setBusy(false);
        }
    };

    const isMissing = (key) => missing.includes(key) || ((key === "phone" || key === "email") && missing.some((k) => k === "phone|email" || k === "phoneOrEmail"));

    return (
        <div className="page sip-page">
            <TopBar title={firstRun ? "Welcome, SI partner" : "Profile & preferences"} subtitle={complete ? "Onboarding complete" : "Set up once"} back={firstRun ? null : "/si-partner"} />
            <div className="page__body">
                {firstRun ? (
                    <Alert color="gold" variant="light" mb="sm" icon={<Icon name="info" size={18} />}>
                        Set up your company once. Your details fill every new project. You can look around first, but downloads
                        stay locked until onboarding is complete.
                    </Alert>
                ) : null}
                {problem ? (
                    <Alert color="red" mb="sm" role="alert">
                        {problem}
                    </Alert>
                ) : null}
                {saved ? (
                    <Alert color="teal" mb="sm" withCloseButton onClose={() => setSaved("")}>
                        {saved}
                    </Alert>
                ) : null}
                {!profile ? (
                    <Stack gap="xs" role="status" aria-label="Loading profile">
                        <Skeleton height={36} />
                        <Skeleton height={200} />
                    </Stack>
                ) : (
                    <Paper withBorder p="md" className="sip-wizard">
                        <Stepper active={step} onStepClick={setStep} size="sm" allowNextStepsSelect={complete || Boolean(profile?.displayName)}>
                            <Stepper.Step label="Company" description="Profile">
                                <Stack gap="sm" mt="sm">
                                    <div className="sip-grid">
                                        <TextInput label="Company display name" required value={form.displayName} onChange={(e) => set("displayName")(e.currentTarget.value)} error={isMissing("displayName") ? "Required" : null} maxLength={120} />
                                        <TextInput label="Contact person" required value={form.contactPerson} onChange={(e) => set("contactPerson")(e.currentTarget.value)} error={isMissing("contactPerson") ? "Required" : null} maxLength={120} />
                                        <TextInput label="Phone" type="tel" value={form.phone} onChange={(e) => set("phone")(e.currentTarget.value)} error={isMissing("phone") ? "Phone or email is required" : null} maxLength={30} />
                                        <TextInput label="Email" type="email" value={form.email} onChange={(e) => set("email")(e.currentTarget.value)} error={isMissing("email") ? "Phone or email is required" : emailBad ? "Check this email" : null} maxLength={160} />
                                    </div>
                                    <Textarea label="Address" minRows={2} value={form.address} onChange={(e) => set("address")(e.currentTarget.value)} error={isMissing("address") ? "Required" : null} maxLength={400} />
                                    <TextInput label="GSTIN" description="Optional — shown on your documents" value={form.gstin} onChange={(e) => set("gstin")(e.currentTarget.value.toUpperCase())} error={gstinBad ? "This doesn't look like a GSTIN (15 characters)" : null} maxLength={15} />
                                    <Text size="xs" c="dimmed">
                                        Required to finish: display name, contact person, and a phone number or email.
                                    </Text>
                                </Stack>
                            </Stepper.Step>
                            <Stepper.Step label="Logo" description="Co-branding">
                                <div className="sip-step">
                                    <LogoStep profile={profile} onUploaded={setProfile} />
                                    <Switch
                                        mt="md"
                                        label="Co-brand documents with my logo"
                                        description={!profile?.logo?.status || profile.logo.status === "none" ? "Upload a logo above to use co-branding." : profile.logo.status === "rejected" ? "Marwiz rejected this logo; upload a new one." : "Your logo is used on decks and proposals."}
                                        checked={Boolean(prefs.coBranding)}
                                        onChange={(e) => setPref("coBranding")(e.currentTarget.checked)}
                                    />
                                </div>
                            </Stepper.Step>
                        </Stepper>

                        <div className="sip-actionbar">
                            {firstRun && onSkip ? (
                                <Button variant="subtle" color="gray" onClick={onSkip} disabled={busy}>
                                    Skip for now
                                </Button>
                            ) : null}
                            {step > 0 ? (
                                <Button variant="default" onClick={() => setStep(step - 1)} disabled={busy}>
                                    Back
                                </Button>
                            ) : null}
                            {step === 0 ? (
                                <Button className="sip-actionbar__primary" onClick={saveProfileStep} loading={busy} disabled={Boolean(gstinBad || emailBad)}>
                                    Save & continue
                                </Button>
                            ) : (
                                <Button className="sip-actionbar__primary" onClick={finish} loading={busy} leftSection={busy ? null : <Icon name="check" size={16} />}>
                                    {complete ? "Save" : "Finish onboarding"}
                                </Button>
                            )}
                        </div>
                        {busy ? <Loader size="xs" className="sr-only" aria-label="Saving" /> : null}
                    </Paper>
                )}
            </div>
        </div>
    );
}
