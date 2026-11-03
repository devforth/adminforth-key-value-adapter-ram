import type { KeyValueAdapter } from "adminforth";

// setTimeout fires right away when the delay doesn't fit into 32 bits (~24.8 days)
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

export default class RAMKeyValueAdapter implements KeyValueAdapter {
  private data: Map<string, any>;
  private expirationTimers = new Map<string, NodeJS.Timeout>();

  constructor() {
    this.data = new Map();
  }

  validate() {

  }

  protected getActualKey(key: string, collection?: string): string {
    if (collection) {
      return `${collection}:${key}`;
    }
    return key;
  }

  async get(key: string, collection?: string): Promise<string> {
    const actualKey = this.getActualKey(key, collection);
    return this.data.get(actualKey);
  }

  async set(key: string, value: any, expiresInSeconds?: number, collection?: string): Promise<void> {
    const actualKey = this.getActualKey(key, collection);
    this.data.set(actualKey, value);
    // the key may have been set before with another expiration
    this.clearExpiration(actualKey);
    if (expiresInSeconds) {
      this.expireAfter(actualKey, expiresInSeconds * 1000);
    }
  }

  async delete(key: string, collection?: string): Promise<void> {
    const actualKey = this.getActualKey(key, collection);
    this.data.delete(actualKey);
    this.clearExpiration(actualKey);
  }

  /**
   * Deletes the key after the delay, a delay longer than setTimeout accepts is waited out in steps.
   */
  private expireAfter(actualKey: string, delayMs: number) {
    const stepMs = Math.min(delayMs, MAX_TIMEOUT_MS);
    this.expirationTimers.set(actualKey, setTimeout(() => {
      if (delayMs > stepMs) {
        this.expireAfter(actualKey, delayMs - stepMs);
        return;
      }
      this.data.delete(actualKey);
      this.expirationTimers.delete(actualKey);
    }, stepMs));
  }

  private clearExpiration(actualKey: string) {
    clearTimeout(this.expirationTimers.get(actualKey));
    this.expirationTimers.delete(actualKey);
  }

  async listByPrefix(prefix: string, limit?: number, collection?: string): Promise<Record<string, string>[]> {
    const actualPrefix = this.getActualKey(prefix, collection);

    const matchedKeys = Array.from(this.data.keys())
      .filter((key) => key.startsWith(actualPrefix))
      .sort();

    const limitedKeys = typeof limit === 'number' ? matchedKeys.slice(0, limit) : matchedKeys;

    const keyValuePairs: Record<string, string>[] = limitedKeys.map((key) => ({ [key]: this.data.get(key) }));

    const keyValuePairsFiltered = keyValuePairs.filter((pair) => {
      const key = Object.keys(pair)[0];
      if (collection) {
        return key.startsWith(`${collection}:`);
      }
      return true;
    });

    keyValuePairsFiltered.forEach((pair) => {
      const key = Object.keys(pair)[0];
      if (collection) {
        const keyWithoutCollection = key.replace(`${collection}:`, '');
        pair[keyWithoutCollection] = pair[key];
        delete pair[key];
      }
    });

    const result = keyValuePairsFiltered.filter((pair) => {
      const key = Object.keys(pair)[0];
      return key.startsWith(`${prefix}`);
    });

    return result;
  }
}
