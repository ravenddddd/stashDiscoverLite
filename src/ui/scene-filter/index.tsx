/**
 * The one place a scene list's filter is assembled.
 *
 * Every surface keeps its own page layer (search, sort, page, released), and
 * hands this hook the criteria model plus the endpoint its rows come from.
 * What comes back is everything the ported native stack needs: the toolbar's
 * filter button, the chips row, the dialog, and the sidebar's content and
 * visibility.
 *
 * The model is the ported `ListFilterModel`, so a criterion has one
 * representation on screen and in the request (`makeFilter()`), whether it
 * was chosen in the dialog or in a sidebar section.
 */
import {
  entityResults,
  SceneFilterFooter,
  SceneFilterHeader,
  SceneFilterSections,
  sceneFilterOptions,
} from "./sidebar";
import type { SceneFilterHost } from "./host";
import type { Criterion } from "@/native/filter/criterion";
import { EditFilterDialog } from "@/native/filter/EditFilterDialog";
import { FilterButton } from "@/native/filter/FilterButton";
import { FilterTags } from "@/native/filter/FilterTags";
import { Sidebar } from "@/native/Sidebar";
import { faSatelliteDish, Icon, React } from "@/native/stash";

/** The criteria this plugin adds to Stash's scene set, marked in the dialog. */
const PLUGIN_CRITERIA = new Set(["released", "scene_state", "cache"]);

export type SceneFilterProps = SceneFilterHost & {
  /**
   * Draw the release window and the scene state as sidebar sections. The
   * Discover scenes lists carry both as criteria; the injected entity tab
   * keeps them in its own session layer, so it does not.
   */
  withSceneSets?: boolean;
  /**
   * The list's data scope cannot be chosen here (it is cache-only for a
   * reason): the cache criterion is not drawn in the sidebar or the dialog.
   */
  hideCache?: boolean;
};

export interface SceneFilterKit {
  /** Stash's filter button, with the applied-criteria count. */
  button: unknown;
  /** The chips row: one chip per criterion, removable and click-to-edit. */
  tags: unknown;
  /** The dialog, or null while it is closed. */
  dialog: unknown;
  /** The sidebar's content, for `SceneListView`'s `sidebar` slot. */
  sidebar: unknown;
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  /** Opens the dialog, optionally on one criterion's editor. */
  openDialog: (criterionType?: string) => void;
}

export function useSceneFilter(props: SceneFilterProps): SceneFilterKit {
  // The pane opens closed on every mount. Stash remembers the reader's last
  // choice per view; the plugin's lists are opened to look at, not to filter,
  // and a pane that reopens by itself covers the grid. The toggle belongs to
  // this mount — and since a filter change re-renders without remounting, the
  // pane stays open while the reader works in it.
  const [showSidebar, setShowSidebar] = React.useState(false);
  const [editing, setEditing] = React.useState<string | null | undefined>(
    undefined
  );

  const openDialog = React.useCallback((criterionType?: string) => {
    setEditing(criterionType ?? null);
  }, []);

  function onRemoveCriterion(criterion: Criterion): void {
    props.apply(props.filter.removeCriterion(criterion.criterionOption.type));
  }

  function onRemoveAll(): void {
    props.apply(props.filter.clearCriteria());
  }

  const dialog =
    editing === undefined ? null : (
      <EditFilterDialog
        filter={props.filter}
        editingCriterion={editing ?? undefined}
        entityResults={entityResults(props.endpoint, props.scope)}
        hiddenTypes={props.hideCache ? ["cache"] : undefined}
        renderOptionMark={(option) =>
          PLUGIN_CRITERIA.has(option.type) ? (
            <Icon className="sdl-card-mark" icon={faSatelliteDish} />
          ) : undefined
        }
        onApply={(next) => {
          setEditing(undefined);
          props.apply(next);
        }}
        onCancel={() => setEditing(undefined)}
      />
    );

  const sidebar = (
    <Sidebar hide={!showSidebar} onHide={() => setShowSidebar(false)}>
      <SceneFilterHeader
        filter={props.filter}
        setFilter={props.apply}
        onEditFilter={() => openDialog()}
      />
      <SceneFilterSections
        filter={props.filter}
        setFilter={props.apply}
        endpoint={props.endpoint}
        scope={props.scope}
        options={sceneFilterOptions(props.filter)}
        withSceneSets={props.withSceneSets}
        hideCache={props.hideCache}
      />
      <SceneFilterFooter
        total={props.total}
        onClose={() => setShowSidebar(false)}
      />
    </Sidebar>
  );

  return {
    button: (
      <FilterButton
        count={props.filter.criteria.length}
        onClick={() => openDialog()}
      />
    ),
    tags:
      props.filter.criteria.length > 0 ? (
        <FilterTags
          criteria={props.filter.criteria}
          onEditCriterion={(criterion) =>
            openDialog(criterion.criterionOption.type)
          }
          onRemoveCriterion={onRemoveCriterion}
          onRemoveAll={onRemoveAll}
        />
      ) : null,
    dialog,
    sidebar,
    sidebarOpen: showSidebar,
    setSidebarOpen: setShowSidebar,
    openDialog,
  };
}
