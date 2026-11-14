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
import type { Criterion } from "@/native/filter/criterion";
import { EditFilterDialog } from "@/native/filter/EditFilterDialog";
import type { ListFilterModel } from "@/native/filter/filter";
import { FilterButton } from "@/native/filter/FilterButton";
import { FilterTags } from "@/native/filter/FilterTags";
import { Sidebar, useSidebarState } from "@/native/Sidebar";
import { React } from "@/native/stash";

export interface SceneFilterProps {
  /** The source the rows come from: the pickers ask its stored entities. */
  endpoint: string;
  filter: ListFilterModel;
  onChange: (filter: ListFilterModel) => void;
  /** Rows the list holds now, for the sidebar's "show results" footer. */
  total: number;
  /** Which view's sidebar open state to remember (`latest`, `entity`, ...). */
  view?: string;
}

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
  const { showSidebar, setShowSidebar } = useSidebarState(props.view);
  const [editing, setEditing] = React.useState<string | null | undefined>(
    undefined
  );

  const openDialog = React.useCallback((criterionType?: string) => {
    setEditing(criterionType ?? null);
  }, []);

  function onRemoveCriterion(criterion: Criterion): void {
    props.onChange(
      props.filter.removeCriterion(criterion.criterionOption.type)
    );
  }

  function onRemoveAll(): void {
    props.onChange(props.filter.clearCriteria());
  }

  const dialog =
    editing === undefined ? null : (
      <EditFilterDialog
        filter={props.filter}
        editingCriterion={editing ?? undefined}
        entityResults={entityResults(props.endpoint)}
        onApply={(next) => {
          setEditing(undefined);
          props.onChange(next);
        }}
        onCancel={() => setEditing(undefined)}
      />
    );

  const sidebar = (
    <Sidebar hide={!showSidebar} onHide={() => setShowSidebar(false)}>
      <SceneFilterHeader
        filter={props.filter}
        setFilter={props.onChange}
        onEditFilter={() => openDialog()}
      />
      <SceneFilterSections
        filter={props.filter}
        setFilter={props.onChange}
        endpoint={props.endpoint}
        options={sceneFilterOptions(props.filter)}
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
