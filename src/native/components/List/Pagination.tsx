/**
 * Copied from Stash, ui/v2.5/src/components/List/Pagination.tsx
 * Revision: 9e9ad972643320e737c711884f10e4285f0f3a88 (2026-10-26)
 * Licence: AGPL-3.0 (see LICENSE / NOTICE).
 *
 * Adaptations: imports from ./stash; the React namespace is used for hooks;
 * `Dropdown.X` / `Form.Control` / `InputGroup.Append` become the exported
 * shims; the Placement type is narrowed to the two placements we use; an
 * optional `jumpLimit` stops the jump controls at the pages the store can
 * answer for, while `next` keeps walking (the tab reads page by page).
 * `PaginationIndex` adds the plugin's approximate-total marker and row count:
 * a source window cannot always say how many rows the whole list holds.
 */
import {
  Button,
  ButtonGroup,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownToggle,
  Form,
  FormControl,
  FormattedMessage,
  FormattedNumber,
  Icon,
  InputGroup,
  InputGroupAppend,
  Overlay,
  PatchComponent,
  Popover,
  React,
  faCheck,
  faChevronDown,
  useFocus,
  useIntl,
  useStopWheelScroll,
} from "../../stash";

type Placement = "top" | "bottom";

function PageCount(props: {
  totalPages: number;
  currentPage: number;
  onChangePage: (page: number) => void;
  pagePopupPlacement?: Placement;
  /** The last page a jump may name; the rest is what "next" walks to. */
  jumpLimit?: number;
}): unknown {
  const { totalPages, currentPage, onChangePage } = props;
  const pagePopupPlacement = props.pagePopupPlacement ?? "bottom";
  const maxPage = Math.min(
    totalPages,
    Math.max(currentPage, props.jumpLimit ?? totalPages)
  );
  const intl = useIntl();
  const currentPageCtrl = React.useRef<HTMLElement | null>(null);
  const [pageInput, pageFocus] = useFocus();
  const [showSelectPage, setShowSelectPage] = React.useState(false);

  React.useEffect(() => {
    if (showSelectPage) {
      setTimeout(() => {
        pageFocus();
      }, 0);
    }
  }, [showSelectPage, pageFocus]);

  useStopWheelScroll(pageInput);

  const pageOptions = React.useMemo(() => {
    const maxPagesToShow = 1000;
    const min = Math.max(1, currentPage - maxPagesToShow / 2);
    const max = Math.min(min + maxPagesToShow, maxPage);
    const pages: number[] = [];
    for (let i = min; i <= max; i++) {
      pages.push(i);
    }
    return pages;
  }, [maxPage, currentPage]);

  function onCustomChangePage(): void {
    const newPage = Number.parseInt(pageInput.current?.value ?? "0", 10);
    if (newPage) {
      onChangePage(Math.min(newPage, maxPage));
    }
    setShowSelectPage(false);
  }

  return (
    <div className="page-count-container sdl-page-count">
      <ButtonGroup>
        <Button
          variant="secondary"
          className="page-count"
          ref={currentPageCtrl}
          onClick={() => {
            setShowSelectPage(true);
            pageFocus();
          }}
        >
          <FormattedMessage
            id="pagination.current_total"
            values={{
              current: intl.formatNumber(currentPage),
              total: intl.formatNumber(totalPages),
            }}
          />
        </Button>
        <Dropdown>
          <DropdownToggle variant="secondary" className="page-count-dropdown">
            <Icon size="xs" icon={faChevronDown} />
          </DropdownToggle>
          <DropdownMenu>
            {pageOptions.map((page) => (
              <DropdownItem
                key={page}
                active={page === currentPage}
                onClick={() => onChangePage(page)}
              >
                {page}
              </DropdownItem>
            ))}
          </DropdownMenu>
        </Dropdown>
      </ButtonGroup>
      <Overlay
        target={currentPageCtrl.current}
        show={showSelectPage}
        placement={pagePopupPlacement}
        rootClose
        onHide={() => setShowSelectPage(false)}
      >
        <Popover id="select_page_popover">
          <Form inline>
            <InputGroup>
              <FormControl
                type="number"
                min={1}
                max={maxPage}
                className="text-input"
                ref={pageInput}
                defaultValue={currentPage}
                onKeyDown={(event: { key: string; preventDefault(): void }) => {
                  if (event.key === "Enter") {
                    onCustomChangePage();
                    event.preventDefault();
                  }
                }}
                onFocus={(event: { target: { select(): void } }) =>
                  event.target.select()
                }
              />
              <InputGroupAppend>
                <Button variant="primary" onClick={() => onCustomChangePage()}>
                  <Icon icon={faCheck} />
                </Button>
              </InputGroupAppend>
            </InputGroup>
          </Form>
        </Popover>
      </Overlay>
    </div>
  );
}

export interface IPaginationProps {
  itemsPerPage: number;
  currentPage: number;
  totalItems: number;
  metadataByline?: unknown;
  onChangePage: (page: number) => void;
  pagePopupPlacement?: Placement;
  /**
   * The furthest page a jump may name. `next` still walks beyond it; a jump
   * past the stored pages would ask for a slice the store cannot answer.
   */
  jumpLimit?: number;
}

export interface IPaginationIndexProps {
  loading?: boolean;
  itemsPerPage: number;
  currentPage: number;
  totalItems: number;
  metadataByline?: unknown;
  /** The total is a reach, not a confirmed count: draw it as `~N` or `N+`. */
  totalIsApproximate?: boolean;
  /** How to draw that reach; `~` is the default, `+` means "at least". */
  approximateMarker?: "~" | "+";
  /** Tooltip and accessible label for the marker. */
  approximateTitle?: string;
  /**
   * The rows this page actually holds. A server-paged list can answer fewer
   * rows than a page size — the store holds only that many so far, or the
   * local filters took the rest of the window out — and the range has to end
   * where the rows do, not at `itemsPerPage`.
   */
  rowCount?: number;
}

const minPagesForCompact = 4;

export const Pagination = PatchComponent(
  "Pagination",
  ({
    itemsPerPage,
    currentPage,
    totalItems,
    onChangePage,
    pagePopupPlacement,
    jumpLimit,
  }: IPaginationProps) => {
    const intl = useIntl();
    const totalPages = React.useMemo(
      () => Math.ceil(totalItems / itemsPerPage),
      [totalItems, itemsPerPage]
    );
    // Jumps stop at the stored pages (and never before the page on screen).
    const maxJump = Math.min(
      totalPages,
      Math.max(1, currentPage, jumpLimit ?? totalPages)
    );

    const pageButtons = React.useMemo(() => {
      if (totalPages >= minPagesForCompact) {
        return (
          <PageCount
            totalPages={totalPages}
            currentPage={currentPage}
            onChangePage={onChangePage}
            pagePopupPlacement={pagePopupPlacement}
            jumpLimit={maxJump}
          />
        );
      }

      const pages = [...Array(totalPages).keys()].map((i) => i + 1);

      return pages.map((page: number) => (
        <Button
          variant="secondary"
          key={page}
          active={currentPage === page}
          disabled={page > maxJump}
          onClick={() => onChangePage(page)}
        >
          <FormattedNumber value={page} />
        </Button>
      ));
    }, [totalPages, currentPage, onChangePage, pagePopupPlacement, maxJump]);

    if (totalPages <= 1) return <div />;

    return (
      <ButtonGroup className="pagination">
        <Button
          variant="secondary"
          disabled={currentPage === 1}
          onClick={() => onChangePage(1)}
          title={intl.formatMessage({ id: "pagination.first" })}
        >
          <span>«</span>
        </Button>
        <Button
          variant="secondary"
          disabled={currentPage === 1}
          onClick={() => onChangePage(currentPage - 1)}
          title={intl.formatMessage({ id: "pagination.previous" })}
        >
          &lt;
        </Button>
        {pageButtons}
        <Button
          variant="secondary"
          disabled={currentPage === totalPages}
          onClick={() => onChangePage(currentPage + 1)}
          title={intl.formatMessage({ id: "pagination.next" })}
        >
          &gt;
        </Button>
        <Button
          variant="secondary"
          disabled={currentPage >= maxJump}
          onClick={() => onChangePage(maxJump)}
          title={intl.formatMessage({ id: "pagination.last" })}
        >
          <span>»</span>
        </Button>
      </ButtonGroup>
    );
  }
);

export const PaginationIndex = PatchComponent(
  "PaginationIndex",
  ({
    loading,
    itemsPerPage,
    currentPage,
    totalItems,
    metadataByline,
    totalIsApproximate,
    approximateMarker,
    approximateTitle,
    rowCount,
  }: IPaginationIndexProps) => {
    const intl = useIntl();

    if (loading) return null;

    const firstItemCount: number = Math.min(
      (currentPage - 1) * itemsPerPage + 1,
      totalItems
    );
    // A short window ends the range where its rows do; an empty one keeps the
    // page-sized range (there is no honest "1-0" to draw).
    const windowRows =
      typeof rowCount === "number" && rowCount > 0 ? rowCount : itemsPerPage;
    const lastItemCount: number = Math.min(
      firstItemCount + (windowRows - 1),
      totalItems
    );
    const totalText = intl.formatNumber(totalItems);
    const range = `${intl.formatNumber(firstItemCount)}-${intl.formatNumber(
      lastItemCount
    )}`;

    return (
      <span className="filter-container text-muted paginationIndex center-text">
        {totalIsApproximate ? (
          // The container is a flex row: a whitespace-only text node is not a
          // flex item, so the separator must live in the text itself. A
          // non-breaking space survives inside the range item.
          <>
            {`${range} of `}
            <span title={approximateTitle} aria-label={approximateTitle}>
              {approximateMarker === "+" ? `${totalText}+` : `~${totalText}`}
            </span>
          </>
        ) : (
          `${range} of ${totalText}`
        )}
        <br />
        {metadataByline}
      </span>
    );
  }
);
