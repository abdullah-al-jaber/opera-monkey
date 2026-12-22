interface Window {
    copy_master?: string;
}

(async () => {
    const _void = (...args: unknown[]) => {};
    if (typeof window.copy_master == "string") return _void();
    window.copy_master = "Let's Go !";

    const _element = <ElementType extends keyof HTMLElementTagNameMap>(
        tag_name: ElementType,
        options: Partial<HTMLElementTagNameMap[ElementType]> = {},
    ): HTMLElementTagNameMap[ElementType] => Object.assign(document.createElement(tag_name), options);
    const css_string = `
    *,
    *::before,
    *::after {
        -webkit-touch-callout: default !important;
        -webkit-user-select: text !important;
        user-select: text !important;
        }
        `;
    const style_element = _element("style", { id: "copy_master", textContent: css_string });

    ["selectstart", "copy", "cut", "contextmenu"].forEach((type) => window.addEventListener(type, (event) => event.stopImmediatePropagation(), true));
    const style_attach = async () => {
        if (document.documentElement) return document.documentElement.append(style_element);
        await new Promise<void>((resolve) => {
            const observer = window.mutation_observer(
                document,
                () => {
                    if (!(document.documentElement instanceof HTMLElement)) return _void();
                    document.documentElement.append(style_element);
                    observer.disconnect();
                    resolve();
                },
                { childList: true },
            );
        });
    };
    style_attach();
})();
