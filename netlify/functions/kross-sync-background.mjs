// netlify/functions/kross-sync-background.mjs
// Sincronizza Kross → Supabase usando le API v5 (niente scraping, niente 2FA).
//
// Scrive su: kross_appartamenti, kross_prenotazioni, kross_addebiti, kross_documenti, kross_documenti_righe.
// Funzione "background": Netlify le concede fino a 15 minuti, il tempo che serve
// per rispettare il limite di 8 chiamate al minuto senza correre.
// NON e schedulata direttamente: la schedulazione sta in kross-sync-cron,
// perche Netlify risponde 403 alle chiamate HTTP verso funzioni schedulate.
//
// Modalita:
//   /.netlify/functions/kross-sync-background            → incrementale (solo cio che e cambiato)
//   /.netlify/functions/kross-sync-background?full=1     → ricarica completa dal 2025
//   /.netlify/functions/kross-sync-background?dal=2026   → ricarica completa da un anno preciso
//   /.netlify/functions/kross-sync-background?documenti=2026 → solo documenti fiscali (con righe) di un anno
//   /.netlify/functions/kross-sync-background?veloce=1     → solo prenotazioni nuove o cambiate (1 chiamata a Kross).
//       La lancia pg_cron ogni 2 minuti: serve a mandare subito il benvenuto WhatsApp (Tommaso, 17/12/2026).
//       Il giro completo resta una volta al giorno. Non tocca ultimo_sync/ultimo_esito, salvo errore nei log.
//
// Girando in background la risposta HTTP e sempre 202: l'esito finisce in
// kross_stato.ultimo_esito e nei log della funzione.

import * as K from "./lib/kross.mjs";

const ANNO_MINIMO = 2025;      // dei dati precedenti non ci interessa nulla
const PAGINA = 200;

const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
const iso = (v) => (v ? String(v).replace(" ", "T") : null);
const ANNULLATE = new Set(["CANC", "CANCEL", "NOSHOW"]);

// ─────────────────── mappatura prenotazione API → riga tabella ───────────────────
function mappaPrenotazione(r) {
  const rooms = r.rooms || [];
  const opr = r.owner_pm_reporting || {};
  const nomi = [...new Set(rooms.map((x) => x.name_room_type).filter(Boolean))];
  const idrt = (rooms.find((x) => x.id_room_type) || {}).id_room_type || null;
  return {
    id_reservation: r.id_reservation,
    cod_reservation: r.cod_reservation || null,
    stato: r.cod_reservation_status || null,
    annullata: ANNULLATE.has(r.cod_reservation_status),
    canale: r.cod_channel || null,
    ota_id: r.ota_id ? String(r.ota_id) : null,
    id_room_type: idrt,
    appartamento: nomi.join(" + ") || null,
    ospite: r.label || null,
    email: r.email || null,
    telefono: r.phone ? String(r.phone) : null,
    paese: r.cod_country || null,
    lingua: r.lang || null,
    data_prenotazione: iso(r.date_reservation),
    arrivo: r.arrival || null,
    partenza: r.departure || null,
    notti: num(r.nights),
    ospiti: rooms.reduce((a, x) => a + (Number(x.qt_guests) || 0), 0) || null,
    alloggio: num(r.accommodation_total_amount),
    pulizie: num(r.cleaning_fee_amount),
    tassa_soggiorno: num(r.city_tax_amount),
    extra: num(r.other_extra_total_amount),
    totale_addebiti: num(r.charge_total_amount),
    incassato: num(r.payment_total_amount),
    commissione_ota: num(r.ota_commissions_collected),
    // Questi tre arrivano solo con with_owner_pm_reporting: se Kross non li
    // espone restano null e il rendiconto continua a usare la vecchia fonte.
    // I conti proprietario/PM stanno dentro owner_pm_reporting (verificato 1/12/2026).
    proprietario: r.owner_name || r.proprietario || null,
    quota_proprietario: num(opr.owner_amount ?? r.owner_amount),
    quota_pm: num(opr.pm_total ?? r.pm_amount),
    kross_pm_pct: num(opr.pm_commission_percentage),
    kross_pm_base: num(opr.pm_commissionable_amount),
    kross_pm_provvigione: num(opr.pm_commission),
    kross_owner_addebiti: num(opr.owner_total_charges),
    kross_owner_netto: num(opr.owner_net_amout ?? opr.owner_net_amount),
    lead_source: r.lead_source || null,
    note: r.note || null,
    ultimo_agg: iso(r.last_update),
    sincronizzato_il: new Date().toISOString(),
  };
}

// Ospiti del guest portal (check-in online): nome, residenza e dati fiscali di chi soggiorna.
const vuoto = (v) => (v === null || v === undefined || String(v).trim() === "" ? null : String(v).trim());
function mappaOspiti(r) {
  return (r.rooms || []).flatMap((room) => (room.guests || []).map((g) => ({
    id_guest: g.id_room_4_reservation_4_guest,
    id_reservation: r.id_reservation,
    tipo_ospite: vuoto(g.cod_guest_type),
    nome: vuoto(g.guest_name), cognome: vuoto([g.guest_surname, g.guest_surname2].filter(Boolean).join(" ")),
    email: vuoto(g.email), telefono: vuoto(g.phone),
    indirizzo: vuoto(g.address), cap: vuoto(g.postcode), citta: vuoto(g.city || g.name_city), provincia: vuoto(g.area),
    paese_residenza: vuoto(g.iso_living_country || g.user_country), cittadinanza: vuoto(g.iso_citizenship),
    codice_fiscale: vuoto(g.fiscal_code), partita_iva: vuoto(g.vat), codice_sdi: vuoto(g.cufe), pec: vuoto(g.pecfe),
    sincronizzato_il: new Date().toISOString(),
  }))).filter((o) => o.id_guest);
}

function mappaAddebiti(r) {
  return (r.charges || []).map((c) => ({
    id_reservation: r.id_reservation,
    data: c.date || null,
    tipo: c.cod_charge_type || null,
    descrizione: c.charge_text || null,
    importo: num(c.amount),
    quantita: num(c.qt),
    iva: num(c.vat),
  }));
}

const TIPI_DOC = { F: "Fattura", R: "Ricevuta", NC: "Nota di credito", ND: "Nota di debito", PF: "Proforma", N: "Non fiscale" };

function mappaDocumento(d) {
  const cliente = [d.company, d.surname, d.name].filter(Boolean).join(" ").trim() || null;
  return {
    id_document: d.id_document,
    numero: d.number_document ? String(d.number_document) : null,
    data: d.date || null,
    tipo: d.cod_document || null,
    tipo_esteso: TIPI_DOC[d.cod_document] || d.cod_document || null,
    cliente,
    piva: d.vat || null,
    codice_fiscale: d.tax_code || null,
    citta: d.city || null,
    imponibile: num(d.total_amount),
    iva: num(d.total_vat),
    totale: num(d.total_amount_vat),
    id_reservation: d.id_reservation || null,
    sincronizzato_il: new Date().toISOString(),
  };
}

// ─────────────────── scarico prenotazioni ───────────────────
async function scaricaPrenotazioni(filtroBase, log) {
  const fuori = [];
  let off = 0;
  while (true) {
    const j = await K.chiamaConAttesa("/reservations/get-list", {
      ...filtroBase,
      cod_reservation_status_all: true,
      with_rooms: true,
      with_guests: true,
      with_charges: true,
      with_owner_pm_reporting: true,
      limit: PAGINA,
      offset: off,
    });
    const d = j.data || [];
    fuori.push(...d);
    log(`  ${JSON.stringify(filtroBase)} offset ${off} → ${d.length}`);
    if (d.length < PAGINA) break;
    off += PAGINA;
  }
  return fuori;
}

async function salvaPrenotazioni(lista, log) {
  if (!lista.length) return 0;
  await K.upsert("kross_prenotazioni", lista.map(mappaPrenotazione), "id_reservation");

  // Gli addebiti si ricreano da zero per le prenotazioni toccate, cosi un
  // addebito cancellato in Kross sparisce anche qui invece di restare orfano.
  const ids = lista.map((r) => r.id_reservation);
  for (let i = 0; i < ids.length; i += 200) {
    const lotto = ids.slice(i, i + 200);
    await fetch(K.sbUrl("kross_addebiti", `?id_reservation=in.(${lotto.join(",")})`), {
      method: "DELETE", headers: K.sbHead({ Prefer: "return=minimal" }),
    });
  }
  const addebiti = lista.flatMap(mappaAddebiti);
  if (addebiti.length) {
    for (let i = 0; i < addebiti.length; i += 400) {
      const lotto = addebiti.slice(i, i + 400);
      const r = await fetch(K.sbUrl("kross_addebiti"), {
        method: "POST", headers: K.sbHead({ Prefer: "return=minimal" }), body: JSON.stringify(lotto),
      });
      if (!r.ok) throw new Error(`Scrittura kross_addebiti fallita: ${(await r.text()).slice(0, 250)}`);
    }
  }
  const ospiti = lista.flatMap(mappaOspiti);
  if (ospiti.length) {
    for (let i = 0; i < ospiti.length; i += 400) await K.upsert("kross_ospiti", ospiti.slice(i, i + 400), "id_guest");
  }
  log(`  salvate ${lista.length} prenotazioni, ${addebiti.length} addebiti, ${ospiti.length} ospiti`);
  return lista.length;
}

// ─────────────────── anagrafica appartamenti ───────────────────
async function sincronizzaAppartamenti(log) {
  const rt = await K.chiamaConAttesa("/rooms/get-room-types", {
    with_additional_info: true, with_room_type_category: true,
  });
  const listings = await K.chiamaConAttesa("/otas/get-listings", {});
  const perTipo = {};
  (listings.data || []).forEach((l) => {
    if (!l.id_room_type) return;
    (l.channels || []).forEach((c) => {
      if (!c.id) return;
      perTipo[l.id_room_type] = perTipo[l.id_room_type] || new Set();
      perTipo[l.id_room_type].add(`${c.cod_channel}:${c.id}`);
    });
  });
  const righe = (rt.data || []).map((x) => ({
    id_room_type: x.id_room_type,
    nome_kross: x.name_room_type,
    citta: x.city || null,
    provincia: x.area || null,
    indirizzo: x.address || null,
    cap: x.post_code || null,
    lat: num(x.latitude),
    lng: num(x.longitude),
    max_ospiti: num(x.max_occupancy),
    camere: num(x.n_bedrooms),
    bagni: num(x.number_of_bathrooms),
    mq: num(x.size_sqm),
    cin: x.cin || null,
    cir: x.license_number || null,
    annunci_ota: perTipo[x.id_room_type] ? [...perTipo[x.id_room_type]].sort().join(", ") : null,
    check_in_da: x.check_in_from || null,
    check_out_entro: x.check_out_to || null,
    aggiornato_il: new Date().toISOString(),
  }));
  // NB: non tocchiamo proprieta_id / note_aggancio, che sono lavoro umano.
  await K.upsert("kross_appartamenti", righe, "id_room_type");
  log(`Anagrafica: ${righe.length} appartamenti`);
  return righe.length;
}

// ─────────────────── documenti ───────────────────
// Con with_elements Kross restituisce anche le righe di ogni documento: servono
// per sapere quanto e stato fatturato di pulizie (gestioni, prenotazioni passate).
async function sincronizzaDocumenti(dal, al, log) {
  const docs = [];
  let off = 0;
  while (true) {
    const j = await K.chiamaConAttesa("/documents/get-list", {
      date_from: dal, date_to: al, with_elements: true, limit: PAGINA, offset: off,
    });
    const d = j.data || [];
    docs.push(...d);
    if (d.length < PAGINA) break;
    off += PAGINA;
  }
  const righe = docs.map(mappaDocumento).filter((d) => d.id_document);
  if (righe.length) await K.upsert("kross_documenti", righe, "id_document");
  const elementi = [];
  for (const d of docs) {
    for (const e of d.elements || []) {
      if (!e.id_document_element) continue;
      elementi.push({
        id_document_element: e.id_document_element,
        id_document: e.id_document || d.id_document,
        descrizione: e.description || null,
        importo: num(e.amount),
        quantita: num(e.qta),
        iva_pct: num(e.vat_percent),
        sincronizzato_il: new Date().toISOString(),
      });
    }
  }
  if (elementi.length) await K.upsert("kross_documenti_righe", elementi, "id_document_element");
  log(`Documenti ${dal} → ${al}: ${righe.length} (${elementi.length} righe)`);
  return righe.length;
}

// ─────────────────── dati di fatturazione (app Fatturazione) ───────────────────
// Kross restituisce il blocco billing_data con with_billing_data: ragione sociale,
// P.IVA (tax_code), codice fiscale, codice SDI (electronic_invoice_code), PEC e
// indirizzo, compilati dall'ospite nel check-in online. L'ospite puo compilarli
// DOPO la prenotazione, quindi a ogni giro rileggiamo le prenotazioni recenti e
// future, e recuperiamo quelle del 2026 che non abbiamo ancora.
// Un errore qui non deve mai fermare la sincronizzazione principale.
async function sincronizzaFatturazione(log) {
  try {
    const oggi = new Date();
    const giorno = (d) => d.toISOString().slice(0, 10);
    const finestre = [{
      check_out_date_from: giorno(new Date(oggi.getTime() - 15 * 864e5)),
      check_out_date_to: giorno(new Date(oggi.getTime() + 90 * 864e5)),
    }];

    const rc = await fetch(K.sbUrl("rpc/fat_conta_senza_billing"), {
      method: "POST", headers: K.sbHead(), body: "{}",
    });
    const mancanti = Number(await rc.json().catch(() => 0)) || 0;
    if (mancanti > 0) {
      log(`Fatturazione: ${mancanti} prenotazioni 2026 senza dati, le recupero`);
      const annoA = oggi.getFullYear() + 1;
      for (let a = 2026; a <= annoA; a++) {
        finestre.push({ check_out_date_from: `${a}-01-01`, check_out_date_to: `${a}-12-31` });
      }
    }

    const righe = new Map();
    for (const filtro of finestre) {
      let off = 0;
      while (true) {
        const j = await K.chiamaConAttesa("/reservations/get-list", {
          ...filtro, cod_reservation_status_all: true, with_billing_data: true,
          limit: PAGINA, offset: off,
        });
        const d = j.data || [];
        for (const r of d) {
          if (!r.id_reservation) continue;
          const b = r.billing_data && typeof r.billing_data === "object" ? r.billing_data : {};
          righe.set(r.id_reservation, {
            id_reservation: r.id_reservation,
            billing: b,
            letto_il: new Date().toISOString(),
          });
        }
        if (d.length < PAGINA) break;
        off += PAGINA;
      }
    }
    const lista = [...righe.values()];
    if (lista.length) await K.upsert("fat_kross_billing", lista, "id_reservation");
    log(`Fatturazione: dati di fatturazione letti per ${lista.length} prenotazioni`);
    return lista.length;
  } catch (e) {
    log("Fatturazione: ATTENZIONE, lettura dati non riuscita — " + String(e.message || e).slice(0, 200));
    return 0;
  }
}

// ─────────────────── incassi OTA (app Fatturazione → Cassa) ───────────────────
// Pagamenti Airbnb per prenotazione (kross_payout) e mappa struttura Booking
// (fin_booking_hotel: hotel_id che Booking scrive nella causale del bonifico).
// Poi abbina i bonifici Finom alle prenotazioni (rpc fin_abbina_tutto).
// Un errore qui non deve mai fermare la sincronizzazione principale.
async function sincronizzaIncassiOta(log) {
  try {
    const oggi = new Date();
    const g = (d) => d.toISOString().slice(0, 10);
    const j = await K.chiamaConAttesa("/reservations/get-payouts", {
      date_from: g(new Date(oggi.getTime() - 20 * 864e5)), date_to: g(oggi),
    });
    const pay = (j.data || []).filter((d) => d.id_payout).map((d) => ({
      id_payout: d.id_payout, id_reservation: d.id_reservation || null,
      importo: num(d.payout_amount ?? d.expected_payout_amount_accurate),
      emesso: d.date_insert ? String(d.date_insert).slice(0, 10) : null,
      arrivo: d.arrival || null, tipo: d.payout_type || null,
      caricato_il: new Date().toISOString(),
    }));
    if (pay.length) await K.upsert("kross_payout", pay, "id_payout");
    const mp = await K.chiamaConAttesa("/channel/get-mapping", {});
    const bk = (mp.data || []).filter((d) => d.cod_channel === "BOOKING" && d.ota_id && String(d.ota_id).length > 3)
      .map((d) => ({ id_room_type: Number(d.id_room_type), ota_id: String(d.ota_id), hotel_id: String(d.ota_id).slice(0, -2), aggiornato_il: new Date().toISOString() }));
    if (bk.length) await K.upsert("fin_booking_hotel", bk, "id_room_type");
    const r = await fetch(K.sbUrl("rpc/fin_abbina_tutto"), { method: "POST", headers: K.sbHead(), body: "{}" });
    const esito = await r.json().catch(() => "");
    log(`Incassi OTA: ${pay.length} pagamenti Airbnb, ${bk.length} strutture Booking, abbinati ${esito}`);
  } catch (e) {
    log("Incassi OTA: ATTENZIONE, non riuscito — " + String(e.message || e).slice(0, 200));
  }
}

// ─────────────────── giro veloce: solo prenotazioni nuove o cambiate ───────────────────
async function giroVeloce(log) {
  const r = await fetch(K.sbUrl("kross_prenotazioni", "?select=ultimo_agg&order=ultimo_agg.desc.nullslast&limit=1"), { headers: K.sbHead() });
  const d = await r.json().catch(() => []);
  if (!Array.isArray(d) || !d[0] || !d[0].ultimo_agg) return 0; // senza un punto di partenza ci pensa il giro completo
  const da = new Date(new Date(d[0].ultimo_agg).getTime() - 30 * 60e3).toISOString().slice(0, 19).replace("T", " ");
  const lista = (await scaricaPrenotazioni({ last_update_from: da }, log))
    .filter((x) => (x.departure || "9999") >= `${ANNO_MINIMO}-01-01`);
  if (!lista.length) return 0;
  // Si riscrivono solo quelle davvero cambiate rispetto a quello che abbiamo gia
  const ids = lista.map((x) => x.id_reservation).join(",");
  const rv = await fetch(K.sbUrl("kross_prenotazioni", `?select=id_reservation,ultimo_agg&id_reservation=in.(${ids})`), { headers: K.sbHead() });
  const note = await rv.json().catch(() => []);
  const visto = new Map((Array.isArray(note) ? note : []).map((x) => [x.id_reservation, x.ultimo_agg ? new Date(x.ultimo_agg).getTime() : 0]));
  const nuove = lista.filter((x) => {
    const agg = mappaPrenotazione(x).ultimo_agg;
    return !visto.has(x.id_reservation) || !agg || new Date(agg + (/[zZ+]/.test(agg.slice(10)) ? "" : "Z")).getTime() !== visto.get(x.id_reservation);
  });
  return salvaPrenotazioni(nuove, log);
}

// ─────────────────── handler ───────────────────
export const handler = async (event) => {
  const righeLog = [];
  const log = (m) => { righeLog.push(m); console.log("[kross-sync]", m); };
  const qs = (event && event.queryStringParameters) || {};
  const completo = qs.full === "1" || !!qs.dal;
  const annoDa = Math.max(ANNO_MINIMO, parseInt(qs.dal || ANNO_MINIMO, 10) || ANNO_MINIMO);

  try {
    if (!K.SERVICE_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY non configurata");
    if (!process.env.KROSS_API_KEY) throw new Error("Credenziali API Kross non configurate su Netlify");

    if (qs.veloce === "1") {
      try {
        const n = await giroVeloce(log);
        return { statusCode: 200, body: JSON.stringify({ ok: true, esito: `Veloce: ${n}`, log: righeLog }) };
      } catch (e) {
        log("Veloce: non riuscito — " + String(e.message || e).slice(0, 200)); // riprova al giro dopo
        return { statusCode: 500, body: JSON.stringify({ ok: false }) };
      }
    }

    // Solo documenti (con righe) di un anno: ?documenti=2026
    if (qs.documenti) {
      const a = parseInt(qs.documenti, 10);
      const n = await sincronizzaDocumenti(`${a}-01-01`, `${a}-12-31`, log);
      const esito = `Solo documenti ${a}: ${n}.`;
      await K.statoScrivi({ ultimo_sync: new Date().toISOString(), ultimo_esito: esito });
      return { statusCode: 200, body: JSON.stringify({ ok: true, esito, log: righeLog }) };
    }

    let totale = 0;
    await sincronizzaAppartamenti(log);

    if (completo) {
      const annoA = new Date().getFullYear() + 1;
      for (let a = annoDa; a <= annoA; a++) {
        const lista = await scaricaPrenotazioni(
          { check_out_date_from: `${a}-01-01`, check_out_date_to: `${a}-12-31` }, log);
        totale += await salvaPrenotazioni(lista, log);
      }
      for (let a = annoDa; a <= new Date().getFullYear(); a++) {
        await sincronizzaDocumenti(`${a}-01-01`, `${a}-12-31`, log);
      }
    } else {
      // Incrementale: riparto dall'ultima modifica vista, con un giorno di
      // margine per non perdere nulla ai bordi.
      const r = await fetch(K.sbUrl("kross_prenotazioni", "?select=ultimo_agg&order=ultimo_agg.desc.nullslast&limit=1"), { headers: K.sbHead() });
      const d = await r.json().catch(() => []);
      const ultimo = Array.isArray(d) && d[0] && d[0].ultimo_agg
        ? new Date(new Date(d[0].ultimo_agg).getTime() - 864e5)
        : new Date(Date.now() - 7 * 864e5);
      const da = ultimo.toISOString().slice(0, 19).replace("T", " ");
      log(`Incrementale da ${da}`);
      const lista = await scaricaPrenotazioni({ last_update_from: da }, log);
      totale += await salvaPrenotazioni(lista.filter((x) => (x.departure || "9999") >= `${ANNO_MINIMO}-01-01`), log);

      const oggi = new Date();
      const dal = new Date(oggi.getTime() - 45 * 864e5).toISOString().slice(0, 10);
      await sincronizzaDocumenti(dal, oggi.toISOString().slice(0, 10), log);
    }

    await sincronizzaFatturazione(log);
    await sincronizzaIncassiOta(log);

    const esito = `${completo ? "Ricarica completa" : "Incrementale"}: ${totale} prenotazioni.`;
    await K.statoScrivi({ ultimo_sync: new Date().toISOString(), ultimo_esito: esito });
    log(esito);
    return { statusCode: 200, body: JSON.stringify({ ok: true, esito, log: righeLog }) };
  } catch (e) {
    const msg = String(e.message || e).slice(0, 400);
    await K.statoScrivi({ ultimo_sync: new Date().toISOString(), ultimo_esito: `ERRORE — ${msg}` }).catch(() => {});
    log("ERRORE " + msg);
    return { statusCode: 500, body: JSON.stringify({ ok: false, errore: msg, log: righeLog }) };
  }
};
