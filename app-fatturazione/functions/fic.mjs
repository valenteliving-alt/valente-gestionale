// netlify/functions/fic.mjs
// Collegamento con Fatture in Cloud (API v2), per ora SOLO IN LETTURA.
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

async function fic(path) {
  const r = await fetch(FIC + path, { headers: { Authorization: `Bearer ${process.env.FIC_TOKEN}`, Accept: "application/json" } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message || `Fatture in Cloud ha risposto ${r.status}`);
  return j;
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
    return risp(400, { ok: false, errore: "Azione non consentita (per ora solo lettura)." });
  } catch (e) {
    return risp(502, { ok: false, collegato: false, errore: String(e.message || e) });
  }
};
