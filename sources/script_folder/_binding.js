(() => {
    if (window.OM) return;

    const cdp_manager = {
        action_list: new Map(),
        current_id: Math.floor(Math.random() * 101),
    };

    window.om_resolve = async (response) => {
        const entry = cdp_manager.action_list.get(response.id);
        if (!entry) return;
        cdp_manager.action_list.delete(response.id);
        if (response.error !== undefined) entry.reject(new Error(response.error));
        else entry.resolve(response.result);
    };

    const call = async (action, args = {}) =>
        new Promise((resolve, reject) => {
            if (typeof window.om_bridge !== "function") return reject(new Error("OM Bridge Unavailable !"));
            const id = cdp_manager.current_id++;
            cdp_manager.action_list.set(id, { resolve, reject });
            window.om_bridge(JSON.stringify({ id, action, args }));
        });

    const storage = {
        keys: async () => call("storage.keys"),
        get: async (key, fallback = null) => {
            const result = await call("storage.gets", { entries: { [key]: fallback } });
            return result[key];
        },
        set: async (key, value) => call("storage.sets", { entries: { [key]: value } }),
        remove: async (key) => call("storage.removes", { keys: [key] }),
    };

    const http = {
        request: async (url, options = {}) => call("http.request", { request_url: url, ...options }),
    };

    const cookies = {
        list: async (url, name) => call("cookies.list", { url, name }),
        set: async (url, name, value, options = {}) => call("cookies.set", { url, name, value, ...options }),
        remove: async (url, name) => call("cookies.remove", { url, name }),
    };

    window.OM = Object.freeze({
        storage: Object.freeze(storage),
        http: Object.freeze(http),
        cookies: Object.freeze(cookies),
    });
})();
