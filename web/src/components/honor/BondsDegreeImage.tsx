"use client";
import React, { useState, useEffect, useId } from "react";
import { IBondsHonor, IGameCharaUnit } from "@/types/honor";
import { resolveBondsHonorArt } from "@/lib/honor-art";
import { AssetSourceType } from "@/contexts/ThemeContext";

interface LoadedImage {
    url: string;
    width: number;
    height: number;
}

/** The first of `urls` that loads, with its natural size; later URLs are fallbacks for missing ones. */
function useFirstLoadedImage(urls: readonly string[]): LoadedImage | null {
    const key = urls.join("\n");
    const [loaded, setLoaded] = useState<(LoadedImage & { key: string }) | null>(null);

    useEffect(() => {
        if (!key) return;
        const candidates = key.split("\n");
        let cancelled = false;
        const img = new Image();
        const tryAt = (index: number) => {
            if (cancelled || index >= candidates.length) return;
            img.onload = () => {
                if (!cancelled) setLoaded({ key, url: candidates[index], width: img.naturalWidth, height: img.naturalHeight });
            };
            img.onerror = () => tryAt(index + 1);
            img.src = candidates[index];
        };
        tryAt(0);
        return () => { cancelled = true; img.onload = null; img.onerror = null; };
    }, [key]);

    return key && loaded?.key === key ? loaded : null;
}

interface BondsDegreeImageProps {
    bondsHonor: IBondsHonor;
    gameCharaUnits: IGameCharaUnit[];
    bondsHonorWordAssetbundleName?: string;
    viewType?: "normal" | "reverse";
    honorLevel?: number;
    sub?: boolean;
    source?: AssetSourceType;
    className?: string;
}

/**
 * A bonds honor as SVG. Which art the badge is drawn from — the two units and their order, the
 * word (main slot only, with its rarity fallback), the pattern, the frame and the level stars — is
 * decided by `resolveBondsHonorArt()` in `lib/honor-art.ts`, the same helper the player-frame canvas
 * composes from, so this renderer and the preview cannot drift apart.
 */
export default function BondsDegreeImage({
    bondsHonor,
    gameCharaUnits,
    bondsHonorWordAssetbundleName,
    viewType = "normal",
    honorLevel,
    sub = false,
    source = "main-jp",
    className,
}: BondsDegreeImageProps) {
    const rawId = useId();
    const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
    const roundedMaskId = `bonds-rounded-${bondsHonor.id}-${sub ? "s" : "m"}-${uid}`;
    const leftClipId = `bonds-left-clip-${bondsHonor.id}-${uid}`;
    const rightClipId = `bonds-right-clip-${bondsHonor.id}-${uid}`;

    const spec = resolveBondsHonorArt({
        honor: bondsHonor,
        units: gameCharaUnits,
        word: bondsHonorWordAssetbundleName ? { id: 0, assetbundleName: bondsHonorWordAssetbundleName } : null,
        viewType,
        level: honorLevel ?? null,
        sub,
        sources: [source],
    });

    // Hooks stay unconditional: a missing unit row makes `spec` null, but every candidate list is
    // simply empty then.
    const pattern = useFirstLoadedImage(spec?.patternUrls ?? []);
    const sdLeft = useFirstLoadedImage(spec?.leftCharacterUrls ?? []);
    const sdRight = useFirstLoadedImage(spec?.rightCharacterUrls ?? []);
    const frame = useFirstLoadedImage(spec?.frameUrls ?? []);
    const word = useFirstLoadedImage(spec?.wordUrls ?? []);
    const levelIcon = useFirstLoadedImage(spec?.levelIconUrls ?? []);
    const levelIconSix = useFirstLoadedImage(spec?.levelIconSixUrls ?? []);

    if (!spec) return null;

    const { layout } = spec;
    const { width, height } = layout;
    const { leftBackground, leftCharacter, rightCharacter, leftCharacterClip, rightCharacterClip } = layout;

    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox={`0 0 ${width} ${height}`}
            className={className}
            style={{ width: "100%", height: "auto" }}
        >
            <defs>
                <mask id={roundedMaskId}>
                    <rect x="10" y="0" height={height} width={width - 20} rx={40} fill="white" />
                </mask>
                {leftCharacterClip && (
                    <clipPath id={leftClipId}>
                        <rect {...leftCharacterClip} />
                    </clipPath>
                )}
                {rightCharacterClip && (
                    <clipPath id={rightClipId}>
                        <rect {...rightCharacterClip} />
                    </clipPath>
                )}
            </defs>

            {/* Badge content, clipped to the badge outline */}
            <g mask={`url(#${roundedMaskId})`}>
                {/* Right colour fills the badge; the left colour overlaps it past the middle */}
                {spec.rightColor && <rect x="0" y="0" height={height} width={width} fill={spec.rightColor} />}
                {spec.leftColor && <rect {...leftBackground} fill={spec.leftColor} />}
                {/* Inner ring and shapes; a plain ring until the sprite is in */}
                {pattern ? (
                    <image href={pattern.url} x="0" y="0" height={height} width={width} />
                ) : (
                    <rect
                        x="16" y="6"
                        height={68}
                        width={width - 32}
                        rx={34}
                        stroke="white"
                        strokeWidth={8}
                        fillOpacity={0}
                    />
                )}
                {/* Character SDs: the right one is drawn over the left one */}
                {sdLeft && (
                    <image
                        href={sdLeft.url}
                        {...leftCharacter}
                        clipPath={leftCharacterClip ? `url(#${leftClipId})` : undefined}
                    />
                )}
                {sdRight && (
                    <image
                        href={sdRight.url}
                        {...rightCharacter}
                        clipPath={rightCharacterClip ? `url(#${rightClipId})` : undefined}
                    />
                )}
            </g>

            {/* Frame overlay */}
            {frame && <image href={frame.url} x="0" y="0" height={height} width={width} />}
            {/* Word (main slot only; the resolver leaves this empty for a sub badge) */}
            {word && (
                <image
                    href={word.url}
                    x={(width - word.width) / 2}
                    y={(height - word.height) / 2}
                    width={word.width}
                    height={word.height}
                />
            )}
            {/* Level icons (1-5) */}
            {levelIcon && spec.levelCount > 0 && Array.from({ length: spec.levelCount }).map((_, idx) => (
                <image key={`lv${idx}`} href={levelIcon.url} {...layout.levelIcon(idx)} />
            ))}
            {/* Level icons (6+) */}
            {levelIconSix && spec.levelSixCount > 0 && Array.from({ length: spec.levelSixCount }).map((_, idx) => (
                <image key={`lv6_${idx}`} href={levelIconSix.url} {...layout.levelIcon(idx)} />
            ))}
        </svg>
    );
}
