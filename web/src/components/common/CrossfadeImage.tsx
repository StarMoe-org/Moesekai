"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import { LoadingIndicator, cn } from "@/components/md3";

interface Layer {
    src: string;
    loaded: boolean;
}

/** Longer than the fade below: the picture underneath goes once it is covered. */
const COVERED_AFTER_MS = 260;

/**
 * A picture whose address changes, filling its box: the one before stays until the new one is
 * here, and that fades in over it. For pictures of one shape; a see-through one would show both.
 */
export default function CrossfadeImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
    const [layers, setLayers] = useState<Layer[]>([{ src, loaded: false }]);
    const top = layers[layers.length - 1];
    if (top.src !== src) {
        const known = layers.find((layer) => layer.src === src);
        setLayers([...layers.filter((layer) => layer.loaded && layer !== known).slice(-1), known ?? { src, loaded: false }]);
    }
    const isCovering = layers.length > 1 && top.loaded;
    useEffect(() => {
        if (!isCovering) return;
        const timer = window.setTimeout(() => setLayers((current) => current.slice(-1)), COVERED_AFTER_MS);
        return () => window.clearTimeout(timer);
    }, [isCovering, src]);
    const settle = (loadedSrc: string) =>
        setLayers((current) => current.map((layer) => (layer.src === loadedSrc ? { ...layer, loaded: true } : layer)));

    return (
        <>
            {layers.map((layer, index) => (
                <Image
                    key={layer.src}
                    src={layer.src}
                    alt={index === layers.length - 1 ? alt : ""}
                    fill
                    unoptimized
                    priority
                    onLoad={() => settle(layer.src)}
                    onError={() => settle(layer.src)}
                    className={cn(
                        "transition-opacity duration-200 ease-md3-standard motion-reduce:transition-none",
                        index > 0 && !layer.loaded && "opacity-0",
                        className,
                    )}
                />
            ))}
            {/* Only a wait that can be felt. */}
            {!top.loaded && (
                <span className="absolute inset-0 flex items-center justify-center transition-opacity delay-300 starting:opacity-0">
                    <LoadingIndicator size={32} />
                </span>
            )}
        </>
    );
}
