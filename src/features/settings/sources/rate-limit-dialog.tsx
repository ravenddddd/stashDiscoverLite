/**
 * The per-source request-limit setting row and the dialog it opens.
 *
 * Every configured source gets one number field for the plugin's own cap.
 * Leaving a field blank follows Stash's `max_requests_per_minute` for that
 * source (its default of 240 when Stash leaves it 0). The dialog edits a
 * local draft and writes the whole map on Save, so a half-typed number never
 * lands in the settings.
 *
 * The note under the fields is the important part: the plugin paces only its
 * own requests, so Stash and the plugin each staying under a limit does not
 * keep their combined traffic under it. StashDB's 60 req/minute rule is named
 * as guidance for adjusting the limits.
 */
import type { SourceRow } from "@/api/sources";
import {
  parseSourceRateLimits,
  positiveRateLimit,
  type SourceRateLimits,
} from "@/config/source-rate-limits";
import { boxNameForEndpoint } from "@/lib/box-name";
import { t } from "@/lib/i18n";
import {
  Button,
  FormControl,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "@/native/stash";
import { React } from "@/ui/react";
import { Setting } from "../fields/setting-section";

const API_RULES_URL =
  "https://discourse.stashapp.cc/t/rules-for-api-access/21336";

/** The settings row: a heading, a sentence, and the button into the dialog. */
export function SourceRateLimitSetting(props: {
  /** Every configured source, in the saved order. */
  rows: readonly SourceRow[];
  /** The stored `sourceRateLimits` value, as the settings map holds it. */
  raw: unknown;
  onSave(limits: SourceRateLimits): void;
}): unknown {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Setting
        heading={t("sdl.settings.plugin.source.rateLimit")}
        sub={t("sdl.settings.plugin.source.rateLimit.hint")}
      >
        <Button
          variant="secondary"
          className="sdl-source-rate-open"
          disabled={!props.rows.length}
          onClick={() => setOpen(true)}
        >
          {t("sdl.settings.general.settings")}
        </Button>
      </Setting>
      {open ? (
        <SourceRateLimitDialog
          rows={props.rows}
          initial={parseSourceRateLimits(props.raw)}
          onSave={props.onSave}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/** The dialog's rows: one draft string per configured endpoint. */
function initialDrafts(
  rows: readonly SourceRow[],
  stored: SourceRateLimits
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of rows) {
    const limit = stored[row.endpoint.toLowerCase()];
    out[row.endpoint] = limit ? String(limit) : "";
  }
  return out;
}

function SourceRateLimitDialog(props: {
  rows: readonly SourceRow[];
  /** The stored limits, already parsed by the setting row. */
  initial: SourceRateLimits;
  onSave(limits: SourceRateLimits): void;
  onClose(): void;
}): unknown {
  const [drafts, setDrafts] = React.useState<Record<string, string>>(() =>
    initialDrafts(props.rows, props.initial)
  );

  // One pass per render: the Save payload and each row's error read the same
  // parsed value.
  const rows = props.rows.map((row) => {
    const draft = drafts[row.endpoint] ?? "";
    const text = draft.trim();
    const limit = text ? positiveRateLimit(text) : null;
    return {
      row,
      draft,
      limit,
      invalid: text !== "" && limit === null,
    };
  });
  const invalid = rows.some((entry) => entry.invalid);

  const save = (): void => {
    const limits: SourceRateLimits = {};
    for (const entry of rows) {
      if (entry.limit !== null) {
        limits[entry.row.endpoint.toLowerCase()] = entry.limit;
      }
    }
    props.onSave(limits);
    props.onClose();
  };

  return (
    <Modal
      show
      onHide={props.onClose}
      keyboard
      className="sdl-source-rate-modal"
      size="lg"
    >
      <ModalHeader closeButton closeLabel={t("sdl.general.close")}>
        <ModalTitle>{t("sdl.settings.plugin.source.rateLimit")}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <p>
          {t("sdl.settings.plugin.source.rateLimit.hint")}{" "}
          {t("sdl.settings.plugin.source.rateLimit.note")}
          <a href={API_RULES_URL} target="_blank" rel="noopener noreferrer">
            {t("sdl.settings.plugin.source.rateLimit.note.link")}
          </a>
          {t("sdl.settings.plugin.source.rateLimit.note.rest")}
        </p>
        <div className="sdl-drag-list">
          {rows.map(({ row, draft, invalid }) => {
            const name = boxNameForEndpoint(row.endpoint, row.name);
            return (
              <div
                className="sdl-rate-row"
                key={row.endpoint}
                data-endpoint={row.endpoint}
              >
                <span className="sdl-source-who">
                  <span className="sdl-source-name">{name}</span>
                  <span className="sdl-source-endpoint text-muted">
                    {row.endpoint}
                  </span>
                </span>
                <span className="sdl-number-input sdl-rate-field">
                  <FormControl
                    className={"input-control" + (invalid ? " is-invalid" : "")}
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    aria-label={name}
                    aria-invalid={invalid || undefined}
                    placeholder={t(
                      "sdl.settings.plugin.source.rateLimit.placeholder",
                      { limit: row.stash_rate_limit }
                    )}
                    value={draft}
                    onChange={(event: Event) => {
                      const value = (event.target as HTMLInputElement).value;
                      setDrafts((current) => ({
                        ...current,
                        [row.endpoint]: value,
                      }));
                    }}
                  />
                  <span className="sdl-number-unit">
                    {t("sdl.settings.plugin.source.rateLimit.unit")}
                  </span>
                </span>
                {invalid ? (
                  <span className="sdl-rate-error text-danger" role="alert">
                    {t("sdl.settings.plugin.source.rateLimit.invalid")}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </ModalBody>
      <ModalFooter>
        <Button variant="secondary" onClick={props.onClose}>
          {t("native.actions.cancel")}
        </Button>
        <Button
          variant="primary"
          className="sdl-source-rate-save"
          disabled={invalid}
          onClick={save}
        >
          {t("sdl.settings.providers.general.save")}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
