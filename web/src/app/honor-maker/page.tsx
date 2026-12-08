import HonorMakerClient from "./client";
import { pageMetadata } from "@/lib/seo-metadata";

export const generateMetadata = pageMetadata("honor_maker");

export default function HonorMakerPage() {
    return <HonorMakerClient />;
}
