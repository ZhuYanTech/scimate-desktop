import brand from "../../../../../app/brand/brand.json";

export { brand };
export const BRAND_LOGO_URL = `${import.meta.env.BASE_URL}${brand.icons[128].slice(1)}`;
