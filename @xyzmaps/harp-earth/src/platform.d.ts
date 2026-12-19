interface Navigator {
    readonly connection?: { readonly saveData?: boolean; readonly effectiveType?: string };
    readonly deviceMemory?: number;
}
declare function postMessage(message: unknown, transfer: Transferable[]): void;
