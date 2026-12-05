// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter cannot see.
/**
 * The three caches in one card, one tab each.
 *
 * The pools answer the same questions (what is stored, against which budget,
 * what moved in the last day) and used to be three cards of identical shape,
 * which read as one long wall. The tab strip keeps them apart without
 * repeating the frame; the refresh button belongs to the card, and the tab
 * that is showing re-reads when it is pressed.
 *
 * Only the visible pool is mounted (`mountOnEnter`/`unmountOnExit`), so
 * opening the page costs one ledger read, and switching tabs costs one more.
 */
import { t } from "@/lib/i18n";
import { Tab, Tabs } from "@/native/stash";
import { React } from "@/ui/react";
import { ImageCacheBody } from "./image-cache-stats";
import { MediaCachePool } from "./media-cache";
import { SettingSection } from "../fields/setting-section";
import { StatsRefresh } from "../fields/stat-tile";

type CacheTab = "images" | "shots" | "trailers";

export function CacheSection(): unknown {
  const [tab, setTab] = React.useState<CacheTab>("images");
  const [tick, setTick] = React.useState(0);
  const refresh = (): void => setTick((value) => value + 1);

  return (
    <SettingSection
      heading={t("sdl.settings.section.cache")}
      action={
        <StatsRefresh
          label={t("sdl.settings.general.refresh")}
          onClick={refresh}
        />
      }
    >
      <Tabs
        id="sdl-cache-tabs"
        className="sdl-cache-tabs"
        activeKey={tab}
        onSelect={(key: string) => setTab(key as CacheTab)}
        mountOnEnter
        unmountOnExit
      >
        <Tab eventKey="images" title={t("sdl.settings.cache.images.heading")}>
          <ImageCacheBody tick={tick} refresh={refresh} />
        </Tab>
        <Tab eventKey="shots" title={t("sdl.settings.cache.shotsHeading")}>
          <MediaCachePool pool="shots" tick={tick} refresh={refresh} />
        </Tab>
        <Tab
          eventKey="trailers"
          title={t("sdl.settings.cache.trailersHeading")}
        >
          <MediaCachePool pool="trailers" tick={tick} refresh={refresh} />
        </Tab>
      </Tabs>
    </SettingSection>
  );
}
