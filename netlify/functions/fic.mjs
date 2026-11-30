// netlify/functions/fic.mjs
// Collegamento con Fatture in Cloud (API v2), per ora SOLO IN LETTURA.
//
// Perché sta lato server: il token di Fatture in Cloud non può stare nel
// frontend (il bundle è pubblico). Lo legge da una variabile d'ambiente.
//
// Variabili d'ambiente su Netlify:
//   FIC_TOKEN                 token manuale creato da Fatture in Cloud
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY (o VITE_SUPABASE_ANON_KEY)
//
// Uso dal frontend (con la sessione dell'utente del CRM):
//   POST /.netlify/functions/fic   { "azione": "stato" }
//
// Azioni consentite: solo lettura. Creare documenti e inviarli allo SdI
// verrà aggiunto più avanti, sempre con conferma esplicita di Tommaso.

const FIC = "https://api-v2.fattureincloud.it";
const SB_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SB_SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SB_ANON = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || SB_SERVICE;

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

async function salvaConfig(chiave, valore) {
  if (!SB_SERVICE || !SB_URL) return;
  await fetch(`${SB_URL}/rest/v1/fat_config?chiave=eq.${encodeURIComponent(chiave)}`, {
    method: "PATCH",
    headers: { apikey: SB_SERVICE, Authorization: `Bearer ${SB_SERVICE}`, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ valore: String(valore), aggiornato_il: new Date().toISOString() }),
  });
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
      // Se c'è una sola azienda (o una con la nostra P.IVA) la registro come quella da usare.
      const nostra = aziende.find((a) => String(a.piva || "").includes("02123860476")) || (aziende.length === 1 ? aziende[0] : null);
      let ultime = [];
      if (nostra) {
        await salvaConfig("fic_company_id", nostra.id);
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
