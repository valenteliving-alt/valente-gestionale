// netlify/functions/ota-prova-cron.mjs
// Ogni 15 minuti avvia ota-prova-background (prova in ombra, non invia nulla)
// Netlify blocca le chiamate dirette alle funzioni schedulate, come per kross-sync-cron.
import { chiaveInterna } from "./kb-impara-background.mjs";

export const handler = async () => {
  const base = process.env.URL || "https://valentelivingcrm.netlify.app";
  try {
    await fetch(`${base}/.netlify/functions/ota-prova-background`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-interno": chiaveInterna() }, body: "{}",
    });
  } catch (e) {
    console.log("[ota-prova-cron] avvio non riuscito:", String(e).slice(0, 200));
  }
  return { statusCode: 200 };
};
