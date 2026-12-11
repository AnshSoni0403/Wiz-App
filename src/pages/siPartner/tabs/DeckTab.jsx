/** Deck: pick a template and generate, then edit slide titles/text, reorder, refresh stale slides, rewrite with Wizz. */
import { Button, Group, Modal, Paper, Select, Stack, Text } from "@mantine/core";
import { useState } from "react";
import Icon from "../../../components/Icon";
import * as api from "../../../api/siPartner.api";
import { Block, Empty } from "../shared";
import EditableItems from "./EditableItems";

export default function DeckTab({ project, me, busy, run }) {
    const templates = me?.templates || [];
    const deck = project.deck;
    const fallback = me?.profile?.preferences?.defaultTemplate || templates[0]?.key || "customer_pitch";
    const [template, setTemplate] = useState(deck?.template || fallback);
    const [confirm, setConfirm] = useState(false);
    const slides = [...(deck?.slides || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const templateName = (key) => templates.find((t) => t.key === key)?.name || key;

    const generate = async () => {
        setConfirm(false);
        await run("Generating the deck…", () => api.generateDeck(project.id, template));
    };
    const save = (slide) => run("Saving slide…", () => api.updateDeck(project.id, { revision: project.revision, slides: [slide] }), { quiet: true });
    const move = (index, delta) => {
        const keys = slides.map((s) => s.key);
        const [key] = keys.splice(index, 1);
        keys.splice(index + delta, 0, key);
        return run("Reordering…", () => api.updateDeck(project.id, { revision: project.revision, order: keys }), { quiet: true });
    };
    const refresh = (keys) => run("Refreshing slides…", () => api.refreshSlides(project.id, project.revision, keys));

    const picker = (
        <Paper withBorder p="sm">
            <Stack gap="xs">
                <Select
                    label="Template"
                    data={templates.map((t) => ({ value: t.key, label: t.name }))}
                    value={template}
                    onChange={(v) => v && setTemplate(v)}
                    allowDeselect={false}
                    disabled={busy}
                />
                {templates.find((t) => t.key === template)?.description ? (
                    <Text size="xs" c="dimmed">
                        {templates.find((t) => t.key === template).description}
                    </Text>
                ) : null}
                <Group justify="flex-end">
                    <Button leftSection={<Icon name="sparkle" size={16} />} disabled={busy || !template} onClick={() => (deck ? setConfirm(true) : generate())}>
                        {deck ? "Generate again" : "Generate deck"}
                    </Button>
                </Group>
            </Stack>
        </Paper>
    );

    return (
        <Stack gap="lg">
            {!deck ? (
                <Block title="Deck">
                    <Empty icon="board" title="No deck yet">
                        Pick a template. Wizz fills the slides from the requirements, server, quote and selected research — then you edit them.
                    </Empty>
                    {picker}
                </Block>
            ) : (
                <>
                    <Block title={`Slides · ${templateName(deck.template)}`}>
                        <EditableItems
                            project={project}
                            items={slides}
                            textKey="body"
                            textLabel="Slide text"
                            target="slide"
                            busy={busy}
                            run={run}
                            onSave={save}
                            onMove={move}
                            onRefresh={refresh}
                        />
                    </Block>
                    <Block title="Change template">{picker}</Block>
                </>
            )}
            <Modal opened={confirm} onClose={() => setConfirm(false)} title={<Text fw={600}>Generate the deck again?</Text>}>
                <Text size="sm">
                    A fresh “{templateName(template)}” deck replaces the current slides, including your edits. To update only out-of-date
                    slides, use “Refresh selected” instead.
                </Text>
                <Group justify="flex-end" mt="md" gap="xs">
                    <Button variant="default" onClick={() => setConfirm(false)}>
                        Cancel
                    </Button>
                    <Button onClick={generate}>Replace slides</Button>
                </Group>
            </Modal>
        </Stack>
    );
}
