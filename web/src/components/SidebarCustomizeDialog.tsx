"use client";
import React, { useMemo, useState, useSyncExternalStore } from "react";
import { Button, Chip, Dialog } from "@/components/md3";
import ReorderList from "@/components/common/ReorderList";
import { navigationGroups, SIDEBAR_GROUP_LABEL_KEYS } from "@/components/navigation-groups";
import { useI18n } from "@/contexts/I18nContext";
import { NAV_ITEM_LABEL_KEYS } from "@/lib/navigation";
import { moveListItem, sameOrder } from "@/lib/ordered-preferences";
import {
    applySidebarOrder,
    getServerSidebarOrder,
    readSidebarOrder,
    subscribeSidebarOrder,
    writeSidebarOrder,
    type SidebarOrder,
} from "@/lib/sidebar-order";

const DEFAULT_GROUP_IDS = navigationGroups.map((group) => group.id);

/** Keep only the parts that differ from the default, so untouched groups pick up later default changes. */
function saveOrder(next: SidebarOrder) {
    const groups = next.groups && !sameOrder(next.groups, DEFAULT_GROUP_IDS) ? next.groups : undefined;
    const items = Object.fromEntries(
        Object.entries(next.items ?? {}).filter(([groupId, ids]) => {
            const defaults = navigationGroups.find((group) => group.id === groupId)?.items.map((item) => item.id) ?? [];
            return !sameOrder(ids, defaults);
        }),
    );
    writeSidebarOrder({
        ...(groups ? { groups } : {}),
        ...(Object.keys(items).length ? { items } : {}),
    });
}

interface SidebarCustomizeDialogProps {
    isOpen: boolean;
    onClose: () => void;
}

/** Reorder the navigation drawer's groups and the pages inside each group. Changes apply at once. */
export default function SidebarCustomizeDialog({ isOpen, onClose }: SidebarCustomizeDialogProps) {
    const { t } = useI18n();
    const order = useSyncExternalStore(subscribeSidebarOrder, readSidebarOrder, getServerSidebarOrder);
    const groups = useMemo(() => applySidebarOrder(navigationGroups, order), [order]);
    // Fixed once chosen, so moving groups above does not switch the page list below.
    const [selectedGroupId, setSelectedGroupId] = useState<string | undefined>(() => groups[0]?.id);
    const selectedGroup = groups.find((group) => group.id === selectedGroupId) ?? groups[0];
    const groupLabel = (id: string) => t(SIDEBAR_GROUP_LABEL_KEYS[id] ?? id);

    const moveGroup = (index: number, offset: -1 | 1) => {
        saveOrder({ ...order, groups: moveListItem(groups.map((group) => group.id), index, offset) });
    };
    const moveItem = (index: number, offset: -1 | 1) => {
        if (!selectedGroup) return;
        saveOrder({
            ...order,
            items: { ...order.items, [selectedGroup.id]: moveListItem(selectedGroup.items.map((item) => item.id), index, offset) },
        });
    };

    return (
        <Dialog
            isOpen={isOpen}
            onClose={onClose}
            title={t("settings.sidebarOrder.title")}
            size="sm"
            syncHistory={false}
            actions={
                <>
                    <Button variant="text" onClick={() => writeSidebarOrder({})}>
                        {t("settings.sidebarOrder.reset")}
                    </Button>
                    <Button variant="filled" onClick={onClose}>
                        {t("common.action.close")}
                    </Button>
                </>
            }
        >
            <p className="mb-4 type-body-m text-on-surface-variant">{t("settings.sidebarOrder.description")}</p>

            <h3 className="mb-2 type-title-s text-primary">{t("settings.sidebarOrder.groups")}</h3>
            <ReorderList
                items={groups.map((group) => ({ id: group.id, label: groupLabel(group.id) }))}
                onMove={moveGroup}
            />

            <h3 className="mb-2 mt-6 type-title-s text-primary">{t("settings.sidebarOrder.items")}</h3>
            <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label={t("settings.sidebarOrder.items")}>
                {groups.map((group) => (
                    <Chip
                        key={group.id}
                        variant="filter"
                        selected={group.id === selectedGroup?.id}
                        showCheckmark={false}
                        onClick={() => setSelectedGroupId(group.id)}
                    >
                        {groupLabel(group.id)}
                    </Chip>
                ))}
            </div>
            {selectedGroup && (
                <ReorderList
                    items={selectedGroup.items.map((item) => ({
                        id: item.id,
                        label: t(NAV_ITEM_LABEL_KEYS[item.href] ?? item.id),
                        icon: item.icon,
                    }))}
                    onMove={moveItem}
                />
            )}
        </Dialog>
    );
}
