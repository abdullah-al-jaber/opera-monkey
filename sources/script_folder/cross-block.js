(() => {
    const TAG = "ng-nav";
    const BLOCK_BLANK = true; // silently block about:blank / javascript: popups (popunder trick)
    if (window[Symbol.for(TAG)]) return;
    window[Symbol.for(TAG)] = 1;
    const IS_TOP = window === window.top;

    // Originals, kept so approved navigations bypass our own hooks.
    const nativeOpen = window.open;
    const nativeClick = HTMLElement.prototype.click;
    const nativeDispatch = EventTarget.prototype.dispatchEvent;
    const nativeSubmit = HTMLFormElement.prototype.submit;
    const nativeRequestSubmit = HTMLFormElement.prototype.requestSubmit;
    const formAction = Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, "action").get;

    // ---- URL helpers: a "key" is the hostname (www stripped) or the scheme for app links ----
    const abs = (u) => {
        try {
            return new URL(u, document.baseURI).href;
        } catch (e) {
            return "";
        }
    };
    const keyOf = (u) => {
        try {
            const x = new URL(u, document.baseURI);
            if (/^https?:$/.test(x.protocol)) return x.hostname.replace(/^www[.]/, "");
            if (x.protocol === "blob:") return keyOf(x.pathname);
            return /^(javascript|about|data):$/.test(x.protocol) ? "" : x.protocol;
        } catch (e) {
            return "";
        }
    };
    // "Current page" is always the top-level page, even inside ad iframes.
    const ao = location.ancestorOrigins;
    const HOME = keyOf(IS_TOP || !ao || !ao.length ? location.href : ao[ao.length - 1]);

    // ---- Lists (top frame only; subframes ask the top frame) ----
    const lists = { allow: [], block: [] };
    const read = async (k) => {
        const v = await om_get(k);
        return Array.isArray(v) ? v : JSON.parse(v || "[]");
    };
    const load = async () => {
        for (const k of ["allow", "block"]) {
            try {
                lists[k] = await read("nav_" + k);
            } catch (e) {}
        }
    };
    const loaded = IS_TOP ? load() : Promise.resolve();
    if (IS_TOP)
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden) load();
        });

    // The longest (most specific) matching entry wins; a tie goes to block.
    const score = (list, key) =>
        list.reduce((n, d) => ((key === d || key.endsWith("." + d)) && d.length > n ? d.length : n), 0);
    const verdict = (key) => {
        const a = score(lists.allow, key),
            b = score(lists.block, key);
        return a === b ? (a ? "block" : null) : a > b ? "allow" : "block";
    };
    const save = async (kind, key) => {
        const other = kind === "allow" ? "block" : "allow";
        lists[other] = lists[other].filter((d) => d !== key);
        if (!lists[kind].includes(key)) lists[kind].push(key);
        try {
            await om_set("nav_" + kind, JSON.stringify(lists[kind]));
            await om_set("nav_" + other, JSON.stringify(lists[other]));
        } catch (e) {}
    };

    // ---- Prompt UI (top frame only, in a shadow root so page CSS/JS can't touch it) ----
    let host, overlay, urlEl, pending;
    const CSS = [
        "#ng{--bg:#fff;--fg:#1a1a1a;--mu:#6b6b70;--fi:#f1f1f4;--ac:#dde1e6;--af:#1f2328;--hd:#d4d4d8;--al:#2e7d55;--bl:#b5524c;position:fixed;inset:0;z-index:2147483647;display:none;align-items:flex-end;justify-content:center;background:rgba(0,0,0,.35);font:13px system-ui,sans-serif}",
        "@media(prefers-color-scheme:dark){#ng{--bg:#1e1e21;--fg:#f2f2f4;--mu:#9a9aa2;--fi:#2a2a2e;--ac:#3a414a;--af:#e6e9ee;--hd:#4a4a50;--al:#6fc48f;--bl:#d98a85}}",
        "#ng.open{display:flex}",
        "#ng>div{box-sizing:border-box;width:100%;max-width:480px;padding:8px 16px calc(16px + env(safe-area-inset-bottom,0px));background:var(--bg);color:var(--fg);border-radius:24px 24px 0 0;transform:translateY(100%);transition:transform .15s ease-out}",
        "#ng.open>div{transform:none}",
        "#ng>div:before{content:'';display:block;width:36px;height:4px;margin:0 auto 14px;border-radius:2px;background:var(--hd)}",
        "@media(min-width:600px){#ng{align-items:center}#ng>div{border-radius:24px}}",
        "#ng button{margin:0;border:0;font:inherit;font-weight:600;text-transform:uppercase;letter-spacing:.05em;cursor:pointer;-webkit-tap-highlight-color:transparent}",
        "#ng button:active{opacity:.7}",
        "#ng-minor{display:flex;justify-content:space-between;margin-bottom:12px}",
        "#ng-minor button{min-height:32px;padding:0 14px;border-radius:16px;font-size:12px}",
        "#ng [data-c=block]{color:var(--bl);background:color-mix(in srgb,var(--bl) 12%,transparent)}",
        "#ng [data-c=allow]{color:var(--al);background:color-mix(in srgb,var(--al) 12%,transparent)}",
        "#ng-url{box-sizing:border-box;margin-bottom:16px;padding:12px 14px;max-height:64px;overflow-y:auto;border-radius:14px;background:var(--fi);color:var(--mu);line-height:1.4;overflow-wrap:anywhere}",
        "#ng-main button{width:100%;min-height:52px;border-radius:16px;font-size:15px;background:var(--ac);color:var(--af)}",
    ].join("");

    const build = () => {
        host = document.createElement("div");
        host.style.cssText = "all:initial";
        const root = host.attachShadow({ mode: "open" });
        root.innerHTML =
            "<style>" +
            CSS +
            "</style><div id=ng><div role=dialog aria-modal=true>" +
            "<div id=ng-minor><button data-c=block>Block</button><button data-c=allow>Allow</button></div>" +
            "<div id=ng-url></div>" +
            "<div id=ng-main><button data-c=go>Go to website</button></div></div></div>";
        overlay = root.getElementById("ng");
        urlEl = root.getElementById("ng-url");
        document.documentElement.append(host);
    };
    // At document start there is no <html> yet, so wait for it.
    const whenRoot = (fn) => {
        if (document.documentElement) return fn();
        const mo = new MutationObserver(() => {
            if (document.documentElement) {
                mo.disconnect();
                fn();
            }
        });
        mo.observe(document, { childList: true });
    };
    const uiReady = IS_TOP
        ? new Promise((res) =>
              whenRoot(() => {
                  build();
                  res();
              }),
          )
        : null;

    const done = (c) => {
        if (!c) return;
        overlay.classList.remove("open");
        const r = pending;
        pending = null;
        if (r) r(c);
    };
    const show = async (url) => {
        await uiReady;
        if (!host.isConnected) document.documentElement.append(host); // survives document.open()
        if (pending) done("close");
        urlEl.textContent = url;
        urlEl.scrollTop = 0;
        overlay.classList.add("open");
        return new Promise((r) => {
            pending = r;
        });
    };

    // ---- Decisions: one prompt at a time, max 5 waiting ----
    const cool = new Map();
    let chain = Promise.resolve(),
        queued = 0;
    const decide = (url) => {
        const key = keyOf(url);
        if (queued >= 5) return Promise.resolve("close");
        queued++;
        const job = chain
            .then(async () => {
                await loaded;
                const v = verdict(key);
                if (v) return v === "allow" ? "go" : "block";
                if (cool.get(key) > Date.now()) return "close";
                const c = await show(url);
                if (c === "allow" || c === "block") await save(c, key);
                if (c === "close") cool.set(key, Date.now() + 3000);
                return c === "allow" ? "go" : c;
            })
            .finally(() => {
                queued--;
            });
        chain = job.catch(() => {});
        return job;
    };

    // Subframes relay to the top frame over a private MessageChannel.
    const relay = (url) =>
        new Promise((resolve) => {
            const ch = new MessageChannel();
            ch.port1.onmessage = (e) => resolve(e.data);
            setTimeout(() => resolve("close"), 120000);
            window.top.postMessage({ [TAG]: url }, "*", [ch.port2]);
        });
    if (IS_TOP) {
        addEventListener(
            "message",
            (e) => {
                const url = e.data && e.data[TAG];
                if (typeof url !== "string" || e.source === window || !e.ports[0]) return;
                e.stopImmediatePropagation(); // page scripts never see our messages
                decide(url).then((c) => e.ports[0].postMessage(c));
            },
            true,
        );
    }
    const ask = IS_TOP ? decide : relay;

    // ---- The gate: true = proceed now; false = blocked or pending (act runs if approved) ----
    const approved = new Map(),
        asking = new Set();
    const gate = (url, act) => {
        const full = abs(url),
            key = keyOf(full);
        if (!key || key === HOME) return true;
        if (approved.get(key) > Date.now()) return true;
        const v = IS_TOP ? verdict(key) : null;
        if (v) return v === "allow";
        if (asking.has(key)) return false; // already asking about this host: drop duplicates
        asking.add(key);
        ask(full)
            .catch(() => "close")
            .then((c) => {
                asking.delete(key);
                if (c === "go") {
                    approved.set(key, Date.now() + 2000);
                    act();
                }
            });
        return false;
    };

    // ---- Hooks ----
    const linkURL = (n) => {
        if (!(n instanceof Element) || !/^(a|area)$/i.test(n.localName) || !n.hasAttribute("href")) return "";
        const h = n.href;
        return typeof h === "string" ? h : h.baseVal;
    };

    // window.open: popups and popunders.
    window.open = function open(url, ...rest) {
        const u = url == null ? "" : String(url);
        if (!u || /^(about:blank|javascript:)/i.test(u)) {
            return BLOCK_BLANK ? null : nativeOpen.call(window, url, ...rest);
        }
        const go = () => nativeOpen.call(window, url, ...rest);
        return gate(u, go) ? go() : null;
    };

    // Programmatic clicks on detached links never reach window listeners, so hook them too.
    HTMLElement.prototype.click = function click() {
        const url = linkURL(this);
        if (url && !gate(url, () => nativeClick.call(this))) return;
        nativeClick.call(this);
    };
    EventTarget.prototype.dispatchEvent = function dispatchEvent(ev) {
        const url = ev && ev.type === "click" ? linkURL(this) : "";
        if (url && !gate(url, () => nativeDispatch.call(this, ev))) return false;
        return nativeDispatch.call(this, ev);
    };

    // form.submit() fires no submit event, so hook it directly.
    HTMLFormElement.prototype.submit = function submit() {
        const f = this;
        const go = () => nativeSubmit.call(f);
        if (gate(formAction.call(f), go)) go();
    };

    // Real and synthetic link clicks (capture phase, registered first, so we run before page handlers).
    const onLink = (e) => {
        const a = e.composedPath().find((n) => linkURL(n));
        if (!a) return;
        const url = linkURL(a);
        const act = () => (e.type === "auxclick" ? nativeOpen.call(window, url, "_blank") : nativeClick.call(a));
        if (!gate(url, act)) {
            e.preventDefault();
            e.stopImmediatePropagation();
        }
    };
    addEventListener(
        "click",
        (e) => {
            const path = e.composedPath();
            if (host && path.includes(host)) {
                // taps on our own prompt
                e.stopImmediatePropagation();
                const t = path[0];
                done((t.dataset && t.dataset.c) || (t === overlay ? "close" : ""));
            } else {
                onLink(e);
            }
        },
        true,
    );
    addEventListener(
        "auxclick",
        (e) => {
            if (e.button === 1) onLink(e);
        },
        true,
    );
    addEventListener(
        "keydown",
        (e) => {
            if (e.key === "Escape" && overlay && overlay.classList.contains("open")) done("close");
        },
        true,
    );

    // Form submits, including the submitter's formaction.
    addEventListener(
        "submit",
        (e) => {
            const f = e.target;
            if (!(f instanceof HTMLFormElement)) return;
            const url = (e.submitter && e.submitter.formAction) || formAction.call(f);
            if (!gate(url, () => nativeRequestSubmit.call(f, e.submitter || undefined))) {
                e.preventDefault();
                e.stopImmediatePropagation();
            }
        },
        true,
    );

    // Catch-all: location.href / assign / replace, meta refresh, and anything else that
    // navigates this frame. Location can't be patched, so this uses the Navigation API.
    if (window.navigation) {
        navigation.addEventListener("navigate", (e) => {
            if (!e.cancelable || e.hashChange || e.navigationType === "traverse" || e.navigationType === "reload")
                return;
            const url = e.destination.url;
            const act = () => (e.navigationType === "replace" ? location.replace(url) : location.assign(url));
            if (!gate(url, act)) e.preventDefault();
        });
    }
})();
