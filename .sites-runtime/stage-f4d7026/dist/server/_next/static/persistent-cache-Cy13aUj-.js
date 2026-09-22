import{env as e}from"cloudflare:workers";function t(){return e.DB}async function n(e){try{let n=t();if(!n)return null;let r=await n.prepare(`SELECT payload, updated_at FROM api_cache WHERE key = ?`).bind(e).first();return r?.payload?JSON.parse(r.payload):null}catch{return null}}async function r(e,n){try{let r=t();if(!r)return;await r.prepare(`
      INSERT INTO api_cache (key, payload, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
    `).bind(e,JSON.stringify(n),Date.now()).run()}catch{}}export{r as n,n as t};