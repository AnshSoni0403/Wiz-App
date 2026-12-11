/**
 * Agent registry - every Wizz agent is a tab in the bottom navigation and a route.
 *
 * To add an agent later (Tasks, CRM, ...):
 *   1. build its page under src/pages/<agent>/,
 *   2. set `Component` and `enabled: true` below (or decide per user with `isAvailable(wizz)`,
 *      e.g. from a future field on GET /wizz/me),
 *   3. add its server endpoints to src/api/.
 * Disabled agents are hidden from the navigation and have no route.
 */
import KnowledgeChatPage from "../pages/knowledge/KnowledgeChatPage";
import ProposalsPage from "../pages/proposals/ProposalsPage";
import TasksPage from "../pages/tasks/TasksPage";
import SiPartnerPage from "../pages/siPartner/SiPartnerPage";
import { canUseProposals, canUseSiPartner, canUseTasks, isWizzMember } from "./access";

export const AGENTS = [
    {
        key: "knowledge",
        label: "Ask",
        icon: "ask",
        path: "/knowledge",
        routePath: "knowledge/:conversationId?",
        enabled: true,
        // Every Wizz member; an SI partner without a WizzMember has no knowledge chat.
        isAvailable: isWizzMember,
        Component: KnowledgeChatPage,
    },
    {
        key: "proposals",
        label: "Proposals",
        icon: "proposal",
        path: "/proposals",
        routePath: "proposals/:draftId?",
        enabled: true,
        isAvailable: canUseProposals,
        Component: ProposalsPage,
    },
    {
        key: "tasks",
        label: "Tasks",
        icon: "tasks",
        path: "/tasks",
        routePath: "tasks/*",
        enabled: true,
        isAvailable: canUseTasks,
        Component: TasksPage,
    },
    {
        key: "si-partner",
        label: "SI Partner",
        icon: "partner",
        path: "/si-partner",
        routePath: "si-partner/*",
        enabled: true,
        isAvailable: canUseSiPartner,
        Component: SiPartnerPage,
    },
    {
        key: "crm",
        label: "CRM",
        icon: "users",
        path: "/crm",
        routePath: "crm/*",
        enabled: false,
        Component: null,
    },
];

/** Agents this member can use. */
export const availableAgents = (wizz) =>
    AGENTS.filter((agent) => agent.enabled && agent.Component && (!agent.isAvailable || agent.isAvailable(wizz)));

export const DEFAULT_AGENT_PATH = AGENTS.find((a) => a.enabled && a.Component)?.path || "/profile";

/** Where "/" lands: the first agent this user can use (an SI partner with only that agent lands on it). */
export const defaultAgentPath = (agents) => agents[0]?.path || "/profile";
