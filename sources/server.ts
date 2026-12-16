import child_process from "node:child_process";
import readline from "node:readline";
import http from "node:http";
import fs from "node:fs/promises";
import timer from "node:timers/promises";
import path from "node:path";
import net from "node:net";
import util from "node:util";

import WebSocket from "ws";
import winston from "winston";

// CONFIG
const cdp_socket_path = String.fromCharCode(0) + "com.opera.browser.devtools";
const cdp_check_delay = 1_000;
const cdp_check_retry = 10;

const state_folder = "./state_folder";
const script_folder = "./script_folder";

const log_file = `${state_folder}/log.txt`;
const data_file = `${state_folder}/data.json`;

const logger = winston.createLogger({
    level: "info",
    format: winston.format.combine(
        winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
        winston.format.printf(
            ({ timestamp, level, message }) =>
                `[${timestamp}] [${level.toUpperCase()}] ${message}`,
        ),
    ),
    transports: [
        new winston.transports.File({
            filename: log_file,
            options: { flags: "w" },
        }),
        new winston.transports.Console(),
    ],
});

const log = {
    info: (...args: unknown[]) => logger.info(util.format(...args)),
    warn: (...args: unknown[]) => logger.warn(util.format(...args)),
    error: (...args: unknown[]) => logger.error(util.format(...args)),
};

const read_file = async (file_path: string): Promise<string | undefined> => {
    try {
        return await fs.readFile(file_path, "utf-8");
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT")
            return undefined;
        log.error("! FILE READ ERROR !", file_path, error);
        throw error;
    }
};

const write_file = async (
    file_path: string,
    content: string,
): Promise<void> => {
    try {
        await fs.mkdir(path.dirname(file_path), { recursive: true });
        await fs.writeFile(file_path, content, "utf-8");
    } catch (error) {
        log.error("! FILE WRITE ERROR !", file_path, error);
        throw error;
    }
};

const data: Record<string, unknown> = JSON.parse(
    (await read_file(data_file)) || "{}",
);
const list_data = async (sync_to_file = false) => {
    if (sync_to_file)
        await write_file(data_file, JSON.stringify(data, null, 4));
    return Object.keys(data);
};
const get_data = async (
    key: string,
    value: unknown = null,
    sync_to_file = false,
) => {
    if (sync_to_file)
        await write_file(data_file, JSON.stringify(data, null, 4));
    return key in data ? data[key] : value;
};
const set_data = async (key: string, value: unknown, sync_to_file = true) => {
    data[key] = value;
    if (sync_to_file)
        await write_file(data_file, JSON.stringify(data, null, 4));
};
const delete_data = async (key: string, sync_to_file = true) => {
    if (key in data) {
        delete data[key];
        if (sync_to_file)
            await write_file(data_file, JSON.stringify(data, null, 4));
    }
};

const scripts = await (async () => {
    const file_names = (await fs.readdir(script_folder))
        .filter((file) => file.endsWith(".js"))
        .sort((a, b) => a.localeCompare(b));
    return Promise.all(
        file_names.map((name) => read_file(path.join(script_folder, name))),
    );
})();

const zero_padding = (number: number, length = 2) =>
    String(number).padStart(length, "0");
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
    const logcat = child_process.spawn("logcat", [
        "-b",
        "events",
        "-T",
        logcat_timestamp(),
        "am_proc_start:I",
        "*:S",
    ]);
    readline.createInterface({ input: logcat.stdout }).on("line", (line) => {
        if (line.includes(",com.opera.browser,")) opera_handler();
    });
    logcat.once("spawn", () => log.info("! LOGCAT WATCH - ONLINE !"));
    logcat.on("error", (error) => log.error("! LOGCAT SPAWN ERROR !", error));
    logcat.on("exit", () => log.error("! LOGCAT WATCH - OFFLINE !"));
    process.on("exit", () => logcat.kill());
};

const opera_handler = async (attempt = 0) => {
    try {
        const ws_url: string = await new Promise((resolve, reject) => {
            http.get(
                { socketPath: cdp_socket_path, path: "/json/version" },
                async (response) => {
                    try {
                        if (response.statusCode != 200) {
                            response.resume();
                            throw new Error(`HTTP ${response.statusCode}`);
                        }
                        const response_body = await response.toArray();
                        const web_socket_url = JSON.parse(
                            Buffer.concat(response_body).toString(),
                        ).webSocketDebuggerUrl;
                        if (typeof web_socket_url !== "string")
                            throw new Error("WS URL - UNKNOWN TYPE !");
                        resolve(web_socket_url);
                    } catch (error) {
                        reject(error);
                    }
                },
            ).on("error", reject);
        });

        try {
            await ws_url_handler(ws_url);
        } catch (error) {
            return log.error("! WS URL HANDLER FAILED !", error);
        }
    } catch (error) {
        if (attempt >= cdp_check_retry - 1)
            return log.error("! CDP CHECK FAILED !", error);
        await timer.setTimeout(cdp_check_delay);
        return opera_handler(attempt + 1);
    }
};

const ws_url_handler = async (ws_url: string) => {
    const websocket = new WebSocket(ws_url, {
        createConnection: () => net.connect({ path: cdp_socket_path }),
    });

    const cdp_manager = {
        method_id: Math.ceil(Math.random() * 100),
        _calls: new Map<
            number,
            {
                resolve: (result: unknown) => void;
                reject: (error: Error) => void;
            }
        >(),
        _events: new Map<string, ((params: any) => Promise<void> | void)[]>(),
        call: (
            method: string,
            params: object = {},
            session_id?: string,
        ): Promise<any> =>
            new Promise((resolve, reject) => {
                const id = cdp_manager.method_id++;
                cdp_manager._calls.set(id, { resolve, reject });
                websocket.send(
                    JSON.stringify({
                        id,
                        method,
                        params,
                        ...(session_id && { sessionId: session_id }),
                    }),
                );
            }),
        event: (method: string, handler: (params: any) => void) => {
            cdp_manager._events.set(method, [
                ...(cdp_manager._events.get(method) ?? []),
                handler,
            ]);
        },
    };

    websocket.on("open", async () => {
        log.info(`WEBSOCKET OPEN [${ws_url}]`);

        cdp_manager.event(
            "Runtime.bindingCalled",
            async (cdp_event_response: {
                name: string;
                payload: string;
                executionContextId: number;
                sessionId: string;
            }) => {
                if (cdp_event_response.name == "om_bridge") {
                    const message = JSON.parse(cdp_event_response.payload);
                    const actions = {
                        "storage.keys": async () => await list_data(),
                        "storage.sets": async (args: {
                            entries: Record<string, unknown>;
                        }) => {
                            for (const [key, value] of Object.entries(
                                args.entries,
                            ))
                                await set_data(key, value, false);
                            await list_data(true);
                        },
                        "storage.gets": async (args: {
                            entries: Record<string, unknown>;
                        }) =>
                            Object.fromEntries(
                                await Promise.all(
                                    Object.entries(args.entries).map(
                                        async ([key, fallback]) => [
                                            key,
                                            await get_data(key, fallback),
                                        ],
                                    ),
                                ),
                            ),
                        "storage.removes": async (args: { keys: string[] }) => {
                            const found = [...new Set(args.keys)].filter(
                                (key) => Object.hasOwn(data, key),
                            );
                            for (const key of found)
                                await delete_data(key, false);
                            if (found.length) await list_data(true);
                            return found.length;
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
                                signal: args.timeout_ms
                                    ? AbortSignal.timeout(args.timeout_ms)
                                    : undefined,
                            });

                            return {
                                status: response.status,
                                status_text: response.statusText,
                                headers: Object.fromEntries(
                                    response.headers.entries(),
                                ),
                                body:
                                    args.as === "base64"
                                        ? Buffer.from(
                                              await response.arrayBuffer(),
                                          ).toString("base64")
                                        : await response.text(),
                                response_url: response.url,
                            };
                        },

                        "http.save": async (args: {
                            url: string;
                            filename: string;
                        }) => {
                            const filename = path.basename(args.filename);
                            if (["", ".", ".."].includes(filename))
                                throw new Error("Invalid Filename !");

                            const response = await fetch(args.url);
                            if (!response.ok)
                                throw new Error(`HTTP ${response.status}`);

                            const file_path = path.resolve(
                                state_folder,
                                "downloads",
                                filename,
                            );
                            await fs.mkdir(path.dirname(file_path), {
                                recursive: true,
                            });
                            await fs.writeFile(
                                file_path,
                                Buffer.from(await response.arrayBuffer()),
                            );

                            return { path: file_path };
                        },

                        "cookies.list": async (args: {
                            url?: string;
                            name?: string;
                        }): Promise<any[]> => {
                            const { cookies } = await cdp_manager.call(
                                "Network.getCookies",
                                { urls: args.url ? [args.url] : undefined },
                                cdp_event_response.sessionId,
                            );

                            return (cookies as any[])
                                .filter(
                                    (cookie) =>
                                        !args.name || cookie.name === args.name,
                                )
                                .map(
                                    ({
                                        name,
                                        value,
                                        domain,
                                        path,
                                        secure,
                                        httpOnly,
                                    }) => ({
                                        name,
                                        value,
                                        domain,
                                        path,
                                        secure,
                                        http_only: httpOnly,
                                    }),
                                );
                        },

                        "cookies.set": async (args: {
                            url: string;
                            name: string;
                            value: string;
                            path?: string;
                            expires?: number;
                        }): Promise<any> => {
                            const { success } = await cdp_manager.call(
                                "Network.setCookie",
                                args,
                                cdp_event_response.sessionId,
                            );
                            if (!success)
                                throw new Error("Cookie Set Failed !");

                            const cookie = (
                                await actions["cookies.list"](args)
                            ).find(
                                (item) =>
                                    item.value === args.value &&
                                    (!args.path || item.path === args.path),
                            );
                            if (!cookie)
                                throw new Error("Cookie Not Found After Set !");

                            return cookie;
                        },

                        "cookies.remove": async (args: {
                            url: string;
                            name: string;
                        }): Promise<boolean> => {
                            if (!(await actions["cookies.list"](args)).length)
                                return false;

                            await cdp_manager.call(
                                "Network.deleteCookies",
                                { url: args.url, name: args.name },
                                cdp_event_response.sessionId,
                            );
                            return true;
                        },
                    };
                    if (Object.hasOwn(actions, message.action)) {
                        const response: {
                            id: number;
                            result?: unknown;
                            error?: string;
                        } = { id: message.id };

                        try {
                            const action = actions[
                                message.action as keyof typeof actions
                            ] as (args: any) => Promise<unknown>;
                            response.result = await action(message.args ?? {});
                        } catch (error) {
                            response.error = String(error);
                        }

                        await cdp_manager
                            .call(
                                "Runtime.evaluate",
                                {
                                    expression: `window.om_resolve(${JSON.stringify(response)})`,
                                    contextId:
                                        cdp_event_response.executionContextId,
                                },
                                cdp_event_response.sessionId,
                            )
                            .catch((error) =>
                                log.warn(
                                    "Runtime Binding: Response Failed !",
                                    error,
                                ),
                            );
                    } else {
                        log.warn(
                            `Runtime Binding: Unknown Action [${message.action}]`,
                        );
                    }
                }
            },
        );

        cdp_manager.event(
            "Target.targetCreated",
            async (cdp_event_response: {
                targetInfo: { type: string; targetId: string };
            }) => {
                if (cdp_event_response.targetInfo.type === "page") {
                    const session_id: string = (
                        await cdp_manager.call("Target.attachToTarget", {
                            targetId: cdp_event_response.targetInfo.targetId,
                            flatten: true,
                        })
                    ).sessionId;
                    await cdp_manager.call("Runtime.enable", {}, session_id);
                    await cdp_manager.call(
                        "Runtime.addBinding",
                        { name: "om_bridge" },
                        session_id,
                    );
                    await cdp_manager.call("Page.enable", {}, session_id);
                    for (const script of scripts)
                        await cdp_manager.call(
                            "Page.addScriptToEvaluateOnNewDocument",
                            { source: script },
                            session_id,
                        );
                }
            },
        );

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

        if (
            typeof message.id === "number" &&
            cdp_manager._calls.has(message.id)
        ) {
            const _call = cdp_manager._calls.get(message.id)!;
            cdp_manager._calls.delete(message.id);
            if (message.error) {
                const error = Object.assign(new Error(), message.error);
                _call.reject(error);
            } else _call.resolve(message.result);
        }
        if (message.method && cdp_manager._events.has(message.method)) {
            for (const handler of cdp_manager._events.get(message.method)!)
                await handler({
                    ...message.params,
                    sessionId: message.sessionId,
                });
        }
    });

    websocket.on("close", () => {
        log.info(`WEBSOCKET CLOSE [${ws_url}]`);
        for (const _call of cdp_manager._calls.values())
            _call.reject(new Error("WebSocket Closed !"));
        cdp_manager._calls.clear();
    });

    websocket.on("error", (error) =>
        log.error(`WEBSOCKET ERROR [${ws_url}]`, error),
    );
};

logcat_watch();
