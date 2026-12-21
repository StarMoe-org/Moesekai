"use client";

import Link, { type LinkProps } from "next/link";
import type { AnchorHTMLAttributes } from "react";

import { useI18n } from "@/contexts/I18nContext";
import { localizePath } from "@/lib/localized-path";
import { startNavigation } from "@/lib/nav-pending";

type LocalizedLinkProps = LinkProps
    & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof LinkProps>
    & { children?: React.ReactNode };

export default function LocalizedLink({ href, onNavigate, ...props }: LocalizedLinkProps) {
    const { routeLocale } = useI18n();
    const localizedHref = typeof href === "string"
        ? localizePath(href, routeLocale)
        : { ...href, pathname: href.pathname ? localizePath(String(href.pathname), routeLocale) : href.pathname };

    return (
        <Link
            href={localizedHref}
            {...props}
            // Runs for client-side navigations only, not for a new tab or a download.
            onNavigate={(event) => {
                let cancelled = false;
                onNavigate?.({ preventDefault: () => { cancelled = true; event.preventDefault(); } });
                if (!cancelled) startNavigation(typeof localizedHref === "string" ? localizedHref : localizedHref.pathname ?? "/");
            }}
        />
    );
}
