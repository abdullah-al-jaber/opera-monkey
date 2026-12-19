interface Window {
    navigation_interceptor?: string;
}
type Prompt_Type = "cross-domain" | "new-tab";
type Prompt_Choice = "positive" | "negative" | "neutral" | "dismiss";

const _void = () => {};
(async () => {
    if (typeof window.navigation_interceptor == "string") return _void();
    window.navigation_interceptor = "Let's Go !";

    if (window === window.top) {
        const _element = <ElementType extends keyof HTMLElementTagNameMap>(
            tag_name: ElementType,
            options: Partial<HTMLElementTagNameMap[ElementType]> = {},
        ): HTMLElementTagNameMap[ElementType] => Object.assign(document.createElement(tag_name), options);

        const link_element = _element("link", { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Fira+Code" });
        const host_element = _element("div", { id: "navigation_interceptor" });
        const shadow_host = host_element.attachShadow({ mode: "open" });
        const css_string = `
        :host {
            color-scheme: light dark;
            --bg: light-dark(#eee, #222);
            --fg: light-dark(#444, #eee);
            --url: light-dark(#fff, #111);
            --btn: light-dark(#555, #aaa);
        }
        * {
            box-sizing: border-box;
            outline: none;
            border: none;
            max-width: none;
            max-height: none;
            font-family: "Fira Code", monospace;
        }
        dialog#navigation_interceptor::backdrop {
            background-color: color-mix(in srgb, #000 50%, transparent 50%);
        }
        dialog#navigation_interceptor[open] {
            display: grid;
            position: fixed;
            grid-template-columns: 1fr 1fr;
            gap: 10px;
            inset: auto 0 0px 0;
            border-radius: 10px 10px 0 0;
            background-color: var(--bg);
            width: 100vw;
            color: var(--fg);
        }
        dialog#navigation_interceptor > * {
            border-radius: 10px;
            padding: 10px;
        }
        button {
            transition: transform 0.1s;
            border: 2px solid var(--btn);
            background: color-mix(in srgb, var(--btn) 15%, var(--bg) 85%);
            color: var(--btn);
        }
        button:active {
            transform: scale(0.95);
        }
        #positive {
            --btn: light-dark(#3c3, #5e5);
        }
        #negative {
            --btn: light-dark(#c33, #e55);
        }
        #neutral {
            --btn: light-dark(#444, #ccc);
        }
        textarea {
            background: var(--url);
            color: var(--fg);
            field-sizing: content;
            max-height: 5em;
        }
        textarea,
        #neutral {
            grid-column: 1 / -1;
        }
        `;
        const style_element = _element("style", { textContent: css_string });
        const prompt_dialog = _element("dialog", { id: "navigation_interceptor" });
        const url_field = _element("textarea", { id: "url", textContent: "https://example.com/", readOnly: true });
        const buttons = {
            positive: _element("button", { id: "positive", textContent: "Right" }),
            negative: _element("button", { id: "negative", textContent: "Wrong" }),
            neutral: _element("button", { id: "neutral", textContent: "Meh" }),
        };
        prompt_dialog.append(buttons.positive, buttons.negative, url_field, buttons.neutral);
        shadow_host.append(style_element, prompt_dialog);

        const prompt_show = async (url: string, type: Prompt_Type) => {
            const result = new Promise<Prompt_Choice>(async (resolve) => {
                if (!prompt_dialog.isConnected) await prompt_attach();
                if (prompt_dialog.open)
                    await new Promise((resolve) => {
                        prompt_dialog.addEventListener("close", () => resolve, { once: true });
                    });
                const texts: string[] = [];
                if (type == "cross-domain") texts.push("Allow", "Block", "Go To Website");
                else if (type == "new-tab") texts.push("Not Used", "Not Used", "Open In Tab");
                else throw new Error(`Unknown Prompt Type [${type}] !`);
                prompt_dialog.onclose = () => resolve(prompt_dialog.returnValue as Prompt_Choice);
                Object.values(buttons).forEach((button, idx) => {
                    if (texts[idx] == "Not Used") button.style.display = "none";
                    else button.style.display = "block";
                    button.textContent = texts[idx];
                    button.onclick = () => prompt_dialog.close(button.id);
                });
                prompt_dialog.addEventListener("pointerdown", (event) => {
                    const bounding_rect = prompt_dialog.getBoundingClientRect();
                    const inside =
                        event.clientX >= bounding_rect.left &&
                        event.clientX <= bounding_rect.right &&
                        event.clientY >= bounding_rect.top &&
                        event.clientY <= bounding_rect.bottom;
                    if (!inside) prompt_dialog.close("dismiss");
                });
                url_field.textContent = url;
                prompt_dialog.returnValue = "dismiss";
                prompt_dialog.showModal();
            });
            return await result;
        };
        const prompt_attach = async () => {
            if (document.documentElement) return document.documentElement.append(link_element, host_element);
            await new Promise<void>((resolve) => {
                const observer = new MutationObserver(() => {
                    if (!(document.documentElement instanceof HTMLElement)) return _void();
                    document.documentElement.append(link_element, host_element);
                    observer.disconnect();
                    resolve();
                });
                observer.observe(document, { childList: true });
            });
        };
        prompt_attach();

        const mother_message_handler = async (event: MessageEvent) => {
            if (event.data?.action != "navigation_interceptor_request") return _void();
            event.stopImmediatePropagation();
            const value = await prompt_show(event.data.url, event.data.type);
            (event.source as Window).postMessage(
                { action: "navigation_interceptor_response", id: event.data.id, choice: value },
                { targetOrigin: event.origin === "null" ? "*" : event.origin },
            );
        };
        window.addEventListener("message", mother_message_handler, true);
    }
    const prompt_ask = (url: string, type: Prompt_Type) =>
        new Promise<Prompt_Choice>((resolve) => {
            const id = crypto.randomUUID();
            const sister_message_handler = (event: MessageEvent) => {
                if (event.source !== window.top) return _void();
                if (event.data?.action !== "navigation_interceptor_response" || event.data.id !== id) return _void();
                window.removeEventListener("message", sister_message_handler, true);
                resolve(event.data.choice);
            };
            window.addEventListener("message", sister_message_handler, true);
            window.top!.postMessage({ action: "navigation_interceptor_request", id, url, type }, "*");
        });

    const database = (await OM.storage.gets({ navigation_interceptor: { allow: [] as string[], block: [] as string[] } })).navigation_interceptor;
    const prompt = async (url: string, type: Prompt_Type): Promise<boolean> => {
        const _url = new URL(url);
        if (type == "cross-domain") {
            if (window.location.origin == _url.origin) return true;
            const policy = () => (database.allow.includes(_url.origin) ? true : database.block.includes(_url.origin) ? false : null);
            if (policy() != null) return policy() as boolean;
            const result = await prompt_ask(url, "cross-domain");
            if (result == "positive") database.allow.push(_url.origin);
            if (result == "negative") database.block.push(_url.origin);
            if (policy() != null) {
                await OM.storage.sets({ navigation_interceptor: database });
                return policy() as boolean;
            }
            return result == "neutral";
        }
        if (type == "new-tab") {
            const result = await prompt_ask(url, "new-tab");
            return result == "neutral";
        }
        throw new Error(`Unknown Prompt Type [${type}]`);
    };
})();
