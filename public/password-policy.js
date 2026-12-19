// Shared browser/server validation; never trim or coerce passwords.
export const PERSONAL_MIN = 4;
export const MAX_BYTES = 72;
const valid=(p,min)=>typeof p==='string'&&Array.from(p).length>=min&&new TextEncoder().encode(p).length<=MAX_BYTES&&/\S/u.test(p)&&!p.includes('\0')&&!/[\uD800-\uDFFF]/u.test(p);
export const newPasswordOk=(p,min=PERSONAL_MIN)=>valid(p,min);
export const passwordHint='Use at least 4 characters (up to 72 UTF-8 bytes). Numbers, letters, symbols or mixed text are accepted. A longer, unique password is safer.';
