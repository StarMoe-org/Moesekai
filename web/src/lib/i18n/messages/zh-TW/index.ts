import { assetGuideMessages } from "./assetGuide";
import { accountMessages } from "./account";
import { backgroundsMessages } from "./backgrounds";
import { chibiMessages } from "./chibi";
import { costume3dMessages } from "./costume3d";
import { honorMakerMessages } from "./honorMaker";
import { mvMessages } from "./mv";
import { mysekaiWorkspaceMessages } from "./mysekai-workspace";
import { storyMakerMessages } from "@moesekai/story-editor/messages/zh-TW";
import type { MessageTree } from "../types";
import { zhTWCommon } from "./common";
import { zhTWPagePrimary } from "./page-primary";
import {
    zhTWPageSecondaryA,
    zhTWStoryMakerAudioUpload,
    zhTWStoryMakerSafariNote, zhTWStoryMakerCommunityPlayer,
    zhTWStoryMakerDesktopGuide,
    zhTWStoryMakerFork,
} from "./page-secondary-a";
import { zhTWPageSecondaryB } from "./page-secondary-b";
import {
    zhTWLayout,
    zhTWSearch,
    zhTWSettings,
    zhTWShortcuts,
} from "./shell";

export const zhTWMessages = {
    common: zhTWCommon,
    layout: zhTWLayout,
    search: zhTWSearch,
    settings: zhTWSettings,
    shortcuts: zhTWShortcuts,
    page: {
        mysekaiWorkspace: mysekaiWorkspaceMessages,
        chibi: chibiMessages,
        backgrounds: backgroundsMessages,
        costume3d: costume3dMessages,
        honorMaker: honorMakerMessages,
        mv: mvMessages,
        storyMaker: {
            ...storyMakerMessages,
            audioUpload: {
                ...storyMakerMessages.audioUpload,
                ...zhTWStoryMakerAudioUpload,
            },
            fork: zhTWStoryMakerFork,
            safariNote: zhTWStoryMakerSafariNote,
            communityPlayer: zhTWStoryMakerCommunityPlayer,
            desktopGuide: zhTWStoryMakerDesktopGuide,
        },
        account: accountMessages,
        assetGuide: assetGuideMessages,
        ...zhTWPagePrimary,
        ...zhTWPageSecondaryA,
        ...zhTWPageSecondaryB,
    },
} as const satisfies MessageTree;
