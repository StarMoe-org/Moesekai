"use client";

import MainLayout from "@/components/MainLayout";
import Link from "@/components/LocalizedLink";
import { useI18n } from "@/contexts/I18nContext";
import { Icon } from "@/components/md3";
import { mdHome } from "@/components/md3/icons";

export default function NotFound() {
    const { t } = useI18n();
    return (
        <MainLayout>
            <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-4 py-12 text-center sm:px-6">
                <p className="type-label-l text-primary">404</p>
                <h1 className="mt-3 type-headline-m text-on-surface">{t("common.errorBoundary.notFoundTitle")}</h1>
                <p className="mt-2 type-body-l text-on-surface-variant">{t("common.errorBoundary.notFoundDescription")}</p>
                <Link
                    href="/"
                    className="state-layer focus-ring mt-7 inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 type-label-l text-on-primary"
                >
                    <Icon path={mdHome} size={20} />
                    {t("common.errorBoundary.backHome")}
                </Link>
            </div>
        </MainLayout>
    );
}
