/**
 * The settings page's Test button.
 *
 * Injected the way External Player Launcher does it: patch SettingGroup, act
 * only on this plugin's own card, and put the button left of the forum link.
 * It cannot be a yml setting — those render input controls, not buttons. It is
 * independent of the Discover page switch: someone who turned the page off
 * still needs to test the connections.
 */
import {
  pluginErrorMessage,
  runPluginOp,
  type ServerText,
  serverText,
} from "@/api/plugin-op";
import { PLUGIN_ID } from "@/constants";
import { t } from "@/lib/i18n";
import { type PluginApiLike, pluginApi } from "@/native/plugin-api";

/** A React element as the patch code walks it: only props and type matter. */
interface TreeElement {
  props?: {
    children?: unknown;
    pluginID?: string;
    href?: unknown;
    [key: string]: unknown;
  };
  type?: { displayName?: string };
  [key: string]: unknown;
}

/** One connection result, as the `test` op returns it. */
interface TestItem {
  ok?: boolean;
  label?: string;
  detail?: unknown;
  hint?: unknown;
}

interface TestState {
  loading: boolean;
  items: TestItem[] | null;
  error: string | null;
}

export function installSettingsTestButton(): void {
  const Api: PluginApiLike | undefined = pluginApi();
  if (!Api?.patch || !Api.React) return;
  const React = Api.React;
  const ReactDOM = Api.ReactDOM;
  // Stash 的 PluginApi.components 里没有 Button（External Player Launcher 取的是
  // 这个位置，在本版本拿到 undefined，按钮就静默不出现）—— 按钮在 Bootstrap 里。
  const Bootstrap = Api.libraries?.Bootstrap || {};
  const Button = Bootstrap.Button || Api.components?.Button;
  if (!Button || !ReactDOM || typeof ReactDOM.createPortal !== "function")
    return;
  // 图标：Stash 暴露的是 ReactFontAwesome（组件）+ FontAwesomeSolid（图标定义），
  // 不是 FontAwesome 一个包。缺了就不画图标，按钮照常可用。
  const FAComp = Api.libraries?.ReactFontAwesome || {};
  const FASolid = Api.libraries?.FontAwesomeSolid || {};
  const FaIcon = FAComp.FontAwesomeIcon;
  const faFlask = FASolid.faFlask;

  // 在 React 元素树里找第一个满足 predicate 的节点，按 position 插入。
  // 跟 External Player Launcher 同一套写法：Stash 的设置卡片没有可用的
  // 插槽，只能在 render 结果上就地改 children。
  function injectIntoTree(
    node: TreeElement | null | undefined,
    predicate: (element: TreeElement) => boolean,
    position: string,
    newEl: unknown
  ): boolean {
    if (!node?.props) return false;
    if (
      predicate(node) &&
      (position === "appendChild" || position === "prependChild")
    ) {
      const c = node.props.children;
      const arr: unknown[] = !c ? [] : Array.isArray(c) ? c : [c];
      if (position === "appendChild") arr.push(newEl);
      else arr.unshift(newEl);
      node.props.children = arr;
      return true;
    }
    let children = node.props.children;
    if (!children) return false;
    if (!Array.isArray(children) && predicate(children as TreeElement)) {
      children = node.props.children = [children];
    }
    if (Array.isArray(children)) {
      for (let i = 0; i < children.length; i++) {
        if (!children[i]) continue;
        if (predicate(children[i] as TreeElement)) {
          if (position === "before") {
            children.splice(i, 0, newEl);
            return true;
          }
          if (position === "after") {
            children.splice(i + 1, 0, newEl);
            return true;
          }
          return injectIntoTree(
            children[i] as TreeElement,
            () => true,
            position,
            newEl
          );
        }
        if (
          injectIntoTree(children[i] as TreeElement, predicate, position, newEl)
        )
          return true;
      }
    } else {
      return injectIntoTree(
        children as TreeElement,
        predicate,
        position,
        newEl
      );
    }
    return false;
  }

  function TestRow(props: { item?: TestItem }): unknown {
    const it = props.item || {};
    return React.createElement(
      "div",
      { className: "sdr-test-row " + (it.ok ? "is-ok" : "is-bad") },
      React.createElement(
        "span",
        { className: "sdr-test-mark" },
        it.ok ? "✓" : "✗"
      ),
      React.createElement(
        "div",
        { className: "sdr-test-body" },
        React.createElement(
          "div",
          { className: "sdr-test-name" },
          String(it.label || "")
        ),
        React.createElement(
          "div",
          { className: "sdr-test-detail" },
          serverText(it.detail as ServerText | null | undefined)
        ),
        it.hint
          ? React.createElement(
              "div",
              { className: "sdr-test-hint" },
              serverText(it.hint as ServerText | null | undefined)
            )
          : null
      )
    );
  }

  function TestDialog(props: {
    state: TestState;
    onClose(): void;
    onRun(): void;
  }): unknown {
    const st = props.state;
    function close(e: { target: unknown; currentTarget: unknown } | null) {
      if (e && e.target !== e.currentTarget) return;
      props.onClose();
    }
    let body: unknown = null;
    if (st.loading) {
      body = React.createElement(
        "div",
        { className: "sdr-test-wait" },
        React.createElement(
          "span",
          { className: "sdr-dp-loading-dots" },
          React.createElement("i"),
          React.createElement("i"),
          React.createElement("i")
        ),
        React.createElement("span", null, t("test.testing"))
      );
    } else if (st.error) {
      body = React.createElement(
        "div",
        { className: "sdr-test-err" },
        st.error
      );
    } else {
      body = (st.items || []).map((it, i) => {
        return React.createElement(TestRow, { key: i, item: it });
      });
    }
    const foot = React.createElement(
      "div",
      { className: "sdr-test-foot" },
      React.createElement(
        Button,
        { variant: "secondary", onClick: props.onRun, disabled: st.loading },
        t("test.again")
      ),
      React.createElement(
        Button,
        { variant: "primary", onClick: props.onClose },
        t("test.close")
      )
    );
    return ReactDOM!.createPortal(
      React.createElement(
        "div",
        { className: "sdr-test-overlay", onClick: close },
        React.createElement(
          "div",
          { className: "sdr-test-panel", role: "dialog" },
          React.createElement(
            "div",
            { className: "sdr-test-title" },
            t("test.title")
          ),
          React.createElement("div", { className: "sdr-test-list" }, body),
          foot
        )
      ),
      document.body
    );
  }

  function TestButton(): unknown {
    const s1 = React.useState(false),
      open = s1[0],
      setOpen = s1[1];
    const s2 = React.useState<TestState>({
        loading: false,
        items: null,
        error: null,
      }),
      state = s2[0],
      setState = s2[1];

    function run(): void {
      setState({ loading: true, items: null, error: null });
      runPluginOp({ mode: "test" })
        .then((r) => {
          let out: unknown = r;
          if (typeof out === "string") {
            try {
              out = JSON.parse(out);
            } catch {
              /* keep the raw string; the error branch reports it */
            }
          }
          const result = out as
            | { error?: unknown; items?: TestItem[] }
            | null
            | undefined;
          if (result?.error) throw new Error(String(result.error));
          setState({
            loading: false,
            items: result?.items || [],
            error: null,
          });
        })
        .catch((e: unknown) => {
          setState({
            loading: false,
            items: null,
            error: pluginErrorMessage(e),
          });
        });
    }

    function openIt(): void {
      setOpen(true);
      if (!state.items && !state.loading) run();
    }
    // 刻意用 <a> 而不是 <button>：Collapsable Plugin Settings 把插件卡片头部
    // 里「最后一个 button」认成启用开关，插进去的 button 会被它改造成开关
    // （按钮被压成 39px 的滑块，点击也变成启用/禁用）。<a> 不进那个选择器。
    // 配色交给主题：btn-primary 跟 External Player Launcher 的「设置」一致
    // （用户 2026-11-02 反馈 btn-secondary 是灰的、不跟主题走）。
    const trigger = React.createElement(
      "a",
      {
        className: "btn btn-primary sdr-test-btn",
        role: "button",
        tabIndex: 0,
        onClick: (e: { preventDefault(): void }) => {
          e.preventDefault();
          openIt();
        },
        onKeyDown: (e: { key: string; preventDefault(): void }) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openIt();
          }
        },
      },
      FaIcon && faFlask
        ? React.createElement(FaIcon, {
            icon: faFlask,
            className: "sdr-test-ico",
          })
        : null,
      t("test.button")
    );

    return React.createElement(
      React.Fragment,
      null,
      trigger,
      open
        ? React.createElement(TestDialog, {
            state: state,
            onClose: () => {
              setOpen(false);
            },
            onRun: run,
          })
        : null
    );
  }

  try {
    Api.patch.after("SettingGroup", (rawProps, _ctx, original) => {
      const props = rawProps as {
        children?: unknown;
        topLevel?: TreeElement;
      };
      // 这段跑在 Stash 自己的 render 里，抛异常会把整页换成错误页（设置页
      // 跟着消失、无从恢复）→ 出什么事都原样返回。
      try {
        const kids = props.children;
        const owner = Array.isArray(kids) ? (kids[1] as TreeElement) : null;
        const pid = owner?.props?.pluginID;
        if (pid !== PLUGIN_ID) return original;
        const element = React.createElement(TestButton, null);
        // 位置：卡片头部「插件论坛链接」按钮的左边（用户 2026-11-02，对齐
        // External Player Launcher 的「设置」）。那个链接是带 href 的
        // Bootstrap Button，认 type.displayName + props.href 就能精确定位，
        // 不会误命中旁边的启用开关。
        const placed = injectIntoTree(
          props.topLevel,
          (node) =>
            Boolean(node.type?.displayName === "Button" && node.props?.href),
          "before",
          element
        );
        // 兜底：将来 Stash 改版去掉论坛链接按钮时，挂到头部末尾（上一版行为）。
        if (!placed && props.topLevel && props.topLevel.props) {
          const c = props.topLevel.props.children;
          props.topLevel.props.children = (Array.isArray(c) ? c : [c]).concat([
            element,
          ]);
        }
      } catch (e) {
        console.warn("[SDR] settings test button inject failed:", e);
      }
      return original;
    });
  } catch (e) {
    console.warn("[SDR] SettingGroup patch failed:", e);
  }
}
