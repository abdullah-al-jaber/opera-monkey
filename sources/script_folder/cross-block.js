(() => {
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
        .om_btn:active { scale: .96; }
        .om_row .om_btn {
            flex: 1;
            color: var(--color);
            background: color-mix(in srgb, var(--color) 12%, transparent);
        }
        .om_row .om_btn:first-child { --color: light-dark(#16a34a, #34d058); }
        .om_row .om_btn:last-child { --color: light-dark(#dc2626, #ff5f5f); }
        .om_go { background: light-dark(#dcdce1, #3a3a3f); }
        .om_url {
            height: auto;
            max-height: 96px;
            overflow: auto;
            overflow-wrap: anywhere;
            font-size: 13px;
            background: light-dark(#fff, #2a2a2d);
            user-select: all;
            -webkit-user-select: all;
        }`;

    const _element = (tag, options) => Object.assign(document.createElement(tag), options);
    const _ui_element = (tag, className, textContent) => _element(tag, { className, textContent });

    const host = _element("div", { id: "om_host" });
    host.style.cssText = "all:initial";
    const shadow_root = host.attachShadow({ mode: "closed" });
    document.documentElement.append(
        _element("link", {
            rel: "stylesheet",
            href: "https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600&display=swap",
        }),
        host,
    );

    const style_element = _element("style", { textContent: css_text });
    const dialog = _ui_element("dialog", "om_sheet");
    const row_box = _ui_element("div", "om_row");
    const allow_button = _ui_element("button", "om_btn", "Allow");
    const block_button = _ui_element("button", "om_btn", "Block");
    row_box.append(allow_button, block_button);
    const url_box = _ui_element("div", "om_url", "https://example.com/");
    const go_button = _ui_element("button", "om_btn om_go", "Go to Website");
    dialog.append(row_box, url_box, go_button);
    shadow_root.append(style_element, dialog);

    const dismiss_click = (dialog, event) => {
        const r = dialog.getBoundingClientRect();
        return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom;
    };

    const prompt_user = (target_url) =>
        new Promise((resolve) => {
            url_box.textContent = target_url;
            allow_button.onclick = () => confirm("allow");
            block_button.onclick = () => confirm("block");
            go_button.onclick = () => confirm("go");

            const confirm = (result) => {
                dialog.close();
                resolve(result);
            };

            dialog.oncancel = (event) => {
                event.preventDefault();
                confirm(null);
            };
            dialog.onclick = (event) => {
                if (dismiss_click(dialog, event)) confirm(null);
            };
            dialog.showModal();
        });
    // ===== Navigation guard =====
    const native_open = window.open;
    const native_submit = HTMLFormElement.prototype.submit;
    const native_click = HTMLElement.prototype.click;
    const native_dispatch = EventTarget.prototype.dispatchEvent;
    const native_attach = Element.prototype.attachShadow;
    const get_attr = (el, name) => Element.prototype.getAttribute.call(el, name);

    const handled = new WeakSet();
    const pending = new Set();
    const dismissed = new Set();
    let queue = Promise.resolve();
    let approved = null;

    // ----- Allow / block lists -----
    const LIST_KEY = "om-domain";
    let lists = { allow: [], block: [] };

    const load_lists = async () => {
        const saved = await OM.storage.get(LIST_KEY, null);
        lists = { allow: [...(saved?.allow ?? [])], block: [...(saved?.block ?? [])] };
    };
    const ready = load_lists().catch(console.error);

    // Pick up changes made in other tabs
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) load_lists().catch(console.error);
    });

    const domain_of = (url) => {
        const u = new URL(url);
        return u.hostname || u.protocol;
    };

    const verdict = (url) => {
        const domain = domain_of(url);
        if (lists.block.includes(domain)) return "block";
        if (lists.allow.includes(domain)) return "allow";
        return null;
    };

    const remember = async (url, choice) => {
        await load_lists(); // merge with the latest saved copy
        const domain = domain_of(url);
        const other = choice === "allow" ? "block" : "allow";
        lists[choice] = [...new Set([...lists[choice], domain])];
        lists[other] = lists[other].filter((d) => d !== domain);
        await OM.storage.set(LIST_KEY, lists);
    };

    // ----- Core -----
    const is_foreign = (url) => {
        try {
            const u = new URL(url, document.baseURI);
            return !["javascript:", "about:", "data:", "blob:"].includes(u.protocol) && u.origin !== window.origin;
        } catch {
            return false;
        }
    };

    // Foreign and not already allowed
    const should_stop = (url) => is_foreign(url) && verdict(new URL(url, document.baseURI).href) !== "allow";

    const is_outside = (target) => {
        const t = String(target || "").toLowerCase();
        if (!t || t === "_self") return false;
        return !(window === window.top && (t === "_top" || t === "_parent"));
    };

    const approve = (url) => {
        approved = url;
        setTimeout(() => {
            approved = null;
        }, 1000);
    };

    const go_current = (url, replace) => {
        approve(url);
        location[replace ? "replace" : "assign"](url);
    };

    const guard = (url, run) => {
        if (pending.has(url)) return;
        const automatic = !navigator.userActivation?.isActive;
        pending.add(url);

        queue = queue
            .then(async () => {
                await ready;
                const known = verdict(url);
                if (known === "block") return;
                if (known === "allow") return run();
                if (automatic && dismissed.has(url)) return; // stops redirect-loop prompts

                if (!host.isConnected) document.documentElement.append(host);
                const choice = await prompt_user(url);

                if (choice === "go") {
                    go_current(url);
                } else if (choice === "allow" || choice === "block") {
                    // Save before navigating, or the page may unload first
                    await remember(url, choice).catch(console.error);
                    if (choice === "allow") run();
                } else {
                    dismissed.add(url);
                }
            })
            .catch(console.error)
            .finally(() => pending.delete(url));
    };

    const send_form = (url, method, data, target) => {
        if (method !== "post") {
            const u = new URL(url);
            u.search = new URLSearchParams([...data].map(([k, v]) => [k, v.name ?? v]));
            if (target) native_open.call(window, u.href, target);
            else go_current(u.href);
            return;
        }
        const form = _element("form", { method: "post", action: url, target: target || "" });
        for (const [name, value] of data) {
            const input = _element("input", { name });
            if (value instanceof File) {
                const transfer = new DataTransfer();
                transfer.items.add(value);
                input.type = "file";
                input.files = transfer.files;
                form.enctype = "multipart/form-data";
            } else {
                input.type = "hidden";
                input.value = value;
            }
            form.append(input);
        }
        document.documentElement.append(form);
        if (!target) approve(url);
        native_submit.call(form);
        setTimeout(() => form.remove(), 0);
    };

    // 1. Same window: location.*, links, forms, meta refresh
    window.navigation?.addEventListener("navigate", (event) => {
        const url = event.destination.url;
        if (url === approved) {
            approved = null;
            return;
        }
        if (!event.cancelable || !should_stop(url)) return;

        const { formData, navigationType } = event;
        event.preventDefault();
        guard(url, () => (formData ? send_form(url, "post", formData, "") : go_current(url, navigationType === "replace")));
    });

    // 2. Links that open elsewhere
    const is_link = (node) => node?.localName === "a" || node?.localName === "area";

    const on_link = (event) => {
        if (handled.has(event) || event.defaultPrevented) return;
        if (event.type === "auxclick" && event.button !== 1) return;

        const link = event.composedPath().find(is_link);
        const raw = link && (get_attr(link, "href") ?? get_attr(link, "xlink:href"));
        if (raw == null) return;

        let url;
        try {
            url = new URL(raw, link.baseURI).href;
        } catch {
            return;
        }
        if (!should_stop(url)) return;

        const target = get_attr(link, "target") || document.querySelector("base[target]")?.getAttribute("target");
        const new_tab = event.type === "auxclick" || event.ctrlKey || event.metaKey || event.shiftKey || is_outside(target);
        if (!new_tab && window.navigation) return;

        handled.add(event);
        event.preventDefault();

        const features = /noreferrer/i.test(get_attr(link, "rel")) ? "noreferrer" : "noopener";
        guard(url, () => (new_tab ? native_open.call(window, url, is_outside(target) ? target : "_blank", features) : go_current(url)));
    };

    // 3. Forms
    const intercept_form = (form, submitter) => {
        const attr = (name) => (submitter && get_attr(submitter, "form" + name)) ?? get_attr(form, name);
        const method = (attr("method") || "get").toLowerCase();
        if (method === "dialog") return false;

        let url;
        try {
            url = new URL(attr("action") || location.href, document.baseURI).href;
        } catch {
            return false;
        }
        const target = attr("target");
        const outside = is_outside(target);
        if (!should_stop(url) || (!outside && window.navigation)) return false;

        const data = new FormData(form, submitter);
        guard(url, () => send_form(url, method, data, outside ? target : ""));
        return true;
    };

    const on_submit = (event) => {
        if (handled.has(event) || event.defaultPrevented) return;
        handled.add(event);
        if (intercept_form(event.target, event.submitter)) event.preventDefault();
    };

    const listen = (root) => {
        root.addEventListener("click", on_link, true);
        root.addEventListener("auxclick", on_link, true);
        root.addEventListener("submit", on_submit);
    };
    listen(window);

    HTMLFormElement.prototype.submit = function () {
        if (this.isConnected && intercept_form(this, null)) return;
        return native_submit.call(this);
    };

    const watch_detached = (node) => {
        if (is_link(node) && !node.isConnected) {
            node.addEventListener("click", on_link, { once: true });
        }
    };
    HTMLElement.prototype.click = function () {
        watch_detached(this);
        return native_click.call(this);
    };
    EventTarget.prototype.dispatchEvent = function (event) {
        if (event?.type === "click") watch_detached(this);
        return native_dispatch.call(this, event);
    };

    Element.prototype.attachShadow = function (init) {
        const root = native_attach.call(this, init);
        listen(root);
        return root;
    };

    // 4. window.open
    const stub_window = (name, features) => {
        let real = null;
        let href = "about:blank";
        let html = "";
        let timer = 0;

        const open_real = (url) => native_open.call(window, url, name || "_blank", features);

        const navigate = (value) => {
            const url = new URL(value, document.baseURI).href;
            href = url;
            const run = () => {
                if (real && !real.closed) real.location.href = url;
                else real = open_real(url);
            };
            if (should_stop(url)) guard(url, run);
            else run();
        };

        // Render document.write popups as static pages
        const flush = () => {
            clearTimeout(timer);
            if (!html) return;
            const page = new DOMParser().parseFromString(html, "text/html");
            page.querySelectorAll("script, iframe, object, embed, base, meta[http-equiv=refresh i]").forEach((node) => node.remove());
            for (const el of page.querySelectorAll("*")) {
                for (const { name: key, value } of [...el.attributes]) {
                    const leaves =
                        ["href", "xlink:href", "action", "formaction"].includes(key) && (should_stop(value) || /^\s*javascript:/i.test(value));
                    if (key.startsWith("on") || leaves) el.removeAttribute(key);
                }
            }
            if (!real || real.closed) real = open_real("");
            if (!real) return;
            real.document.open();
            real.document.write(page.documentElement.outerHTML);
            real.document.close();
        };

        const write = (...parts) => {
            html += parts.join("");
            clearTimeout(timer);
            timer = setTimeout(flush, 0);
        };

        const fake_location = {
            get href() {
                return href;
            },
            set href(value) {
                navigate(value);
            },
            assign: navigate,
            replace: navigate,
            toString: () => href,
        };

        return {
            closed: false,
            opener: window,
            name,
            get location() {
                return fake_location;
            },
            set location(value) {
                navigate(value);
            },
            document: {
                open() {
                    html = "";
                },
                write,
                writeln: (...parts) => write(...parts, "\n"),
                close: flush,
            },
            print() {
                flush();
                real?.print();
            },
            focus() {
                real?.focus();
            },
            blur() {},
            postMessage(...args) {
                real?.postMessage(...args);
            },
            close() {
                this.closed = true;
                clearTimeout(timer);
                real?.close();
            },
        };
    };

    const open_hook = function (url, target, features) {
        const name = String(target ?? "");
        const raw = String(url ?? "");
        const same_window = name !== "" && !is_outside(name);
        const blank = raw === "" || raw === "about:blank";

        if (same_window) return native_open.call(window, raw, name, features);
        if (blank) return stub_window(name, features);
        if (!should_stop(raw)) return native_open.call(window, raw, name, features);

        const stub = stub_window(name, features);
        stub.location.href = raw;
        return stub;
    };

    const lock_open = (win) => {
        try {
            Object.defineProperty(win, "open", { get: () => open_hook, set: () => {} });
        } catch {}
    };
    lock_open(window);

    const native_doc_open = Document.prototype.open;
    Document.prototype.open = function (...args) {
        return args.length > 2 ? open_hook(...args) : native_doc_open.apply(this, args);
    };

    for (const key of ["contentWindow", "contentDocument"]) {
        const descriptor = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, key);
        Object.defineProperty(HTMLIFrameElement.prototype, key, {
            ...descriptor,
            get() {
                const value = descriptor.get.call(this);
                const win = key === "contentWindow" ? value : value?.defaultView;
                if (win) lock_open(win);
                return value;
            },
        });
    }

    for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend", "click"]) {
        host.addEventListener(type, (event) => event.stopPropagation());
    }

    dialog.addEventListener("close", () => {
        if (!dialog.open) dialog.oncancel?.({ preventDefault() {} });
    });
})();
