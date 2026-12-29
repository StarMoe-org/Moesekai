import BackgroundsClient from "./client";
import { withPageBreadcrumb } from "@/lib/seo-metadata";

const Page = withPageBreadcrumb("backgrounds", () => <BackgroundsClient />);

export const generateMetadata = Page.generateMetadata;
export default Page;
