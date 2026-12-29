import { Suspense } from "react";
import InformationClient from "./client";
import { withPageBreadcrumb } from "@/lib/seo-metadata";

const Page = withPageBreadcrumb("information", () => <Suspense><InformationClient /></Suspense>);

export const generateMetadata = Page.generateMetadata;
export default Page;
