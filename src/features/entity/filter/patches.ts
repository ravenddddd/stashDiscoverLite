/**
 * The state filter's wiring into Stash's own lists.
 *
 * Three lists — performers, studios, tags — each wrap their sidebar filters in
 * a patch container (`FilteredPerformerList.SidebarSections` and its siblings).
 * That container is handed nothing but children, so the live filter model has
 * to be found elsewhere: an `after` patch on the list component itself walks
 * its rendered output, publishes the model, registers the edit-filters
 * dialog's option and words the chips; the sidebar patch — which renders on
 * the same pass, after the list — draws the section from that model.
 *
 * Publishing from the list's output rather than from a lower component is what
 * makes the ordering work: the list is rendered before its sidebar, so the
 * sections read a model on their first pass and there is nothing to correct.
 *
 * A Stash without the containers simply never fires these patches; nothing is
 * inserted into the DOM and nothing is broken.
 */
import { patchApi, patchedComponents } from "@/native/stash";
import { React } from "@/ui/react";
import {
  findListFilter,
  type ListFilterModel,
} from "@/features/filter/state/model";
import { registerStateCriterionOption } from "./dialog";
import { patchStateCriteria } from "./chip-words";
import { StateFilterSection } from "./sidebar";

interface ListPatch {
  /** The component whose props carry the filter model. */
  list: string;
  /** The container the sidebar sections mount through. */
  sections: string;
}

const LISTS: ListPatch[] = [
  {
    list: "FilteredPerformerList",
    sections: "FilteredPerformerList.SidebarSections",
  },
  {
    list: "FilteredStudioList",
    sections: "FilteredStudioList.SidebarSections",
  },
  {
    list: "FilteredTagList",
    sections: "FilteredTagList.SidebarSections",
  },
];

/**
 * The model from the list render that is in progress.
 *
 * One page shows one list, and React renders the list before its sidebar on the
 * same pass, so a single value is enough; it is replaced on every render rather
 * than merged.
 */
let published: ListFilterModel | null = null;

/** The model from the list render in progress, for the dialog card. */
export function publishedListFilter(): ListFilterModel | null {
  return published;
}

/** The last argument of an `after` patch: what the patched component returned. */
function resultOf(args: unknown[]): unknown {
  return args[args.length - 1];
}

let warnedMissing = false;

export function installNativeStateFilters(): void {
  const api = patchApi();
  if (!api) return;

  for (const { list, sections } of LISTS) {
    api.after(list, (...args: unknown[]) => {
      const result = resultOf(args);
      // A list renders a loading pass before it creates its model, and the
      // sidebar is not drawn on that pass either — so a miss is not an error
      // and must not clear the model the last real pass published.
      const found = findListFilter(result);
      if (found) {
        published = found;
        // The dialog builds its cards from this list; the state option joins
        // them the first time a list of this mode renders.
        registerStateCriterionOption(found);
        // And every model the list renders is worded before React descends
        // into it, so its chip is drawn with our words rather than rewritten
        // after Stash has measured it.
        patchStateCriteria(found);
      } else if (!patchedComponents()?.[sections] && !warnedMissing) {
        // The container's module loads with the list's; if it is still missing
        // when the list has rendered, this Stash predates the container and the
        // section cannot mount anywhere.
        warnedMissing = true;
        console.error(
          `[SDL] this Stash has no ${sections}, so the state filter ` +
            "section is unavailable on that list."
        );
      }
      return result;
    });

    api.after(sections, (...args: unknown[]) => {
      const result = resultOf(args);
      const filter = published;
      if (!filter) return result;

      return React.createElement(
        React.Fragment,
        null,
        React.createElement(StateFilterSection, { filter }),
        result
      );
    });
  }
}
