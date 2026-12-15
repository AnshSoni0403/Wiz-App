/*
 * What Wizz says while it works on a spoken request: "Wait a minute, I'm assigning the task to Gautam."
 * Built on the device from the words just heard, so it is ready at once (an AI call here would make people wait for
 * the waiting message). It only says what Wizz is working on, never that it is done: the reply says that.
 */

const POLITE =
    /^(?:(?:hey|hi|hello|ok|okay|so|and|now|please|wizz|wiz|can you|could you|would you|will you|i want you to|i need you to|i want to|i need to|just|kindly)\b[,\s]*)+/i;

// Words that can follow "to" / "for" / "ask" without being a person.
const NOT_A_NAME = new Set(
    ("a an the this that these those it its my me mine our us we i you your him her them his their all each every any some "
        + "someone somebody anyone everyone one task tasks new today tomorrow tonight next monday tuesday wednesday thursday "
        + "friday saturday sunday morning evening do be get make send call check about to for in on at by with if whether what "
        + "how why when where who").split(" ")
);
const NAME_TAIL = /^(?:team|department|sir|ji|bhai|madam|maam|ma'am)$/i;
const WORD = "[\\p{L}][\\p{L}\\p{M}'.-]*";
const NAME = `(${WORD})(?:\\s+(${WORD}))?`;

const isCapital = (word) => /^\p{Lu}/u.test(word || "");

const readName = (match, needsCapital = false) => {
    if (!match) return "";
    const first = match[1].replace(/[.'-]+$/, "");
    const second = (match[2] || "").replace(/[.'-]+$/, "");
    if (!first || NOT_A_NAME.has(first.toLowerCase()) || (needsCapital && !isCapital(first))) return "";
    const keepSecond = second && !NOT_A_NAME.has(second.toLowerCase()) && (isCapital(second) || NAME_TAIL.test(second));
    if (keepSecond && /^(?:team|department)$/i.test(second)) return `the ${first} ${second}`;
    const shown = first.charAt(0).toUpperCase() + first.slice(1); // speech often returns names in lowercase
    return keepSecond ? `${shown} ${second}` : shown;
};

const find = (text, pattern) => text.match(new RegExp(pattern, "iu"));

/** Who the task is for, or "" when it isn't clear (the sentence then leaves the name out). */
const assignee = (text) =>
    readName(find(text, `\\b(?:assign|give)\\s+${NAME}`), true)
    || readName(find(text, `\\b(?:assign|give|delegate)\\b.*?\\bto\\s+(?:the\\s+)?${NAME}`))
    || readName(find(text, `\\b(?:tell|ask|remind)\\s+${NAME}`))
    || readName(find(text, `\\btask\\b.*?\\bfor\\s+${NAME}`), true);

const MAX_TOPIC_WORDS = 8;

/** The subject after `pattern`, said back to the person ("my" -> "your"); "" when missing or too long to repeat. */
const topicAfter = (text, pattern) => {
    const match = find(text, `${pattern}\\s+(.+)$`);
    if (!match) return "";
    const topic = match[1]
        .split(/[,;?!]|\.(?:\s|$)|\b(?:and then|and (?:send|give|tell|make|create|share|email|save)|then)\b/i)[0]
        .replace(/^(?:the\s+)?topics?\s+(?:of\s+)?/i, "")
        .replace(/\s+(?:topic|please|for me)\s*$/i, "")
        .replace(/\bmy\b/gi, "your")
        .replace(/\bme\b/gi, "you")
        .trim();
    return topic && topic.split(/\s+/).length <= MAX_TOPIC_WORDS ? topic : "";
};

const LOOKUP =
    /^(?:show|list|find|open|search|check|get|read|look|what|what's|whats|which|who|who's|when|where|how|why|is|are|was|were|has|have|did|does|do (?:we|i|you|they)|tell me|give me|explain|any)\b/i;
const ASKS_HOW = /^(?:how (?:do|can|to|should)|why|explain)\b/i;

// Checked in order; the first match wins. Each `doing` line completes "Wait a minute, ___."
const INTENTS = [
    {
        when: (t) => ASKS_HOW.test(t),
        doing: () => ["I'm finding the answer for you", "I'm looking that up for you"],
        again: "Still looking for the best answer. Thanks for waiting.",
    },
    {
        when: (t) => LOOKUP.test(t) && /\b(?:tasks?|pending|overdue|workload)\b/i.test(t),
        doing: () => ["I'm checking the tasks", "I'm going through the task list"],
        again: "Still going through the tasks. Almost there.",
    },
    {
        when: (t) => LOOKUP.test(t) && /\b(?:proposals?|quotations?|quotes?)\b/i.test(t),
        doing: () => ["I'm looking through the proposals", "I'm checking the proposals"],
        again: "Still looking through the proposals. Almost there.",
    },
    {
        when: (t) => /\bremind me\b|\bset (?:a |up a )?reminder\b/i.test(t),
        doing: () => ["I'm setting up your reminder", "I'm getting that reminder ready"],
        again: "Still setting up the reminder. Almost there.",
    },
    {
        when: (t) =>
            !LOOKUP.test(t)
            && (/\b(?:assign|delegate)\b/i.test(t)
                || /\b(?:create|add|make|give|set up|new)\b.{0,40}\btask\b/i.test(t)
                || (/^(?:tell|ask|remind)\b/i.test(t) && Boolean(assignee(t)))),
        doing: (t) => {
            const name = assignee(t);
            return name
                ? [`I'm assigning the task to ${name}`, `I'm getting the task ready for ${name}`]
                : ["I'm setting up the task", "I'm getting the task ready"];
        },
        again: "Still working on the task. Almost there.",
    },
    {
        when: (t) => /\b(?:update|change|mark|close|complete|reschedule|move|extend)\b.*\b(?:tasks?|deadline|due date|status)\b/i.test(t),
        doing: () => ["I'm working on that task update", "I'm finding the task to update it"],
        again: "Still working on the update. Almost there.",
    },
    {
        when: (t) => !LOOKUP.test(t) && /\bresearch\b/i.test(t),
        doing: (t) => {
            const topic = topicAfter(t, "\\bresearch(?:\\s+(?:work|report))?\\s+(?:on|about|into|for|regarding)")
                || topicAfter(t, "^research(?!\\s+(?:on|about|into|for|regarding)\\b)");
            return topic
                ? [`I'm doing the research on ${topic}`, `I'm researching ${topic}`]
                : ["I'm doing the research", "I'm starting on the research"];
        },
        again: "Still working on the research. Good research takes a little time.",
    },
    {
        when: (t) => /\b(?:proposals?|quotations?|quotes?)\b/i.test(t),
        doing: (t) => {
            const topic = topicAfter(t, "\\b(?:proposal|quotation|quote)\\s+for");
            return topic
                ? [`I'm working on the proposal for ${topic}`, `I'm getting the proposal for ${topic} ready`]
                : ["I'm working on the proposal", "I'm getting the proposal ready"];
        },
        again: "Still working on the proposal. Thanks for waiting.",
    },
    {
        when: (t) =>
            !LOOKUP.test(t)
            && /\b(?:create|make|write|draft|prepare|generate)\b.*\b(?:document|report|letter|email|mail|pdf|excel|sheet|summary|presentation)\b/i.test(t),
        doing: (t) => {
            const kind = find(t, "\\b(document|report|letter|email|mail|pdf|excel|sheet|summary|presentation)\\b")[1].toLowerCase();
            const said = { pdf: "PDF", excel: "Excel file" }[kind] || kind;
            return [`I'm preparing the ${said}`, `I'm working on the ${said}`];
        },
        again: "Still putting it together. Thanks for waiting.",
    },
    {
        when: (t) => /^(?:summari[sz]e|translate|compare|calculate)\b/i.test(t),
        doing: (t) => [`I'm ${t.match(/^\w+/)[0].toLowerCase().replace(/e$/, "ing")} that for you`],
        again: "Still working on it. Almost there.",
    },
    {
        when: (t) => LOOKUP.test(t),
        doing: (t) => {
            const topic = topicAfter(t, "^(?:tell me|find(?: information| details| out)?|search|look up|give me (?:information|details)|what do (?:we|you) know)\\s+(?:about|for|on|of)");
            return topic
                ? [`I'm looking up ${topic}`, `I'm finding details about ${topic}`]
                : ["I'm finding that for you", "I'm looking that up for you"];
        },
        again: "Still looking. Thanks for waiting.",
    },
];

const OPENERS = ["Wait a minute,", "One moment,", "Sure, give me a moment."];
// "yes", "5 pm", "the second one": answers to Wizz's own question, with nothing to name.
const GENERAL = ["Okay, one moment please.", "Sure, I'm on it.", "Got it, give me a moment."];
const GENERAL_AGAIN = "Still working on it. Thanks for your patience.";

const pickNew = (list, previous) => {
    const fresh = list.filter((line) => line !== previous);
    const from = fresh.length ? fresh : list;
    return from[Math.floor(Math.random() * from.length)];
};

/**
 * @param {string} heardText what the person said
 * @param {string} [previous] the last filler spoken, so the same line isn't used twice in a row
 * @returns {{ first: string, again: string }} the line to say now, and the one for a long wait
 */
export const voiceFiller = (heardText, previous = "") => {
    const text = String(heardText || "").trim().replace(POLITE, "");
    const intent = INTENTS.find((item) => item.when(text));
    if (!intent) return { first: pickNew(GENERAL, previous), again: GENERAL_AGAIN };
    const lines = intent.doing(text).flatMap((doing) => OPENERS.map((opener) => `${opener} ${doing}.`));
    return { first: pickNew(lines, previous), again: intent.again };
};
