"use client";

// Rendered through next/dynamic by I18nProvider for the request's locale only,
// so the server emits a preload for this catalog's chunk and no other.
import { registerCatalog } from "@/lib/i18n/catalog";
import { enUSMessages } from "@/lib/i18n/messages/en-US";

registerCatalog("en-US", enUSMessages);

export default function PreloadEnUSCatalog() {
    return null;
}
