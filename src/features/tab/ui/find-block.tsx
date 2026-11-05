/**
 * The inline source lookup, React-owned.
 *
 * It renders in two places: directly inside the React fallback panel, and
 * mounted into a small host in the content-state meta row (which is still a DOM
 * renderer). Both read `sessionState`; every action repaints through
 * `main.ts`'s renderer, so no separate subscription is needed.
 */
import { boxCareer, boxMeasurements, boxUrls } from "@/data/performer-fields";
import { emptyVal, urlHost } from "@/lib/format";
import { isZh, t } from "@/lib/i18n";
import { ageFromBirthDate, genderLabel } from "@/lib/performer-text";
import { countryCodeOf, regionName } from "@/lib/region";
import { getReactDOMClient, hasReact, React } from "@/ui/react";
import {
  type FindResult,
  findResults,
  findRowKey,
  localStashIdForBox,
  requestFindRender,
  restoreIgnoredPerformer,
  rowMessage,
  runFindAction,
  runFindPerformer,
  type IgnoredPerformerHit,
  toggleFind,
} from "../find";
import { sessionState as _state } from "../state/session";

function CountryFlag(props: { cc: string; className?: string }): unknown {
  const [failed, setFailed] = React.useState(false);
  if (failed) return <>{props.cc}</>;
  return (
    <img
      className={props.className || "sdr-find-flag"}
      src={`https://flagcdn.com/w40/${props.cc.toLowerCase()}.png`}
      alt={props.cc}
      onError={() => setFailed(true)}
    />
  );
}

function CaretGlyph(): unknown {
  return (
    <span className="sdr-find-caret">
      <svg viewBox="0 0 320 512" aria-hidden="true">
        <path
          fill="currentColor"
          d="M140.3 376.8c12.6 10.2 31.1 9.5 42.8-2.2l128-128c9.2-9.2 11.9-22.9 6.9-34.9S301.4 192 288.5 192l-256 0c-12.9 0-24.6 7.8-29.6 19.8S.7 237.5 9.9 246.6l128 128 2.4 2.2z"
        />
      </svg>
    </span>
  );
}

function ExternalGlyph(): unknown {
  return (
    <span className="sdr-btn-icon">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        <polyline points="15 3 21 3 21 9" />
        <line x1="10" y1="14" x2="21" y2="3" />
      </svg>
    </span>
  );
}

function SourceBadge(props: { result: FindResult }): unknown {
  const localId = localStashIdForBox(props.result);
  if (
    localId &&
    localId.toLowerCase() === String(props.result.candidate.id).toLowerCase()
  ) {
    return (
      <span className="sdr-chip sdr-chip--ok">
        {t("find.linked", { box: props.result.boxName })}
      </span>
    );
  }
  if (localId) {
    return (
      <span className="sdr-chip sdr-chip--dim">
        {t("find.hasId", { box: props.result.boxName })}
      </span>
    );
  }
  return (
    <span className="sdr-chip sdr-chip--muted">{props.result.boxName}</span>
  );
}

function Field(props: { label: string; children: unknown }): unknown {
  return (
    <div className="sdr-find-field">
      <span className="sdr-find-field-label">{props.label}</span>
      {props.children}
    </div>
  );
}

function FieldText(props: { label: string; text: string }): unknown {
  return (
    <Field label={props.label}>
      <span className="sdr-find-field-value">{props.text}</span>
    </Field>
  );
}

function PhotoColumn(props: { result: FindResult }): unknown {
  const images = (props.result.candidate.images || []).filter(
    (image) => image?.url
  );
  const initial = _state.findImageIdx || 0;
  const [index, setIndex] = React.useState(
    initial >= 0 && initial < images.length ? initial : 0
  );
  const current = images[index]?.url ?? "";

  const step = (delta: number) => {
    const next = index + delta;
    if (next < 0 || next >= images.length) return;
    setIndex(next);
    _state.findImageIdx = next;
  };

  return (
    <div className="sdr-find-photo">
      {images.length > 1 ? (
        <button
          type="button"
          className="sdr-find-photo-nav"
          title={t("find.previous")}
          disabled={index <= 0}
          onClick={() => step(-1)}
        >
          {"‹"}
        </button>
      ) : null}
      <div className="sdr-find-photo-frame">
        {images.length ? (
          <img className="sdr-find-photo-img" alt="" src={current} />
        ) : (
          <div className="sdr-find-photo-empty">{t("find.noImage")}</div>
        )}
        <span className="sdr-find-photo-count">
          {images.length ? `${index + 1} / ${images.length}` : ""}
        </span>
      </div>
      {images.length > 1 ? (
        <button
          type="button"
          className="sdr-find-photo-nav"
          title={t("find.next")}
          disabled={index >= images.length - 1}
          onClick={() => step(1)}
        >
          {"›"}
        </button>
      ) : null}
    </div>
  );
}

function Detail(props: { result: FindResult; rowKey: string }): unknown {
  const candidate = props.result.candidate;
  const [armed, setArmed] = React.useState(false);
  const busy = _state.findBusyKey === props.rowKey;
  const message = rowMessage(props.rowKey);

  React.useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);

  const gender = genderLabel(candidate.gender);
  const cc = countryCodeOf(candidate.country ?? undefined);
  const urls = boxUrls(candidate as never);
  const measurements = boxMeasurements(candidate as never);
  const career = boxCareer(candidate as never);

  const overwrite = () => {
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    runFindAction(props.result, "overwrite");
  };

  return (
    <div className="sdr-find-detail">
      <PhotoColumn result={props.result} />

      <div className="sdr-find-detail-col">
        <div className="sdr-find-fields">
          {gender ? <FieldText label={t("find.gender")} text={gender} /> : null}
          {cc ? (
            <Field label={t("find.country")}>
              <span className="sdr-find-field-value">
                <CountryFlag cc={cc} />
                {regionName(cc, isZh() ? "zh-CN" : "en")}
              </span>
            </Field>
          ) : !emptyVal(candidate.country) ? (
            <FieldText
              label={t("find.country")}
              text={String(candidate.country ?? "")}
            />
          ) : null}
          {!emptyVal(candidate.birth_date) ? (
            <FieldText
              label={t("find.birthdate")}
              text={String(candidate.birth_date ?? "")}
            />
          ) : null}
          {!emptyVal(candidate.height) ? (
            <FieldText
              label={t("find.height")}
              text={`${candidate.height} cm`}
            />
          ) : null}
          {measurements ? (
            <FieldText label={t("find.measurements")} text={measurements} />
          ) : null}
          {career ? <FieldText label={t("find.career")} text={career} /> : null}
          {(candidate.aliases || []).length ? (
            <FieldText
              label={t("find.aliases")}
              text={(candidate.aliases || []).join(" / ")}
            />
          ) : null}
          {!emptyVal(candidate.disambiguation) ? (
            <FieldText
              label={t("find.disambiguation")}
              text={String(candidate.disambiguation ?? "")}
            />
          ) : null}
          {urls.length ? (
            <Field label={t("find.externalLinks")}>
              <span className="sdr-find-field-value sdr-find-links">
                {urls.slice(0, 3).map((url) => (
                  <a
                    key={url}
                    className="sdr-find-link"
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={url}
                    onClick={(event: { stopPropagation(): void }) =>
                      event.stopPropagation()
                    }
                  >
                    {urlHost(url)}
                  </a>
                ))}
                {urls.length > 3 ? (
                  <span className="sdr-find-badge">{`+${urls.length - 3}`}</span>
                ) : null}
              </span>
            </Field>
          ) : null}
          {!emptyVal(candidate.scene_count) ? (
            <Field label={t("find.sceneCount")}>
              <span className="sdr-find-field-value">
                <span className="sdr-find-badge">
                  {String(candidate.scene_count)}
                </span>
              </span>
            </Field>
          ) : null}
        </div>

        {message ? (
          <div
            className={
              "sdr-find-rowmsg" +
              (message.kind === "error" ? " sdr-find-rowmsg--error" : "")
            }
          >
            {message.text}
          </div>
        ) : null}

        <div className="sdr-find-actions">
          <button
            type="button"
            className="sdr-btn sdr-btn-md sdr-btn-secondary"
            title={t("find.openOnSource")}
            disabled={busy}
            onClick={() =>
              window.open(
                `${new URL(props.result.box.endpoint).origin}/performers/${
                  candidate.id
                }`,
                "_blank",
                "noopener,noreferrer"
              )
            }
          >
            {props.result.boxName}
            <ExternalGlyph />
          </button>
          <button
            type="button"
            className="sdr-btn sdr-btn-md sdr-btn-primary"
            title={t("find.link.title")}
            disabled={busy}
            onClick={() => runFindAction(props.result, "link")}
          >
            {t("find.link")}
          </button>
          <button
            type="button"
            className={
              "sdr-btn sdr-btn-md " +
              (armed ? "sdr-btn-danger" : "sdr-btn-accent")
            }
            title={t("find.overwrite.title")}
            disabled={busy}
            onClick={overwrite}
          >
            {armed ? t("find.confirmOverwrite") : t("find.overwrite")}
          </button>
          {busy ? <div className="sdr-spinner sdr-spinner-sm" /> : null}
        </div>
      </div>
    </div>
  );
}

function Row(props: { result: FindResult }): unknown {
  const key = findRowKey(props.result);
  const expanded = _state.findExpandedKey === key;
  const candidate = props.result.candidate;
  const images = candidate.images || [];
  const thumbUrl = images[0]?.url ?? "";
  const aliases = candidate.aliases || [];
  const gender = genderLabel(candidate.gender);
  const age = ageFromBirthDate(candidate.birth_date);
  const cc = countryCodeOf(candidate.country ?? undefined);

  const toggle = () => {
    _state.findExpandedKey = expanded ? "" : key;
    _state.findImageIdx = 0;
    requestFindRender();
  };

  return (
    <div className={"sdr-find-item" + (expanded ? " is-open" : "")}>
      <div
        className="sdr-find-main"
        role="button"
        aria-expanded={expanded ? "true" : "false"}
        onClick={toggle}
      >
        {thumbUrl ? (
          <img
            className="sdr-find-avatar"
            src={thumbUrl}
            alt=""
            loading="lazy"
          />
        ) : (
          <div className="sdr-find-avatar sdr-find-avatar--empty">
            {String(candidate.name || "?")
              .slice(0, 1)
              .toUpperCase()}
          </div>
        )}

        <div className="sdr-find-info">
          <div className="sdr-find-name">
            <span className="sdr-find-name-main">{candidate.name || ""}</span>
            {cc || gender || age ? (
              <span className="sdr-find-meta">
                {cc ? (
                  <>
                    {" · "}
                    <CountryFlag cc={cc} />
                  </>
                ) : null}
                {gender ? ` · ${gender}` : ""}
                {age ? ` · ${t("performer.age", { age })}` : ""}
              </span>
            ) : null}
          </div>
          {aliases.length ? (
            <div className="sdr-find-sub">
              {aliases.slice(0, 3).join(" / ")}
              {aliases.length > 3 ? (
                <>
                  {" "}
                  <span className="sdr-find-badge">{`+${
                    aliases.length - 3
                  }`}</span>
                </>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="sdr-find-right">
          <SourceBadge result={props.result} />
        </div>
        <CaretGlyph />
      </div>
      {expanded ? <Detail result={props.result} rowKey={key} /> : null}
    </div>
  );
}

export function FindBlock(): unknown {
  const [term, setTerm] = React.useState(
    _state.findTerm || _state.performerName || ""
  );

  const submit = () => {
    const value = term.trim();
    if (!value) return;
    runFindPerformer(value);
  };

  return (
    <div className="sdr-find">
      <div className="sdr-find-row">
        <input
          type="text"
          className="clearable-text-field form-control"
          placeholder={t("find.placeholder")}
          value={term}
          onChange={(event: { target: { value: string } }) =>
            setTerm(event.target.value)
          }
          onKeyDown={(event: { key: string; preventDefault(): void }) => {
            if (event.key === "Enter") {
              event.preventDefault();
              submit();
            }
          }}
        />
        <button
          type="button"
          className="sdr-btn sdr-btn-sm sdr-btn-primary"
          onClick={submit}
        >
          {t("find.search")}
        </button>
      </div>

      {_state.findState === "loading" ? (
        <div className="sdr-find-note">
          <div className="sdr-spinner sdr-spinner-sm" />
          <span>{t("find.searching")}</span>
        </div>
      ) : _state.findState === "fail" ? (
        <div className="sdr-find-note sdr-find-note--error">
          <span>{t("find.failed", { message: _state.findMessage || "" })}</span>
        </div>
      ) : _state.findState === "empty" ? (
        <div className="sdr-find-note">
          <span>{t("find.empty")}</span>
        </div>
      ) : findResults().length ? (
        <div className="sdr-find-list">
          {findResults().map((result) => (
            <Row key={findRowKey(result)} result={result} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** The entry button in the content-state meta row. */
export function FindEntryButton(props: {
  size?: string;
  kind?: string;
}): unknown {
  return (
    <button
      type="button"
      className={`sdr-btn sdr-btn-${props.size === "lg" ? "lg" : "sm"} sdr-btn-${
        props.kind || "primary"
      }`}
      title={t("find.entry.title")}
      onClick={() => toggleFind()}
    >
      {t("find.entry")}
    </button>
  );
}

export function IgnoredPerformerPane(props: {
  hit: IgnoredPerformerHit;
}): unknown {
  return (
    <div className="sdr-panel sdr-panel--warn">
      <div className="sdr-panel-head">
        <span className="sdr-panel-icon sdr-panel-icon--warn">
          <svg viewBox="0 0 512 512" aria-hidden="true">
            <path
              fill="currentColor"
              d="M256 32c14.2 0 27.3 7.5 34.5 19.8l216 368c7.3 12.4 7.3 27.7 .2 40.1S486.3 480 472 480L40 480c-14.3 0-27.6-7.7-34.7-20.1s-7-27.8 .2-40.1l216-368C228.7 39.5 241.8 32 256 32zm0 128c-13.3 0-24 10.7-24 24l0 112c0 13.3 10.7 24 24 24s24-10.7 24-24l0-112c0-13.3-10.7-24-24-24zm32 224a32 32 0 1 0 -64 0 32 32 0 1 0 64 0z"
            />
          </svg>
        </span>
        <div className="sdr-panel-title">{t("find.ignored.title")}</div>
      </div>
      <div className="sdr-panel-body">
        <div className="sdr-panel-desc">{t("find.ignored.desc")}</div>
      </div>
      <div className="sdr-actions">
        <button
          type="button"
          className="sdr-btn sdr-btn-lg sdr-btn-primary"
          onClick={() => restoreIgnoredPerformer(props.hit)}
        >
          {t("find.ignored.restore")}
        </button>
      </div>
    </div>
  );
}

// ─── Hosts for the DOM renderer ───────────────────────────────────────────
// One root per kind: the engine mounts into a fresh node after each render, so
// mounting again unmounts the previous root instead of leaking it.

interface Root {
  render(node: unknown): void;
  unmount(): void;
}

function mountInto(
  host: Element,
  node: unknown,
  previous: Root | null
): Root | null {
  previous?.unmount();
  const client = getReactDOMClient();
  if (!client || !hasReact()) return null;
  const root = client.createRoot(host);
  root.render(node);
  return root;
}

let findRoot: Root | null = null;
let entryRoot: Root | null = null;
let ignoredRoot: Root | null = null;

export function mountFindBlock(container: Element): void {
  const holder = document.createElement("div");
  container.replaceChildren(holder);
  findRoot = mountInto(holder, React.createElement(FindBlock, null), findRoot);
}

export function mountFindEntry(
  container: Element,
  size?: string,
  kind?: string
): void {
  const holder = document.createElement("div");
  container.replaceChildren(holder);
  entryRoot = mountInto(
    holder,
    React.createElement(FindEntryButton, { size, kind }),
    entryRoot
  );
}

export function mountIgnoredPerformerPane(
  container: Element,
  hit: IgnoredPerformerHit
): void {
  const holder = document.createElement("div");
  container.replaceChildren(holder);
  ignoredRoot = mountInto(
    holder,
    React.createElement(IgnoredPerformerPane, { hit }),
    ignoredRoot
  );
}
