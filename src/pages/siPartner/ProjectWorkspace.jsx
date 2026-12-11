/**
 * One SI partner project: tabs Requirements | Ask Wizz | Server & Quote | Research | Deck | Proposal | Download.
 * Every write sends the project `revision`; a 409 STALE_REVISION (saved elsewhere meanwhile) reloads the latest
 * project and says so. While research runs the project is re-read every 4 s.
 */
import { Alert, Badge, Button, Group, Loader, Menu, Modal, Paper, Skeleton, Stack, Tabs, Text, ActionIcon } from "@mantine/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import TopBar from "../../components/TopBar";
import Icon from "../../components/Icon";
import { useAuth } from "../../context/AuthContext";
import * as api from "../../api/siPartner.api";
import { friendlyMessage, toApiError } from "../../utils/errors";
import { isStale, money } from "./shared";
import RequirementsTab from "./tabs/RequirementsTab";
import ChatTab from "./tabs/ChatTab";
import QuoteTab from "./tabs/QuoteTab";
import ResearchTab from "./tabs/ResearchTab";
import DeckTab from "./tabs/DeckTab";
import ProposalTab from "./tabs/ProposalTab";
import DownloadTab from "./tabs/DownloadTab";

const TABS = [
    { value: "requirements", label: "Requirements", Component: RequirementsTab },
    { value: "chat", label: "Ask Wizz", Component: ChatTab },
    { value: "quote", label: "Server & Quote", Component: QuoteTab },
    { value: "research", label: "Research", Component: ResearchTab },
    { value: "deck", label: "Deck", Component: DeckTab },
    { value: "proposal", label: "Proposal", Component: ProposalTab },
    { value: "download", label: "Download", Component: DownloadTab },
];

const POLL_MS = 4000;

export default function ProjectWorkspace() {
    const { projectId, tab: tabParam } = useParams();
    const navigate = useNavigate();
    const { wizz } = useAuth();
    const me = wizz?.siPartner;
    const tab = TABS.some((t) => t.value === tabParam) ? tabParam : "requirements";
    const [project, setProjectState] = useState(null);
    const [loadError, setLoadError] = useState(null);
    const [busy, setBusy] = useState("");
    const [problem, setProblem] = useState("");
    const [notice, setNotice] = useState("");
    const [confirmDelete, setConfirmDelete] = useState(false);
    const busyRef = useRef(false);

    /** Keeps the newest project: an older revision never replaces a newer one. */
    const setProject = useCallback((fresh) => {
        if (!fresh || !fresh.id) return;
        setProjectState((current) => (current && current.id === fresh.id && current.revision > fresh.revision ? current : fresh));
    }, []);

    const load = useCallback(
        async (signal) => {
            try {
                const fresh = await api.getProject(projectId, signal);
                setLoadError(null);
                setProjectState(fresh);
                return fresh;
            } catch (error) {
                if (toApiError(error).kind !== "cancelled") setLoadError(error);
                return null;
            }
        },
        [projectId]
    );

    useEffect(() => {
        const abort = new AbortController();
        setProjectState(null);
        setLoadError(null);
        load(abort.signal);
        return () => abort.abort();
    }, [load]);

    // Research runs in the background: re-read the project until it ends.
    const researching = project?.research?.status === "running";
    useEffect(() => {
        if (!researching) return undefined;
        const abort = new AbortController();
        const timer = window.setInterval(async () => {
            try {
                const fresh = await api.getProject(projectId, abort.signal);
                if (!abort.signal.aborted && fresh?.id) setProject(fresh);
            } catch {
                // a passing network problem: try again on the next tick
            }
        }, POLL_MS);
        return () => {
            abort.abort();
            window.clearInterval(timer);
        };
    }, [researching, projectId, setProject]);

    /**
     * Runs one change. `operation` returns a project view or `{ project, ... }`. Returns the operation's result, or
     * null when it failed (the message is shown). 409 STALE_REVISION reloads the latest project.
     */
    const run = useCallback(
        async (label, operation, { quiet = false } = {}) => {
            if (busyRef.current) return null;
            busyRef.current = true;
            setBusy(label);
            setProblem("");
            if (!quiet) setNotice("");
            try {
                const result = await operation();
                const view = result?.project && result.project.id ? result.project : result;
                if (view?.id) setProject(view);
                return result ?? true;
            } catch (error) {
                const e = toApiError(error);
                if (isStale(e)) {
                    setNotice("This project was changed somewhere else (another tab, device or Admin). The latest version is loaded — please check and try again.");
                    await load();
                } else {
                    setProblem(friendlyMessage(error));
                }
                return null;
            } finally {
                busyRef.current = false;
                setBusy("");
            }
        },
        [load, setProject]
    );

    const goTab = (value) => navigate(`/si-partner/projects/${projectId}/${value}`);

    const remove = async () => {
        const ok = await run("Deleting project…", () => api.deleteProject(projectId));
        if (ok) navigate("/si-partner", { replace: true });
    };

    if (!project) {
        const e = loadError ? toApiError(loadError) : null;
        return (
            <div className="page sip-page">
                <TopBar title="Project" back="/si-partner" />
                <div className="page__body">
                    {e ? (
                        <Stack align="center" gap="xs" py={48}>
                            <Text fw={600}>{e.status === 404 ? "Project not found" : "Couldn't open this project"}</Text>
                            <Text size="sm" c="dimmed" ta="center">
                                {friendlyMessage(loadError)}
                            </Text>
                            <Group gap="xs">
                                {e.status !== 404 ? (
                                    <Button variant="light" onClick={() => load()}>
                                        Retry
                                    </Button>
                                ) : null}
                                <Button component={Link} to="/si-partner" variant="default">
                                    Back to projects
                                </Button>
                            </Group>
                        </Stack>
                    ) : (
                        <Stack gap="xs" role="status" aria-label="Loading project">
                            <Skeleton height={34} radius="xl" />
                            <Skeleton height={220} radius="lg" />
                        </Stack>
                    )}
                </div>
            </div>
        );
    }

    const total = project.customerQuote?.totalMinor ?? project.quote?.totalMinor;
    const partial = project.customerQuote?.partial ?? project.quote?.partial;
    const subtitle = typeof total === "number" ? `${money(total)}${partial ? " · partial" : ""}` : "No quote yet";
    const ctx = { project, me, busy: Boolean(busy), busyLabel: busy, run, setProject, reload: load, goTab };

    return (
        <div className="page sip-page sip-workspace">
            <TopBar title={project.name} subtitle={subtitle} back="/si-partner">
                {project.ratesChanged ? (
                    <Badge color="red" className="sip-topbadge" component="button" onClick={() => goTab("quote")}>
                        Rates changed
                    </Badge>
                ) : null}
                <Menu>
                    <Menu.Target>
                        <ActionIcon aria-label="Project actions" color="dark">
                            <Icon name="more" size={19} />
                        </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                        <Menu.Item leftSection={<Icon name="refresh" size={16} />} onClick={() => load()}>
                            Reload
                        </Menu.Item>
                        <Menu.Item leftSection={<Icon name="settings" size={16} />} component={Link} to="/si-partner/profile">
                            Profile & preferences
                        </Menu.Item>
                        <Menu.Divider />
                        <Menu.Item color="red" leftSection={<Icon name="trash" size={16} />} onClick={() => setConfirmDelete(true)}>
                            Delete project
                        </Menu.Item>
                    </Menu.Dropdown>
                </Menu>
            </TopBar>
            <Tabs value={tab} onChange={(v) => v && goTab(v)} className="sip-tabs" keepMounted={false}>
                <Tabs.List className="sip-tabs__list">
                    {TABS.map((t) => (
                        <Tabs.Tab key={t.value} value={t.value} className="sip-tabs__tab">
                            {t.label}
                            {t.value === "research" && researching ? <Loader size={10} ml={6} /> : null}
                        </Tabs.Tab>
                    ))}
                </Tabs.List>
                <div className="page__body sip-workspace__body" aria-busy={Boolean(busy)}>
                    {busy ? (
                        <Paper withBorder px="sm" py={8} className="sip-busy" role="status">
                            <Group gap="xs">
                                <Loader size={16} />
                                <Text size="sm">{busy}</Text>
                            </Group>
                        </Paper>
                    ) : null}
                    {notice ? (
                        <Alert color="yellow" mb="sm" withCloseButton onClose={() => setNotice("")} icon={<Icon name="refresh" size={18} />}>
                            {notice}
                        </Alert>
                    ) : null}
                    {problem ? (
                        <Alert color="red" mb="sm" withCloseButton onClose={() => setProblem("")} role="alert" icon={<Icon name="alert" size={18} />}>
                            {problem}
                        </Alert>
                    ) : null}
                    {TABS.map(({ value, Component }) => (
                        <Tabs.Panel key={value} value={value}>
                            <Component {...ctx} />
                        </Tabs.Panel>
                    ))}
                </div>
            </Tabs>
            <Modal opened={confirmDelete} onClose={() => setConfirmDelete(false)} title={<Text fw={600}>Delete this project?</Text>}>
                <Text size="sm">“{project.name}” with its quote versions, deck and proposal will be deleted.</Text>
                <Group justify="flex-end" mt="md" gap="xs">
                    <Button variant="default" onClick={() => setConfirmDelete(false)}>
                        Cancel
                    </Button>
                    <Button color="red" onClick={remove} loading={busy === "Deleting project…"}>
                        Delete
                    </Button>
                </Group>
            </Modal>
        </div>
    );
}
