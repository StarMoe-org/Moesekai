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

/** Pictures that are not there, so scrolling back does not ask for them again. */
const missing = new Set<string>();

/**
 * A song's jacket, filling its box. Lists reach songs that the chosen server does not have yet;
 * their picture is on the Japanese one.
 */
export default function MusicJacket({ assetbundleName, iconSize = 40, alt, ...props }: Props) {
    const { assetSource } = useTheme();
    const urls = [assetSource, replaceAssetSourceRegion(assetSource, "jp")].map((source) => getMusicJacketUrl(assetbundleName, source));
    const [, countFailure] = useState(0);
    const url = urls.find((candidate) => !missing.has(candidate));
    if (!url) {
        return (
            <div className="absolute inset-0 flex items-center justify-center bg-surface-container-high text-on-surface-variant">
                <Icon path={mdMusicNote} size={iconSize} />
            </div>
        );
    }
    return <Image {...props} src={url} alt={alt} fill unoptimized onError={() => { missing.add(url); countFailure((count) => count + 1); }} />;
}
