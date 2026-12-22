type OM_Entries = Record<string, unknown>;

type OM_Cookie = {
    name: string;
    value: string;
    domain: string;
    path: string;
    secure: boolean;
    http_only: boolean;
};

type OM_Http_Options = {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeout_ms?: number;
    as?: "text" | "base64";
};

type OM_Http_Response = {
    status: number;
    status_text: string;
    headers: Record<string, string>;
    body: string;
    response_url: string;
};

type OM_Methods = {
    "storage.keys": string[];
    "storage.gets": OM_Entries;
    "storage.sets": void;
    "storage.removes": void;
    "http.request": OM_Http_Response;
    "cookies.list": OM_Cookie[];
    "cookies.set": void;
    "cookies.remove": void;
};

interface OM_API {
    readonly storage: {
        readonly keys: () => Promise<string[]>;
        readonly gets: <Defaults extends OM_Entries>(defaults: Defaults) => Promise<Defaults>;
        readonly sets: (entries: OM_Entries) => Promise<void>;
        readonly removes: (keys: string[]) => Promise<void>;
    };
    readonly http: {
        readonly request: (request_url: string, options?: OM_Http_Options) => Promise<OM_Http_Response>;
    };
    readonly cookies: {
        readonly list: (url?: string, name?: string) => Promise<OM_Cookie[]>;
        readonly set: (url: string, name: string, value: string, options?: { path?: string; expires?: number }) => Promise<void>;
        readonly remove: (url: string, name: string) => Promise<void>;
    };
}

interface Window {
    OM: OM_API;
    om_bridge?: (message: string) => void;
    om_resolve?: (response: { id: number; result?: unknown; error?: string }) => Promise<void>;
    mutation_observer: (target: Node, callback: MutationCallback, options: MutationObserverInit) => MutationObserver;
}

declare const OM: OM_API;

(() => {
    const _void = (...args: unknown[]) => {};
    if (window.OM != undefined) return _void();
    const cdp_manager = {
        handlers: new Map<number, { resolve: (result: unknown) => void; reject: (reason: string) => void }>(),
        method_id: Math.ceil(Math.random() * 100),
    };

    window.om_resolve = async (response) => {
        const handler = cdp_manager.handlers.get(response.id);
        if (handler != undefined) {
            cdp_manager.handlers.delete(response.id);
            if (response.error !== undefined) handler.reject(response.error);
            else handler.resolve(response.result);
        }
    };

    const call = <Action extends keyof OM_Methods>(action: Action, args: Record<string, unknown> = {}) =>
        new Promise<OM_Methods[Action]>((resolve, reject) => {
            if (typeof window.om_bridge !== "function") return reject(new Error("OM Bridge Unavailable !"));
            const id = cdp_manager.method_id++;
            cdp_manager.handlers.set(id, { resolve: resolve as (value: unknown) => void, reject });
            window.om_bridge(JSON.stringify({ id, action, args }));
        });

    const storage: OM_API["storage"] = {
        keys: async () => call("storage.keys"),
        gets: async <Defaults extends OM_Entries>(defaults: Defaults): Promise<Defaults> =>
            (await call("storage.gets", { entries: defaults })) as Defaults,
        sets: async (entries) => call("storage.sets", { entries }),
        removes: async (keys) => call("storage.removes", { keys }),
    };

    const http: OM_API["http"] = {
        request: async (request_url, options = {}) => call("http.request", { request_url, ...options }),
    };

    const cookies: OM_API["cookies"] = {
        list: async (url, name) => call("cookies.list", { url, name }),
        set: async (url, name, value, options = {}) => call("cookies.set", { url, name, value, ...options }),
        remove: async (url, name) => call("cookies.remove", { url, name }),
    };

    window.OM = Object.freeze({
        storage: Object.freeze(storage),
        http: Object.freeze(http),
        cookies: Object.freeze(cookies),
    });

    window.mutation_observer = (target: Node, callback: MutationCallback, options: MutationObserverInit) => {
        let records: MutationRecord[] = [];
        let frame = 0;
        const observer = new MutationObserver((batch) => {
            records.push(...batch);
            frame ||= window.requestAnimationFrame(() => {
                const _records = records;
                ((records = []), (frame = 0));
                callback(_records, observer);
            });
        });
        observer.observe(target, options);
        return observer;
    };

    const indicator = {
        mark: "★ ",
        timer: undefined as number | undefined,
        observer: undefined as MutationObserver | undefined,
        _start: () => {
            if (!document.title.startsWith(indicator.mark)) document.title = indicator.mark + document.title;
            indicator.timer ??= window.setTimeout(() => (indicator.observer?.disconnect(), indicator._stop()), 10_000);
        },
        _stop: () => {
            if (document.title.startsWith(indicator.mark)) document.title = document.title.slice(indicator.mark.length);
        },
        run: () => {
            indicator.observer = window.mutation_observer(document.head, indicator._start, {
                childList: true,
                subtree: true,
                characterData: true,
            });
        },
    };
    document.addEventListener("DOMContentLoaded", indicator.run);
})();
