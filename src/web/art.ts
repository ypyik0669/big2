/** Where a picture from `public/art/` is, wherever the page itself lies. */
export const art = (name: string): string => `${import.meta.env.BASE_URL}art/${name}`;
