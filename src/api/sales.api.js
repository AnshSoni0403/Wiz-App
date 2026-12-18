/**
 * Sales Agent (marwizvision-v2-server /api/v1/wizz/sales/*): the campaigns with their email outreach, the reply count,
 * and the Sales chat. The server checks the Sales role and campaign rights on every call.
 * The chat answers in the background: POST answers 202 with the chat (`running` set); poll GET until `running` is null.
 */
import api, { unwrap } from "./client";

const root = "/api/v1/wizz/sales";
const id = (value) => encodeURIComponent(value);

/** Campaigns with lead search and email status: { rows, total, page, limit, cities }. */
export const listSalesCampaigns = async ({ page = 1, limit = 50 } = {}, signal) =>
    unwrap(await api.get(`${root}/email/campaigns`, { params: { page, limit }, signal }));
/** One campaign's outreach: { campaign, outreach, live, leads, mailboxes, sequence, canManage, canApprove }. */
export const getSalesCampaign = async (campaignId, signal) => unwrap(await api.get(`${root}/email/campaigns/${id(campaignId)}`, { signal }));
/** Replies: { unread, needsReply }. */
export const getSalesInboxSummary = async (signal) => unwrap(await api.get(`${root}/email/inbox/summary`, { signal }));

// ------------------------------------------------------------------ the Sales chat (one chat per person)

export const getSalesChat = async (signal) => unwrap(await api.get(`${root}/assistant`, { signal }));
/** page: { area: "sales" | "email", campaignId, view }: what is open, so "this campaign" works. */
export const sendSalesChatMessage = async (message, page) => unwrap(await api.post(`${root}/assistant/messages`, { message, page }));
export const clearSalesChat = async () => unwrap(await api.delete(`${root}/assistant`));
export const confirmSalesChatAction = async (actionId) => unwrap(await api.post(`${root}/assistant/actions/${id(actionId)}/confirm`));
export const cancelSalesChatAction = async (actionId) => unwrap(await api.post(`${root}/assistant/actions/${id(actionId)}/cancel`));
export const undoSalesChatChange = async (changeId) => unwrap(await api.post(`${root}/assistant/changes/${id(changeId)}/undo`));
