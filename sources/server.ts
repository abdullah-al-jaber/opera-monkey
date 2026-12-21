import child_process from "node:child_process";
import readline from "node:readline";
import http from "node:http";
import fs from "node:fs/promises";
import timer from "node:timers/promises";
import path from "node:path";
import net from "node:net";

import WebSocket from "ws";
import Winston from "winston";
import ESBuild from "esbuild";

// CONFIG
const cdp_socket_path = String.fromCharCode(0) + "com.opera.browser.devtools";
const cdp_check_delay = 1_000;
const cdp_check_retry = 5;

const state_folder = "./state_folder";
const script_folder = "./script_folder";

const log_file = `${state_folder}/log.txt`;
const data_file = `${state_folder}/data.json`;

const _void = () => {};
const logger = Winston.createLogger({
    level: "info",
    format: Winston.format.combine(
        Winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
        Winston.format.printf(({ timestamp, level, message, error }) => {
            level = level.toUpperCase();
            const texts = String(message)
                .split(/(?<=!)/)
                .filter((text) => text.trim() !== "");
            const err = texts.length > 1 ? texts.pop()!.trim() : "";
            [message, error] = [texts.join(), err ? `(${err.replace(/^!+|!+$/g, "").toUpperCase()})` : ""];
            return `[${timestamp}] [${level}] ${message} ${error}`;
        }),
    ),
    transports: [new Winston.transports.File({ filename: log_file, options: { flags: "w" } }), new Winston.transports.Console()],
});

const read_file = async (file_path: string): Promise<string | undefined> => {
    try {
        return await fs.readFile(file_path, "utf-8");
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
        logger.error(`FILE READ ERROR [${file_path}] !`, error);
        throw error;
    }
};
const write_file = async (file_path: string, content: string): Promise<void> => {
    try {
        await fs.mkdir(path.dirname(file_path), { recursive: true });
        await fs.writeFile(file_path, content, "utf-8");
    } catch (error) {
        logger.error(`FILE WRITE ERROR [${file_path}] !`, error);
        throw error;
    }
};

const data: Record<string, unknown> = JSON.parse((await read_file(data_file)) || "{}");
const storage_keys = async (sync_to_file = false) => {
    if (sync_to_file) await write_file(data_file, JSON.stringify(data, null, 4));
    return Object.keys(data);
};
const storage_get = async (key: string, value: unknown = null, sync_to_file = false) => {
    if (sync_to_file) await write_file(data_file, JSON.stringify(data, null, 4));
    return key in data ? data[key] : value;
};
const storage_set = async (key: string, value: unknown, sync_to_file = true) => {
    data[key] = value;
    if (sync_to_file) await write_file(data_file, JSON.stringify(data, null, 4));
};
const storage_remove = async (key: string, sync_to_file = true) => {
    delete data[key];
    if (sync_to_file) await write_file(data_file, JSON.stringify(data, null, 4));
};

const scripts = await (async () => {
    const file_names = (await fs.readdir(script_folder))
        .filter((file_name) => file_name.endsWith(".js") || file_name.endsWith(".ts"))
        .sort((str_1, str_2) => str_1.localeCompare(str_2));
    const scripts: string[] = [];
    for (const file_name of file_names) {
        const source = (await read_file(path.join(script_folder, file_name))) as string;
        const compile = async (source: string, file_name: string) =>
            (await ESBuild.transform(source, { loader: "ts", target: "esnext", sourcefile: file_name })).code;
        if (file_name.endsWith(".js")) scripts.push(source);
        else if (file_name.endsWith(".ts")) scripts.push(await compile(source, file_name));
        else throw new Error(`Unknown File Type [${file_name}] !`);
    }
    return scripts;
})();

const zero_padding = (number: number, length = 2) => String(number).padStart(length, "0");
const logcat_timestamp = (date: Date = new Date()) => {
    const [MM, DD, hh, mm, ss, mmm] = [
        date.getMonth() + 1,
        date.getDate(),
        date.getHours(),
        date.getMinutes(),
        date.getSeconds(),
        date.getMilliseconds(),
    ].map((number, idx) => zero_padding(number, idx == 5 ? 3 : 2));
    return `${MM}-${DD} ${hh}:${mm}:${ss}.${mmm}`;
};

const logcat_watch = () => {
    const logcat = child_process.spawn("logcat", ["-b", "events", "-T", logcat_timestamp(), "am_proc_start:I", "*:S"]);
    readline.createInterface({ input: logcat.stdout }).on("line", (line) => {
        if (line.includes(",com.opera.browser,")) opera_handler();
    });
    logcat.once("spawn", () => logger.info("LOGCAT WATCH - ONLINE !"));
    logcat.on("error", (error) => logger.error("LOGCAT SPAWN ERROR !", error));
    logcat.on("exit", () => logger.error("LOGCAT WATCH - OFFLINE !"));
    process.on("exit", () => logcat.kill());
};

const opera_handler = async (attempt = 1) => {
    try {
        const ws_url = await new Promise<string>((resolve, reject) => {
            http.get({ socketPath: cdp_socket_path, path: "/json/version" }, (response) => {
                if (response.statusCode != 200) {
                    response.resume();
                    return reject(new Error(`HTTP ${response.statusCode}`));
                }
                response
                    .toArray()
                    .then((response_body) => {
                        const web_socket_url = JSON.parse(Buffer.concat(response_body).toString()).webSocketDebuggerUrl;
                        if (typeof web_socket_url != "string") throw new Error(`WS URL - UNKNOWN TYPE [${typeof web_socket_url}]`);
                        resolve(web_socket_url);
                    })
                    .catch(reject);
            }).on("error", reject);
        });
        await ws_url_handler(ws_url).catch((error) => logger.error("WS URL HANDLER FAILED !", error));
    } catch (error) {
        if (attempt >= cdp_check_retry) return logger.error("CDP CHECK FAILED !", error);
        await timer.setTimeout(cdp_check_delay);
        return opera_handler(attempt + 1);
    }
};

const ws_url_handler = async (ws_url: string) => {
    const websocket = new WebSocket(ws_url, { createConnection: () => net.connect({ path: cdp_socket_path }) });
    const cdp_manager = {
        method_id: Math.ceil(Math.random() * 100),
        _calls: new Map<number, { resolve: (result: unknown) => void; reject: (error: Error) => void }>(),
        _events: new Map<string, ((params: any) => Promise<void> | void)[]>(),
        call: (method: string, params: object = {}, session_id?: string): Promise<any> =>
            new Promise((resolve, reject) => {
                const id = cdp_manager.method_id++;
                cdp_manager._calls.set(id, { resolve, reject });
                websocket.send(JSON.stringify({ id, method, params, ...(session_id && { sessionId: session_id }) }));
            }),
        event: (method: string, handler: (params: any) => void) => {
            cdp_manager._events.set(method, [...(cdp_manager._events.get(method) ?? []), handler]);
        },
    };

    const actions = {
        "storage.keys": async () => await storage_keys(),
        "storage.gets": async (args: { entries: Record<string, unknown> }) =>
            Object.fromEntries(await Promise.all(Object.entries(args.entries).map(async ([key, value]) => [key, await storage_get(key, value)]))),
        "storage.sets": async (args: { entries: Record<string, unknown> }) => {
            for (const [key, value] of Object.entries(args.entries)) await storage_set(key, value);
        },
        "storage.removes": async (args: { keys: string[] }) => {
            for (const key of args.keys) await storage_remove(key);
        },
        "http.request": async (args: {
            request_url: string;
            method?: string;
            headers?: Record<string, string>;
            body?: string;
            timeout_ms?: number;
            as?: "text" | "base64";
        }) => {
            const response = await fetch(args.request_url, {
                method: args.method ?? "GET",
                headers: args.headers,
                body: args.body,
                signal: args.timeout_ms ? AbortSignal.timeout(args.timeout_ms) : undefined,
            });
            return {
                status: response.status,
                status_text: response.statusText,
                headers: Object.fromEntries(response.headers.entries()),
                body: args.as === "base64" ? Buffer.from(await response.arrayBuffer()).toString("base64") : await response.text(),
                response_url: response.url,
            };
        },
        "cookies.list": async (args: { url?: string; name?: string }, session_id: string): Promise<any[]> => {
            const cdp_call_response = await cdp_manager.call("Network.getCookies", args.url ? { urls: [args.url] } : {}, session_id);
            return (cdp_call_response.cookies as any[])
                .filter((cookie) => !args.name || cookie.name === args.name)
                .map(({ name, value, domain, path, secure, httpOnly }) => ({
                    name,
                    value,
                    domain,
                    path,
                    secure,
                    http_only: httpOnly,
                }));
        },
        "cookies.set": async (
            args: { url: string; name: string; value: string; path?: string; expires?: number },
            session_id: string,
        ): Promise<void> => {
            const cdp_call_response: { success: boolean } = await cdp_manager.call("Network.setCookie", args, session_id);
            if (!cdp_call_response.success) throw new Error("Cookie Set Failed !");
        },
        "cookies.remove": async (args: { url: string; name: string }, session_id: string): Promise<void> => {
            if ((await actions["cookies.list"](args, session_id)).length != 0)
                await cdp_manager.call("Network.deleteCookies", { url: args.url, name: args.name }, session_id);
        },
    } satisfies Record<string, (args: any, session_id: string) => Promise<unknown>>;

    websocket.on("open", async () => {
        logger.info(`WEBSOCKET OPEN [${ws_url}]`);
        cdp_manager.event(
            "Runtime.bindingCalled",
            async (cdp_event_response: { name: string; payload: string; executionContextId: number; sessionId: string }) => {
                if (cdp_event_response.name != "om_bridge") return _void();
                const message: { id: number; action: string; args: any } = JSON.parse(cdp_event_response.payload);
                if (!Object.hasOwn(actions, message.action)) return logger.warn(`Runtime Binding: Unknown Action [${message.action}] !`);
                const response: { id: number; result?: unknown; error?: string } = { id: message.id };
                try {
                    const action = actions[message.action as keyof typeof actions];
                    response.result = await action(message.args ?? {}, cdp_event_response.sessionId);
                } catch (error) {
                    response.error = String(error);
                }
                await cdp_manager
                    .call(
                        "Runtime.evaluate",
                        { expression: `window.om_resolve(${JSON.stringify(response)})`, contextId: cdp_event_response.executionContextId },
                        cdp_event_response.sessionId,
                    )
                    .catch((error) => logger.warn(`Runtime Binding: Response Failed [${message.action}] !`, error));
            },
        );
        cdp_manager.event("Target.targetCreated", async (cdp_event_response: { targetInfo: { type: string; targetId: string } }) => {
            if (cdp_event_response.targetInfo.type != "page") return _void();
            const session_id: string = (
                await cdp_manager.call("Target.attachToTarget", { targetId: cdp_event_response.targetInfo.targetId, flatten: true })
            ).sessionId;
            await cdp_manager.call("Runtime.enable", {}, session_id);
            await cdp_manager.call("Runtime.addBinding", { name: "om_bridge" }, session_id);
            await cdp_manager.call("Page.enable", {}, session_id);
            await cdp_manager.call("Page.setBypassCSP", { enabled: true }, session_id);
            for (const script of scripts) await cdp_manager.call("Page.addScriptToEvaluateOnNewDocument", { source: script }, session_id);
            await cdp_manager.call("Page.reload", {}, session_id);
        });
        await cdp_manager.call("Target.setDiscoverTargets", { discover: true });
    });

    websocket.on("message", async (raw_data) => {
        const message: {
            id?: number;
            method?: string;
            params?: any;
            result?: unknown;
            error?: { code: number; message: string };
            sessionId?: string;
        } = JSON.parse(raw_data.toString());
        try {
            if (typeof message.id === "number" && cdp_manager._calls.has(message.id)) {
                const _call = cdp_manager._calls.get(message.id)!;
                cdp_manager._calls.delete(message.id);
                if (message.error) {
                    const error = Object.assign(new Error(), message.error);
                    _call.reject(error);
                } else _call.resolve(message.result);
            }
            if (message.method && cdp_manager._events.has(message.method)) {
                for (const _event of cdp_manager._events.get(message.method)!) await _event({ ...message.params, sessionId: message.sessionId });
            }
        } catch (error) {
            logger.error("WebSocket Massage Handling Failed !", error);
        }
    });

    websocket.on("close", () => {
        logger.info(`WEBSOCKET CLOSE [${ws_url}]`);
        for (const _call of cdp_manager._calls.values()) _call.reject(new Error("WebSocket Closed !"));
        cdp_manager._calls.clear();
    });

    websocket.on("error", (error) => logger.error(`WEBSOCKET ERROR [${ws_url}] !`, error));
};

if (import.meta.main) {
    logcat_watch();
}
