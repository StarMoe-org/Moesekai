"use client";
import { useState } from "react";
import { CircularProgress, Icon } from "@/components/md3";
import { mdDownload } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { saveBlob } from "@/lib/imageActions";

/**
 * Saves a recording. The asset host sends it to be opened, not saved, and a link to another host
 * cannot ask for more: it would only open a bare player. Other clicks than the plain one keep the link.
 */
export default function AudioDownloadButton({ url, fileName, label }: { url: string; fileName: string; label: string }) {
    const { t } = useI18n();
    const [isBusy, setIsBusy] = useState(false);
    const save = async (event: React.MouseEvent) => {
        event.stopPropagation();
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (isBusy) return;
        setIsBusy(true);
        try {
            const response = await fetch(url);
            if (!response.ok) throw new Error(`Audio request failed: ${response.status}`);
            await saveBlob(await response.blob(), fileName);
        } catch (error) {
            console.error("Could not save the audio:", error);
            window.location.assign(url);
        } finally {
            setIsBusy(false);
        }
    };
    const name = isBusy ? t("common.imageActions.downloading") : label;
    return (
        <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            title={name}
            aria-label={name}
            aria-busy={isBusy}
            onClick={save}
            className="state-layer focus-ring flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-on-surface-variant"
        >
            {isBusy ? <CircularProgress size={20} strokeWidth={2} /> : <Icon path={mdDownload} size={20} />}
        </a>
    );
}
