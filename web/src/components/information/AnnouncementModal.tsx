"use client";
import { useState } from "react";
import Modal from "@/components/common/Modal";
import { LoadingIndicator } from "@/components/md3";
import { useI18n } from "@/contexts/I18nContext";
import { useTranslation } from "@/contexts/TranslationContext";
import { resolveInformationPath, type InformationItem, type InformationServer } from "@/lib/information";

/** An announcement's own page in a dialog; on a phone it has the whole screen below the title. */
export default function AnnouncementModal({ item, server, onClose }: {
    item: InformationItem | null;
    server: InformationServer;
    onClose: () => void;
}) {
    const { t } = useI18n();
    const { t: translateGameData } = useTranslation();
    const [loadedFrameUrl, setLoadedFrameUrl] = useState<string | null>(null);
    const frameUrl = item ? resolveInformationPath(server, item) : "";
    const isFrameLoaded = frameUrl !== "" && loadedFrameUrl === frameUrl;
    const translatedTitle = item ? translateGameData("information", "title", item.title) : null;
    const modalTitle = item
        ? translatedTitle ? `${item.title} / ${translatedTitle}` : item.title
        : t("page.information.latestAnnouncements");

    return (
        <Modal isOpen={!!item} onClose={onClose} title={modalTitle} size="xl" bodyClassName="max-sm:flex max-sm:flex-col max-sm:p-0 short:flex short:flex-col short:p-0">
            {frameUrl ? (
                <div className="relative h-[72vh] min-h-[28rem] overflow-hidden rounded-md3-lg border border-outline-variant bg-surface-container-lowest max-sm:h-auto max-sm:min-h-0 max-sm:flex-1 max-sm:rounded-none max-sm:border-x-0 max-sm:border-b-0 short:h-auto short:min-h-0 short:flex-1 short:rounded-none short:border-x-0 short:border-b-0">
                    {!isFrameLoaded && (
                        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-surface-container-lowest type-body-m text-on-surface-variant">
                            <LoadingIndicator size={40} />
                            <span>{t("page.information.loadingAnnouncement")}</span>
                        </div>
                    )}
                    <iframe
                        key={frameUrl}
                        src={frameUrl}
                        title={modalTitle}
                        // the game's own page, which brings a white ground of its own
                        className="h-full w-full bg-white"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onLoad={() => setLoadedFrameUrl(frameUrl)}
                    />
                </div>
            ) : (
                <div className="rounded-md3-lg border border-dashed border-outline-variant bg-surface-container p-8 text-center type-body-m text-on-surface-variant max-sm:m-6">
                    {t("page.information.emptyAnnouncementUrl")}
                </div>
            )}
        </Modal>
    );
}
