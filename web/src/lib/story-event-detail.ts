import { MOE_STATIC_BASE_URL } from "@/lib/assets";

/** What the server that renders the page knows of an event story: enough to show it before any data is fetched. */
export interface StoryEventPreview {
    name: string;
    /** The Japanese name. */
    originalName: string;
    asset: string;
    episodes: { no: number; title: string }[];
}

/** The summaries of an event story and its chapters. */
export function getStoryEventDetailUrl(eventId: number): string {
    return `${MOE_STATIC_BASE_URL}/story/detail/event_${String(eventId).padStart(3, "0")}.json`;
}
