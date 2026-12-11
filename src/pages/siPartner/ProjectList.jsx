/** SI partner projects: search, project cards (total, partial, rates changed), new project. */
import { ActionIcon, Alert, Badge, Button, Drawer, Group, Modal, Skeleton, Stack, Text, TextInput, UnstyledButton } from "@mantine/core";
import { useDebouncedValue, useMediaQuery } from "@mantine/hooks";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import TopBar from "../../components/TopBar";
import Icon from "../../components/Icon";
import { useAuth } from "../../context/AuthContext";
import * as api from "../../api/siPartner.api";
import { friendlyMessage } from "../../utils/errors";
import { relativeTime } from "../../utils/format";
import { Empty, money } from "./shared";

function NewProjectSheet({ opened, onClose, onCreated }) {
    const desktop = useMediaQuery("(min-width: 768px)");
    const [name, setName] = useState("");
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState("");
    useEffect(() => {
        if (opened) {
            setName("");
            setProblem("");
        }
    }, [opened]);
    const create = async (event) => {
        event.preventDefault();
        if (!name.trim() || busy) return;
        setBusy(true);
        setProblem("");
        try {
            onCreated(await api.createProject(name.trim()));
        } catch (error) {
            setProblem(friendlyMessage(error));
        } finally {
            setBusy(false);
        }
    };
    const body = (
        <form onSubmit={create}>
            <Stack gap="sm">
                <TextInput
                    label="Customer / company name"
                    description="Used on the deck and proposal covers"
                    placeholder="e.g. Sunrise Logistics Pvt Ltd"
                    value={name}
                    onChange={(e) => setName(e.currentTarget.value)}
                    maxLength={160}
                    data-autofocus
                    required
                />
                {problem ? (
                    <Alert color="red" p="xs" role="alert">
                        {problem}
                    </Alert>
                ) : null}
                <Button type="submit" fullWidth leftSection={<Icon name="plus" size={16} />} loading={busy} disabled={!name.trim()}>
                    Create project
                </Button>
            </Stack>
        </form>
    );
    const title = <Text fw={600}>New project</Text>;
    return desktop ? (
        <Modal opened={opened} onClose={onClose} title={title}>
            {body}
        </Modal>
    ) : (
        <Drawer opened={opened} onClose={onClose} position="bottom" size="auto" title={title} className="sheet-drawer">
            {body}
        </Drawer>
    );
}

export default function ProjectList() {
    const { wizz } = useAuth();
    const navigate = useNavigate();
    const me = wizz?.siPartner;
    const [search, setSearch] = useState("");
    const [query] = useDebouncedValue(search.trim(), 300);
    const [projects, setProjects] = useState(null);
    const [problem, setProblem] = useState("");
    const [reload, setReload] = useState(0);
    const [creating, setCreating] = useState(false);

    useEffect(() => {
        const abort = new AbortController();
        setProblem("");
        api.listProjects(query, abort.signal)
            .then((list) => !abort.signal.aborted && setProjects(list))
            .catch((error) => {
                if (abort.signal.aborted) return;
                setProblem(friendlyMessage(error));
                setProjects((p) => p || []);
            });
        return () => abort.abort();
    }, [query, reload]);

    return (
        <div className="page sip-page">
            <TopBar title="SI Partner" subtitle={me?.profile?.displayName || me?.partner?.name || "Projects"}>
                <ActionIcon component={Link} to="/si-partner/profile" aria-label="Profile & preferences" color="dark">
                    <Icon name="settings" size={19} />
                </ActionIcon>
                <ActionIcon onClick={() => setReload((v) => v + 1)} aria-label="Reload projects" color="dark">
                    <Icon name="refresh" size={19} />
                </ActionIcon>
            </TopBar>
            <div className="page__body">
                {me && !me.onboardingComplete ? (
                    <Alert color="yellow" mb="sm" icon={<Icon name="alert" size={18} />}>
                        <Group justify="space-between" gap="xs">
                            <Text size="sm">Finish onboarding to download decks and proposals.</Text>
                            <Button size="compact-sm" variant="light" color="yellow" component={Link} to="/si-partner/profile">
                                Finish onboarding
                            </Button>
                        </Group>
                    </Alert>
                ) : null}
                <TextInput
                    leftSection={<Icon name="search" size={16} />}
                    placeholder="Search projects"
                    aria-label="Search projects"
                    value={search}
                    onChange={(e) => setSearch(e.currentTarget.value)}
                    mb="sm"
                />
                {problem ? (
                    <Alert color="red" mb="sm" role="alert">
                        <Group justify="space-between" gap="xs">
                            <Text size="sm">{problem}</Text>
                            <Button size="compact-sm" variant="light" color="red" onClick={() => setReload((v) => v + 1)}>
                                Retry
                            </Button>
                        </Group>
                    </Alert>
                ) : null}
                {!projects ? (
                    <div className="sip-cards" role="status" aria-label="Loading projects">
                        {[1, 2, 3].map((k) => (
                            <Skeleton key={k} height={96} radius="lg" />
                        ))}
                    </div>
                ) : projects.length === 0 ? (
                    <Empty icon="partner" title={query ? "No matching projects" : "No projects yet"}>
                        {query ? "Try another name." : "Create a project for each customer opportunity: requirements, server, quote, deck and proposal in one place."}
                    </Empty>
                ) : (
                    <div className="sip-cards">
                        {projects.map((p) => (
                            <UnstyledButton key={p.id} component={Link} to={`/si-partner/projects/${p.id}`} className="sip-card">
                                <Group justify="space-between" wrap="nowrap" gap="xs">
                                    <Text fw={600} truncate>
                                        {p.name}
                                    </Text>
                                    <Icon name="chevron-right" size={16} className="sip-card__chevron" />
                                </Group>
                                <Group gap={6} mt={4} align="baseline">
                                    <Text fw={600} className="sip-money">
                                        {typeof p.totalMinor === "number" ? money(p.totalMinor) : "No quote yet"}
                                    </Text>
                                    {p.partial ? <Badge color="orange">Partial</Badge> : null}
                                </Group>
                                <Group gap={6} mt={6}>
                                    {p.ratesChanged ? (
                                        <Badge color="red" leftSection={<Icon name="alert" size={11} />}>
                                            Rates changed
                                        </Badge>
                                    ) : null}
                                    {p.hasDeck ? <Badge color="gray">Deck</Badge> : null}
                                    {p.hasProposal ? <Badge color="gray">Proposal</Badge> : null}
                                    <Text size="xs" c="dimmed" ml="auto">
                                        {relativeTime(p.updatedAt)}
                                    </Text>
                                </Group>
                            </UnstyledButton>
                        ))}
                    </div>
                )}
            </div>
            <ActionIcon className="fab" size={54} radius="xl" variant="filled" color="gold" aria-label="New project" onClick={() => setCreating(true)}>
                <Icon name="plus" size={24} stroke={2} />
            </ActionIcon>
            <NewProjectSheet
                opened={creating}
                onClose={() => setCreating(false)}
                onCreated={(project) => {
                    setCreating(false);
                    navigate(`/si-partner/projects/${project.id}/requirements`);
                }}
            />
        </div>
    );
}
