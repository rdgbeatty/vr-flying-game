/** Returns an element from `index.html` by id. */
export const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
