import { readFile } from 'node:fs/promises';

export interface Config {
  port: number;
  logLevel: 'debug' | 'info' | 'warn';
  features: string[];
}

export const DEFAULTS: Config = { port: 3001, logLevel: 'info', features: [] };

export function mergeConfig(base: Config, override: Partial<Config>): Config {
  return {
    ...base,
    ...override,
    features: [...new Set([...base.features, ...(override.features ?? [])])],
  };
}

export async function loadConfig(path: string): Promise<Config> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    return DEFAULTS;
  }
  const override = JSON.parse(text) as Partial<Config>;
  if (override.port !== undefined && (!Number.isInteger(override.port) || override.port <= 0)) {
    throw new Error(`invalid port: ${override.port}`);
  }
  return mergeConfig(DEFAULTS, override);
}
