interface OMCookie {
    name: string;
    value: string;
    domain: string;
    path: string;
    secure: boolean;
    http_only: boolean;
}

interface OMHttpResponse {
    status: number;
    status_text: string;
    headers: Record<string, string>;
    body: string;
    response_url: string;
}

interface OMHttpOptions {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    timeout_ms?: number;
    as?: "text" | "base64";
}

interface OMCookieOptions {
    path?: string;
    expires?: number;
}

interface OMApi {
    storage: {
        keys(): Promise<string[]>;
        get<T = unknown>(key: string, fallback?: T | null): Promise<T | null>;
        set(key: string, value: unknown): Promise<void>;
        remove(key: string): Promise<void>;
    };
    http: {
        request(url: string, options?: OMHttpOptions): Promise<OMHttpResponse>;
    };
    cookies: {
        list(url?: string, name?: string): Promise<OMCookie[]>;
        set(url: string, name: string, value: string, options?: OMCookieOptions): Promise<void>;
        remove(url: string, name: string): Promise<void>;
    };
}

declare const OM: OMApi;
