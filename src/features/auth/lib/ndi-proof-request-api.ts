// Fetches the string payload rendered into the Bhutan NDI scan QR (`/auth/ndi/proof_request`).
import {
  fetchedPersonFromDirectoryLikeRecord,
  recordHasDirectoryIdentity,
  type FetchedPerson,
} from "@/features/user/lib/users-api";
import type { ApiRecord } from "@/features/user/lib/roles-api";
import { apiClient, apiPost, extractTokensFromAuthPayload } from "@/services/apiClient";

export type NdiProofIntent = "login" | "registration";  

const PROOF_REQUEST_PATH = "/ndi/proof_request";
const CALLBACK_RESULT_PATH = "/ndi/scan_result";

export type NdiProofRequestResult = {
  qrValue: string;
  /** `data.deepLinkURL` (or aliases). Opens the wallet on the same device. */
  deepLinkUrl: string | null;
  /** From `data.thread_id` (or `threadId`) when present; falls back to session id fields if needed. */
  threadId: string | null;
};

/** Field names we've seen wrapped as `{ data: … }` or at the root. */
const STRING_KEYS_ROOT_FIRST = [
  "proof_request",
  "proofRequest",
  "proof_request_url",
  "proofRequestUrl",
  "presentation_request",
  "presentationRequest",
  "qr_payload",
  "qrPayload",
  "qr",
  "invitation_url",
  "invitationUrl",
  "deep_link",
  "deepLink",
  "url",
  "payload",
];

function extractStringFromRecord(record: Record<string, unknown>): string | null {
  for (const key of STRING_KEYS_ROOT_FIRST) {
    const v = record[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }

  const invitation = record.invitation;
  if (typeof invitation === "string" && invitation.trim()) return invitation.trim();
  if (invitation && typeof invitation === "object") {
    return JSON.stringify(invitation);
  }

  return null;
}

const DEEP_LINK_KEYS = [
  "deepLinkURL",
  "deep_link_url",
  "deepLinkUrl",
  "deeplinkURL",
  "deeplinkUrl",
  "deeplink_url",
  "deep_link",
  "deepLink",
  "deeplink",
] as const;

function proofPayloadRecords(payload: unknown): Record<string, unknown>[] {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
  const root = payload as Record<string, unknown>;
  const records = [root];
  const inner = root.data ?? root.result;
  if (inner && typeof inner === "object" && !Array.isArray(inner)) {
    records.push(inner as Record<string, unknown>);
  }
  return records;
}

/** Mobile wallet URI from the proof-request envelope (`bhutanndi://…` or an https app link). */
export function extractDeepLinkFromProofResponse(payload: unknown): string | null {
  for (const record of proofPayloadRecords(payload)) {
    for (const key of DEEP_LINK_KEYS) {
      const value = record[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
  return null;
}

/** Pulls the QR-encoded value from common API envelopes. */
export function extractQrValueFromProofResponse(payload: unknown): string | null {
  if (typeof payload === "string" && payload.trim()) return payload.trim();
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;

  const root = payload as Record<string, unknown>;
  const fromRoot = extractStringFromRecord(root);
  if (fromRoot) return fromRoot;

  const inner = root.data ?? root.result;
  if (inner && typeof inner === "object" && !Array.isArray(inner)) {
    return extractStringFromRecord(inner as Record<string, unknown>);
  }

  return null;
}

/** Reads `thread_id` / `session_id` from `{ data: { … } }` (or `result`). */
export function extractThreadIdFromProofResponse(payload: unknown): string | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const root = payload as Record<string, unknown>;
  const inner = root.data ?? root.result;
  if (!inner || typeof inner !== "object" || Array.isArray(inner)) return null;
  const record = inner as Record<string, unknown>;
  for (const key of ["thread_id", "threadId", "session_id", "sessionId"] as const) {
    const v = record[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}

/**
 * Notifies the backend to read the NDI callback for this proof session.
 * `POST /api/v1/ndi/callback_result` with `{ thread_id }`.
 */
export async function postNdiCheckCallbackResponse(
  threadId: string,
  init?: RequestInit,
): Promise<unknown> {
  return apiPost<unknown, { thread_id: string }>(
    CALLBACK_RESULT_PATH,
    { thread_id: threadId },
    init,
  );
}

function readRootMessage(root: ApiRecord): string | null {
  const candidates = [root.message, root.detail, root.error]
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) return c.trim()
  }
  return null
}

function getNdiCallbackDataRecord(raw: unknown): ApiRecord | null {
  if (!raw || typeof raw !== "object") return null
  const root = raw as ApiRecord
  const nested = root.data ?? root.result
  if (nested && typeof nested === "object" && !Array.isArray(nested)) return nested as ApiRecord
  return null
}

/** Present on `complete` when the backend completes an NDI login session (JWT / refresh). */
export type NdiCallbackAuthTokens = {
  accessToken: string
  refreshToken: string | null
}

export type ParsedNdiCallback =
  | { kind: "complete"; person: FetchedPerson; auth: NdiCallbackAuthTokens | null }
  | { kind: "pending" }
  | { kind: "error"; message: string }

/**
 * Pulls Bearer tokens from the callback envelope (`data`, entity, root) — login flows often nest them beside identity.
 */
export function extractNdiCallbackAuth(raw: unknown, entity: ApiRecord | null): NdiCallbackAuthTokens | null {
  const fromRaw = extractTokensFromAuthPayload(raw)
  const fromEntity = entity ? extractTokensFromAuthPayload(entity) : null
  const accessToken = fromRaw.accessToken ?? fromEntity?.accessToken ?? null
  const refreshToken = fromRaw.refreshToken ?? fromEntity?.refreshToken ?? null
  if (!accessToken) return null
  return { accessToken, refreshToken }
}

/**
 * Interprets POST `/ndi/callback_result` JSON: complete when `data` (or `result`) contains
 * CID and/or employee id; pending when proof is not ready yet; error when `success === false` or invalid.
 */
export function parseNdiCheckCallbackResponse(raw: unknown): ParsedNdiCallback {
  if (!raw || typeof raw !== "object") {
    return { kind: "error", message: "Invalid response from NDI verification." }
  }
  const root = raw as ApiRecord
  const success = root.success
  const msg = readRootMessage(root)

  if (success === false) {
    return { kind: "error", message: msg ?? "NDI verification failed." }
  }

  const entity = getNdiCallbackDataRecord(raw)
  const auth = extractNdiCallbackAuth(raw, entity)

  if (entity && recordHasDirectoryIdentity(entity)) {
    return {
      kind: "complete",
      person: fetchedPersonFromDirectoryLikeRecord(entity),
      auth,
    }
  }

  // Login callback often returns only JWTs under `data` (no CID / employee id). Still a completed session.
  if (auth?.accessToken) {
    return {
      kind: "complete",
      person: fetchedPersonFromDirectoryLikeRecord(entity ?? {}),
      auth,
    }
  }

  if (success === true) {
    return { kind: "pending" }
  }

  return {
    kind: "error",
    message: msg ?? "NDI verification could not be completed.",
  }
}

/** React Router `location.state` for `/signup/manual` after NDI verification. */
export type NdiManualSignupPrefillState = {
  ndiPrefill?: FetchedPerson
}

/** Requests a fresh proof-request payload from the backend. */
export async function fetchNdiProofRequest(): Promise<NdiProofRequestResult> {
  const raw = await apiClient<unknown>(PROOF_REQUEST_PATH, { method: "POST" });
  const qrValue = extractQrValueFromProofResponse(raw);
  if (!qrValue) {
    throw new Error("NDI proof request response did not include a QR payload.");
  }
  const threadId = extractThreadIdFromProofResponse(raw);
  const deepLinkUrl = extractDeepLinkFromProofResponse(raw);
  return { qrValue, deepLinkUrl, threadId };
}
