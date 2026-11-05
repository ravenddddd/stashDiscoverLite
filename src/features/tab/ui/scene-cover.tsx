/**
 * The card cover, with the same fallback chain the DOM builder used.
 *
 * A risky first image (animated, or on another host than the rest) is shown
 * only after a background probe confirms it, so the card first paints a static
 * image instead of a blank frame. Images that failed are remembered for a
 * while and skipped; a slow host keeps its static image and is not remembered
 * as a failure.
 */
import { probeUrl } from "@/lib/image-probe";
import {
  IMG_FAIL_RETRY,
  clearImgFail,
  imgFailMap,
  imgFailTs,
  markImgFailed,
  riskyFirst,
} from "@/stores/image-fail";
import { React } from "@/ui/react";

export interface CoverItem {
  images?: Array<{ url?: string }>;
  scene?: { title?: string; code?: string };
}

interface CoverPlan {
  candidates: string[];
  index: number;
  fallback: string;
  risky: string;
  cancelled: boolean;
}

function planCover(item: CoverItem): CoverPlan {
  const list = (item.images ?? [])
    .map((image) => image?.url ?? "")
    .filter(Boolean);

  // A first image on another host (or animated) is risky: it can fail and
  // leave the cover blank for a moment. Clear a stale failure so it is probed
  // again after the retry window.
  let risky = list.length && riskyFirst(list) ? (list[0] as string) : "";
  const riskTs = risky ? imgFailTs(risky) : 0;
  if (risky && riskTs && Date.now() - riskTs < IMG_FAIL_RETRY) risky = "";

  const rest = list.slice(risky ? 1 : 0);
  const failMap = imgFailMap();
  const now = Date.now();
  const candidates = rest.filter((url) => {
    const failedAt = failMap[url];
    return !(failedAt && now - failedAt < IMG_FAIL_RETRY);
  });

  return {
    candidates,
    index: candidates.length ? 1 : 0,
    fallback: candidates[0] ?? "",
    risky,
    cancelled: false,
  };
}

export function SceneCover(props: { item: unknown }): unknown {
  const item = props.item as CoverItem;
  const planRef = React.useRef<CoverPlan | null>(null);
  const [src, setSrc] = React.useState("");
  const [hidden, setHidden] = React.useState(false);

  React.useEffect(() => {
    const plan = planCover(item);
    planRef.current = plan;
    setHidden(false);
    setSrc(plan.fallback);

    if (!plan.risky) return;
    probeUrl(plan.risky, 15_000).then((status) => {
      if (plan.cancelled) return;
      if (status === "error") {
        markImgFailed(plan.risky);
        return;
      }
      if (status !== "ok") return;
      clearImgFail(plan.risky);
      setSrc(plan.risky);
    });
    return () => {
      plan.cancelled = true;
    };
  }, [props.item]);

  const hasImages = (item.images ?? []).length > 0;
  if (!hasImages) return null;

  function onError(): void {
    const plan = planRef.current;
    if (!plan) return;
    markImgFailed(src);

    if (src === plan.risky && plan.fallback) {
      plan.risky = "";
      setSrc(plan.fallback);
      return;
    }
    while (plan.index < plan.candidates.length) {
      const next = plan.candidates[plan.index++];
      if (!next) continue;
      plan.fallback = next;
      setSrc(next);
      return;
    }
    setHidden(true);
  }

  return (
    <img
      className="scene-card-preview-image"
      loading="lazy"
      alt={item.scene?.title || item.scene?.code || ""}
      src={src}
      onError={onError}
      style={hidden || !src ? { visibility: "hidden" } : undefined}
    />
  );
}
