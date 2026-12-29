"use client";
import React, { useEffect, useState } from "react";

/** The QR code of a link, drawn in the browser. Always dark on light, whatever the theme. */
export default function ShareQrCode({ url, alt, className = "" }: { url: string; alt: string; className?: string }) {
    const [code, setCode] = useState<{ url: string; image: string } | null>(null);

    useEffect(() => {
        let cancelled = false;
        if (!url) return;
        import("qrcode").then(({ default: QRCode }) => QRCode.toDataURL(url, { margin: 1, width: 240, errorCorrectionLevel: "M" })).then(
            (image) => {
                if (!cancelled) setCode({ url, image });
            },
            () => undefined,
        );
        return () => {
            cancelled = true;
        };
    }, [url]);

    return (
        <div data-theme="light" className={`rounded-md3-md bg-surface-container-lowest p-2 ${className}`}>
            {code?.url === url && <img src={code.image} alt={alt} className="h-full w-full" />}
        </div>
    );
}
