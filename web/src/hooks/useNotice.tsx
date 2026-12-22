"use client";
import { useCallback, useState } from "react";
import { Snackbar } from "@/components/md3";
import { useI18n } from "@/contexts/I18nContext";

interface Notice {
    message: string;
    duration?: number;
}

/** Short messages at the foot of the page, in place of `alert()`. Render `notice` once. */
export function useNotice() {
    const { t } = useI18n();
    const [current, setCurrent] = useState<Notice | null>(null);
    const close = useCallback(() => setCurrent(null), []);
    const notify = useCallback((message: string) => setCurrent({ message }), []);

    /** Copies a link. A browser that refuses gets the link itself, to copy by hand. */
    const copyLink = useCallback((link: string, copied: string, text = link) => {
        const failed = () => setCurrent({ message: t("common.action.copyLinkFailed", { link }), duration: 20_000 });
        if (!navigator.clipboard) return failed();
        navigator.clipboard.writeText(text).then(() => setCurrent({ message: copied }), failed);
    }, [t]);

    const notice = (
        <Snackbar
            open={current !== null}
            message={<span className="select-text break-all">{current?.message}</span>}
            duration={current?.duration}
            onClose={close}
        />
    );
    return { notify, copyLink, notice };
}
