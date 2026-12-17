(() => {
    const make = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text });

    const style = make(
        "style",
        "",
        `
@import url("https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600&display=swap");
:root {
    --om_font: "JetBrains Mono", monospace;
    --om_bg: #f2f2f4;
    --om_text: #111111;
    --om_box: #ffffff;
    --om_go: #dcdce1;
    --om_go_text: #111111;
    --om_green: #16a34a;
    --om_red: #dc2626;
    --om_green_bg: rgba(22, 163, 74, 0.12);
    --om_red_bg: rgba(220, 38, 38, 0.12);
}
@media (prefers-color-scheme: dark) {
    :root {
        --om_bg: #1c1c1e;
        --om_text: #f2f2f7;
        --om_box: #2a2a2d;
        --om_go: #3a3a3f;
        --om_go_text: #ffffff;
        --om_green: #34d058;
        --om_red: #ff5f5f;
        --om_green_bg: rgba(52, 208, 88, 0.12);
        --om_red_bg: rgba(255, 95, 95, 0.12);
    }
}
.om_btn, .om_url {
    box-sizing: border-box;
    width: 100%;
    height: 52px;
    margin: 0;
    border-radius: 14px;
    font-family: var(--om_font);
    font-size: 14px;
}
.om_btn {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 14px 16px;
    flex: 1;
    border: 1px solid transparent;
    font-weight: 600;
    transition: transform 0.1s ease;
}
.om_btn:active { transform: scale(0.96); }
.om_sheet {
    position: fixed;
    inset: auto 0 0 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
    margin: 0;
    padding: 16px;
    border: none;
    border-radius: 24px 24px 0 0;
    background: var(--om_bg);
    color: var(--om_text);
    font-family: var(--om_font);
    box-shadow: 0 -4px 24px rgba(0, 0, 0, 0.3);
}
.om_sheet::backdrop { background: rgba(0, 0, 0, 0.4); }
.om_row { display: flex; gap: 10px; }
.om_go { border: none; background: var(--om_go); color: var(--om_go_text); }
.om_url {
    padding: 14px;
    background: var(--om_box);
    color: var(--om_text);
    font-size: 13px;
    word-break: break-all;
    overflow-x: hidden;
    overflow-y: auto;
    user-select: all;
    -webkit-user-select: all;
}`,
    );

    const tones = {
        allow: { color: "--om_green", bg: "--om_green_bg" },
        block: { color: "--om_red", bg: "--om_red_bg" },
    };

    const tint = (el, key) => {
        const { color, bg } = tones[key];
        Object.assign(el.style, {
            color: `var(${color})`,
            borderColor: `var(${color})`,
            background: `var(${bg})`,
        });
    };

    const is_outside = (dialog, e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    const ask_user = (target_url) =>
        new Promise((resolve) => {
            style.isConnected || document.documentElement.append(style);
            const dialog = make("dialog", "om_sheet");
            const row = make("div", "om_row");
            const allow_button = make("button", "om_btn", "Allow");
            const block_button = make("button", "om_btn", "Block");
            tint(allow_button, "allow");
            tint(block_button, "block");
            const url_box = make("div", "om_url", target_url);
            const go_button = make("button", "om_btn om_go", "Go to Website");

            row.append(allow_button, block_button);
            dialog.append(row, url_box, go_button);
            document.documentElement.append(dialog);

            const finish = (result) => {
                dialog.close();
                dialog.remove();
                resolve(result);
            };

            allow_button.onclick = () => finish("allow");
            block_button.onclick = () => finish("block");
            go_button.onclick = () => finish("go");
            dialog.oncancel = (e) => {
                e.preventDefault();
                finish(null);
            };
            dialog.onclick = (e) => {
                if (is_outside(dialog, e)) finish(null);
            };

            dialog.showModal();
        });

    const KEY = "om_domains";
    const lists = { allowed: new Set(), blocked: new Set() };
    const pick = { allow: ["allowed", "blocked"], block: ["blocked", "allowed"] };
    const snoozed = new Map();
    const is_top = window === window.top;
    let loaded = false;
    let bypass_key = null;
    let prompting = false;

    const ready = OM.storage
        .get(KEY, {})
        .then((saved) => {
            for (const name in lists) lists[name] = new Set(saved?.[name] ?? []);
        })
        .catch(() => {})
        .finally(() => {
            loaded = true;
        });

    const save = () => OM.storage.set(KEY, { allowed: [...lists.allowed], blocked: [...lists.blocked] });

    const remember = (key, add, drop) => {
        lists[add].add(key);
        lists[drop].delete(key);
        save();
    };

    const parse = (u) => {
        try {
            return new URL(u, location.href);
        } catch {
            return null;
        }
    };

    const key_of = (u) => {
        const url = parse(u);
        if (!url || url.protocol === "javascript:") return null;
        if (url.protocol === "blob:") return key_of(url.pathname);
        return url.hostname.replace(/^www\./, "") || url.protocol;
    };

    const self_key = key_of(location.href);

    const original_open = window.open;
    const original_submit = HTMLFormElement.prototype.submit;
    const original_click = HTMLAnchorElement.prototype.click;
    const original_dispatch = EventTarget.prototype.dispatchEvent;
    const original_frame = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "contentWindow");

    const resume = (url, run) => {
        bypass_key = key_of(url);
        setTimeout(() => {
            bypass_key = null;
        }, 1000);
        run(url);
    };

    const guard = (url, run) => {
        const key = key_of(url);
        if (key === null || key === self_key || key === bypass_key) return false;
        if (!loaded) {
            ready.then(() => guard(url, run) || resume(url, run));
            return true;
        }
        if (lists.allowed.has(key)) return false;
        if (lists.blocked.has(key) || prompting || !is_top || snoozed.get(key) > Date.now()) return true;

        prompting = true;
        ask_user(url).then((choice) => {
            prompting = false;
            if (pick[choice]) remember(key, ...pick[choice]);
            if (choice === "allow" || choice === "go") resume(url, run);
            if (choice === null) snoozed.set(key, Date.now() + 5000);
        });
        return true;
    };

    const go_here = (url) => {
        location.href = url;
    };

    const guard_anchor = (a) => {
        const target = a.target || document.querySelector("base[target]")?.target || "_self";
        return guard(a.href, (u) => (target === "_self" ? go_here(u) : original_open.call(window, u, target)));
    };

    const guard_form = (form, submitter) => {
        const action = submitter?.getAttribute("formaction") ?? form.getAttribute("action") ?? "";
        return guard(parse(action)?.href, () => original_submit.call(form));
    };

    window.navigation?.addEventListener("navigate", (e) => {
        if (e.cancelable && e.navigationType !== "traverse" && guard(e.destination.url, go_here)) e.preventDefault();
    });

    for (const type of ["click", "auxclick"]) {
        window.addEventListener(
            type,
            (e) => {
                const a = e.composedPath().find((n) => n.matches?.("a[href], area[href]"));
                if (a && guard_anchor(a)) {
                    e.preventDefault();
                    e.stopImmediatePropagation();
                }
            },
            true,
        );
    }

    window.addEventListener(
        "submit",
        (e) => {
            if (guard_form(e.target, e.submitter)) {
                e.preventDefault();
                e.stopImmediatePropagation();
            }
        },
        true,
    );

    HTMLAnchorElement.prototype.click = function () {
        return guard_anchor(this) ? undefined : original_click.call(this);
    };

    EventTarget.prototype.dispatchEvent = function (e) {
        return e.type === "click" && this instanceof HTMLAnchorElement && guard_anchor(this) ? false : original_dispatch.call(this, e);
    };

    HTMLFormElement.prototype.submit = function () {
        return guard_form(this) ? undefined : original_submit.call(this);
    };

    const open_guard = (u, ...rest) => {
        const url = u ? parse(u)?.href : "about:blank";
        const run = () => original_open.call(window, u, ...rest);
        return url && guard(url, run) ? null : run();
    };

    Object.defineProperty(window, "open", { value: open_guard, writable: false, configurable: false });

    Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", {
        ...original_frame,
        get() {
            const w = original_frame.get.call(this);
            try {
                w.open = open_guard;
            } catch {}
            return w;
        },
    });

    new MutationObserver((records) => {
        for (const { addedNodes } of records) {
            for (const node of addedNodes) {
                const meta = node.matches?.("meta[http-equiv=refresh i]") ? node : node.querySelector?.("meta[http-equiv=refresh i]");
                const url = meta?.content.match(/url\s*=\s*['"]?([^'"]+)/i)?.[1];
                if (url && guard(url, go_here)) meta.remove();
            }
        }
    }).observe(document, { childList: true, subtree: true });
})();
