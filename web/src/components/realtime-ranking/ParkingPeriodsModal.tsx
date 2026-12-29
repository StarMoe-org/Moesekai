"use client";

import Modal from "@/components/common/Modal";
import { Icon } from "@/components/md3";
import { mdLocalParking } from "@/components/md3/icons";
import { useI18n } from "@/contexts/I18nContext";
import { formatParkingDuration, parkingSeconds } from "@/lib/realtime-ranking-parking";
import { ChurnEntryV2 } from "@/types/realtime-ranking-next";

interface ParkingPeriodsModalProps {
    userId: string | null;
    churnEntry?: ChurnEntryV2 | null;
    /** Time of the data, up to which an ongoing period is counted. */
    updatedAt: number;
    onClose: () => void;
}

export default function ParkingPeriodsModal({ userId, churnEntry, updatedAt, onClose }: ParkingPeriodsModalProps) {
    const { t, formatDate } = useI18n();
    const playerName = churnEntry?.name ?? t("page.realtimeRanking.churn.playerFallback", { id: userId ?? "" });
    const periods = [...(churnEntry?.parking_periods ?? [])].reverse();
    const formatTime = (ms: number) => formatDate(ms, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

    return (
        <Modal
            isOpen={!!userId}
            onClose={onClose}
            title={t("page.realtimeRanking.churn.parkingTitle", { player: playerName })}
            size="md"
        >
            {periods.length === 0 ? (
                <div className="py-8 text-center text-on-surface-variant">
                    <Icon path={mdLocalParking} size={32} className="mx-auto mb-2" />
                    <p className="text-sm font-medium">{t("page.realtimeRanking.churn.noParking")}</p>
                </div>
            ) : (
                <div className="space-y-3">
                    {periods.map((period, index) => (
                        <div
                            key={period.start_time}
                            className={`flex items-center gap-3 rounded-md3-md p-3 ${
                                period.ongoing
                                    ? "bg-primary-container text-on-primary-container"
                                    : "bg-surface-container text-on-surface"
                            }`}
                        >
                            {/* Counted from the first one; the latest is on top. */}
                            <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full type-label-m tabular-nums ${
                                period.ongoing
                                    ? "bg-primary text-on-primary"
                                    : "bg-surface-container-high text-on-surface-variant"
                            }`}>
                                {periods.length - index}
                            </div>

                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-2 type-body-s tabular-nums">
                                    <span>{formatTime(period.start_time)}</span>
                                    <span aria-hidden>→</span>
                                    <span>{period.end_time != null ? formatTime(period.end_time) : t("page.realtimeRanking.churn.ongoing")}</span>
                                </div>
                                <div className={`mt-0.5 type-label-s tabular-nums ${period.ongoing ? "" : "text-on-surface-variant"}`}>
                                    {t("page.realtimeRanking.churn.duration", { duration: formatParkingDuration(parkingSeconds(period, updatedAt)) })}
                                </div>
                            </div>

                            {period.ongoing && (
                                <span className="shrink-0 rounded-md3-sm bg-primary px-2 py-0.5 type-label-s text-on-primary">
                                    {t("page.realtimeRanking.churn.activeParking")}
                                </span>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </Modal>
    );
}
