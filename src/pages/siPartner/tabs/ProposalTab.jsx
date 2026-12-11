/** Proposal: generate, then edit each section (title + Markdown), refresh stale sections, rewrite with Wizz. */
import { Button, Group, Modal, Stack, Text } from "@mantine/core";
import { useState } from "react";
import Icon from "../../../components/Icon";
import * as api from "../../../api/siPartner.api";
import { Block, Empty } from "../shared";
import EditableItems from "./EditableItems";

export default function ProposalTab({ project, busy, run }) {
    const proposal = project.proposal;
    const [confirm, setConfirm] = useState(false);
    const sections = proposal?.sections || [];

    const generate = async () => {
        setConfirm(false);
        await run("Writing the proposal…", () => api.generateProposal(project.id));
    };
    const save = (section) => run("Saving section…", () => api.updateProposal(project.id, { revision: project.revision, sections: [section] }), { quiet: true });
    const refresh = (keys) => run("Refreshing sections…", () => api.refreshSections(project.id, project.revision, keys));

    return (
        <Stack gap="lg">
            {!proposal ? (
                <Block title="Proposal">
                    <Empty icon="proposal" title="No proposal yet">
                        Wizz writes the proposal from the requirements, server, quote, your preferences and selected research. You then edit it
                        section by section.
                    </Empty>
                    <Group justify="center">
                        <Button leftSection={<Icon name="sparkle" size={16} />} onClick={generate} disabled={busy}>
                            Generate proposal
                        </Button>
                    </Group>
                </Block>
            ) : (
                <Block
                    title={`Sections · ${sections.length}`}
                    right={
                        <Button size="compact-sm" variant="subtle" leftSection={<Icon name="refresh" size={14} />} onClick={() => setConfirm(true)} disabled={busy}>
                            Generate again
                        </Button>
                    }
                >
                    <EditableItems
                        project={project}
                        items={sections}
                        textKey="markdown"
                        textLabel="Section text (Markdown)"
                        markdown
                        target="section"
                        busy={busy}
                        run={run}
                        onSave={save}
                        onRefresh={refresh}
                    />
                </Block>
            )}
            <Modal opened={confirm} onClose={() => setConfirm(false)} title={<Text fw={600}>Write the proposal again?</Text>}>
                <Text size="sm">
                    Every section is rewritten and your edits are replaced. To update only out-of-date sections, use “Refresh selected”.
                </Text>
                <Group justify="flex-end" mt="md" gap="xs">
                    <Button variant="default" onClick={() => setConfirm(false)}>
                        Cancel
                    </Button>
                    <Button onClick={generate}>Rewrite all</Button>
                </Group>
            </Modal>
        </Stack>
    );
}
