(() => {
    if (window.cross_block == true) return console.log(`Prevention is Better than Cure !`);
    window.cross_block = true;

    // ---------- natives captured before any page script runs ----------
    const native_open = window.open;
    const native_click = HTMLElement.prototype.click;
    const native_submit = HTMLFormElement.prototype.submit;
    const native_request_submit = HTMLFormElement.prototype.requestSubmit;
    const get_attr = Element.prototype.getAttribute;
    const is_top = window.top === window;
    const has_nav = is_top && typeof window.navigation?.addEventListener == "function";

    // ======================= UI =======================
    const css_text = `
        .om_sheet[open] {
            display: flex;
            flex-direction: column;
            gap: 12px;
            position: fixed;
            inset: auto 0 0;
            width: auto;
            max-width: none;
            margin: 0;
            padding: 16px 16px max(16px, env(safe-area-inset-bottom));
            border: 0;
            border-radius: 24px 24px 0 0;
            box-shadow: 0 -4px 24px rgb(0 0 0 / .3);
            color-scheme: light dark;
            background: light-dark(#f2f2f4, #1c1c1e);
            color: light-dark(#111, #f2f2f7);
            font: 14px "JetBrains Mono", monospace;
        }
        .om_sheet::backdrop { background: rgb(0 0 0 / .4); }
        .om_row { display: flex; gap: 10px; }
        .om_btn, .om_url {
            box-sizing: border-box;
            padding: 14px;
            border: 0;
            border-radius: 14px;
            font: inherit;
            color: inherit;
        }
        .om_btn {
            min-height: 52px;
            font-weight: 600;
            transition: scale .1s;
        }
        .om_btn[hidden] { display: none; }
        .om_btn:active { scale: .96; }
        .om_row .om_btn {
            flex: 1;
            color: var(--color);
            background: color-mix(in srgb, var(--color) 12%, transparent);
        }
        .om_row .om_btn:first-child { --color: light-dark(#16a34a, #34d058); }
        .om_row .om_btn:last-child { --color: light-dark(#dc2626, #ff5f5f); }
        .om_go { background: light-dark(#dcdce1, #3a3a3f); }
        .om_label { padding: 0 4px; font-size: 12px; opacity: .65; overflow-wrap: anywhere; }
        .om_url {
            height: auto;
            max-height: 96px;
            overflow: auto;
            overflow-wrap: anywhere;
            font-size: 13px;
            background: light-dark(#fff, #2a2a2d);
            user-select: all;
        }
        .om_url b { font-weight: 700; }`;

    const _element = (tag, options) => Object.assign(document.createElement(tag), options);
    const _ui_element = (tag, className, textContent) => _element(tag, { className, textContent });

    const link = _element("link", {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600&display=swap",
    });
    const host = _element("div", { id: "om_host" });
    host.style.cssText = "all:initial";
    const shadow_root = host.attachShadow({ mode: "closed" });
    try {
        // constructed sheets are not blocked by a page's style-src CSP
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css_text);
        shadow_root.adoptedStyleSheets = [sheet];
    } catch (_) {
        shadow_root.append(_element("style", { textContent: css_text }));
    }

    const dialog = _ui_element("dialog", "om_sheet", "");
    const label_box = _ui_element("div", "om_label", "");
    const row_box = _ui_element("div", "om_row", "");
    const allow_button = _ui_element("button", "om_btn", "Allow");
    const block_button = _ui_element("button", "om_btn", "Block");
    block_button.autofocus = true; // stray Enter lands on the safe button
    row_box.append(allow_button, block_button);
    const url_box = _ui_element("div", "om_url", "");
    const go_button = _ui_element("button", "om_btn om_go", "Go to Website");
    dialog.append(label_box, row_box, url_box, go_button);
    shadow_root.append(dialog);

    const dismiss_click = (dialog, event) => {
        const r = dialog.getBoundingClientRect();
        return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom;
    };

    const _ui_ready = () => {
        if (host.isConnected == true && link.isConnected == true) return true;
        if (document.documentElement instanceof Element == false) return false;
        document.documentElement.append(link, host);
        return true;
    };
    const ui_ready = () =>
        new Promise((resolve) => {
            if (_ui_ready()) return resolve();
            const observer = new MutationObserver(() => {
                if (_ui_ready() == true) {
                    observer.disconnect();
                    resolve();
                }
            });
            observer.observe(document, { childList: true });
        });

    const render_url = (href) => {
        let u = null;
        try {
            u = new URL(href);
        } catch (_) {}
        if (u == null || u.host == "") return url_box.replaceChildren(href);
        const credentials = u.username || u.password ? `${u.username}${u.password ? ":" + u.password : ""}@` : "";
        url_box.replaceChildren(`${u.protocol}//${credentials}`, _ui_element("b", "", u.host), u.pathname + u.search + u.hash);
    };

    // resolves "allow" | "block" | "go" | null (null = dismissed)
    let dialog_busy = false;
    let settle_current = null;
    const show_dialog = ({ kind, href, from }) => {
        if (dialog_busy == true) {
            if (dialog.isConnected == false) settle_current?.(null); // page ripped the dialog out
            return Promise.resolve(null);
        }
        dialog_busy = true;
        return ui_ready()
            .then(
                () =>
                    new Promise((resolve) => {
                        const popup = kind == "popup";
                        label_box.textContent = popup ? `New tab requested by ${from}` : `Leaving ${from}`;
                        allow_button.textContent = popup ? "Open" : "Allow";
                        block_button.textContent = popup ? "Cancel" : "Block";
                        go_button.hidden = popup;
                        render_url(href);

                        const settle = (result) => {
                            dialog_busy = false;
                            settle_current = null;
                            if (dialog.open) dialog.close();
                            resolve(result);
                        };
                        settle_current = settle;
                        allow_button.onclick = (e) => e.isTrusted && settle(popup ? "go" : "allow");
                        block_button.onclick = (e) => e.isTrusted && settle(popup ? null : "block");
                        go_button.onclick = (e) => e.isTrusted && settle("go");
                        dialog.oncancel = (e) => {
                            e.preventDefault();
                            settle(null);
                        };
                        dialog.onclick = (e) => {
                            if (e.target == dialog && dismiss_click(dialog, e)) settle(null);
                        };
                        try {
                            dialog.showModal();
                        } catch (_) {
                            settle(null);
                        }
                    }),
            )
            .catch(() => {
                dialog_busy = false;
                settle_current = null;
                return null;
            });
    };

    // ======================= state =======================
    let busy = false; // a prompt flow is in progress; extra attempts are silently blocked
    let bypass = { host: "", until: 0 }; // lets our own replay through our own hooks
    const allow_once = (host) => {
        bypass = { host, until: Date.now() + 1500 };
    };
    const bypass_ok = (host) => bypass.host == host && Date.now() < bypass.until;
    let last_form = null;
    const note_form = (form, submitter) => {
        last_form = { form, submitter, at: performance.now() };
    };

    // ======================= allow / block lists =======================
    const lists = { allow: new Set(), block: new Set(), ready: false };
    const clean = (v) => new Set((Array.isArray(v) ? v : []).filter((x) => typeof x == "string").map((x) => x.trim().toLowerCase()));
    const refresh = async () => {
        try {
            const [allow, block] = await Promise.all([OM.storage.get("allow_list", []), OM.storage.get("block_list", [])]);
            lists.allow = clean(allow);
            lists.block = clean(block);
            lists.ready = true;
        } catch (_) {}
    };
    const save = async (key, hostname) => {
        try {
            const stored = await OM.storage.get(key, []);
            const list = Array.isArray(stored) ? stored : [];
            if (list.includes(hostname) == false) await OM.storage.set(key, [...list, hostname]);
            (key == "allow_list" ? lists.allow : lists.block).add(hostname);
        } catch (_) {}
    };
    const verdict = (hostname) => (lists.ready == false ? "ask" : lists.block.has(hostname) ? "block" : lists.allow.has(hostname) ? "allow" : "ask");
    const by_list = (hostname) => {
        const v = verdict(hostname);
        return v == "allow" ? "pass" : v == "block" ? "block" : "ask_domain";
    };

    // ======================= helpers =======================
    const parse = (value) => {
        try {
            return new URL(value, document.baseURI);
        } catch (_) {
            return null;
        }
    };
    const is_web = (u) => u.protocol == "http:" || u.protocol == "https:";
    const here = () => location.hostname || "this page";
    const is_link = (n) => n.nodeType == 1 && (n.localName == "a" || n.localName == "area") && n.hasAttribute("href");
    const is_descendant = (w) => {
        try {
            for (let n = w; n != null && n != n.parent; n = n.parent) if (n.parent == window) return true;
        } catch (_) {}
        return false;
    };

    // "self" = navigates this window, "newtab" = opens somewhere new, "skip" = not ours to judge
    const target_kind = (raw) => {
        const name = (raw ?? "").trim();
        const key = name.toLowerCase();
        if (name == "" || key == "_self") return "self";
        if (key == "_parent" || key == "_top") return is_top ? "self" : "skip";
        if (key == "_blank") return "newtab";
        if (name == window.name) return "self";
        const named_frame = [...document.querySelectorAll("iframe[name], frame[name]")].some((f) => f.getAttribute("name") == name);
        return named_frame ? "skip" : "newtab";
    };

    // "pass" | "block" (silent) | "ask_domain" | "ask_popup"
    const decide = (u, newtab, trusted) => {
        if (bypass_ok(u.hostname)) return "pass";
        const cross = u.hostname != location.hostname;
        if (newtab == false) {
            if (is_top == false || cross == false) return "pass";
            return by_list(u.hostname);
        }
        if (trusted == true && cross == false) return "pass"; // user clicked a same-site new-tab link
        if (trusted == true && is_top == true) return by_list(u.hostname);
        if (is_top == true && lists.ready == true && u.hostname != "" && lists.block.has(u.hostname)) return "block";
        return "ask_popup";
    };

    // ======================= prompt flows =======================
    const run_domain = async (u, replay) => {
        if (busy == true) return;
        busy = true;
        let go = false;
        try {
            await refresh(); // always decide on fresh lists
            const known = verdict(u.hostname);
            if (known == "allow") go = true;
            else if (known == "ask") {
                const result = await show_dialog({ kind: "domain", href: u.href, from: here() });
                if (result == "allow") {
                    go = true;
                    await save("allow_list", u.hostname);
                } else if (result == "block") await save("block_list", u.hostname);
                else if (result == "go") go = true;
            } // known == "block" or dismissed: stay put
        } catch (_) {
            go = false;
        }
        busy = false;
        if (go == true) {
            allow_once(u.hostname);
            try {
                replay();
            } catch (_) {}
        }
    };

    const run_popup = async (u, from, replay) => {
        if (busy == true) return;
        if (lists.ready == true && u.hostname != "" && lists.block.has(u.hostname)) return;
        busy = true;
        let go = false;
        try {
            go = (await show_dialog({ kind: "popup", href: u.href, from })) == "go";
        } catch (_) {}
        busy = false;
        if (go == true) {
            allow_once(u.hostname);
            try {
                replay();
            } catch (_) {}
        }
    };

    // sub-frames can't show a usable dialog, so the top window shows it
    const ask_popup = (u, features, replay) => {
        if (is_top == true) return run_popup(u, here(), replay);
        try {
            window.top.postMessage({ om_nav: 1, href: u.href, features }, "*");
        } catch (_) {}
    };

    if (is_top == true) {
        window.addEventListener(
            "message",
            (e) => {
                const d = e.data;
                if (d == null || typeof d != "object" || d.om_nav !== 1 || typeof d.href != "string") return;
                if (e.source == null || e.source == window || is_descendant(e.source) == false) return;
                const u = parse(d.href);
                if (u == null || (is_web(u) == false && u.protocol != "about:")) return;
                let from = e.origin;
                try {
                    from = new URL(e.origin).hostname || e.origin;
                } catch (_) {}
                const feat = typeof d.features == "string" && d.features != "" ? d.features + ",noopener" : "noopener";
                run_popup(u, from, () => native_open.call(window, u.href, "_blank", feat));
            },
            true,
        );
    }

    // ======================= links =======================
    // returns true when the anchor's navigation was taken over
    const gate_anchor = (a, trusted) => {
        if (a.hasAttribute("download")) return false;
        const u = parse(get_attr.call(a, "href"));
        if (u == null || is_web(u) == false) return false;
        const kind = target_kind(get_attr.call(a, "target") ?? document.querySelector("base[target]")?.getAttribute("target"));
        if (kind == "skip" || (kind == "self" && has_nav == true)) return false; // navigate event handles self links
        const action = decide(u, kind == "newtab", trusted);
        if (action == "pass") return false;
        if (action == "ask_domain") run_domain(u, () => a.click());
        else if (action == "ask_popup") ask_popup(u, "", () => a.click());
        return true;
    };

    const click_handler = (capture) => (e) => {
        if (capture == false && e.defaultPrevented == true) return;
        if (e.isTrusted == true && (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) return; // user's own new-tab gesture
        const a = e.composedPath().find(is_link);
        if (a == null || gate_anchor(a, e.isTrusted) == false) return;
        e.preventDefault();
        if (capture == true) e.stopImmediatePropagation();
    };
    window.addEventListener("click", click_handler(true), true);
    window.addEventListener("click", click_handler(false), false); // catches href changed by page handlers

    // detached <a>.click() never reaches window listeners
    HTMLAnchorElement.prototype.click = function click() {
        let taken = false;
        try {
            taken = this.isConnected == false && gate_anchor(this, false);
        } catch (_) {}
        return taken ? undefined : native_click.apply(this, arguments);
    };

    // ======================= forms =======================
    const form_plan = (form, submitter) => {
        const method = (submitter?.getAttribute("formmethod") ?? get_attr.call(form, "method") ?? "").toLowerCase();
        if (method == "dialog") return null;
        const raw_action = submitter?.getAttribute("formaction") ?? get_attr.call(form, "action");
        const u = raw_action ? parse(raw_action) : parse(location.href);
        if (u == null || is_web(u) == false) return null;
        const raw_target =
            submitter?.getAttribute("formtarget") ?? get_attr.call(form, "target") ?? document.querySelector("base[target]")?.getAttribute("target");
        const kind = target_kind(raw_target);
        return kind == "skip" ? null : { u, newtab: kind == "newtab" };
    };

    const submit_again = (form, submitter) => {
        try {
            native_request_submit.call(form, submitter ?? undefined);
        } catch (_) {
            native_submit.call(form);
        }
    };

    window.addEventListener(
        "submit",
        (e) => {
            const form = e.target;
            if (is_top == false || form instanceof HTMLFormElement == false) return;
            note_form(form, e.submitter);
            const plan = form_plan(form, e.submitter);
            if (plan == null || (plan.newtab == false && has_nav == true)) return; // navigate event handles those
            const action = decide(plan.u, plan.newtab, e.isTrusted);
            if (action == "pass") return;
            e.preventDefault();
            e.stopImmediatePropagation();
            const submitter = e.submitter;
            const replay = () => submit_again(form, submitter);
            if (action == "ask_domain") run_domain(plan.u, replay);
            else if (action == "ask_popup") ask_popup(plan.u, "", replay);
        },
        true,
    );

    HTMLFormElement.prototype.submit = function submit() {
        const form = this;
        if (is_top == true) {
            try {
                note_form(form, null);
                const plan = form_plan(form, null);
                if (plan != null && (plan.newtab == true || has_nav == false)) {
                    const action = decide(plan.u, plan.newtab, false);
                    if (action != "pass") {
                        const replay = () => native_submit.call(form);
                        if (action == "ask_domain") run_domain(plan.u, replay);
                        else if (action == "ask_popup") ask_popup(plan.u, "", replay);
                        return;
                    }
                }
            } catch (_) {}
        }
        return native_submit.call(form);
    };

    // ======================= window.open =======================
    // returns true when the native open should proceed
    const handle_open = (url, target, features) => {
        const raw = url == null || url === "" ? "about:blank" : String(url);
        const u = parse(raw);
        if (u == null || (is_web(u) == false && u.protocol != "about:")) return true; // mailto:, javascript:, blob: ...
        const tgt = target == null || target === "" ? "_blank" : String(target);
        const feat = features == null ? "" : String(features);
        const kind = target_kind(tgt);
        if (kind == "newtab") {
            const action = decide(u, true, false); // popups always get interrupted, clicked or not
            if (action == "pass") return true;
            if (action == "ask_popup") ask_popup(u, feat, () => native_open.call(window, u.href, tgt, feat));
            return false;
        }
        if (kind == "self" && is_top == true && is_web(u)) {
            const action = decide(u, false, true);
            if (action == "pass") return true;
            if (action == "ask_domain") run_domain(u, () => native_open.call(window, u.href, "_self"));
            return false;
        }
        return true;
    };
    const hooked_open = function open(url, target, features) {
        let pass = true;
        try {
            pass = handle_open(url, target, features);
        } catch (_) {}
        return pass ? native_open.apply(this, arguments) : null; // null = what a normal popup blocker returns
    };
    Object.defineProperty(window, "open", { get: () => hooked_open, set: () => {}, configurable: true, enumerable: true });

    // ======================= script / form navigation (Navigation API) =======================
    const form_source = (e) => {
        const el = e.sourceElement ?? null;
        if (el != null) {
            const form = el.localName == "form" ? el : (el.form ?? el.closest?.("form") ?? null);
            if (form != null) return { form, submitter: el != form && el.form === form ? el : null };
        }
        return last_form != null && performance.now() - last_form.at < 1000 ? last_form : null;
    };

    if (has_nav == true) {
        window.navigation.addEventListener("navigate", (e) => {
            try {
                if (e.cancelable == false || e.destination.sameDocument == true || e.downloadRequest != null) return;
                if (e.navigationType != "push" && e.navigationType != "replace") return; // not reload / back / forward
                const u = parse(e.destination.url);
                if (u == null || is_web(u) == false) return;
                const action = decide(u, false, true);
                if (action == "pass") return;
                e.preventDefault(); // cancel synchronously, decide later
                if (action != "ask_domain") return;
                const type = e.navigationType;
                const source = e.formData != null ? form_source(e) : null; // POST forms need the real form to replay
                run_domain(u, () => {
                    if (source != null) submit_again(source.form, source.submitter);
                    else if (type == "replace") location.replace(u.href);
                    else location.assign(u.href);
                });
            } catch (_) {}
        });
    }

    // ======================= startup =======================
    if (is_top == true) {
        refresh();
        window.addEventListener("focus", refresh);
        document.addEventListener("visibilitychange", () => document.visibilityState == "visible" && refresh());
    }
    window.addEventListener("pageshow", (e) => {
        if (e.persisted == true) settle_current?.(null); // bfcache restore: never leave a stuck prompt
    });
})();
