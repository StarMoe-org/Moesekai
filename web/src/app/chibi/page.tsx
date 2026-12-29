import ChibiClient from "./client";
import { withPageBreadcrumb } from "@/lib/seo-metadata";

const Page = withPageBreadcrumb("chibi", () => <ChibiClient />);

export const generateMetadata = Page.generateMetadata;
export default Page;
