export async function loadModule(url: string): Promise<unknown> {
    const loaded: unknown = await import(url);
    return loaded;
}
