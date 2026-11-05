// biome-ignore-all lint/correctness/noUnusedImports: classic JSX requires React in scope, which the linter does not see; the copy keeps its imports.
/**
 * Copied from Stash, ui/v2.5/src/components/List/ListViewOptions.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ./stash; DisplayMode is the local two-value enum;
 * the unused ListViewOptions popover variant is kept for parity but the plugin
 * uses ListViewButtonGroup, exactly as FilteredListToolbar does.
 */
import {
  Button,
  ButtonGroup,
  Icon,
  OverlayTrigger,
  React,
  Tooltip,
  faList,
  faSquare,
  faTags,
  faThLarge,
  useIntl,
} from "./stash";
import { ZoomSelect as NativeZoomSelect } from "./ZoomSlider";

export const DisplayMode = {
  Grid: "grid",
  List: "list",
  Wall: "wall",
  Tagger: "tagger",
} as const;

type DisplayModeValue = (typeof DisplayMode)[keyof typeof DisplayMode];

interface IListViewOptionsProps {
  zoomIndex?: number;
  onSetZoom?: (zoomIndex: number) => void;
  displayMode: DisplayModeValue;
  onSetDisplayMode: (mode: DisplayModeValue) => void;
  displayModeOptions: DisplayModeValue[];
}

function getIcon(option: DisplayModeValue): unknown {
  switch (option) {
    case DisplayMode.Grid:
      return faThLarge;
    case DisplayMode.List:
      return faList;
    case DisplayMode.Wall:
      return faSquare;
    case DisplayMode.Tagger:
      return faTags;
  }
}

function getLabelId(option: DisplayModeValue): string {
  return `display_mode.${option}`;
}

function getLabel(
  intl: ReturnType<typeof useIntl>,
  option: DisplayModeValue
): string {
  return intl.formatMessage({ id: getLabelId(option) });
}

export function ListViewButtonGroup(props: IListViewOptionsProps): unknown {
  const intl = useIntl();
  const {
    displayMode,
    displayModeOptions,
    onSetDisplayMode,
    onSetZoom,
    zoomIndex,
  } = props;

  return (
    <>
      {displayModeOptions.length > 1 && (
        <ButtonGroup>
          {displayModeOptions.map((option) => (
            <OverlayTrigger
              key={option}
              overlay={
                <Tooltip id="display-mode-tooltip">
                  {getLabel(intl, option)}
                </Tooltip>
              }
            >
              <Button
                variant="secondary"
                active={displayMode === option}
                onClick={() => onSetDisplayMode(option)}
              >
                <Icon icon={getIcon(option)} />
              </Button>
            </OverlayTrigger>
          ))}
        </ButtonGroup>
      )}
      <div className="zoom-slider-container">
        {onSetZoom &&
        zoomIndex !== undefined &&
        (displayMode === DisplayMode.Grid ||
          displayMode === DisplayMode.Wall) ? (
          <NativeZoomSelect zoomIndex={zoomIndex} onChangeZoom={onSetZoom} />
        ) : null}
      </div>
    </>
  );
}
