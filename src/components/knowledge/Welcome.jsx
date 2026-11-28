import { Text, Title } from "@mantine/core";
import markUrl from "../../assets/images/marwiz-mark.png";

/** The quiet empty state above the composer. */
const Welcome = ({ name }) => (
    <div className="welcome">
        <img src={markUrl} alt="" className="welcome__mark" width="48" height="48" />
        <Title order={2} className="welcome__title">
            {name ? `Hi ${name}, how can I help?` : "How can I help?"}
        </Title>
        <Text size="sm" c="dimmed" ta="center" maw={420}>
            Ask me about products, research, or your team's work.
        </Text>
    </div>
);

export default Welcome;
