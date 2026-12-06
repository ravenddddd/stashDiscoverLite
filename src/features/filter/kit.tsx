/**
 * The filter chrome every list shares: the button, the chips row, the dialog,
 * the sidebar shell and its visibility.
 *
 * What differs between the scenes lists and the performers list is only what
 * goes inside the sidebar and the dialog's editors, so that is what a surface
 * supplies; the open/close state, the apply/cancel handling and the
 * plugin-criterion marks live here once. The two hooks drifted apart once
 * already (the chips' remove-all path wrote different things), which is what
 * this module exists to prevent.
 */
import type { Criterion } from "@/native/filter/criterion";
import type { IEntityResults } from "@/native/filter/CriterionEditor";
import { EditFilterDialog } from "@/native/filter/EditFilterDialog";
import { FilterButton } from "@/native/filter/FilterButton";
import { FilterTags } from "@/native/filter/FilterTags";
import type { ListFilterModel } from "@/native/filter/filter";
import { Sidebar } from "@/native/Sidebar";
import { Button, faSatelliteDish, Icon, React, useIntl } from "@/native/stash";
import {
  FilteredSidebarHeader,
  useFilteredSidebarKeybinds,
} from "@/native/filter/FilterSidebar";

/** Everything a list's toolbar, chips, dialog and sidebar draw. */
export interface FilterKit {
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

export interface FilterKitOptions {
  /** The list's criteria model. */
  filter: ListFilterModel;
  /** Rows the list holds now, for the sidebar's "show results". */
  total: number;
  /** Write the model back: state, address and a re-read. */
  apply(next: ListFilterModel): void;
  /** The dialog's entity pickers; `noEntityResults` for a list without one. */
  entityResults: IEntityResults;
  /** An editor the host draws itself (gender, status), when a criterion has one. */
  renderCriterion?(
    criterion: Criterion,
    setCriterion: (next: Criterion) => void
  ): unknown;
  /** Criterion types this list does not offer (a data scope it cannot choose). */
  hiddenTypes?: string[];
  /** The criteria this plugin adds to Stash's set, marked in the dialog. */
  pluginCriteria: ReadonlySet<string>;
  /** The sidebar body, between its header and its footer. */
  sections(
    filter: ListFilterModel,
    setFilter: (next: ListFilterModel) => void
  ): unknown;
}

export function useFilterKit(options: FilterKitOptions): FilterKit {
  // The pane opens closed on every mount. Stash remembers the reader's last
  // choice per view; the plugin's lists are opened to look at, not to filter,
  // and a pane that reopens by itself covers the grid. The toggle belongs to
  // this mount — and since a filter change re-renders without remounting, the
  // pane stays open while the reader works in it.
  const [showSidebar, setShowSidebar] = React.useState(false);
  const [editing, setEditing] = React.useState<string | null | undefined>(
    undefined
  );
  const intl = useIntl();
  useFilteredSidebarKeybinds({ showSidebar, setShowSidebar });

  const openDialog = React.useCallback((criterionType?: string) => {
    setEditing(criterionType ?? null);
  }, []);

  const apply = options.apply;

  const dialog =
    editing === undefined ? null : (
      <EditFilterDialog
        filter={options.filter}
        editingCriterion={editing ?? undefined}
        entityResults={options.entityResults}
        hiddenTypes={options.hiddenTypes}
        renderCriterion={options.renderCriterion}
        renderOptionMark={(option) =>
          options.pluginCriteria.has(option.type) ? (
            <Icon className="sdl-card-mark" icon={faSatelliteDish} />
          ) : undefined
        }
        onApply={(next) => {
          setEditing(undefined);
          apply(next);
        }}
        onCancel={() => setEditing(undefined)}
      />
    );

  const sidebar = (
    <Sidebar hide={!showSidebar} onHide={() => setShowSidebar(false)}>
      <FilteredSidebarHeader
        sidebarOpen={showSidebar}
        showEditFilter={() => openDialog()}
        filter={options.filter}
        setFilter={apply}
      />
      {options.sections(options.filter, apply)}
      <div className="sidebar-footer">
        <Button
          className="sidebar-close-button"
          onClick={() => setShowSidebar(false)}
        >
          {intl.formatMessage(
            { id: "actions.show_count_results" },
            { count: options.total }
          )}
        </Button>
      </div>
    </Sidebar>
  );

  return {
    button: (
      <FilterButton
        count={options.filter.criteria.length}
        onClick={() => openDialog()}
      />
    ),
    tags:
      options.filter.criteria.length > 0 ? (
        <FilterTags
          criteria={options.filter.criteria}
          onEditCriterion={(criterion) =>
            openDialog(criterion.criterionOption.type)
          }
          onRemoveCriterion={(criterion) =>
            apply(
              options.filter.removeCriterion(criterion.criterionOption.type)
            )
          }
          onRemoveAll={() => apply(options.filter.clearCriteria())}
        />
      ) : null,
    dialog,
    sidebar,
    sidebarOpen: showSidebar,
    setSidebarOpen: setShowSidebar,
    openDialog,
  };
}
