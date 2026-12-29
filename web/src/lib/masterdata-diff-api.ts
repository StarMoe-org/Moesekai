import { MOE_STATIC_BASE_URL } from "@/lib/assets";
import { MOESEKAI_API_ORIGIN, apiCredentials } from "@/lib/moesekai-api-origin";
import type {
    MasterdataCommitDiffResponse,
    MasterdataDiffServer,
    MasterdataFileDiffResponse,
    MasterdataSummaryResponse,
    MasterdataVersionsResponse,
} from "@/types/masterdataDiff";

export class MasterdataDiffApiError extends Error {
    readonly status: number;
    readonly code: string;

    constructor(status: number, code: string) {
        super(`Masterdata diff API error (${status}): ${code}`);
        this.name = "MasterdataDiffApiError";
        this.status = status;
        this.code = code;
    }
}

async function fetchDiffJson<T>(path: string, signal?: AbortSignal): Promise<T> {
    const url = `${MOESEKAI_API_ORIGIN}${path}`;
    const res = await fetch(url, {
        method: "GET",
        credentials: apiCredentials(MOESEKAI_API_ORIGIN),
        signal,
    });
    if (!res.ok) {
        let code = `http_${res.status}`;
        try {
            const body = (await res.json()) as { error?: string };
            if (body?.error) code = body.error;
        } catch {
            // ignore non-JSON error body
        }
        throw new MasterdataDiffApiError(res.status, code);
    }
    return (await res.json()) as T;
}

export function fetchMasterdataVersions(
    server: MasterdataDiffServer,
    page = 1,
    limit = 20,
    signal?: AbortSignal,
): Promise<MasterdataVersionsResponse> {
    const qs = new URLSearchParams({
        server,
        page: String(page),
        limit: String(limit),
    });
    return fetchDiffJson<MasterdataVersionsResponse>(`/api/masterdata-diff/versions?${qs.toString()}`, signal);
}

export function fetchMasterdataCommitDiff(
    server: MasterdataDiffServer,
    sha: string,
    signal?: AbortSignal,
): Promise<MasterdataCommitDiffResponse> {
    const qs = new URLSearchParams({ server, sha });
    return fetchDiffJson<MasterdataCommitDiffResponse>(`/api/masterdata-diff/diff?${qs.toString()}`, signal);
}

export function fetchMasterdataFileDiff(
    server: MasterdataDiffServer,
    sha: string,
    file: string,
    options?: {
        change?: "all" | "added" | "modified" | "removed";
        offset?: number;
        limit?: number;
        signal?: AbortSignal;
    },
): Promise<MasterdataFileDiffResponse> {
    const qs = new URLSearchParams({ server, sha, file });
    if (options?.change && options.change !== "all") {
        qs.set("change", options.change);
    }
    if (options?.offset !== undefined && options.offset > 0) {
        qs.set("offset", String(options.offset));
    }
    if (options?.limit !== undefined && options.limit > 0) {
        qs.set("limit", String(options.limit));
    }
    return fetchDiffJson<MasterdataFileDiffResponse>(`/api/masterdata-diff/file-diff?${qs.toString()}`, options?.signal);
}

interface WrittenSummaryFile {
    data_version?: string;
    summaries?: Record<string, Pick<MasterdataSummaryResponse, "source" | "model" | "headline" | "highlights" | "sections" | "notes"> & { generated_at: string }>;
}

const WRITTEN_SUMMARY_TIMEOUT_MS = 8000;

/** The summary MoeSekai-Hub wrote once for all readers; null for an update it has not reached yet. */
async function fetchWrittenSummary(
    server: MasterdataDiffServer,
    sha: string,
    locale: string,
    signal?: AbortSignal,
): Promise<MasterdataSummaryResponse | null> {
    const request = new AbortController();
    const abort = () => request.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener("abort", abort);
    const timer = setTimeout(abort, WRITTEN_SUMMARY_TIMEOUT_MS);
    try {
        const res = await fetch(`${MOE_STATIC_BASE_URL}/data/masterdata_summary/${server}/${sha}.json`, { signal: request.signal });
        if (!res.ok) return null;
        const file = (await res.json()) as WrittenSummaryFile;
        const summary = file.summaries?.[locale];
        if (!summary) return null;
        const { generated_at: generatedAt, ...text } = summary;
        return { ...text, server, sha, locale, dataVersion: file.data_version ?? "", generatedAt, cached: true };
    } catch (error) {
        // Left for another update: that is no reason to ask elsewhere.
        if (signal?.aborted) throw error;
        return null;
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
    }
}

export async function fetchMasterdataSummary(
    server: MasterdataDiffServer,
    sha: string,
    locale: string,
    signal?: AbortSignal,
): Promise<MasterdataSummaryResponse> {
    const written = await fetchWrittenSummary(server, sha, locale, signal);
    if (written) return written;
    const qs = new URLSearchParams({ server, sha, locale });
    return fetchDiffJson<MasterdataSummaryResponse>(`/api/masterdata-diff/summary?${qs.toString()}`, signal);
}
