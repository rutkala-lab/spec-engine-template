// Without a window the browser opens no visible list for a <select>. This draws the list inside the page, so that a click
// on an option works as it does for a person. From my-house (docs/dev/agents/select-shim.js).
(() => {
  let open = null;
  const close = () => {
    open?.box.remove();
    open = null;
  };
  const choose = (select, index) => {
    close();
    if (select.selectedIndex === index) return;
    select.selectedIndex = index;
    select.dispatchEvent(new Event("input", { bubbles: true }));
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const show = (select) => {
    const at = select.getBoundingClientRect();
    const box = document.createElement("div");
    box.style.cssText = `position:fixed;z-index:2147483647;left:${at.left}px;min-width:${at.width}px;background:#fff;color:#000;border:1px solid #767676;font:14px system-ui;box-shadow:0 2px 6px rgba(0,0,0,.3);max-height:320px;overflow:auto;text-align:left`;
    const row = (text, css) => {
      const el = document.createElement("div");
      el.textContent = text;
      el.style.cssText = `padding:3px 10px;cursor:default;white-space:nowrap;${css}`;
      box.append(el);
      return el;
    };
    let group = null;
    for (const [index, option] of [...select.options].entries()) {
      if (option.hidden) continue;
      const parent = option.parentElement.tagName === "OPTGROUP" ? option.parentElement : null;
      if (parent && parent !== group) row(parent.label, "font-weight:700");
      group = parent;
      const off = option.disabled || parent?.disabled;
      const el = row(option.label, `${index === select.selectedIndex ? "background:#1967d2;color:#fff;" : ""}${off ? "color:#aaa;" : ""}${parent ? "padding-left:22px" : ""}`);
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!off) choose(select, index);
      });
    }
    // Inside an open dialog, because nothing outside it can be clicked.
    (select.closest("dialog[open]") ?? document.body).append(box);
    const height = box.offsetHeight;
    box.style.top = `${at.bottom + height < innerHeight ? at.bottom : Math.max(0, at.top - height)}px`;
    open = { box, select };
  };
  addEventListener(
    "mousedown",
    (e) => {
      const target = e.composedPath()[0];
      if (open?.box.contains(target)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const select = target.closest?.("select");
      const again = open?.select === select;
      close();
      if (!select || select.multiple || select.size > 1 || select.disabled) return;
      e.preventDefault();
      select.focus();
      if (!again) show(select);
    },
    true,
  );
  addEventListener("keydown", close, true);
  addEventListener("scroll", (e) => !open?.box.contains(e.target) && close(), true);
})();
