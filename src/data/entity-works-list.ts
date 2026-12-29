/**
 * The paged machine for one entity's works list, built from its query.
 *
 * The standalone entity pages and the injected tab share the query shape and
 * the source; this puts both on the shared controller so a change to the
 * signature, the read or the status flags starts in one place.
 */
import type { EntityWorksPage } from "@/data/entity-works";
import {
  type EntityWorksQuery,
  entityWorksSignature,
  entityWorksSource,
} from "@/data/entity-works-query";
import {
  SceneListController,
  type SceneListControllerHost,
} from "@/data/scene-list-controller";

export interface EntityWorksListHost
  extends Omit<SceneListControllerHost<EntityWorksPage>, "signature" | "read"> {
  /** The query for the current list, or null while the source is not set. */
  query(): EntityWorksQuery | null;
  /** Override the query's own signature, e.g. to add a target id. */
  signature?(query: EntityWorksQuery): string;
}

export class EntityWorksList extends SceneListController<EntityWorksPage> {
  constructor(host: EntityWorksListHost) {
    const { query, signature, ...base } = host;
    super({
      ...base,
      signature: () => {
        const current = query();
        if (!current) return "";
        return signature?.(current) ?? entityWorksSignature(current);
      },
      read: (page, options) => {
        const current = query();
        if (!current) throw new Error("the entity list has no source to read");
        return entityWorksSource(current).read(page, options);
      },
    });
  }
}
