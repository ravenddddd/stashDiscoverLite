import io

p = "src/styles/index.css"
s = io.open(p, encoding="utf-8").read()


def rep(old, new, n=1):
    global s
    assert s.count(old) == n, (old[:60], s.count(old))
    s = s.replace(old, new)


rep('''.sdr-dp-viewtoggle {
  display: inline-flex;
  border: 1px solid var(--sdr-sx-ui3);
  border-radius: 8px;
  overflow: hidden;
}
.sdr-dp-viewtoggle button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 33px;   /* 33 + 上下各 1px 边框 = 34，和 select / 多选按钮同一基线 */
  border: none;
  background: transparent;
  color: var(--sdr-sx-tx3);
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.sdr-dp-viewtoggle button + button { border-left: 1px solid var(--sdr-sx-ui3); }
.sdr-dp-viewtoggle button:hover { color: var(--sdr-sx-tx); }
.sdr-dp-viewtoggle button.on {
  background: var(--sdr-sx-acc);
  color: var(--sdr-sx-acc-tx);
}
.sdr-dp-viewtoggle svg { width: 15px; height: 15px; }
''', "")

start = s.index("/* The modal body already scrolls. Stash's .table-list caps its height and")
end = s.index(".sdr-dp-pagerow {")
s = s[:start] + s[end:]

rep('''.sdr-scene-table tbody tr.sdr-row-new > td {
  background-color: color-mix(in srgb, var(--sdr-sx-re) 14%, transparent);
}
.sdr-scene-table tbody tr.sdr-row-new .cover_image-data {
  outline: 2px solid var(--sdr-sx-re);
  outline-offset: -2px;
}
''', "")

rep(".sdr-dp-toolbar.is-selecting .sdr-dp-tools > .sdr-dp-viewtoggle { display: inline-flex; }\n", "")

rep('''.scene-card.is-sel .sdr-dp-selbox,
.sdr-scene-table tr.is-sel .sdr-dp-selbox {''',
'''.scene-card.is-sel .sdr-dp-selbox {''')

rep('''.sdr-dp-page.is-selecting .sdr-scene-table tbody tr { cursor: pointer; }
.sdr-scene-table td:first-child { position: relative; }
.sdr-scene-table td .sdr-dp-selbox { top: 4px; left: 4px; width: 22px; height: 22px; }
.sdr-scene-table tbody tr.is-sel {
  background: color-mix(in srgb, var(--sdr-sx-acc) 16%, transparent);
}
''', "")

rep('''.sdr-tab-pane .scene-card.is-sel .sdr-dp-selbox,
.sdr-tab-pane .sdr-scene-table tr.is-sel .sdr-dp-selbox {''',
'''.sdr-tab-pane .scene-card.is-sel .sdr-dp-selbox {''')

rep(".sdr-tab-pane.is-selecting .sdr-scene-table tbody tr { cursor: pointer; }\n", "")

io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("css cleaned")
