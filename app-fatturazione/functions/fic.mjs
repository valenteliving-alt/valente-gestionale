// netlify/functions/fic.mjs
// Collegamento con Fatture in Cloud (API v2), lettura + creazione di PROFORME di prova (mai fatture vere, mai SdI).
//
// Perché sta lato server: il token di Fatture in Cloud non può stare nel
// frontend (il bundle è pubblico). Lo legge da una variabile d'ambiente.
//
// Gira sul sito Netlify dell'app Fatturazione (staccato dal CRM).
// Unica variabile d'ambiente: FIC_TOKEN (token creato da Fatture in Cloud).
// Indirizzo e chiave pubblica di Supabase servono solo a verificare il login:
// sono gli stessi già presenti nel codice dell'app, non sono segreti.
//
// Uso dal frontend (con la sessione dell'utente del CRM):
//   POST /.netlify/functions/fic   { "azione": "stato" }
//
// Azioni consentite: solo lettura. Creare documenti e inviarli allo SdI
// verrà aggiunto più avanti, sempre con conferma esplicita di Tommaso.

const FIC = "https://api-v2.fattureincloud.it";
const SB_URL = process.env.SUPABASE_URL || "https://heabtbdmwbjlgujsisor.supabase.co";
const SB_ANON = process.env.SUPABASE_ANON_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhlYWJ0YmRtd2JqbGd1anNpc29yIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAzMjA4NDgsImV4cCI6MjA5NTg5Njg0OH0.FRk1tARhQHylLjfhACorn6O_E7ommm47tBTfJHOVxAU";

const risp = (statusCode, body) => ({ statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function utenteValido(event) {
  const auth = event.headers?.authorization || event.headers?.Authorization || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token || !SB_URL) return false;
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_ANON, Authorization: `Bearer ${token}` } });
  return r.ok;
}

async function fic(path, corpo) {
  const r = await fetch(FIC + path, {
    method: corpo ? "POST" : "GET",
    headers: { Authorization: `Bearer ${process.env.FIC_TOKEN}`, Accept: "application/json", ...(corpo ? { "Content-Type": "application/json" } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j?.error?.message || `Fatture in Cloud ha risposto ${r.status}`) + (j?.error?.validation_result ? " · " + JSON.stringify(j.error.validation_result) : ""));
  return j;
}
const tokenUtente = (event) => (event.headers?.authorization || event.headers?.Authorization || "").replace(/^Bearer\s+/i, "");
async function aziendaNostra() {
  const u = await fic("/user/companies");
  const az = u?.data?.companies || [];
  return az.find((a) => String(a.vat_number || "").includes("02123860476")) || (az.length === 1 ? az[0] : null);
}

export const handler = async (event) => {
  if (event.httpMethod !== "POST") return risp(405, { ok: false, errore: "Usare POST" });
  if (!(await utenteValido(event))) return risp(401, { ok: false, errore: "Accesso al CRM richiesto." });
  if (!process.env.FIC_TOKEN) return risp(200, { ok: false, collegato: false, errore: "Manca il token di Fatture in Cloud (FIC_TOKEN su Netlify)." });

  let body = {};
  try { body = JSON.parse(event.body || "{}"); } catch { return risp(400, { ok: false, errore: "Corpo non valido" }); }

  try {
    if (body.azione === "stato") {
      const u = await fic("/user/companies");
      const aziende = (u?.data?.companies || []).map((c) => ({ id: c.id, nome: c.name, piva: c.vat_number || null }));
      // L'azienda da usare: quella con la nostra P.IVA, o l'unica presente. La salva l'app.
      const nostra = aziende.find((a) => String(a.piva || "").includes("02123860476")) || (aziende.length === 1 ? aziende[0] : null);
      let ultime = [];
      if (nostra) {
        const d = await fic(`/c/${nostra.id}/issued_documents?type=invoice&per_page=5&sort=-date&fieldset=basic`);
        ultime = (d?.data || []).map((x) => ({ numero: `${x.number ?? ""}${x.numeration ?? ""}`, data: x.date, cliente: x.entity?.name, totale: x.amount_gross }));
      }
      return risp(200, { ok: true, collegato: true, aziende, azienda: nostra, ultime });
    }
    /* Fatture IN ENTRATA (fornitori) ricevute su Fatture in Cloud, anche quelle arrivate dallo SdI.
       Sola lettura. Pagina per pagina, dalla più recente. */
    if (body.azione === "ricevute") {
      const az = await aziendaNostra();
      if (!az) return risp(200, { ok: false, errore: "Azienda non trovata su Fatture in Cloud." });
      const pagina = Math.max(1, parseInt(body.pagina || 1, 10));
      const q = new URLSearchParams({ type: "expense", per_page: "100", page: String(pagina), sort: "-date", fieldset: "detailed" });
      if (body.dal) q.set("q", `date >= '${String(body.dal).slice(0, 10)}'`);
      const d = await fic(`/c/${az.id}/received_documents?${q}`);
      const righe = (d?.data || []).map((x) => ({
        fic_id: x.id, data: x.date, numero: x.invoice_number || null, fornitore: x.entity?.name || null,
        piva: x.entity?.vat_number || null, cf: x.entity?.tax_code || null, descrizione: x.description || null,
        imponibile: x.amount_net ?? null, iva: x.amount_vat ?? null, totale: x.amount_gross ?? null,
        categoria: x.category || null, elettronica: !!x.e_invoice, pagata: Array.isArray(x.payments_list) ? x.payments_list.every((p) => p.status === "paid") : null,
        scadenza: Array.isArray(x.payments_list) && x.payments_list[0] ? x.payments_list[0].due_date : null,
        allegato: x.attachment_url || null,
      }));
      return risp(200, { ok: true, pagina, ultima: d?.last_page ?? pagina, totale: d?.total ?? righe.length, righe });
    }
    /* Link fresco al PDF/XML di una fattura ricevuta (i link di Fatture in Cloud scadono). */
    if (body.azione === "allegato") {
      const az = await aziendaNostra();
      const id = parseInt(body.fic_id, 10);
      if (!az || !id) return risp(200, { ok: false, errore: "Documento non trovato." });
      const d = await fic(`/c/${az.id}/received_documents/${id}?fieldset=detailed`);
      return risp(200, { ok: true, url: d?.data?.attachment_url || null });
    }
    /* Crea su Fatture in Cloud una PROFORMA (non fiscale, senza numero di fattura, cancellabile)
       a partire da una bozza dell'app. Legge la bozza con la sessione dell'utente: non si possono
       mandare righe arbitrarie. Niente fatture vere e niente invio allo SdI da qui. */
    if (body.azione === "proforma") {
      const tk = tokenUtente(event);
      const sb = { apikey: SB_ANON, Authorization: `Bearer ${tk}`, "Content-Type": "application/json" };
      const br = await fetch(`${SB_URL}/rest/v1/fat_bozze?id=eq.${encodeURIComponent(body.id || "")}&select=*`, { headers: sb });
      const b = (await br.json().catch(() => []))[0];
      if (!b) return risp(404, { ok: false, errore: "Bozza non trovata." });
      if (b.fic_id) return risp(200, { ok: false, errore: "Questa bozza è già su Fatture in Cloud." });
      if (b.tipo === "ricevuta_proprietario") return risp(200, { ok: false, errore: "La ricevuta la emette il proprietario: non va su Fatture in Cloud." });
      const az = await aziendaNostra();
      if (!az) return risp(200, { ok: false, errore: "Azienda non trovata su Fatture in Cloud." });
      const vt = await fic(`/c/${az.id}/info/vat_types`).catch((e) => { throw new Error("Lettura aliquote IVA (permesso Impostazioni): " + e.message); });
      // Con natura (es. N1, imposta di soggiorno esclusa art. 15) si cerca l'aliquota 0% con quella natura.
      const zero = (vt?.data || []).filter((v) => Number(v.value) === 0 && !v.is_disabled);
      const ivaNat = (nat) => zero.find((v) => String(v.ei_type || "").toUpperCase() === String(nat).toUpperCase())
        || zero.find((v) => String(v.description || "").toUpperCase().includes(`(${String(nat).toUpperCase()})`))
        || (String(nat).toUpperCase() === "N1" ? zero.find((v) => /escl\w*\.?\s+(ex\.?\s+)?art\.?\s*15/i.test(v.description || "")) : null);
      const iva0 = (pct) => (vt?.data || []).find((v) => Number(v.value) === Number(pct) && !v.is_disabled && !v.ei_type) || (vt?.data || []).find((v) => Number(v.value) === Number(pct));
      const oggi = new Date().toISOString().slice(0, 10);
      const righe = b.righe || [];
      const iva = (pct, nat) => (nat ? ivaNat(nat) : iva0(pct));
      const mancaIva = righe.find((x) => !iva(x.iva_pct, x.natura_codice));
      if (mancaIva) return risp(200, { ok: false, errore: `Aliquota IVA ${mancaIva.iva_pct}%${mancaIva.natura_codice ? " natura " + mancaIva.natura_codice : ""} non trovata su Fatture in Cloud.`, aliquote: (vt?.data || []).filter((v) => Number(v.value) === 0).map((v) => `${v.id} ${v.ei_type} ${v.description}`) });
      const i = b.intestatario || {};
      const doc = { data: {
        type: "proforma", date: oggi, currency: { id: "EUR" }, language: { code: "it", name: "Italiano" },
        subject: "PROVA dall'app Fatturazione",
        entity: i.estero
          ? { name: i.denominazione || "Ospite", email: i.email || "", vat_number: i.partita_iva || "", tax_code: "", ei_code: "XXXXXXX",
              address_street: [i.indirizzo, i.cap_estero].filter(Boolean).join(" "), address_city: i.citta || "", address_postal_code: "00000", address_province: "EE",
              country_iso: i.nazione, type: i.tipo === "azienda" ? "company" : "person" }
          : { name: i.denominazione || "Ospite", email: i.email || "", vat_number: i.partita_iva || "", tax_code: i.codice_fiscale || "", ei_code: i.codice_sdi || "0000000",
              certified_email: i.pec || "", address_street: i.indirizzo || "", address_city: i.citta || "", address_postal_code: i.cap || "", address_province: i.provincia || "",
              country_iso: "IT", type: i.tipo === "pa" ? "pa" : i.tipo === "azienda" ? "company" : "person" },
        items_list: righe.map((x) => ({ name: x.descrizione, qty: 1, net_price: Number(x.imponibile), vat: { id: iva(x.iva_pct, x.natura_codice).id } })),
      } };
      // Il totale lo calcola Fatture in Cloud (arrotondamenti suoi), poi una sola scadenza con quell'importo.
      const tt = await fic(`/c/${az.id}/issued_documents/totals`, doc).catch((e) => { throw new Error("Calcolo totali: " + e.message); });
      const dovuto = Number(tt?.data?.amount_due ?? tt?.data?.amount_gross);
      doc.data.payments_list = [{ amount: dovuto, due_date: oggi, status: "not_paid" }];
      const c = await fic(`/c/${az.id}/issued_documents`, doc).catch((e) => { throw new Error("Creazione proforma (permesso Proforma): " + e.message); });
      const id = c?.data?.id;
      await fetch(`${SB_URL}/rest/v1/fat_bozze?id=eq.${b.id}`, { method: "PATCH", headers: { ...sb, Prefer: "return=minimal" },
        body: JSON.stringify({ fic_id: String(id), fic_numero: `proforma ${c?.data?.number ?? ""}`.trim(), stato: "su_fic", errore: null }) });
      return risp(200, { ok: true, id, numero: c?.data?.number, totale: c?.data?.amount_gross, url: c?.data?.url || null });
    }
    return risp(400, { ok: false, errore: "Azione non consentita." });
  } catch (e) {
    return risp(502, { ok: false, collegato: false, errore: String(e.message || e) });
  }
};
