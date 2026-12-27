import { cacheNames } from "../src/domain/offline.ts";

declare const self: ServiceWorkerGlobalScope;
declare const VERSION: string;

/** The root address of this worker's copy of the site; every cached file is an address under it. */
export const SCOPE = new URL(self.registration.scope);
const { main, stagePrefix } = cacheNames(SCOPE.pathname);
export const CACHE_NAME = main;
/** Every staging cache of this scope starts with it, whatever its version. */
export const STAGE_PREFIX = stagePrefix;
/** Where the files of a new version wait for its activation; one name per version. */
export const STAGE = `${stagePrefix}${VERSION}`;
export const SHELL = "shell.html";
export const urlOf = (path: string): string => new URL(path, SCOPE).href;
