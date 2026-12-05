import api, { unwrap } from "./client";

const root = "/api/v1/wizz/proposals";
const draft = (id) => `${root}/${encodeURIComponent(id)}`;
const longRequest = { timeout: 120000 };

export const listProposals = async (signal) => unwrap(await api.get(root, { signal }));
/** One draft (polled while Wizz writes it in the background: draft.writing.status "running" → "done" | "failed"). */
export const getProposal = async (id, signal) => unwrap(await api.get(draft(id), { signal }));
export const startProposal = async (branch) => unwrap(await api.post(root, { branch }));
export const answerProposal = async (id, body) => unwrap(await api.patch(`${draft(id)}/answer`, body));
export const chatProposal = async (id, body) => unwrap(await api.post(`${draft(id)}/chat`, body, longRequest));
export const getProposalPricing = async (id, signal) => unwrap(await api.get(`${draft(id)}/pricing`, { signal }));
/**
 * Starts Wizz writing the proposal (and putting it into its Google Doc). Answers at once (202) with the draft,
 * writing.status "running"; poll getProposal until it is "done" or "failed". 409 WRITE_RUNNING: already being written.
 */
export const writeProposal = async (id, mode) => unwrap(await api.post(`${draft(id)}/write`, { mode }));
export const createProposalDoc = async (id, source) => unwrap(await api.post(`${draft(id)}/google-doc`, { source }, longRequest));
