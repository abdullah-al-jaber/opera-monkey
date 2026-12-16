(() => {
    const pending = {};
    let next = 0;
    window.om_resolve = (id, value) => {
        pending[id]?.(value);
        delete pending[id];
    };
    const call = (op, key, value) =>
        new Promise((resolve) => {
            const id = ++next;
            pending[id] = resolve;
            window.om_bridge(JSON.stringify({ id, op, key, value }));
        });
    window.om_get = (key) => call("get", key);
    window.om_set = (key, value) => call("set", key, value);
})();
