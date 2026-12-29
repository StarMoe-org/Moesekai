import MvClient from "./client";
import { pageMetadata } from "@/lib/seo-metadata";

export const generateMetadata = pageMetadata("mv");

export default function MvPage() {
    return <MvClient />;
}
