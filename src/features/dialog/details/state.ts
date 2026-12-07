/**
 * The metadata block's subject and its controller channel.
 *
 * The controller publishes the scene and its detail as they arrive; the block
 * reads them through the store, and performer cards open their page through
 * the registered handler. The revision counter is what makes a republish
 * visible even when the detail answer reuses the same objects.
 */
import { create } from "zustand";
import {
  type EntityKind,
  type EntityState,
  entityStateKey,
} from "@/features/entity/state/api";
import type { SceneUrlEntry } from "./link-groups";

export interface DetailPerformer {
  id?: string | number;
  name?: string | null;
  gender?: string | null;
  birth_date?: string | null;
  country?: string | null;
  images?: Array<{ url?: string | null }> | null;
  /** Set when the box performer is linked to a local library performer. */
  localId?: string;
  /** The local record's subscribed/ignored state, when it has one. */
  state?: EntityState | null;
}

/**
 * One entity's state out of the shared map, by local id.
 *
 * The dialog's entities are identified by their box ids; the state lives on
 * the local record, so a row without a `localId` has none (it shows the cloud
 * instead).
 */
export function entityStateIn(
  states: ReadonlyMap<string, EntityState>,
  kind: EntityKind,
  localId: string | null | undefined
): EntityState | null {
  return localId ? (states.get(entityStateKey(kind, localId)) ?? null) : null;
}

interface DetailScene {
  id?: string | number;
  title?: string | null;
  code?: string | null;
  release_date?: string | null;
  production_date?: string | null;
  duration?: number | null;
  director?: string | null;
  studio?: {
    id?: string;
    name?: string | null;
    image?: string | null;
  } | null;
  performers?: Array<{ performer?: DetailPerformer | null }> | null;
  tags?: Array<{
    id?: string;
    name?: string | null;
    /** Set when the box tag is linked to a local tag. */
    localId?: string;
  }> | null;
  details?: string | null;
  urls?: SceneUrlEntry[] | null;
}

interface DetailItem {
  boxName?: string;
  /** The source, for links back to its tag pages. */
  endpoint?: string;
}

interface DetailsState {
  item: DetailItem;
  scene: DetailScene;
  revision: number;
}

export interface DetailsHandlers {
  /** Opens the local performer page when `localId` is set, else the source. */
  onPerformer(item: unknown, performer: DetailPerformer): void;
}

interface DetailsStore extends DetailsState {
  publish(item: unknown, scene: unknown): void;
}

export const useDetails = create<DetailsStore>((set, get) => ({
  item: {},
  scene: {},
  revision: 0,
  publish(item, scene) {
    set({
      item: (item ?? {}) as DetailItem,
      scene: (scene ?? {}) as DetailScene,
      revision: get().revision + 1,
    });
  },
}));

let handlers: DetailsHandlers | null = null;

export function setDialogDetailsHandlers(next: DetailsHandlers): void {
  handlers = next;
}

/** The registered handlers, for the block's performer cards. */
export function detailsHandlers(): DetailsHandlers | null {
  return handlers;
}

export function setDialogDetails(item: unknown, scene: unknown): void {
  useDetails.getState().publish(item, scene);
}
