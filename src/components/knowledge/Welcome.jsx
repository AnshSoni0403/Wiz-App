import { Text, Title, UnstyledButton } from "@mantine/core";
import markUrl from "../../assets/images/marwiz-mark.png";
import Icon from "../Icon";

const SUGGESTIONS = [
    { icon: "tasks", text: "What do I have due this week?" },
    { icon: "team", text: "Show my team's workload" },
    { icon: "book", text: "Find the latest product brochure" },
    { icon: "sparkle", text: "Who is free to take a new task?" },
];

/** Empty state: a greeting and prompt-kit style suggestion pills that send the question in one tap. */
const Welcome = ({ name, onSuggestion }) => (
    <div className="welcome">
        <img src={markUrl} alt="" className="welcome__mark" width="44" height="44" />
        <Title order={2} className="welcome__title">
            {name ? `Hi ${name}, how can I help?` : "How can I help?"}
        </Title>
        <Text size="sm" c="dimmed" ta="center" maw={420}>
            Ask about products, research, or your team's work.
        </Text>
        {onSuggestion ? (
            <div className="welcome__suggestions" role="list" aria-label="Suggestions">
                {SUGGESTIONS.map((s) => (
                    <UnstyledButton key={s.text} role="listitem" className="suggestion" onClick={() => onSuggestion(s.text)}>
                        <Icon name={s.icon} size={16} />
                        <span>{s.text}</span>
                    </UnstyledButton>
                ))}
            </div>
        ) : null}
    </div>
);

export default Welcome;
