// netlify/functions/kb-impara-cron.mjs
// Ogni notte avvia kb-impara-background sulle chat dell'ultimo giorno
// (Netlify blocca le chiamate dirette alle funzioni schedulate, come per kross-sync-cron).
import { chiaveInterna } from "./kb-impara-background.mjs";

export const handler = async () => {
  const base = process.env.URL || "https://valentelivingcrm.netlify.app";
  try {
    await fetch(`${base}/.netlify/functions/kb-impara-background`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-interno": chiaveInterna() }, body: JSON.stringify({ giorni: 1 }),
    });
  } catch (e) {
    console.log("[kb-impara-cron] avvio non riuscito:", String(e).slice(0, 200));
  }
  return { statusCode: 200 };
};
