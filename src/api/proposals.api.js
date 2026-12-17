import api, { unwrap } from "./client";
import { getFile, saveFile } from "./wizz.api";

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
 * Starts Wizz writing the proposal. Answers at once (202) with the draft,
 * writing.status "running"; poll getProposal until it is "done" or "failed". 409 WRITE_RUNNING: already being written.
 */
export const writeProposal = async (id, mode) => unwrap(await api.post(`${draft(id)}/write`, { mode }));
/** The written proposal as a PDF, for the preview (bytes). */
export const getProposalPdf = async (id, signal) => new Uint8Array(await (await getFile(`${draft(id)}/written-pdf`, { signal })).data.arrayBuffer());
/** Saves the written proposal on the device; type: "pdf" | "docx". */
export const downloadProposal = async (id, type) => saveFile(await getFile(`${draft(id)}/${type}`), `Proposal.${type}`);
