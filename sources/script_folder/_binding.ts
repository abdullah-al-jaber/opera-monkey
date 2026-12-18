(() => {
    if (window.OM == undefined) {
        const cdp_manager = {
            handlers: new Map(),
            current_id: Math.ceil(Math.random() * 100),
        };

        window.om_resolve = async (response) => {
            const handler = cdp_manager.handlers.get(response.id);
            if (handler != undefined) {
                cdp_manager.handlers.delete(response.id);
                if (response.error !== undefined) handler.reject(new Error(response.error));
                else handler.resolve(response.result);
            }
        };

        const call = async (action, args = {}) =>
            new Promise((resolve, reject) => {
                if (typeof window.om_bridge !== "function") return reject(new Error("OM Bridge Unavailable !"));
                const id = cdp_manager.current_id++;
                cdp_manager.handlers.set(id, { resolve, reject });
                window.om_bridge(JSON.stringify({ id, action, args }));
            });

        const storage = {
            keys: async () => call("storage.keys"),
            get: async (entries) => call("storage.gets", { entries }),
            set: async (entries) => call("storage.sets", { entries }),
            remove: async (keys) => call("storage.removes", { keys }),
        };

        const http = {
            request: async (request_url, options = {}) => call("http.request", { request_url, ...options }),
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
    }
})();
