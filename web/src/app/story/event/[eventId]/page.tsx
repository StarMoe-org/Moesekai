import StoryEventDetailClient from "./client";
import { BILIBILI_EVENTS_JSON_URL } from "@/lib/fetch";
import { getLocaleRouteConfig } from "@/lib/locale-routing";
import { getStoryEventPreview } from "@/lib/metadata";
import { getRequestSeoLocale, getSeoRouteLocale } from "@/lib/seo-metadata";
import { defineStoryEventGroupPage } from "@/lib/seo-story-metadata";
import { getStoryEventDetailUrl } from "@/lib/story-event-detail";

async function StoryEventDetail({ params }: { params?: Promise<{ eventId: string }> }) {
  const eventId = Number((await params)?.eventId);
  const { defaultServer, defaultAssetSource } = getLocaleRouteConfig(getSeoRouteLocale(await getRequestSeoLocale()));
  return (
    <>
      {/* The same for every reader, from a host that is slow to connect to: asked for along with the scripts. */}
      {Number.isInteger(eventId) && <link rel="preload" as="fetch" crossOrigin="anonymous" href={getStoryEventDetailUrl(eventId)} />}
      <link rel="preload" as="fetch" crossOrigin="anonymous" href={BILIBILI_EVENTS_JSON_URL} />
      <StoryEventDetailClient preview={getStoryEventPreview(eventId, defaultServer)} previewAssetSource={defaultAssetSource} />
    </>
  );
}

const Page = defineStoryEventGroupPage(({ params }) => <StoryEventDetail params={params} />);

export const generateMetadata = Page.generateMetadata;
export default Page;
