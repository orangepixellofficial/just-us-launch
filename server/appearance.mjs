// Public appearance is a fixed allowlist, never operator-provided CSS or HTML.
export const validAppearance=theme=>theme==='classic'||theme==='christmas';
// Local Node preview only. Cloudflare uses durable SQLite instead.
export function memoryAppearance(){
 let current='classic';
 return {get:()=>current,set:theme=>{if(!validAppearance(theme))throw Error('Unknown appearance');current=theme;return current}};
}
