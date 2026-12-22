"use client";
import { useState } from "react";
import Image, { type ImageProps } from "next/image";
import { Icon } from "@/components/md3";
import { mdMusicNote } from "@/components/md3/icons";
import { replaceAssetSourceRegion, useTheme } from "@/contexts/ThemeContext";
import { getMusicJacketUrl } from "@/lib/assets";

type Props = Omit<ImageProps, "src" | "onError" | "fill" | "unoptimized"> & {
    assetbundleName: string;
    /** Size of the note shown when there is no picture at all. */
    iconSize?: number;
};

/** Pictures that the chosen server does not have, so scrolling back does not ask it again. */
const missing = new Set<string>();

/**
 * A song's jacket, filling its box. Lists reach songs that the chosen server does not have yet;
 * their picture is on the Japanese one.
 */
export default function MusicJacket({ assetbundleName, iconSize = 40, alt, ...props }: Props) {
    const { assetSource } = useTheme();
    const urls = [...new Set([assetSource, replaceAssetSourceRegion(assetSource, "jp")].map((source) => getMusicJacketUrl(assetbundleName, source)))];
    // The last address has no other to fall back on, and may only have failed for the moment: tried again next time.
    const [failed, setFailed] = useState<string | null>(null);
    const url = urls.find((candidate) => candidate !== failed && !missing.has(candidate));
    if (!url) {
        return (
            <div className="absolute inset-0 flex items-center justify-center bg-surface-container-high text-on-surface-variant">
                <Icon path={mdMusicNote} size={iconSize} />
            </div>
        );
    }
    return <Image {...props} src={url} alt={alt} fill unoptimized onError={() => { if (url !== urls[urls.length - 1]) missing.add(url); setFailed(url); }} />;
}
