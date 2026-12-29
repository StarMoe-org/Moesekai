"use client";

// Rendered through next/dynamic by I18nProvider for the request's locale only,
// so the server emits a preload for this catalog's chunk and no other.
import { registerCatalog } from "@/lib/i18n/catalog";
import { koKRMessages } from "@/lib/i18n/messages/ko-KR";

registerCatalog("ko-KR", koKRMessages);

export default function PreloadKoKRCatalog() {
    return null;
}
