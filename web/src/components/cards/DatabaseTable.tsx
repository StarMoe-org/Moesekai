"use client";
import type { ReactNode } from "react";
import Link from "@/components/LocalizedLink";
import { useI18n } from "@/contexts/I18nContext";

export interface DatabaseRow {
    id: number;
    href: string;
    thumbnail: ReactNode;
    name: ReactNode;
    details: ReactNode;
}

/** Below `sm` the number and the details move under the name: the table then fits without sideways scrolling. */
export default function DatabaseTable({ rows, thumbnailClassName = "h-12 w-18 sm:h-16 sm:w-24" }: { rows: DatabaseRow[]; thumbnailClassName?: string }) {
    const { t } = useI18n();
    return (
        <div className="overflow-x-auto rounded-md3-md border border-outline-variant bg-surface-container-low">
            <table className="w-full border-collapse text-left type-body-m text-on-surface sm:min-w-[640px]">
                <thead className="bg-surface-container-high type-label-l text-on-surface-variant max-sm:sr-only">
                    <tr>
                        <th scope="col" className="w-28 p-3"><span className="sr-only">{t("page.mysekai.detail.thumbnail")}</span></th>
                        <th scope="col" className="p-3 max-sm:hidden">ID</th>
                        <th scope="col" className="p-3">{t("common.field.name")}</th>
                        <th scope="col" className="p-3 max-sm:hidden">{t("common.field.description")}</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
                    {rows.map(row => <tr key={row.id} className="hover:bg-surface-container">
                        <td className="w-22 py-3 pl-3 pr-0 sm:w-28 sm:p-3"><div className={`relative overflow-hidden rounded-md3-sm ${thumbnailClassName}`}>{row.thumbnail}</div></td>
                        <td className="p-3 type-label-m font-mono text-on-surface-variant max-sm:hidden">{row.id}</td>
                        <th scope="row" className="p-3 font-normal">
                            <Link href={row.href} data-shortcut-item="true" className="state-layer focus-ring block rounded-md3-xs type-title-s text-primary sm:py-2">{row.name}</Link>
                            <div className="mt-1 flex flex-wrap items-baseline gap-x-2 type-body-s text-on-surface-variant sm:hidden">
                                <span className="type-label-s font-mono">#{row.id}</span>
                                {row.details}
                            </div>
                        </th>
                        <td className="p-3 type-body-s text-on-surface-variant max-sm:hidden">{row.details}</td>
                    </tr>)}
                </tbody>
            </table>
        </div>
    );
}
