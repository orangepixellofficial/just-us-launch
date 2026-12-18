// Shared by browser and server; never trim or coerce passwords.
export const TEMP_MIN = 6;
export const PERSONAL_MIN = 6;
export const MAX_BYTES = 72;
const valid=(p,min)=>typeof p==='string'&&Array.from(p).length>=min&&new TextEncoder().encode(p).length<=MAX_BYTES&&/\S/u.test(p)&&!p.includes('\0')&&!/[\uD800-\uDFFF]/u.test(p);
export const temporaryPasswordOk=p=>valid(p,TEMP_MIN);
export const newPasswordOk=(p,min=PERSONAL_MIN)=>valid(p,min);
export const temporaryHint='Use at least 6 characters (up to 72 UTF-8 bytes). Numbers only, letters only, symbols or mixed text are accepted; avoid predictable codes.';
export const passwordHint='Use at least 6 characters (up to 72 UTF-8 bytes). Numbers only, letters only, symbols or mixed text are accepted. Choose a long, unique password.';
