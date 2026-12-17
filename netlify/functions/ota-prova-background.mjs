// netlify/functions/ota-prova-background.mjs
// PROVA IN OMBRA delle risposte su Airbnb e Booking (dal 17/12/2026, finché c'è Ecco).
// Legge le chat nuove di Kross, fa scrivere al nostro cervello (cervello.js) la risposta che
// darebbe, e la salva accanto a quella data davvero (kb_prova_ota). NON INVIA MAI NULLA agli
// ospiti: qui dentro non esiste nessuna chiamata a /messaging/send-message.
// Se l'ospite aspetta ancora, la bozza compare anche in "Messaggi AI Ospiti" (chat_recenti).
//
// La avvia ota-prova-cron ogni 15 minuti, con la stessa chiave interna di kb-impara.

import * as K from "./lib/kross.mjs";
import { chiaveInterna } from "./kb-impara-background.mjs";

const MAX_CHAT = 20;
const STATI = { CONF: "Confermata", CHECKI: "Check-in online ok", IN: "Check in effettuato", OUT: "Check-out effettuato", CANC: "Cancellata", CANCEL: "Cancellata" };
const CAMPI = { "Accesso": "accesso", "Wi-Fi": "wifi", "Orario check-in": "checkin", "Orario check-out": "checkout", "Parcheggio": "parcheggio", "Regole": "regole" };

const pulito = (s) => String(s || "").replace(/\s+/g, " ").trim();
const norma = (s) => pulito(s).toLowerCase().replace(/[^a-z0-9àèéìòù]/g, "");
const istante = (s) => new Date(String(s || "").replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00")).getTime() || 0;

async function sb(tabella, query = "", opz = {}) {
  const r = await fetch(K.sbUrl(tabella, query), { ...opz, headers: K.sbHead(opz.headers) });
  if (!r.ok) throw new Error(`${tabella}: ${(await r.text()).slice(0, 200)}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

export const handler = async (event) => {
  if (!K.SERVICE_KEY || event.headers?.["x-interno"] !== chiaveInterna()) return { statusCode: 403 };
  const base = process.env.URL || "https://valentelivingcrm.netlify.app";
  const inizio = Date.now();
  let fatte = 0;
  try {
    const da = new Date(Date.now() - 864e5).toISOString().slice(0, 10) + " 00:00:00";
    const chat = (await K.chiamaConAttesa("/messaging/get-threads", { last_update: da })).data || [];
    if (!chat.length) return { statusCode: 200 };
    const [app, viste] = await Promise.all([
      sb("kross_appartamenti", "?select=id_room_type,nome_kross"),
      sb("chat_recenti", `?select=id_thread,ultimo_ts&id_thread=in.(${chat.map((t) => parseInt(t.id_thread)).filter(Boolean).join(",")})`),
    ]);
    const perNome = new Map(app.map((a) => [norma(a.nome_kross), a.id_room_type]));
    const giaVista = new Map(viste.map((v) => [String(v.id_thread), istante(v.ultimo_ts)]));

    for (const t of chat) {
      if (fatte >= MAX_CHAT || Date.now() - inizio > 11 * 60e3) break;
      const id = String(parseInt(t.id_thread));
      const ultimo = istante(t.last_message_created_at);
      if (!ultimo || (giaVista.get(id) || 0) >= ultimo) continue;
      // un paio di minuti di attesa: spesso l'ospite scrive in più messaggi
      if (Date.now() - ultimo < 2 * 60e3) continue;
      fatte++;
      try {
        const msg = ((await K.chiamaConAttesa("/messaging/get-thread", { id_thread: parseInt(id) })).data || []).filter((m) => m.message).reverse();
        const ospite = (m) => m.user_role === "guest";
        const iUlt = msg.findLastIndex(ospite);
        const inAttesa = iUlt >= 0 && iUlt === msg.length - 1;
        const riga = (m) => `${ospite(m) ? "OSPITE" : "NOI"}: ${pulito(m.message)}`;
        const rt = perNome.get(norma(t.name_room_type));
        let out = null;

        if (iUlt >= 0 && rt && istante(msg[iUlt].created_at) > Date.now() - 36 * 3600e3) {
          const [voci, pren] = await Promise.all([
            sb("kb_voci", `?select=voce,testo,stato&stato=neq.manca&or=(id_room_type.eq.${rt},id_room_type.is.null)`),
            t.id_reservation ? sb("kross_prenotazioni", `?select=stato,arrivo,partenza&id_reservation=eq.${parseInt(t.id_reservation)}`) : [],
          ]);
          const scheda = { appartamento: pulito(t.name_room_type) };
          const altre = [];
          for (const v of voci.filter((x) => x.stato === "verificata")) {
            if (CAMPI[v.voce]) scheda[CAMPI[v.voce]] = v.testo; else altre.push(`${v.voce}: ${v.testo}`);
          }
          scheda.note = altre.join("\n");
          const dubbie = voci.filter((x) => x.stato === "da_verificare" && x.voce !== "Dotazioni di sicurezza").map((v) => `${v.voce}: ${pulito(v.testo).slice(0, 350)}`).join("\n");
          const r = await fetch(`${base}/.netlify/functions/cervello`, {
            method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(25000),
            body: JSON.stringify({
              chiave: process.env.INGEST_KEY, id_thread: id, appartamento: scheda.appartamento, scheda,
              kb: dubbie ? `NON ANCORA CONTROLLATE da Tommaso: se la risposta si basa su queste, azione "approvazione".\n${dubbie}` : "",
              conversazione: msg.slice(0, iUlt + 1).map(riga).join("\n"), ospite: t.from_first_name || "", canale: t.cod_channel,
              arrivo: pren?.[0]?.arrivo || t.checkin_date, partenza: pren?.[0]?.partenza || t.checkout_date,
              stato: STATI[pren?.[0]?.stato] || (t.id_reservation ? "Confermata" : ""),
            }),
          });
          out = await r.json().catch(() => null);
          if (!r.ok || !out?.azione) throw new Error("cervello: " + (out?.error || r.status));

          let d = iUlt; while (d > 0 && ospite(msg[d - 1])) d--;
          await sb("kb_prova_ota", "?on_conflict=id_thread,id_messaggio", {
            method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
            body: JSON.stringify({
              id_thread: id, id_messaggio: String(msg[iUlt].id_message), canale: t.cod_channel, id_room_type: rt, appartamento: scheda.appartamento,
              domanda: msg.slice(d, iUlt + 1).map((m) => pulito(m.message)).join("\n").slice(0, 1500),
              risposta_data: msg.slice(iUlt + 1).map((m) => pulito(m.message)).join("\n").slice(0, 2500) || null,
              bozza: String(out.risposta || "").slice(0, 2500), azione: out.azione, motivo: String(out.motivo || "").slice(0, 300),
            }),
          });
        }
        await sb("chat_recenti", "?on_conflict=id_thread", {
          method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify({
            id_thread: id, appartamento: t.listing_name || pulito(t.name_room_type), ospite: t.from_first_name || null, canale: t.cod_channel,
            conversazione: msg.slice(-60).map(riga).join("\n"), ultimo_ruolo: inAttesa ? "ospite" : "noi", ultimo_ts: t.last_message_created_at,
            risposta_ai: inAttesa && out?.azione !== "nessuna_risposta" ? out?.risposta || null : null, motivo: out?.motivo || null,
            arrivo: t.checkin_date || null, partenza: t.checkout_date || null, tipo_camera: t.name_room_type || null, aggiornata_il: new Date().toISOString(),
          }),
        });
      } catch (e) { console.log(`[ota-prova] chat ${id}:`, String(e.message || e).slice(0, 250)); }
    }
  } catch (e) { console.log("[ota-prova]", String(e.message || e).slice(0, 250)); }
  console.log(`[ota-prova] chat lavorate: ${fatte}`);
  return { statusCode: 200 };
};
