import React from "react";
import { cn } from "@/components/md3";
import {
    FANTASY_BUBBLE_LOGO_DARK_URL,
    FANTASY_BUBBLE_LOGO_URL,
    MOE_BRAND_FULL_DARK_URL,
    MOE_BRAND_FULL_URL,
    MOE_BRAND_WORDMARK_DARK_URL,
    MOE_BRAND_WORDMARK_URL,
} from "@/lib/assets";

/**
 * Colour brand logos with dark-theme variants generated offline (light text,
 * original colourful bubbles kept). Switching is pure CSS on <html data-theme>
 * so SSR and first paint never mismatch; `forceDark` is for surfaces that stay
 * dark in both themes (e.g. bg-inverse-surface cards).
 */
function ThemeImage({
    lightSrc,
    darkSrc,
    forceDark = false,
    className,
    alt = "",
    decorative = false,
}: {
    lightSrc: string;
    darkSrc: string;
    forceDark?: boolean;
    className?: string;
    alt?: string;
    decorative?: boolean;
}) {
    if (forceDark) {
        return (
            <img
                src={darkSrc}
                alt={alt}
                aria-hidden={decorative || undefined}
                decoding="async"
                className={cn("block w-auto object-contain", className)}
            />
        );
    }
    return (
        <>
            <img
                src={lightSrc}
                alt={alt}
                aria-hidden={decorative || undefined}
                decoding="async"
                className={cn("brand-logo-light block w-auto object-contain", className)}
            />
            <img
                src={darkSrc}
                alt=""
                aria-hidden="true"
                decoding="async"
                className={cn("brand-logo-dark hidden w-auto object-contain", className)}
            />
        </>
    );
}

export function BrandLogo({
    variant = "wordmark",
    className,
    forceDark = false,
    alt = "Moesekai",
}: {
    variant?: "wordmark" | "full";
    className?: string;
    forceDark?: boolean;
    alt?: string;
}) {
    const lightSrc = variant === "full" ? MOE_BRAND_FULL_URL : MOE_BRAND_WORDMARK_URL;
    const darkSrc = variant === "full" ? MOE_BRAND_FULL_DARK_URL : MOE_BRAND_WORDMARK_DARK_URL;
    return <ThemeImage lightSrc={lightSrc} darkSrc={darkSrc} forceDark={forceDark} className={className} alt={alt} />;
}

export function FantasyBubbleLogo({
    className,
    forceDark = false,
    alt = "Fantasy bubble",
}: {
    className?: string;
    forceDark?: boolean;
    alt?: string;
}) {
    return (
        <ThemeImage
            lightSrc={FANTASY_BUBBLE_LOGO_URL}
            darkSrc={FANTASY_BUBBLE_LOGO_DARK_URL}
            forceDark={forceDark}
            className={className}
            alt={alt}
        />
    );
}
