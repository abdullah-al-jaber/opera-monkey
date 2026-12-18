interface Window {
    navigation_interceptor?: string;
}

(() => {
    if (window.navigation_interceptor == undefined) {
        window.navigation_interceptor = "Let's Go !";
        const _element = <ElementType extends keyof HTMLElementTagNameMap>(
            tag_name: ElementType,
            options: Partial<HTMLElementTagNameMap[ElementType]> = {},
        ): HTMLElementTagNameMap[ElementType] => Object.assign(document.createElement(tag_name), options);

        const link_element = _element("link", { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Fira+Code" });
        const host_element = _element("div", { id: "navigation_interceptor" });
        const shadow_host = host_element.attachShadow({ mode: "open" });
        host_element.style.cssText = "all: initial";

        const css_string = `#navigation_interceptor[open] {
            display: flex;
            position: fixed;
            flex-flow: column;
            gap: 12px;
            box-sizing: border-box;
            margin: 0;
            inset: auto 0 0;
            box-shadow: 0 -4px 24px rgb(0 0 0 / .3);
            border: 0;
            border-radius: 24px 24px 0 0;
            background: light-dark(#f2f2f4, #1c1c1e);
            padding: 16px 16px max(16px, env(safe-area-inset-bottom));
            width: 100%;
            max-width: none;
            color: light-dark(#111, #f2f2f7);
            color-scheme: light dark;
            font: 14px "JetBrains Mono", monospace;
        }
        #navigation_interceptor::backdrop {
            background: rgb(0 0 0 / .4);
        }
        #navigation_interceptor > div:not(#url_box) {
            display: flex;
            gap: 10px;
        }
        #navigation_interceptor #url_box {
            border-radius: 14px;
            background: light-dark(#fff, #2a2a2d);
            padding: 14px;
            max-height: 96px;
            overflow: auto;
            color: inherit;
            font-size: 13px;
            line-height: 1.5;
            user-select: all;
            overflow-wrap: anywhere;
        }
        #navigation_interceptor button {
            flex: 1;
            transition: scale .1s;
            cursor: default;
            box-sizing: border-box;
            border: 0;
            border-radius: 14px;
            padding: 14px;
            min-width: 0;
            min-height: 52px;
            font: inherit;
            font-weight: 600;
        }
        #navigation_interceptor button:active {
            scale: .96;
        }
        #navigation_interceptor #positive {
            background: light-dark(#dcfce7, #183b2a);
            color: light-dark(#15803d, #4ade80);
        }
        #navigation_interceptor #negative {
            background: light-dark(#fee2e2, #451f25);
            color: light-dark(#b91c1c, #f87171);
        }
        #navigation_interceptor #neutral {
            background: light-dark(#dbeafe, #1e304b);
            color: light-dark(#1d4ed8, #60a5fa);
        }`;
        const style_element = _element("style", { textContent: css_string });
        const prompt_dialog = _element("dialog", { id: "navigation_interceptor" });
        const [options_box, url_box, button_box] = Array.from({ length: 3 }, () => _element("div"));
        Object.assign(url_box, { id: "url_box", textContent: "https://example.com/" });
        prompt_dialog.append(options_box, url_box, button_box);
        const positive_button = _element("button", { id: "positive", textContent: "Right" });
        const negative_button = _element("button", { id: "negative", textContent: "Wrong" });
        options_box.append(positive_button, negative_button);
        const neutral_button = _element("button", { id: "neutral", textContent: "Meh" });
        button_box.append(neutral_button);
        shadow_host.append(style_element, prompt_dialog);
        document.documentElement.append(link_element, host_element);
        prompt_dialog.showModal();
    }
})();
