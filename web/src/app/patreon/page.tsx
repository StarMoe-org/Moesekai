import SupportClient from "./client";
import { pageMetadata } from "@/lib/seo-metadata";

export const generateMetadata = pageMetadata("patreon");

export default function PatreonPage() {
    return <SupportClient />;
}
