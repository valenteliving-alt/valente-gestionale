import { useEffect, useMemo, useState, useCallback, Fragment } from "react";
import Planner from "./Planner";

/* FATTURAZIONE E RENDICONTAZIONE — l'app per le fatture.

   Quattro schermate: Planner · Prenotazioni · Appartamenti (criteri di fatturazione) · Impostazioni.
   L'elenco appartamenti viene da Kross (kross_appartamenti, sincronizzata dalle API):
   ogni appartamento di Kross ha la sua regola in fat_regole, creata al primo salvataggio se manca.
   Nulla viene emesso da qui: le bozze si approvano a mano. */

const SUPABASE_URL = "https://heabtbdmwbjlgujsisor.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhlYWJ0YmRtd2JqbGd1anNpc29yIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAzMjA4NDgsImV4cCI6MjA5NTg5Njg0OH0.FRk1tARhQHylLjfhACorn6O_E7ommm47tBTfJHOVxAU";
const CRM_URL = "https://valentelivingcrm.netlify.app";

const sessione = () => {
  try { return (JSON.parse(localStorage.getItem("vl_sessione") || "null") || {}).access_token || null; }
  catch { return null; }
};
const intest = (extra = {}) => ({ apikey: SUPABASE_KEY, Authorization: `Bearer ${sessione() || SUPABASE_KEY}`, ...extra });

async function leggi(tabella, query = "") {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${tabella}${query}`, { headers: intest() });
  const d = await r.json().catch(() => null);
  return Array.isArray(d) ? d : [];
}
async function leggiTutto(tabella, query = "") {
  let tutte = [];
  for (let da = 0; da < 20000; da += 1000) {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${tabella}${query}`, { headers: intest({ Range: `${da}-${da + 999}` }) });
    const d = await r.json().catch(() => null);
    if (!Array.isArray(d)) break;
    tutte = tutte.concat(d);
    if (d.length < 1000) break;
  }
  return tutte;
}
async function conta(tabella, filtro = "") {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${tabella}?select=*${filtro}`, { headers: intest({ Prefer: "count=exact", Range: "0-0" }) });
  const m = (r.headers.get("content-range") || "").split("/")[1];
  return m && m !== "*" ? Number(m) : null;
}
async function aggiorna(tabella, filtro, corpo) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${tabella}?${filtro}`, {
    method: "PATCH", headers: intest({ "Content-Type": "application/json", Prefer: "return=minimal" }), body: JSON.stringify(corpo),
  });
  return r.ok;
}
async function inserisciOAggiorna(tabella, corpo, chiave) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${tabella}?on_conflict=${chiave}`, {
    method: "POST", headers: intest({ "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }), body: JSON.stringify(corpo),
  });
  return r.ok;
}

/* L'italiano non mette il punto delle migliaia sotto 10.000 ("8265,65"): lo si forza a mano. */
const euro = (n) => {
  if (n == null || n === "") return "—";
  const v = Number(n), [i, d] = Math.abs(v).toFixed(2).split(".");
  return (v < 0 ? "−" : "") + i.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + d + " €";
};
const dataBreve = (d) => (d ? new Date(d + "T00:00:00").toLocaleDateString("it-IT", { day: "2-digit", month: "short" }) : "—");
const dataIt = (d) => (d ? new Date(d + "T00:00:00").toLocaleDateString("it-IT", { day: "2-digit", month: "short", year: "numeric" }) : "—");
const oraIt = (t) => (t ? new Date(t).toLocaleString("it-IT", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
const MESI = ["gennaio","febbraio","marzo","aprile","maggio","giugno","luglio","agosto","settembre","ottobre","novembre","dicembre"];
const meseEsteso = (m) => { if (!m) return "—"; const [a, mm] = m.split("-"); const n = MESI[parseInt(mm, 10) - 1] || mm; return `${n.charAt(0).toUpperCase() + n.slice(1)} ${a}`; };

const CANALI = { AIRBNB: ["#FF5A5F", "Airbnb"], BOOKING: ["#003580", "Booking"], BE: ["#B08D57", "Sito"], DIRECT: ["#4D7C5B", "Diretta"], EXPEDIA: ["#E0A800", "Expedia"], VRBO: ["#1668E3", "Vrbo"] };
const canale = (c) => CANALI[String(c || "").toUpperCase()] || ["#94A3B8", c || "—"];

/* ───────────────────────────── stile ───────────────────────────── */

const CSS = `
.fx .tab-fatture td{vertical-align:top!important;padding-top:16px;padding-bottom:16px}
.tab-fatture th{vertical-align:bottom}.tab-fatture .th-sub{font-size:10.5px;font-weight:400;color:var(--mute);text-transform:none;letter-spacing:0;margin-top:2px}
.tab-fatture .cifra{font-size:15px;font-weight:600;line-height:20px;font-variant-numeric:tabular-nums;white-space:nowrap}
.tab-fatture .cifra-n{font-size:14px;line-height:20px;font-weight:600}
.tab-fatture .cifra-s{font-size:11.5px;color:var(--mute);margin-top:2px;line-height:16px;white-space:nowrap}
.tab-fatture td:nth-child(2) .cifra-s,.tab-fatture td:nth-child(3) .cifra-s{white-space:normal}
.tab-fatture .pill{line-height:16px}.btn-xs{padding:4px 10px!important;font-size:12px!important}
.fx{--cream:#F6F7F9;--cd:#ECEEF3;--black:#0F172A;--gold:#6366F1;--white:#fff;--gray:#64748B;--gl:#E2E8F0;--red:#E11D48;--ink:#0F172A;--ink2:#334155;--mute:#64748B;--faint:#94A3B8;--line:#E5E7EB;--line2:#F1F5F9;--card:#fff;
  --acc:#4F46E5;--acc2:#EEF2FF;--ok:#047857;--okbg:#ECFDF5;--warn:#B45309;--warnbg:#FFFBEB;--err:#B91C1C;--errbg:#FEF2F2;
  font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink);font-size:13.5px;line-height:1.45;-webkit-font-smoothing:antialiased}
.fx *{box-sizing:border-box}
.fx h1{font-size:22px;font-weight:650;letter-spacing:-.02em;margin:0}
.fx h2{font-size:15px;font-weight:600;letter-spacing:-.01em;margin:0}
.fx .sub{color:var(--mute);font-size:13px;margin-top:4px}
.fx input,.fx select,.fx textarea{font:inherit;font-size:13.5px;background:#fff;border:1px solid var(--line);color:var(--ink);padding:8px 11px;width:100%;outline:none;border-radius:8px;transition:border-color .12s,box-shadow .12s}
.fx input:hover,.fx select:hover,.fx textarea:hover{border-color:#CBD5E1}
.fx input:focus,.fx select:focus,.fx textarea:focus{border-color:var(--acc);box-shadow:0 0 0 3px rgba(79,70,229,.12)}
.fx input[type=checkbox]{width:16px;height:16px;padding:0;accent-color:var(--acc)}
.fx button{font:inherit;cursor:pointer;border-radius:8px;transition:background .12s,border-color .12s,color .12s}
.fx .btn{display:inline-flex;align-items:center;gap:7px;background:#fff;color:var(--ink2);border:1px solid var(--line);padding:7px 13px;font-size:13px;font-weight:500}
.fx .btn:hover{border-color:#CBD5E1;background:#FAFAFA}
.fx .btn.pri{background:var(--acc);border-color:var(--acc);color:#fff}
.fx .btn.pri:hover{background:#4338CA}
.fx .btn:disabled{opacity:.5;cursor:default}
.fx .card{background:var(--card);border:1px solid var(--line);border-radius:12px}
.fx .pill{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;font-size:11.5px;font-weight:500;background:var(--line2);color:var(--mute);white-space:nowrap}
.fx .pill.ok{background:var(--okbg);color:var(--ok)}.fx .pill.warn{background:var(--warnbg);color:var(--warn)}.fx .pill.err{background:var(--errbg);color:var(--err)}.fx .pill.acc{background:var(--acc2);color:var(--acc)}
.fx .dot{width:7px;height:7px;border-radius:50%;display:inline-block;flex:none}
.fx .lab{display:block;font-size:12px;font-weight:500;color:var(--ink2);margin-bottom:6px}
.fx .hint{font-size:12px;color:var(--mute);margin-top:5px}
.fx .tabs{display:flex;gap:2px;border-bottom:1px solid var(--line);margin:18px 0 20px;overflow-x:auto}
.fx .tab{display:inline-flex;align-items:center;gap:8px;background:none;border:none;border-bottom:2px solid transparent;border-radius:0;padding:10px 14px;margin-bottom:-1px;color:var(--mute);font-size:13.5px;font-weight:500;white-space:nowrap}
.fx .tab:hover{color:var(--ink)}
.fx .tab.on{color:var(--ink);border-bottom-color:var(--acc)}
.fx table{width:100%;border-collapse:separate;border-spacing:0}
.fx th{background:#FAFAFB;text-align:left;font-size:11.5px;font-weight:500;color:var(--mute);padding:10px 14px;border-bottom:1px solid var(--line);white-space:nowrap}
.fx td{padding:12px 14px;border-bottom:1px solid var(--line2);vertical-align:middle}
.fx tbody tr{cursor:pointer}.fx tbody tr:hover td{background:#FAFAFF}
.fx tbody tr.sel td{background:var(--acc2)}
.fx .num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.fx .muted{color:var(--mute);font-size:12px}
.fx .kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}
.fx .kpi{padding:16px 18px}
.fx .kpi .t{font-size:12.5px;color:var(--mute);font-weight:500}
.fx .kpi .v{font-size:24px;font-weight:650;letter-spacing:-.02em;margin-top:6px;font-variant-numeric:tabular-nums}
.fx .kpi .n{font-size:12px;color:var(--faint);margin-top:2px}
.fx .search{position:relative}.fx .search svg{position:absolute;left:10px;top:50%;transform:translateY(-50%);color:var(--faint)}.fx .search input{padding-left:32px}
.fx .drawer-bg{position:fixed;inset:0;background:rgba(15,23,42,.25);z-index:60;animation:fxf .15s}
.fx .drawer{position:fixed;top:0;right:0;bottom:0;width:min(520px,100vw);background:#fff;z-index:61;box-shadow:-12px 0 40px rgba(15,23,42,.12);display:flex;flex-direction:column;animation:fxs .18s ease-out}
@keyframes fxs{from{transform:translateX(30px);opacity:0}to{transform:none;opacity:1}}@keyframes fxf{from{opacity:0}to{opacity:1}}
.fx .row{display:flex;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid var(--line2);font-size:13px}
.fx .row span:first-child{color:var(--mute)}.fx .row span:last-child{font-variant-numeric:tabular-nums;text-align:right}
.fx .row.tot{border-bottom:none;font-weight:600;padding-top:12px}
.fx .sec{padding:20px 22px;border-bottom:1px solid var(--line2)}
.fx .sec:last-child{border-bottom:none}
.fx .grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}
.fx .split{display:grid;grid-template-columns:minmax(260px,340px) 1fr;gap:16px;align-items:start}
@media (max-width:860px){.fx .split{grid-template-columns:1fr}}
@media (max-width:700px){.fx .card{overflow-x:auto;-webkit-overflow-scrolling:touch}.fx .kpis{grid-template-columns:1fr 1fr;gap:8px}.fx table{font-size:12.5px}.fx th,.fx td{padding:8px 9px;white-space:nowrap}.fx .tabs{margin:12px 0 14px}.fx select,.fx input{font-size:16px}}
.fx .alist{max-height:calc(100vh - 320px);min-height:420px;overflow:auto}
.fx .aitem{display:flex;align-items:center;gap:10px;padding:11px 14px;border-bottom:1px solid var(--line2);cursor:pointer}
.fx .aitem:hover{background:#FAFAFF}.fx .aitem.on{background:var(--acc2)}
.fx .seg{display:inline-flex;background:var(--line2);border-radius:8px;padding:3px;gap:2px}
.fx .seg button{border:none;background:none;padding:6px 12px;font-size:12.5px;color:var(--mute);border-radius:6px}
.fx .seg button.on{background:#fff;color:var(--ink);box-shadow:0 1px 2px rgba(15,23,42,.08)}
.fx .note{display:flex;gap:10px;padding:12px 14px;border-radius:10px;font-size:13px}
.fx .note.warn{background:var(--warnbg);color:#78350F}.fx .note.info{background:var(--line2);color:var(--ink2)}
/* il planner condiviso col CRM: stessi bottoni e linee */
.fx .bg{background:#fff;color:var(--ink2);border:1px solid var(--line);padding:6px 12px;font-size:12.5px;font-weight:500}
.fx .bg:hover{border-color:#CBD5E1}.fx .bp{background:var(--acc);color:#fff;border:none;padding:7px 13px;font-size:12.5px;font-weight:500}
.fx .gl{height:1px;background:var(--line)}
`;

const ICONE = {
  cal: "M8 2v3M16 2v3M3.5 9h17M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
  list: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  gear: "M4 6h16M4 12h16M4 18h16M8 4v4M16 10v4M10 16v4",
  sync: "M21 12a9 9 0 0 1-15.5 6.2M3 12a9 9 0 0 1 15.5-6.2M21 4v5h-5M3 20v-5h5",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  x: "M18 6 6 18M6 6l12 12",
  warn: "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  check: "M20 6 9 17l-5-5",
  chart: "M3 3v18h18M7 15l4-4 3 3 5-6",
  doc: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h6",
  user: "M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10z",
  euro: "M18 7a7 7 0 1 0 0 10M4 10h9M4 14h9",
};
const Ico = ({ n, s = 16 }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none" }}><path d={ICONE[n]} /></svg>
);

function InfoI({ testo, t }) {
  const [a, setA] = useState(false);
  return <>
    <button type="button" title={testo} aria-label={"Cosa vuol dire " + t} onClick={() => setA(!a)}
      style={{ width: 16, height: 16, borderRadius: "50%", border: "1px solid var(--mute)", background: a ? "var(--mute)" : "transparent", color: a ? "#fff" : "var(--mute)", fontSize: 10, fontWeight: 700, fontStyle: "italic", fontFamily: "Georgia,serif", lineHeight: "14px", padding: 0, marginLeft: 6, cursor: "pointer", verticalAlign: "middle" }}>i</button>
    {a && <div style={{ fontSize: 11.5, color: "var(--ink2)", fontWeight: 400, textTransform: "none", letterSpacing: 0, marginTop: 6, lineHeight: 1.4 }}>{testo}</div>}
  </>;
}
/* Etichetta IVA, sempre uguale ovunque: arancione = con IVA, verde = senza IVA, grigio = l'IVA non c'entra. */
const IVA_STILE = { con: ["con IVA", "#FFF4E5", "#B45309"], senza: ["senza IVA", "#E8F5EC", "#15803D"], no: ["IVA non prevista", "#F1F5F9", "#64748B"] };
const Iva = ({ k }) => { const x = IVA_STILE[k]; if (!x) return null; return <span style={{ display: "inline-block", marginLeft: 6, padding: "1px 7px", borderRadius: 99, background: x[1], color: x[2], fontSize: 10.5, fontWeight: 600, letterSpacing: 0, textTransform: "none", whiteSpace: "nowrap", verticalAlign: "middle" }}>{x[0]}</span>; };
const Kpi = ({ t, v, n, tono, info, iva }) => (
  <div className="card kpi">
    <div className="t">{t}<Iva k={iva} />{info && <InfoI testo={info} t={t} />}</div>
    <div className="v" style={{ color: tono === "warn" ? "var(--warn)" : tono === "ok" ? "var(--ok)" : undefined }}>{v}</div>
    {n && <div className="n">{n}</div>}
  </div>
);
const Cerca = ({ v, set, ph, w = 320 }) => (
  <div className="search" style={{ flex: `0 1 ${w}px`, minWidth: 200 }}><Ico n="search" s={15} /><input value={v} onChange={(e) => set(e.target.value)} placeholder={ph} /></div>
);
const Vuoto = ({ t }) => <div style={{ padding: "48px 20px", textAlign: "center", color: "var(--mute)" }}>{t}</div>;
/* Spiegazioni brevi accanto ai campi: icona «i», si leggono passandoci sopra o toccandola. */
const INFO = {
  "Modello": "Gestione: l'appartamento è del proprietario, noi prendiamo una commissione. Sublocazione: lo affittiamo noi, paghiamo un canone e teniamo l'incasso.",
  "Commissione (%)": "La percentuale che prende Valente, calcolata sulla base di calcolo. Es. 20 = 20%.",
  "La commissione comprende l'IVA": "«IVA inclusa»: il 20% è già comprensivo di IVA (a noi resta circa 16,4% + IVA). «IVA in aggiunta»: il 20% è netto e al proprietario si addebita 20% + IVA.",
  "Base di calcolo": "Su quale cifra si applica la commissione. La regola standard è: pernottamenti meno commissioni OTA comprese di IVA.",
  "Commissione OTA a carico del proprietario": "Sì: la commissione di Airbnb/Booking (con IVA) si toglie dalla quota del proprietario. No: la paga Valente.",
  "Costo dell'impresa per ogni pulizia (€ + IVA)": "Quanto paghiamo l'impresa di pulizie a ogni check-out, scritto senza IVA. Vale per tutte le prenotazioni dell'appartamento; sulla singola prenotazione si può cambiare.",
  "Chi fa le pulizie": "Impresa: si paga a ogni pulizia e il costo va sulla prenotazione. Personale assunto: nessun costo a pulizia, pesa lo stipendio, diviso sugli appartamenti che pulisce.",
  "Chi paga l'impresa": "Il proprietario: il costo della pulizia con IVA si toglie dalla base di calcolo e dalla sua quota. Valente: il costo resta a noi e pesa sul nostro margine.",
  "Pulizie pagate dall'ospite": "È l'importo «pulizie» che l'ospite paga sulla prenotazione (arriva da Kross). Resta sempre a Valente.",
  "Le pulizie pagate dall'ospite comprendono l'IVA?": "Serve solo per calcolare quanto resta a Valente al netto dell'IVA sulle pulizie pagate dall'ospite.",
  "Facciamo da sostituto d'imposta": "Sì: tratteniamo la cedolare secca dalla quota del proprietario e la versiamo noi. Va deciso con il commercialista.",
  "Cedolare secca (%)": "Aliquota trattenuta al proprietario quando facciamo da sostituto d'imposta. Di solito 21%.",
  "IVA sull'alloggio (%)": "Aliquota IVA sull'affitto all'ospite, usata per calcolare il ricavo delle sublocazioni senza IVA. Vuoto = il valore generale delle Impostazioni.",
  "Affitto mensile al proprietario (€)": "Il canone che paghiamo al proprietario ogni mese. Se cambia, scegli da quando: il vecchio importo resta per i mesi precedenti.",
  "Il nuovo affitto vale dal": "Primo giorno in cui vale il nuovo canone. I mesi prima restano con il vecchio importo.",
  "Chi emette la fattura all'ospite": "Chi intesta la fattura all'ospite: Valente o il proprietario. Va deciso con il commercialista.",
  "Note": "Accordi particolari o eccezioni da ricordare su questo appartamento.",
  "Property manager": "Chi segue l'appartamento ogni giorno. Lo vede nel CRM e, se ha un compenso a percentuale, pesa sul margine.",
  "Agente": "Chi ha portato l'appartamento. Prende una quota sulla nostra provvigione senza IVA.",
  "Quota dell'agente (% sulla provvigione netta)": "Percentuale della nostra provvigione senza IVA che va all'agente. Mandati attuali: 20%.",
  "% property manager solo per questo appartamento": "Se il property manager ha una percentuale diversa solo qui. Vuoto = vale quella generale in «Costi e compensi».",
  "Codice fiscale / P.IVA": "Serve per intestare la fattura delle provvigioni e per il rendiconto.",
  "Fisso al mese (€)": "Compenso fisso mensile del property manager. Si divide in parti uguali sugli appartamenti che segue.",
  "% sul ricavo": "Parte variabile del property manager, in percentuale su quanto resta a Valente degli appartamenti che segue.",
  "Importo al mese (€)": "Costo mensile. Per una spesa annuale o bimestrale dividi l'importo per i mesi.",
  "Categoria": "Serve a raggruppare i costi nei Margini (affitto, bollette, gestionale…).",
  "Dal (facoltativo)": "Da quando vale il costo. Vuoto = da sempre.",
  "Al (facoltativo)": "Fino a quando vale il costo. Vuoto = senza scadenza.",
  "Importo totale (€)": "Totale della bolletta. Si divide sugli appartamenti scelti e sui mesi del periodo.",
  "Periodo dal": "Inizio del periodo fatturato nella bolletta.",
  "Periodo al": "Fine del periodo fatturato nella bolletta.",
  "POD / PDR / codice cliente": "Il codice dell'utenza scritto in bolletta: POD per la luce, PDR per il gas.",
  "È già su Kross?": "Se l'appartamento esiste già su Kross, sceglilo: arrivano le prenotazioni e si impostano i criteri di fatturazione.",
  "Stato": "A che punto è l'appartamento: da avviare, mandato firmato, in lancio, attivo.",
  "Soggiorno": "Concluse: ospite già partito. In corso: ospite in casa oggi. Future: arrivo dopo oggi.",
  "Totale ospite almeno (€)": "Mostra solo le prenotazioni con un totale pagato dall'ospite pari o superiore a questa cifra.",
};
function Info({ t }) {
  const [aperta, setAperta] = useState(false);
  return (
    <span style={{ position: "relative", display: "inline-flex", marginLeft: 5, verticalAlign: "middle" }}
      onMouseEnter={() => setAperta(true)} onMouseLeave={() => setAperta(false)} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setAperta((x) => !x); }}>
      <span aria-label="Informazioni" style={{ width: 15, height: 15, borderRadius: "50%", border: "1px solid #CBD5E1", color: "var(--mute)", fontSize: 10, fontWeight: 700, fontStyle: "italic", fontFamily: "Georgia,serif", display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "help", background: "#fff" }}>i</span>
      {aperta && <span role="tooltip" style={{ position: "absolute", left: -12, bottom: "calc(100% + 8px)", width: 260, background: "#0F172A", color: "#fff", fontSize: 12, fontWeight: 400, lineHeight: 1.45, padding: "9px 11px", borderRadius: 8, boxShadow: "0 8px 24px rgba(15,23,42,.25)", zIndex: 80, whiteSpace: "normal", textTransform: "none", letterSpacing: 0 }}>{t}</span>}
    </span>
  );
}
const Campo = ({ l, h, i, children }) => {
  const testo = i || INFO[l];
  return <div><label className="lab">{l}{testo && <Info t={testo} />}</label>{children}{h && <div className="hint">{h}</div>}</div>;
};
const SiNo = ({ v, onChange, si = "Sì", no = "No" }) => (
  <select value={String(!!v)} onChange={(e) => onChange(e.target.value === "true")}><option value="true">{si}</option><option value="false">{no}</option></select>
);

/* Quanto resta a Valente su UNA prenotazione (IVA esclusa), prima dei costi fissi del mese.
   Gestione: provvigione + pulizie pagate dall'ospite (se restano a noi) − costo pulizia − agente − % PM.
   Sublocazione: incasso senza IVA − commissione OTA − costo pulizia − % PM. */
/* % del property manager valida alla data della prenotazione (arrivo, o mese di rendiconto).
   comp.periodi = [{dal, al, pct}] ; fuori dai periodi vale comp.pct_provvigione. */
function pctPmAllaData(comp, r) {
  if (!comp) return 0;
  const d = (r?.arrivo || (r?.mese_rendiconto ? `${r.mese_rendiconto}-01` : "") || "").slice(0, 10);
  const per = Array.isArray(comp.periodi) ? comp.periodi : [];
  const hit = d && per.find((x) => (!x.dal || x.dal <= d) && (!x.al || x.al >= d));
  if (hit && hit.pct != null) return Number(hit.pct) || 0;
  return Number(comp.pct_provvigione) || 0;
}

function contoPrenotazione(r, a, costoPulizia, ivaSub = 10, pctPmGenerale = 0) {
  const sub = r.tipo_gestione === "sublocazione";
  const reg = a?.regola || {};
  const ivaAll = reg.iva_alloggio != null ? Number(reg.iva_alloggio) : ivaSub;
  /* Gestioni: le pulizie che vanno a Valente sono quelle che Kross toglie dalla base del proprietario
     (costo_pulizia_lordo, preso dal rendiconto Kross); se manca, quelle pagate dall'ospite. */
  const pulOspite = !sub && r.costo_pulizia_lordo != null ? Number(r.costo_pulizia_lordo) : (Number(r.pulizie) || 0);
  const pulizieNoi = !sub && !reg.pulizie_proprietario_diretto ? pulOspite / 1.22 : 0;
  /* Prenotazioni già fatturate su Kross: la percentuale Valente vera è la prima voce
     della fattura meno la commissione OTA del rendiconto (valente_reale_netto). */
  const provv = !sub && r.valente_reale_netto != null ? Number(r.valente_reale_netto) : (Number(r.prov_netta) || 0);
  const ricavo = sub
    ? (Number(r.totale_ospite) || 0) / (1 + ivaAll / 100) - (Number(r.ota) || 0)
    : provv + pulizieNoi;
  const agPct = !sub && a?.prop?.agente ? (reg.agente_pct != null ? Number(reg.agente_pct) : 20) : 0;
  const agente = provv * agPct / 100;
  const pmPct = reg.pm_pct != null ? Number(reg.pm_pct) : pctPmGenerale;
  /* Gestioni: il PM prende la sua % sulla nostra provvigione (netto IVA), non sulle pulizie.
     Sublocazioni: % sul ricavo. */
  const pm = Math.max(sub ? ricavo : provv, 0) * pmPct / 100;
  const diretto = !sub && !!reg.pulizie_proprietario_diretto;  // il proprietario si paga le pulizie da solo
  const pul = reg.pulizie_dipendente || diretto ? 0 : costoPulizia ?? (r.costo_pulizia != null ? Number(r.costo_pulizia) : reg.costo_pulizia != null ? Number(reg.costo_pulizia) : null);
  const aCaricoProprietario = !sub && diretto;   // il proprietario se la paga da solo, fuori dai nostri conti
  const pulNoi = aCaricoProprietario ? 0 : (pul || 0);
  const biancheria = r.biancheria_netto != null ? Number(r.biancheria_netto) : 0;   // già calcolata: a soggiorno, a ospite o quota del mese
  const biancheriaNoi = !sub && reg.biancheria_a_carico === "proprietario" ? 0 : biancheria;  // rifatturata: per noi è a zero
  return { sub, ricavo, pulizieNoi, agente, agPct, pm, pmPct, pulizia: pul, personale: !!reg.pulizie_dipendente, aCaricoProprietario, diretto, biancheria, biancheriaNoi, vociValente: Number(r.voci_valente) || 0, resta: ricavo - agente - pm - pulNoi - biancheriaNoi - (Number(r.voci_valente) || 0) };
}

/* Dati comuni a Prenotazioni e Panoramica: anagrafica, costi pulizia, parametri. */
function useBasi() {
  const [ana, setAna] = useState(null);
  const [pul, setPul] = useState({});
  const [cfg, setCfg] = useState({ ivaSub: 10, comp: {} });
  const caricaPulizie = useCallback(() => leggiTutto("fat_pulizie", "?select=id_reservation,costo").then((x) => setPul(Object.fromEntries(x.map((p) => [p.id_reservation, Number(p.costo)])))), []);
  useEffect(() => {
    caricaAnagrafica().then(({ app }) => setAna(Object.fromEntries(app.map((a) => [a.id_room_type, a]))));
    caricaPulizie();
    Promise.all([leggi("fat_config", "?select=chiave,valore"), leggi("fat_compensi", "?select=*")]).then(([c, k]) => setCfg({
      ivaSub: Number((c.find((x) => x.chiave === "iva_sublocazione") || {}).valore) || 0,
      comp: Object.fromEntries(k.map((x) => [x.persona.toLowerCase(), x])),
    }));
  }, [caricaPulizie]);
  const conto = useCallback((r) => {
    const a = (ana || {})[r.id_room_type];
    const pmGen = pctPmAllaData(cfg.comp[String(a?.prop?.gestore_interno || "").trim().toLowerCase()], r);
    return contoPrenotazione(r, a, pul[r.id_reservation], cfg.ivaSub, pmGen);
  }, [ana, pul, cfg]);
  return { ana: ana || {}, pronto: !!ana, pul, caricaPulizie, conto };
}

/* Dove vanno i soldi pagati dall'ospite: una barra a colori per prenotazione. */
const SOLDI = [
  ["valente", "Margine operativo Valente", "#16A34A", "senza"], ["pm", "Property manager", "#EAB308", "senza"], ["agente", "Agente", "#8B5CF6", "senza"],
  ["pulizia", "Pulizie", "#0EA5E9", "senza"], ["ota", "Portale (Airbnb/Booking)", "#F97316", "con"], ["tasse", "Tasse: tutta l'IVA e la cedolare", "#BE185D", null],
  ["proprietario", "Proprietario, netto", "#94A3B8", "no"],
];
function scomponi(r, c) {
  const n = (x) => Number(x) || 0;
  const tot = n(r.totale_ospite);
  let s;
  if (c.sub) {
    const ota = n(r.ota);
    s = { ota, tasse: Math.max(tot - c.ricavo - ota, 0), pulizia: (c.pulizia || 0) + (c.biancheriaNoi || 0), pm: c.pm, agente: 0, proprietario: 0 };
  } else {
    const ivaPul = c.pulizieNoi > 0 ? n(r.pulizie) - c.pulizieNoi : 0;
    const netto = r.netto_proprietario != null ? n(r.netto_proprietario) : n(r.quota_proprietario_lorda) - n(r.cedolare);
    s = { ota: n(r.ota) + n(r.ota_iva), proprietario: netto, tasse: n(r.cedolare) + n(r.prov_iva) + ivaPul,
      pulizia: (c.diretto ? 0 : c.aCaricoProprietario ? n(r.costo_pulizia_lordo) : (c.pulizia || 0)) + (n(r.biancheria_prop) || c.biancheriaNoi || 0), agente: c.agente, pm: c.pm };
  }
  s.valente = c.resta;
  return { tot, s };
}
function BarraSoldi({ r, c, grande }) {
  const { tot, s } = scomponi(r, c);
  const pos = SOLDI.map(([k, t, col]) => [k, t, col, Math.max(s[k] || 0, 0)]).filter((x) => x[3] > 0.005);
  const somma = pos.reduce((t, x) => t + x[3], 0) || 1;
  const barra = (
    <div style={{ display: "flex", height: grande ? 16 : 8, borderRadius: 99, overflow: "hidden", background: "var(--line2)", width: grande ? "100%" : 140, minWidth: grande ? 0 : 140 }}>
      {pos.map(([k, t, col, v]) => <div key={k} title={`${t}: ${euro(v)}`} style={{ width: `${(v / somma) * 100}%`, background: col }} />)}
    </div>
  );
  if (!grande) return barra;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {barra}
      <div style={{ display: "grid", gap: 2 }}>
        {(() => { const nostri = ["valente", "pm", "agente"].filter((k) => Math.abs(s[k] || 0) >= 0.005); const somma3 = nostri.reduce((t, k) => t + (s[k] || 0), 0); return nostri.length > 1 && (
          <div style={{ display: "flex", gap: 10, alignItems: "stretch", marginBottom: 4 }}>
            <div style={{ flex: 1, borderRight: "2px solid var(--line)", borderTopRightRadius: 10, borderBottomRightRadius: 10, paddingRight: 10, display: "grid", gap: 2 }}>
              {SOLDI.filter(([k]) => nostri.includes(k)).map(([k, t, col, iva]) => { const v = s[k] || 0; return (
                <div key={k} className="row" style={{ alignItems: "center" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "var(--ink2)" }}><span className="dot" style={{ background: col, width: 10, height: 10, borderRadius: 3 }} />{t}<Iva k={iva} /></span>
                  <span style={{ fontWeight: k === "valente" ? 650 : 400, color: k === "valente" ? (v < 0 ? "var(--err)" : "#15803D") : undefined }}>{euro(v)} <span className="muted" style={{ marginLeft: 6 }}>{tot ? `${Math.round((v / tot) * 100)}%` : ""}</span></span>
                </div>); })}
            </div>
            <div style={{ minWidth: 120, display: "flex", flexDirection: "column", justifyContent: "center", fontSize: 12 }}>
              <span className="muted">Parte nostra</span><b>{euro(somma3)}</b><span className="muted" style={{ fontSize: 11 }}>provvigione e pulizie, senza IVA</span>
            </div>
          </div>); })()}
        {SOLDI.map(([k, t, col, iva]) => {
          const v = s[k] || 0;
          if (Math.abs(v) < 0.005) return null;
          if (["valente", "pm", "agente"].filter((x) => Math.abs(s[x] || 0) >= 0.005).length > 1 && ["valente", "pm", "agente"].includes(k)) return null;
          return (
            <div key={k} className="row" style={{ alignItems: "center" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "var(--ink2)" }}><span className="dot" style={{ background: col, width: 10, height: 10, borderRadius: 3 }} />{t}<Iva k={iva} /></span>
              <span style={{ fontWeight: k === "valente" ? 650 : 400, color: k === "valente" ? (v < 0 ? "var(--err)" : "#15803D") : undefined }}>
                {euro(v)} <span className="muted" style={{ marginLeft: 6 }}>{tot ? `${Math.round((v / tot) * 100)}%` : ""}</span></span>
            </div>
          );
        })}
        <div className="row tot"><span style={{ color: "var(--ink)" }}>Pagato dall'ospite<Iva k="con" /></span><span>{euro(tot)}</span></div>
        <div className="hint">L'IVA è tutta nella riga «Tasse»: le altre voci sono già senza IVA, così la somma torna con quello che ha pagato l'ospite.</div>
      </div>
    </div>
  );
}

/* ───────────────────────────── Prenotazioni ───────────────────────────── */

function Prenotazioni({ modello }) {
  const sub = modello === "sublocazione";
  const { ana, pul, caricaPulizie, conto } = useBasi();
  const [righe, setRighe] = useState(null);
  const [cerca, setCerca] = useState("");
  const [mese, setMese] = useState("");
  const [filtro, setFiltro] = useState("tutte");
  const [aperta, setAperta] = useState(null);
  const [limite, setLimite] = useState(100);
  const [mostraFiltri, setMostraFiltri] = useState(false);
  const VUOTI = { app: "", canale: "", pm: "", agente: "", own: "", dal: "", al: "", quando: "", fatt: "", minimo: "", ordine: "arrivo_desc" };
  const [f, setF] = useState(VUOTI);
  const sf = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const nFiltri = Object.entries(f).filter(([k, v]) => k !== "ordine" && v).length + (mese ? 1 : 0) + (filtro !== "tutte" ? 1 : 0) + (cerca ? 1 : 0);

  const caricaRighe = useCallback(() => leggiTutto("v_fat_prenotazione", "?select=*&order=arrivo.desc").then((x) => { setRighe(x); return x; }), []);
  useEffect(() => { caricaRighe(); }, [caricaRighe]);
  /* Le fatture già fatte su Kross, per prenotazione. */
  const [docK, setDocK] = useState({});
  useEffect(() => { leggiTutto("kross_documenti", "?select=id_reservation,tipo,numero,data,totale&id_reservation=not.is.null&tipo=in.(F,R,NC)").then((d) => {
    const m = {}; d.forEach((x) => { (m[x.id_reservation] = m[x.id_reservation] || []).push(x); }); setDocK(m);
  }).catch(() => {}); }, []);
  const statoKross = useCallback((r) => {
    const d = docK[r.id_reservation] || [];
    const f = d.filter((x) => x.tipo === "F" || x.tipo === "R");
    const nc = d.filter((x) => x.tipo === "NC");
    if (f.length) return { k: "fatta", docs: f, nc };
    if (r.partenza < "2026-01-01") return { k: "vecchia", docs: [], nc };   // le fatture 2025 non sono scaricate da Kross
    return { k: r.partenza <= new Date().toISOString().slice(0, 10) ? "dafare" : "nondovuta", docs: [], nc };
  }, [docK]);
  const dopoPulizia = useCallback(async (id) => {
    await caricaPulizie();
    const x = await caricaRighe();
    const nuova = x.find((r) => r.id_reservation === id);
    if (nuova) setAperta(nuova);
  }, [caricaPulizie, caricaRighe]);
  const mesi = useMemo(() => [...new Set((righe || []).map((r) => r.mese_rendiconto).filter(Boolean))].sort().reverse(), [righe]);

  /* Le scelte dei menu a tendina, prese solo dalle prenotazioni di questo modello. */
  const scelte = useMemo(() => {
    const mie = (righe || []).filter((r) => (r.tipo_gestione || "gestione") === modello);
    const uniq = (fn) => [...new Set(mie.map(fn).map((v) => String(v || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it"));
    return {
      app: uniq((r) => r.nome_proprieta || r.nome_kross), canale: uniq((r) => r.canale),
      pm: uniq((r) => ana[r.id_room_type]?.prop?.gestore_interno), agente: uniq((r) => ana[r.id_room_type]?.prop?.agente),
      own: uniq((r) => nomeOwn(ana[r.id_room_type]?.own)),
    };
  }, [righe, modello, ana]);

  const filtrate = useMemo(() => {
    const q = cerca.trim().toLowerCase();
    const oggi = new Date().toISOString().slice(0, 10);
    const out = (righe || []).filter((r) => {
      if ((r.tipo_gestione || "gestione") !== modello) return false;
      if (mese && r.mese_rendiconto !== mese) return false;
      const x = ana[r.id_room_type];
      if (f.app && (r.nome_proprieta || r.nome_kross) !== f.app) return false;
      if (f.canale && String(r.canale || "") !== f.canale) return false;
      if (f.pm && String(x?.prop?.gestore_interno || "").trim() !== f.pm) return false;
      if (f.agente && String(x?.prop?.agente || "").trim() !== f.agente) return false;
      if (f.own && nomeOwn(x?.own) !== f.own) return false;
      if (f.dal && r.arrivo < f.dal) return false;
      if (f.al && r.arrivo > f.al) return false;
      if (f.quando === "passate" && !(r.partenza <= oggi)) return false;
      if (f.quando === "incorso" && !(r.arrivo <= oggi && r.partenza > oggi)) return false;
      if (f.quando === "future" && !(r.arrivo > oggi)) return false;
      if (f.minimo && (Number(r.totale_ospite) || 0) < Number(f.minimo)) return false;
      if (filtro === "avvisi" && !(r.avvisi || []).length) return false;
      if (filtro === "pronte" && (r.avvisi || []).length) return false;
      if (f.fatt && statoKross(r).k !== f.fatt) return false;
      if (!q) return true;
      return [r.ospite, r.cod_reservation, r.nome_kross, r.nome_proprieta, r.email, r.canale, String(r.id_reservation), nomeOwn(x?.own), x?.prop?.agente, x?.prop?.gestore_interno]
        .some((v) => String(v || "").toLowerCase().includes(q));
    });
    const [campo, verso] = f.ordine.split("_");
    const val = (r) => (campo === "arrivo" ? r.arrivo : campo === "importo" ? Number(r.totale_ospite) || 0 : campo === "notti" ? Number(r.notti) || 0 : String(r.ospite || "").toLowerCase());
    out.sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * (verso === "desc" ? -1 : 1); });
    return out;
  }, [righe, cerca, mese, filtro, modello, ana, f, statoKross]);
  useEffect(() => { setLimite(100); setAperta(null); }, [cerca, mese, filtro, modello, f]);
  useEffect(() => { setF(VUOTI); setMese(""); setFiltro("tutte"); setCerca(""); }, [modello]); // eslint-disable-line

  const tot = useMemo(() => filtrate.reduce((a, r) => ({
    ospite: a.ospite + (Number(r.totale_ospite) || 0),
    prov: a.prov + (Number(r.valente_reale_netto ?? r.prov_netta) || 0),
    prop: a.prop + (Number(r.quota_proprietario_lorda) || 0),
    ota: a.ota + (Number(r.ota) || 0),
    pul: a.pul + (Number(r.pulizie) || 0),
    resta: a.resta + conto(r).resta,
  }), { ospite: 0, prop: 0, prov: 0, ota: 0, pul: 0, resta: 0 }), [filtrate, conto]);
  const chiudi = useCallback(() => setAperta(null), []);

  if (!righe) return <Vuoto t="Carico le prenotazioni…" />;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="kpis">
        <Kpi t="Prenotazioni" v={filtrate.length.toLocaleString("it-IT")} n={nFiltri ? `${nFiltri} filtri attivi` : "nessun filtro"} />
        <Kpi info="Quanto hanno pagato in tutto gli ospiti dei soggiorni del mese (senza imposta di soggiorno). Deve essere uguale a fatture elettroniche + ricevute dei proprietari." t="Pagato dagli ospiti" v={euro(tot.ospite)} />
        {sub ? <>
          <Kpi t="Commissioni OTA" v={euro(tot.ota)} />
        </> : <>
          <Kpi t="Provvigioni (netto IVA)" v={euro(tot.prov)} />
          <Kpi t="Quota proprietari" v={euro(tot.prop)} />
        </>}
        <Kpi t="Resta a Valente" v={euro(tot.resta)} n="dopo pulizie, agente e PM; prima dei costi fissi" tono={tot.resta < 0 ? "warn" : "ok"} />
        {(() => { const sf2 = filtrate.filter((r) => statoKross(r).k === "dafare"); return <Kpi t="Senza fattura su Kross" v={sf2.length} n={sf2.length ? `${euro(sf2.reduce((t, r) => t + (Number(r.totale_ospite) || 0), 0))} · soggiorni finiti` : "tutto fatturato"} tono={sf2.length ? "warn" : "ok"}
          info="Soggiorni già finiti che su Kross non hanno ancora una fattura (o ricevuta). Premi «Senza fattura» sopra la tabella per vedere solo quelli." />; })()}
      </div>
      <div className="card" style={{ overflow: "hidden" }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", padding: 14, borderBottom: "1px solid var(--line)" }}>
          <Cerca v={cerca} set={setCerca} ph="Cerca ospite, appartamento, codice, email…" w={360} />
          <select value={mese} onChange={(e) => setMese(e.target.value)} style={{ width: 180 }}>
            <option value="">Tutti i mesi</option>
            {mesi.map((m) => <option key={m} value={m}>{meseEsteso(m)}</option>)}
          </select>
          <button className="btn" onClick={() => setMostraFiltri((x) => !x)}>{mostraFiltri ? "Nascondi filtri" : "Filtri"}{nFiltri ? ` (${nFiltri})` : ""}</button>
          <div className="seg">
            {[["", "Tutte"], ["fatta", "Fatturate su Kross"], ["dafare", "Senza fattura"]].map(([k, t]) => <button key={k || "t"} className={f.fatt === k ? "on" : ""} onClick={() => sf("fatt", k)}>{t}</button>)}
          </div>
          <div className="seg" style={{ marginLeft: "auto" }}>
            {[["tutte", "Tutte"], ["avvisi", "Con avvisi"], ["pronte", "Pronte"]].map(([k, t]) => <button key={k} className={filtro === k ? "on" : ""} onClick={() => setFiltro(k)}>{t}</button>)}
          </div>
        </div>
        {mostraFiltri && <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: 10, padding: "12px 14px", borderBottom: "1px solid var(--line)", background: "#FAFAFB" }}>
          {[["app", "Appartamento", "Tutti"], ["own", "Proprietario", "Tutti"], ["pm", "Property manager", "Tutti"], ["agente", "Agente", "Tutti"], ["canale", "Canale", "Tutti"]].map(([k, l, t]) => (
            <Campo key={k} l={l}><select value={f[k]} onChange={(e) => sf(k, e.target.value)}><option value="">{t}</option>{scelte[k].map((v) => <option key={v} value={v}>{k === "canale" ? canale(v)[1] : v}</option>)}</select></Campo>
          ))}
          <Campo l="Fattura su Kross"><select value={f.fatt} onChange={(e) => sf("fatt", e.target.value)}><option value="">Tutte</option><option value="fatta">Già fatturate</option><option value="dafare">Finite, senza fattura</option><option value="nondovuta">In corso / future</option></select></Campo>
          <Campo l="Soggiorno"><select value={f.quando} onChange={(e) => sf("quando", e.target.value)}><option value="">Tutti</option><option value="passate">Concluse</option><option value="incorso">In corso</option><option value="future">Future</option></select></Campo>
          <Campo l="Arrivo dal"><input type="date" value={f.dal} onChange={(e) => sf("dal", e.target.value)} /></Campo>
          <Campo l="Arrivo al"><input type="date" value={f.al} onChange={(e) => sf("al", e.target.value)} /></Campo>
          <Campo l="Totale ospite almeno (€)"><input type="number" value={f.minimo} onChange={(e) => sf("minimo", e.target.value)} placeholder="qualsiasi" /></Campo>
          <Campo l="Ordina per"><select value={f.ordine} onChange={(e) => sf("ordine", e.target.value)}>
            <option value="arrivo_desc">Arrivo, più recenti</option><option value="arrivo_asc">Arrivo, meno recenti</option>
            <option value="importo_desc">Importo, più alto</option><option value="importo_asc">Importo, più basso</option>
            <option value="notti_desc">Notti, più lunghe</option><option value="ospite_asc">Ospite, A–Z</option></select></Campo>
          <div style={{ display: "flex", alignItems: "flex-end" }}>
            <button className="btn" disabled={!nFiltri} onClick={() => { setF(VUOTI); setMese(""); setFiltro("tutte"); setCerca(""); }} style={{ width: "100%", justifyContent: "center", height: 37 }}>
              Azzera filtri{nFiltri ? ` (${nFiltri})` : ""}</button>
          </div>
        </div>}
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead><tr>
              <th>Ospite</th><th>Appartamento</th><th>Soggiorno</th><th>Canale</th>
              <th className="num">Pagato dall'ospite</th><th>Dove vanno i soldi</th><th className="num">Resta a Valente</th>{!sub && <th className="num">Al proprietario</th>}<th>Fattura su Kross</th><th>Stato</th>
            </tr></thead>
            <tbody>
              {filtrate.slice(0, limite).map((r) => {
                const [col, can] = canale(r.canale);
                const nav = (r.avvisi || []).length;
                return (
                  <tr key={r.id_reservation} className={aperta?.id_reservation === r.id_reservation ? "sel" : ""} onClick={() => setAperta(r)}>
                    <td><div style={{ fontWeight: 500 }}>{r.ospite || "—"}</div><div className="muted">{r.cod_reservation}</div></td>
                    <td><div>{r.nome_proprieta || r.nome_kross}</div><div className="muted">{[nomeOwn(ana[r.id_room_type]?.own), ana[r.id_room_type]?.prop?.gestore_interno && "PM " + ana[r.id_room_type].prop.gestore_interno].filter(Boolean).join(" · ") || "—"}</div></td>
                    <td style={{ whiteSpace: "nowrap" }}><div>{dataBreve(r.arrivo)} – {dataBreve(r.partenza)}</div><div className="muted">{r.notti} notti</div></td>
                    <td><span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><span className="dot" style={{ background: col }} />{can}</span></td>
                    <td className="num">{euro(r.totale_ospite)}</td>
                    {(() => { const c = conto(r); const manca = c.pulizia == null && !c.personale && !c.aCaricoProprietario; return <>
                      <td><BarraSoldi r={r} c={c} /></td>
                      <td className="num" style={{ fontWeight: 600, color: c.resta < 0 ? "var(--err)" : "#15803D" }}>{euro(c.resta)}</td>
                      {!sub && <td className="num" style={{ color: "#475569" }}>{euro(r.netto_proprietario != null ? r.netto_proprietario : r.quota_proprietario_lorda)}</td>}
                      <td style={{ whiteSpace: "nowrap" }}>{(() => { const k = statoKross(r); return k.k === "fatta"
                        ? <><span className="pill ok">✓ fatturata</span><div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>n. {k.docs.map((x) => x.numero).join(", ")}{k.nc.length ? ` · nota credito n. ${k.nc.map((x) => x.numero).join(", ")}` : ""}</div></>
                        : k.k === "dafare" ? <span className="pill" style={{ background: "#FDECEC", color: "#B91C1C" }}>senza fattura</span>
                        : k.k === "vecchia" ? <span className="muted">2025 · non controllata</span>
                        : <span className="muted">non ancora dovuta</span>; })()}</td>
                      <td>{nav ? <span className="pill warn">{nav} {nav === 1 ? "avviso" : "avvisi"}</span> : manca ? <span className="pill warn">pulizia da inserire</span> : <span className="pill ok">Pronta</span>}</td>
                    </>; })()}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filtrate.length === 0 && <Vuoto t="Nessuna prenotazione con questi filtri." />}
        </div>
        {filtrate.length > limite && <div style={{ textAlign: "center", padding: 14, borderTop: "1px solid var(--line)" }}><button className="btn" onClick={() => setLimite(limite + 200)}>Mostra altre {Math.min(200, filtrate.length - limite)} (ne restano {filtrate.length - limite})</button></div>}
      </div>
      {aperta && <DettaglioPrenotazione r={aperta} a={ana[aperta.id_room_type]} chiudi={chiudi} conto={conto(aperta)} costoSalvato={pul[aperta.id_reservation]} salvato={() => dopoPulizia(aperta.id_reservation)} />}
    </div>
  );
}

function DettaglioPrenotazione({ r, a, chiudi, conto, costoSalvato, salvato }) {
  const sub = r.tipo_gestione === "sublocazione";
  const [costo, setCosto] = useState(conto?.pulizia ?? "");
  const [statoPul, setStatoPul] = useState(null);
  useEffect(() => { setCosto(conto?.pulizia ?? ""); setStatoPul(null); }, [r.id_reservation]); // eslint-disable-line
  const salvaPulizia = async () => {
    const ok = costo === ""
      ? (await fetch(`${SUPABASE_URL}/rest/v1/fat_pulizie?id_reservation=eq.${r.id_reservation}`, { method: "DELETE", headers: intest() })).ok
      : await inserisciOAggiorna("fat_pulizie", { id_reservation: r.id_reservation, costo: Number(costo), aggiornato_il: new Date().toISOString() }, "id_reservation");
    setStatoPul(ok ? "ok" : "err"); if (ok) salvato();
  };
  const otaTot = (Number(r.ota) || 0) + (Number(r.ota_iva) || 0);
  const [int, setInt] = useState(undefined);
  const [boz, setBoz] = useState([]);
  useEffect(() => {
    setInt(undefined);
    Promise.all([
      leggi("v_fat_intestatario_calcolato", `?id_reservation=eq.${r.id_reservation}&select=*`),
      leggi("fat_bozze", `?id_reservation=eq.${r.id_reservation}&select=id,tipo,stato,totale,fic_numero,righe,imponibile,iva,intestatario,avvisi,emittente,dati&order=tipo`),
    ]).then(([i, b]) => { setInt(i[0] || null); setBoz(b); });
  }, [r.id_reservation]);
  const [inc, setInc] = useState(null);
  useEffect(() => { setInc(null); leggi("v_fin_incasso_prenotazione", `?id_reservation=eq.${r.id_reservation}&select=*&order=data`).then(setInc); }, [r.id_reservation]);
  const [lavBoz, setLavBoz] = useState(""); const [msgBoz, setMsgBoz] = useState("");
  const ricaricaBozze = () => leggi("fat_bozze", `?id_reservation=eq.${r.id_reservation}&select=id,tipo,stato,totale,fic_numero,righe,imponibile,iva,intestatario,avvisi,emittente,dati&order=tipo`).then(setBoz);
  /* Sublocazione: la bozza la costruisce il database con le regole dell'appartamento (alloggio, pulizie, extra, imposta N1). */
  const creaBozza = async () => {
    setLavBoz("bozza"); setMsgBoz("");
    const x = await fetch(`${SUPABASE_URL}/rest/v1/rpc/fat_crea_bozza`, { method: "POST", headers: intest({ "Content-Type": "application/json" }), body: JSON.stringify({ p_id: r.id_reservation }) });
    setLavBoz(""); if (!x.ok) setMsgBoz("Bozza non creata: " + ((await x.json().catch(() => ({}))).message || x.status)); else ricaricaBozze();
  };
  /* Proforma di prova su Fatture in Cloud: non è fiscale, non va allo SdI. */
  const creaProforma = async (b) => {
    setLavBoz(b.id); setMsgBoz("");
    const x = await fetch(`/.netlify/functions/fic`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessione()}` }, body: JSON.stringify({ azione: "proforma", id: b.id }) });
    const j = await x.json().catch(() => ({})); setLavBoz("");
    setMsgBoz(j.ok ? `Proforma n. ${j.numero} creata su Fatture in Cloud (${euro(j.totale)}).` : `Proforma non creata: ${j.errore || x.status}`); ricaricaBozze();
  };
  useEffect(() => { const k = (e) => e.key === "Escape" && chiudi(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [chiudi]);
  const [col, can] = canale(r.canale);

  return (
    <>
      <div className="drawer-bg" onClick={chiudi} />
      <aside className="drawer">
        <div style={{ padding: "20px 22px", borderBottom: "1px solid var(--line)", display: "flex", justifyContent: "space-between", gap: 12 }}>
          <div>
            <div className="muted" style={{ display: "flex", alignItems: "center", gap: 7 }}><span className="dot" style={{ background: col }} />{can} · {r.cod_reservation}</div>
            <h2 style={{ fontSize: 18, marginTop: 4 }}>{r.ospite || "—"}</h2>
            <div className="sub">{r.nome_proprieta || r.nome_kross} · {dataIt(r.arrivo)} – {dataIt(r.partenza)} · {r.notti} notti</div>
          </div>
          <button className="btn" onClick={chiudi} aria-label="Chiudi" style={{ padding: 7, height: 34 }}><Ico n="x" /></button>
        </div>
        <div style={{ overflow: "auto", flex: 1 }}>
          {(r.avvisi || []).length > 0 && (
            <div className="sec"><div className="note warn"><Ico n="warn" /><div>{r.avvisi.map((a, i) => <div key={i}>{a}</div>)}</div></div></div>
          )}
          <div className="sec">
            <h2 style={{ marginBottom: 8 }}>Incasso</h2>
            {inc === null ? <div className="muted">Carico…</div> : inc.length ? inc.map((x, k) => (
              <div className="row" key={k}><span><span className="pill ok">pagata</span> il {dataIt(x.data)} · bonifico {x.canale || ""} {x.certezza !== "sicuro" ? <span className="muted">({x.certezza})</span> : ""}</span><span>{euro(x.importo)}</span></div>
            )) : <div className="row"><span><span className="pill warn">non ancora abbinata</span> <span className="muted">nessun bonifico Finom collegato{r.partenza > new Date().toISOString().slice(0, 10) ? " · soggiorno non ancora finito" : ""}</span></span><span /></div>}
          </div>
          <div className="sec">
            <h2 style={{ marginBottom: 10 }}>Dove vanno i soldi</h2>
            {conto && <BarraSoldi r={r} c={conto} grande />}
            <div className="hint">Verde = margine operativo di Valente su questa prenotazione: provvigione e pulizie pagate dall'ospite (senza IVA) meno property manager, agente, ditta pulizie e biancheria. Restano fuori solo i costi fissi dell'azienda (ufficio, software, commercialista, personale), che si vedono in Andamento.</div>
          </div>
          <div className="sec">
            <h2 style={{ marginBottom: 6 }}>Persone</h2>
            {!a?.prop ? <div className="note warn"><Ico n="warn" />Appartamento non collegato a una proprietà del CRM.</div> : <>
              <div className="row"><span>Proprietario</span><span>{nomeOwn(a.own) || "—"}{a.own?.codice_fiscale ? ` · ${a.own.codice_fiscale}` : ""}</span></div>
              {a.own && <div className="row"><span>Contatti proprietario</span><span>{[a.own.email, a.own.telefono].filter(Boolean).join(" · ") || "—"}</span></div>}
              <div className="row"><span>Property manager</span><span>{a.prop.gestore_interno || "—"}</span></div>
              <div className="row"><span>Agente</span><span>{a.prop.agente || "—"}</span></div>
              {!sub && a.prop.agente && <div className="row"><span>Quota agente {a.regola?.agente_pct != null ? `(${String(a.regola.agente_pct).replace(".", ",")}% della provvigione)` : ""}</span>
                <span>{a.regola?.agente_pct != null ? euro((Number(r.prov_netta) || 0) * a.regola.agente_pct / 100) : <span className="pill warn">% da decidere</span>}</span></div>}
            </>}
          </div>
          <div className="sec">
            <h2 style={{ marginBottom: 8 }}>Intestatario della fattura</h2>
            {int === undefined ? <div className="muted">Carico…</div> : int ? (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <b>{int.denominazione || "—"}</b>
                  <span className="pill acc">{int.tipo === "pa" ? "Pubblica amministrazione" : int.tipo === "azienda" ? "Azienda" : "Privato"}</span>
                </div>
                <div style={{ marginTop: 10 }}>
                  {[["Partita IVA", int.partita_iva], ["Codice fiscale", int.codice_fiscale], ["Codice SDI", int.codice_sdi], ["PEC", int.pec],
                    ["Indirizzo", [int.indirizzo, int.cap, int.citta, int.nazione].filter(Boolean).join(", ")]].map(([k, v]) => (
                    <div className="row" key={k}><span>{k}</span><span>{v || "—"}</span></div>
                  ))}
                </div>
                <div className="hint">Fonte: {int.fonte === "checkin_kross" ? "dati di fatturazione inseriti in Kross" : int.fonte}</div>
                {(int.avvisi || []).map((a, i) => <div key={i} className="hint" style={{ color: "var(--warn)" }}>⚠ {a}</div>)}
              </>
            ) : <div className="note info">I dati di fatturazione di questa prenotazione non sono ancora stati letti da Kross. Arrivano con la prossima sincronizzazione.</div>}
          </div>
          <div className="sec">
            <h2 style={{ marginBottom: 6 }}>Rendicontazione</h2>
            <div className="row"><span>Totale pernottamenti</span><span>{euro(r.alloggio)}</span></div>
            <div className="row"><span>Pulizie pagate dall'ospite</span><span>{euro(r.pulizie)}</span></div>
            <div className="row"><span>Commissioni OTA con IVA <span className="muted">(di cui IVA {euro(r.ota_iva)})</span></span><span>− {euro(otaTot)}</span></div>
            <div className="row" style={{ alignItems: "center" }}>
              <span>Quanto paghiamo la ditta, IVA esclusa{costo !== "" && Number(costo) ? <span className="muted"> · con IVA {euro(Number(costo) * 1.22)}</span> : ""}{costoSalvato == null && conto?.pulizia != null ? <span className="muted"> · standard dell'appartamento</span> : ""}</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <input type="number" step="0.01" value={costo} onChange={(e) => { setCosto(e.target.value); setStatoPul(null); }} placeholder="es. 85" style={{ width: 100, padding: "5px 8px", textAlign: "right" }} />
                <button className="btn" style={{ padding: "5px 10px" }} disabled={String(costo) === String(conto?.pulizia ?? "")} onClick={salvaPulizia}>{statoPul === "ok" ? "✓" : "Salva"}</button>
              </span>
            </div>
            {statoPul === "err" && <div className="hint" style={{ color: "var(--err)" }}>Salvataggio non riuscito.</div>}
            {sub && <div className="hint">La fattura all'ospite si fa per tutto quello che ha pagato ({euro((Number(r.alloggio) || 0) + (Number(r.pulizie) || 0))}, pulizie comprese). Il costo pulizia serve solo a noi per i margini.</div>}
            {!sub && (r.base_meno_pulizie || r.costo_pulizia_lordo != null) && <div className="row"><span>Pulizie con IVA <span className="muted">({r.kross_fatt_pulizie != null ? "dalla fattura Kross" : "come nel rendiconto Kross: tolte al proprietario, vanno a Valente"})</span></span><span>{r.costo_pulizia_lordo != null ? `− ${euro(r.costo_pulizia_lordo)}` : <span className="pill warn">manca il costo</span>}</span></div>}
            {!sub && Number(r.biancheria_prop) > 0 && <div className="row"><span>Biancheria con IVA <span className="muted">(rifatturata al proprietario)</span></span><span>− {euro(r.biancheria_prop)}</span></div>}
            {!sub && Number(r.voci_prop) > 0 && <div className="row"><span>Quote fisse con IVA <span className="muted">(a carico del proprietario)</span></span><span>− {euro(r.voci_prop)}</span></div>}
            {conto?.vociValente > 0 && <div className="row"><span>Quote fisse a carico di Valente, IVA esclusa</span><span>{euro(conto.vociValente)}</span></div>}
            {conto?.biancheriaNoi > 0 && <div className="row"><span>Biancheria a carico di Valente, IVA esclusa</span><span>{euro(conto.biancheriaNoi)}</span></div>}
            {!sub && <div className="row"><span style={{ color: "var(--ink)" }}>Base di calcolo</span><span>{euro(r.base_importo)}</span></div>}
            {!sub && <>
              <div className="row"><span>Percentuale Valente ({r.commissione != null ? `${String(r.commissione).replace(".", ",")}%` : "—"}{r.commissione_iva_inclusa ? " IVA incl." : ""} su {euro(r.base_importo)})</span><span>{euro((Number(r.prov_netta) || 0) + (Number(r.prov_iva) || 0))}</span></div>
              <div className="row tot"><span style={{ color: "var(--ink)" }}>Totale proprietario</span><span>{euro(r.quota_proprietario_lorda)}</span></div>
              {r.kross_fatt_prima_riga != null && <>
                <div className="row" style={{ marginTop: 6 }}><span style={{ color: "var(--ink)" }}>Dalla fattura Kross n. {r.kross_fattura}</span><span></span></div>
                <div className="row"><span>Prima voce della fattura</span><span>{euro(r.kross_fatt_prima_riga)}</span></div>
                <div className="row"><span>Commissione OTA con IVA <span className="muted">(rendiconto)</span></span><span>− {euro((Number(r.ota) || 0) + (Number(r.ota_iva) || 0))}</span></div>
                <div className="row tot"><span style={{ color: "var(--ink)" }}>Percentuale Valente reale</span><span>{euro(r.valente_reale_lordo)} <span className="muted">({euro(r.valente_reale_netto)} senza IVA)</span></span></div>
                {r.kross_fatt_pulizie != null && <div className="row"><span>Pulizie fatturate</span><span>{euro(r.kross_fatt_pulizie)}</span></div>}
              </>}
              <div className="row"><span>Imposta trattenuta {r.sostituto_imposta ? `(${r.cedolare_pct}%)` : r.sostituto_imposta === false ? "(non applicata)" : "(sostituto da decidere)"}</span><span>{euro(r.cedolare)}</span></div>
              <div className="row tot"><span style={{ color: "var(--ink)" }}>Netto proprietario</span><span>{euro(r.netto_proprietario)}</span></div>
            </>}
            <div className="hint">Rendiconto di {meseEsteso(r.mese_rendiconto)}.</div>
          </div>
          {(() => {
            /* Ogni voce con la sua base di calcolo, senza IVA e con IVA, per confrontare sempre gli importi. */
            const n = (x) => Number(x) || 0;
            const pct = (x) => String(Math.round(n(x) * 100) / 100).replace(".", ",");
            const ivaAll = a?.regola?.iva_alloggio != null ? n(a.regola.iva_alloggio) : null;
            const T = ({ titolo, righe, tot, nota }) => (
              <div className="sec">
                <h2 style={{ marginBottom: 8 }}>{titolo}</h2>
                <table style={{ fontSize: 12.5 }}>
                  <thead><tr><th style={{ paddingLeft: 0 }}>Voce</th><th className="num">Senza IVA</th><th className="num">IVA</th><th className="num" style={{ paddingRight: 0 }}>Con IVA</th></tr></thead>
                  <tbody>
                    {righe.filter(Boolean).map(([t, base, netto, lordo, segno], k) => (
                      <tr key={k} style={{ cursor: "default" }}>
                        <td style={{ paddingLeft: 0, whiteSpace: "normal" }}><div>{t}</div>{base && <div className="muted" style={{ fontSize: 11.5 }}>{base}</div>}</td>
                        <td className="num">{netto == null ? "—" : (segno ? "− " : "") + euro(netto)}</td>
                        <td className="num muted">{netto == null || lordo == null ? "—" : euro(lordo - netto)}</td>
                        <td className="num" style={{ paddingRight: 0 }}>{lordo == null ? "—" : (segno ? "− " : "") + euro(lordo)}</td>
                      </tr>))}
                    {tot && <tr style={{ cursor: "default" }}><td style={{ paddingLeft: 0, fontWeight: 650 }}>{tot[0]}</td><td className="num" style={{ fontWeight: 650, color: tot[3] ? (tot[1] < 0 ? "var(--err)" : "#15803D") : undefined }}>{euro(tot[1])}</td><td className="num muted">{tot[2] == null ? "—" : euro(tot[2] - tot[1])}</td><td className="num" style={{ paddingRight: 0, fontWeight: 650 }}>{tot[2] == null ? "—" : euro(tot[2])}</td></tr>}
                  </tbody>
                </table>
                {nota && <div className="hint">{nota}</div>}
              </div>
            );
            const provN = n(r.prov_netta), provL = provN + n(r.prov_iva);
            const pulL = n(r.pulizie), pulN = pulL / (a?.regola?.pulizie_iva_inclusa === false ? 1 : 1.22);
            const otaN = n(r.ota), otaL = otaN + n(r.ota_iva);
            const baseTxt = r.base_calcolo === "ospite_meno_ota_pulizie" ? "pagato dall'ospite − OTA con IVA − pulizia con IVA" : r.base_calcolo === "alloggio_lordo" ? "alloggio lordo" : r.base_calcolo === "lordo_ospite" ? "totale pagato dall'ospite" : "alloggio − commissione OTA con IVA";
            const costoPul = conto?.aCaricoProprietario ? null : conto?.pulizia;
            /* La provvigione usata per i conti: dalla fattura Kross se c'è, altrimenti quella calcolata. */
            const daFatt = !sub && r.valente_reale_netto != null;
            const provRN = daFatt ? n(r.valente_reale_netto) : provN, provRL = daFatt ? n(r.valente_reale_lordo) : provL;
            const provTxt = daFatt ? `dalla fattura Kross n. ${r.kross_fattura}: prima voce − commissione OTA con IVA` : `${pct(r.comm_pct_netta)}% netto su ${euro(r.base_importo)}`;
            const quotaValProv = provRN - n(conto?.pm) - n(conto?.agente);
            return <>
              {!sub && provRN > 0 && (
                <div className="sec">
                  <h2 style={{ marginBottom: 10 }}>Come si divide la nostra provvigione</h2>
                  <div style={{ display: "flex", alignItems: "stretch", gap: 14 }}>
                    <div style={{ minWidth: 150 }}>
                      <div className="muted" style={{ fontSize: 12 }}>Provvigione<Iva k="senza" /></div>
                      <div style={{ fontSize: 22, fontWeight: 700 }}>{euro(provRN)}</div>
                      <div className="muted" style={{ fontSize: 11.5 }}>{euro(provRL)} con IVA</div>
                      <div className="muted" style={{ fontSize: 11 }}>{daFatt ? `da fattura Kross n. ${r.kross_fattura}` : "calcolata dalla regola"}</div>
                    </div>
                    <div style={{ fontSize: 64, lineHeight: 1, color: "var(--line)", fontWeight: 200, display: "flex", alignItems: "center" }}>{"{"}</div>
                    <div style={{ flex: 1, display: "grid", gap: 6, alignContent: "center" }}>
                      {[["Valente", quotaValProv, "#16A34A"], [`Property manager · ${a?.prop?.gestore_interno || "—"}`, n(conto?.pm), "#EAB308"], [`Agente · ${a?.prop?.agente || "—"}`, n(conto?.agente), "#8B5CF6"]].filter((x, i) => i === 0 || x[1] > 0.005).map(([t, v, col]) => (
                        <div key={t} className="row" style={{ alignItems: "center", padding: "2px 0" }}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span style={{ background: col, width: 10, height: 10, borderRadius: 3, display: "inline-block" }} />{t}</span>
                          <span><b>{euro(v)}</b> <span className="muted">{provRN ? `${Math.round((v / provRN) * 100)}%` : ""}</span></span>
                        </div>))}
                    </div>
                  </div>
                  <div className="hint">Le tre parti sommate fanno la provvigione, tutto senza IVA. Le pulizie sono un conto a parte (qui sotto).</div>
                </div>)}
              {!sub && <T titolo="Fattura all'ospite · parte di Valente"
                righe={[
                  ["Commissione del portale", `quella trattenuta da ${can}`, otaN, otaL],
                  ["Pulizie", "quelle pagate dall'ospite", pulN, pulL],
                  ["Nostra provvigione", `${pct(r.comm_pct_netta)}% netto su ${euro(r.base_importo)} (${baseTxt})`, provN, provL],
                ]}
                tot={["Totale fattura Valente", otaN + pulN + provN, otaL + pulL + provL]}
                nota={`Fuori dalla nostra fattura: quota del proprietario ${euro(r.quota_proprietario_lorda)}${n(r.tassa) ? ` e imposta di soggiorno ${euro(r.tassa)}` : ""}.`} />}
              <T titolo="Quanto resta a Valente"
                righe={sub ? [
                  ["Incasso dall'ospite", `alloggio e pulizie, IVA ${pct(ivaAll ?? 10)}%`, n(r.totale_ospite) / (1 + (ivaAll ?? 10) / 100), n(r.totale_ospite)],
                  ["Commissione del portale", `trattenuta da ${can}`, otaN, otaL, true],
                  ["Costo pulizia", conto?.pulizia == null ? "da inserire" : "quanto paghiamo l'impresa", conto?.pulizia ?? null, conto?.pulizia == null ? null : conto.pulizia * 1.22, true],
                  conto?.biancheriaNoi > 0 && ["Biancheria", "a carico di Valente", conto.biancheriaNoi, conto.biancheriaNoi * 1.22, true],
                  conto?.vociValente > 0 && ["Quote fisse", "a carico di Valente", conto.vociValente, null, true],
                  conto?.pm > 0 && [`Property manager · ${a?.prop?.gestore_interno}`, `${pct(conto.pmPct)}% del ricavo`, conto.pm, null, true],
                ] : [
                  ["Nostra provvigione", provTxt, provRN, provRL],
                  conto?.pulizieNoi > 0 && [r.kross_fatt_pulizie != null ? "Pulizie fatturate" : "Pulizie pagate dall'ospite", r.kross_fatt_pulizie != null ? `dalla fattura Kross n. ${r.kross_fattura}` : "restano a Valente", conto.pulizieNoi, conto.pulizieNoi * 1.22],
                  ["Costo pulizia", conto?.aCaricoProprietario ? "la paga il proprietario" : costoPul == null ? "da inserire" : "quanto paghiamo l'impresa", costoPul ?? null, costoPul == null ? null : costoPul * 1.22, true],
                  conto?.biancheriaNoi > 0 && ["Biancheria", "a carico di Valente", conto.biancheriaNoi, conto.biancheriaNoi * 1.22, true],
                  conto?.vociValente > 0 && ["Quote fisse", "a carico di Valente", conto.vociValente, null, true],
                  conto?.agente > 0 && [`Agente · ${a?.prop?.agente}`, `${pct(conto.agPct)}% della provvigione senza IVA (${euro(provRN)})`, conto.agente, null, true],
                  conto?.pm > 0 && [`Property manager · ${a?.prop?.gestore_interno}`, `${pct(conto.pmPct)}% della provvigione senza IVA (${euro(provRN)})`, conto.pm, null, true],
                ]}
                tot={["Resta a Valente", n(conto?.resta), null, true]}
                nota="Il margine si conta senza IVA. Prima dei costi fissi del mese (affitto, bollette, gestionale, fisso dei PM): quelli sono nei Margini." />
            </>;
          })()}
          <div className="sec" style={{ display: "none" }}>
            <h2 style={{ marginBottom: 6 }}>Calcolo</h2>
            {[["Alloggio", r.alloggio], ["Pulizie", r.pulizie], ["Tassa di soggiorno", r.tassa], ["Totale pagato dall'ospite", r.totale_ospite]].map(([k, v]) => <div className="row" key={k}><span>{k}</span><span>{euro(v)}</span></div>)}
            <div className="row"><span>Commissione OTA (+ IVA {euro(r.ota_iva)})</span><span>− {euro(r.ota)}</span></div>
            {!sub && <>
            <div className="row"><span>Base provvigione · {r.base_calcolo === "ospite_meno_ota_pulizie" ? "pagato dall'ospite meno OTA e pulizia" : String(r.base_calcolo || "").replace(/_/g, " ") + (r.base_meno_pulizie ? " meno pulizie" : "")}</span><span>{euro(r.base_importo)}</span></div>
            <div className="row"><span>Provvigione {r.comm_pct_netta != null ? `(${Number(r.comm_pct_netta).toFixed(2).replace(".", ",")}% netto IVA)` : ""}</span><span>{euro(r.prov_netta)}</span></div>
            <div className="row"><span>IVA sulla provvigione</span><span>{euro(r.prov_iva)}</span></div>
            <div className="row"><span>Quota proprietario lorda</span><span>{euro(r.quota_proprietario_lorda)}</span></div>
            <div className="row"><span>Cedolare trattenuta</span><span>{euro(r.cedolare)}</span></div>
            <div className="row tot"><span style={{ color: "var(--ink)" }}>Netto al proprietario</span><span>{euro(r.netto_proprietario)}</span></div>
            </>}
            {sub && <div className="row tot"><span style={{ color: "var(--ink)" }}>Incasso netto OTA</span><span>{euro((Number(r.totale_ospite) || 0) - (Number(r.ota) || 0) - (Number(r.ota_iva) || 0))}</span></div>}
            <div className="hint">Rendiconto di {meseEsteso(r.mese_rendiconto)}.</div>
          </div>
          <div className="sec">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 8 }}>
              <h2>Bozze</h2>
              {sub && !boz.some((b) => b.tipo === "ospite_sublocazione" && b.stato !== "bozza" && b.stato !== "errore") && <button className="btn" disabled={!!lavBoz} onClick={creaBozza}>{lavBoz === "bozza" ? "Preparo…" : boz.some((b) => b.tipo === "ospite_sublocazione") ? "Rifai la bozza" : "Prepara la fattura"}</button>}
            </div>
            {msgBoz && <div className="hint" style={{ marginBottom: 8, color: msgBoz.startsWith("Proforma n.") ? "var(--ok)" : "var(--err)" }}>{msgBoz}</div>}
            {boz.length ? boz.map((b, i) => <div key={i} style={{ marginBottom: 8 }}>
                {b.tipo === "ricevuta_proprietario" ? <>
                  <div className="row"><span style={{ color: "var(--ink)", fontWeight: 600 }}>Ricevuta del proprietario all'ospite{b.emittente?.denominazione ? ` · emessa da ${b.emittente.denominazione}` : ""}</span><span><span className="pill">{b.stato}</span></span></div>
                  <RicevutaProprietario b={b} cod={r.cod_reservation} />
                  {(b.avvisi || []).map((x, k) => <div key={k} className="hint" style={{ color: "var(--warn)" }}>⚠ {x}</div>)}
                </> : <>
                <div className="row"><span style={{ color: "var(--ink)", fontWeight: 600 }}>{b.tipo === "ospite_gestione" || b.tipo === "ospite_sublocazione" ? "Fattura all'ospite" : b.tipo.replace(/_/g, " ")}{b.intestatario?.denominazione ? ` · ${b.intestatario.denominazione}` : ""}</span><span><span className="pill">{b.stato}</span></span></div>
                {(b.righe || []).map((x, k) => <div className="row" key={k}><span>{x.descrizione} <span className="muted">· {euro(x.imponibile)} + IVA {x.iva_pct}%</span></span><span>{euro((Number(x.imponibile) || 0) + (Number(x.iva) || 0))}</span></div>)}
                <div className="row tot"><span style={{ color: "var(--ink)" }}>Totale <span className="muted">· imponibile {euro(b.imponibile)} + IVA {euro(b.iva)}</span></span><span>{euro(b.totale)}</span></div>
                {(b.avvisi || []).map((x, k) => <div key={k} className="hint" style={{ color: "var(--warn)" }}>⚠ {x}</div>)}
                <button className="btn" style={{ marginTop: 6, marginRight: 6 }} onClick={() => stampaFattura(b, r.cod_reservation)}>Anteprima fattura</button>
                {b.fic_numero ? <div className="hint">Su Fatture in Cloud: {b.fic_numero}</div>
                  : b.stato === "bozza" && <button className="btn" style={{ marginTop: 6 }} disabled={!!lavBoz} onClick={() => creaProforma(b)}>{lavBoz === b.id ? "Creo…" : "Crea proforma su Fatture in Cloud"}</button>}
                </>}
              </div>)
              : <div className="muted">Nessuna bozza ancora.</div>}
          </div>
        </div>
      </aside>
    </>
  );
}


/* Ricevuta del proprietario all'ospite (gestioni): la emette il proprietario, non Valente.
   Importo = pagato dall'ospite − fattura Valente. Valente trattiene la cedolare come sostituto d'imposta e bonifica il netto. */
const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function stampaRicevuta(b, cod) {
  const e = b.emittente || {}, o = b.intestatario || {}, d = b.dati || {}, riga = (b.righe || [])[0] || {};
  const oggi = new Date().toLocaleDateString("it-IT");
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Ricevuta ${esc(cod)}</title><style>
    body{font-family:Georgia,serif;color:#222;max-width:720px;margin:40px auto;padding:0 24px;font-size:14px;line-height:1.5}
    h1{font-size:20px;letter-spacing:.5px;margin:0 0 4px}.m{color:#666;font-size:12px}.box{display:flex;gap:24px;margin:28px 0}
    .box>div{flex:1;border:1px solid #ccc;border-radius:6px;padding:12px}.box b{display:block;font-size:11px;text-transform:uppercase;color:#888;margin-bottom:4px}
    table{width:100%;border-collapse:collapse;margin-top:8px}td{padding:10px 6px;border-bottom:1px solid #ddd}td.n{text-align:right;white-space:nowrap}
    .tot td{font-weight:bold;border-bottom:2px solid #222}.nota{font-size:12px;color:#555;margin-top:24px}.bollo{float:right;width:110px;height:90px;border:1px dashed #aaa;font-size:11px;color:#aaa;text-align:center;padding-top:30px;box-sizing:border-box}
    .firma{margin-top:60px;text-align:right}@media print{button{display:none}}</style></head><body>
    ${Number(b.totale) > 77.47 ? '<div class="bollo">marca da bollo<br>€ 2,00</div>' : ""}
    <h1>RICEVUTA PER LOCAZIONE BREVE</h1><div class="m">n. ${esc(cod)} del ${oggi}</div>
    <div class="box"><div><b>Locatore (proprietario)</b>${esc(e.denominazione)}<br>${e.codice_fiscale ? "C.F. " + esc(e.codice_fiscale) + "<br>" : ""}${esc([e.indirizzo, e.citta].filter(Boolean).join(", "))}</div>
    <div><b>Conduttore (ospite)</b>${esc(o.denominazione)}<br>${o.codice_fiscale ? "C.F. " + esc(o.codice_fiscale) + "<br>" : ""}${o.partita_iva ? "P.IVA " + esc(o.partita_iva) + "<br>" : ""}${esc([o.indirizzo, o.cap, o.citta, o.nazione && o.nazione !== "IT" ? o.nazione : ""].filter(Boolean).join(", "))}</div></div>
    <table><tr><td>${esc(riga.descrizione)}</td><td class="n">€ ${Number(b.totale).toFixed(2).replace(".", ",")}</td></tr>
    <tr class="tot"><td>Totale ricevuto</td><td class="n">€ ${Number(b.totale).toFixed(2).replace(".", ",")}</td></tr></table>
    <div class="nota">Operazione esclusa dal campo di applicazione dell'IVA: corrispettivo di locazione breve.<br>
    Sul corrispettivo Valente Living SRL, intermediario incaricato dell'incasso, opera la ritenuta del ${esc(d.cedolare_pct ?? 21)}% a titolo di cedolare secca in qualità di sostituto d'imposta (art. 4, D.L. 50/2017).</div>
    <div class="firma">Firma del locatore<br><br>______________________________</div>
    <p><button onclick="print()">Stampa / salva PDF</button></p></body></html>`);
  w.document.close();
}
/* Anteprima della fattura elettronica di Valente (dalla bozza): solo per vederla, non ha valore fiscale. */
function stampaFattura(b, cod) {
  const o = b.intestatario || {}, f = (n) => "€ " + (Number(n) || 0).toFixed(2).replace(".", ",");
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Fattura ${esc(cod)}</title><style>
    body{font-family:Georgia,serif;color:#222;max-width:760px;margin:40px auto;padding:0 24px;font-size:14px;line-height:1.5}
    h1{font-size:20px;margin:0 0 4px}.m{color:#666;font-size:12px}.box{display:flex;gap:24px;margin:28px 0}
    .box>div{flex:1;border:1px solid #ccc;border-radius:6px;padding:12px}.box b{display:block;font-size:11px;text-transform:uppercase;color:#888;margin-bottom:4px}
    table{width:100%;border-collapse:collapse}th{text-align:left;font-size:11px;text-transform:uppercase;color:#888;border-bottom:2px solid #222;padding:6px}
    td{padding:9px 6px;border-bottom:1px solid #ddd}.n{text-align:right;white-space:nowrap}.tot td{font-weight:bold;border-bottom:2px solid #222}
    .ant{background:#fff4d6;border:1px solid #e6c35c;padding:8px 12px;border-radius:6px;font-size:12px;margin-bottom:20px}@media print{button{display:none}}</style></head><body>
    <div class="ant">ANTEPRIMA della bozza — la fattura vera si emette da Fatture in Cloud.</div>
    <h1>FATTURA</h1><div class="m">Prenotazione ${esc(cod)}${b.fic_numero ? " · proforma " + esc(b.fic_numero) : ""}</div>
    <div class="box"><div><b>Emittente</b>Valente Living SRL<br>Via di Valdibrana 175, 51100 Pistoia (PT)<br>P.IVA 02123860476</div>
    <div><b>Cliente</b>${esc(o.denominazione)}<br>${o.partita_iva ? "P.IVA " + esc(o.partita_iva) + "<br>" : ""}${o.codice_fiscale ? "C.F. " + esc(o.codice_fiscale) + "<br>" : ""}${esc([o.indirizzo, o.cap, o.citta, o.nazione && o.nazione !== "IT" ? o.nazione : ""].filter(Boolean).join(", "))}${o.codice_sdi ? "<br>SDI " + esc(o.codice_sdi) : ""}</div></div>
    <table><tr><th>Descrizione</th><th class="n">Imponibile</th><th class="n">IVA</th><th class="n">Totale</th></tr>
    ${(b.righe || []).map((x) => `<tr><td>${esc(x.descrizione)}</td><td class="n">${f(x.imponibile)}</td><td class="n">${x.natura_codice ? "esente " + esc(x.natura_codice) : esc(x.iva_pct) + "% · " + f(x.iva)}</td><td class="n">${f((Number(x.imponibile) || 0) + (Number(x.iva) || 0))}</td></tr>`).join("")}
    <tr class="tot"><td>Totale fattura</td><td class="n">${f(b.imponibile)}</td><td class="n">${f(b.iva)}</td><td class="n">${f(b.totale)}</td></tr></table>
    <p><button onclick="print()">Stampa / salva PDF</button></p></body></html>`);
  w.document.close();
}
function RicevutaProprietario({ b, cod, compatto }) {
  const d = b.dati || {};
  return <>
    <div className="row"><span>{(b.righe || [])[0]?.descrizione} <span className="muted">· fuori campo IVA</span></span><span>{euro(b.totale)}</span></div>
    {!compatto && <>
      <div className="row"><span>Cedolare {d.cedolare_pct ?? 21}% <span className="muted">· la versi tu all'Agenzia delle Entrate per conto del proprietario</span></span><span>− {euro(d.cedolare)}</span></div>
      <div className="row tot"><span style={{ color: "var(--ink)" }}>Netto da bonificare al proprietario</span><span>{euro(d.netto_proprietario)}</span></div>
      <div className="hint">Fattura Valente {euro(d.fattura_valente)} + ricevuta {euro(b.totale)} = pagato dall'ospite {euro(d.pagato_ospite)}{Number(d.tassa_soggiorno) > 0 ? ` (più ${euro(d.tassa_soggiorno)} di imposta di soggiorno)` : ""}.</div>
    </>}
    <button className="btn" style={{ marginTop: 6 }} onClick={() => stampaRicevuta(b, cod)}>Ricevuta in PDF</button>
  </>;
}

/* ───────────────────────────── Fatture del mese ─────────────────────────────
   Bozze di tutti i soggiorni conclusi del mese (gestioni e sublocazioni), da controllare e approvare.
   Dall'app si creano solo PROFORMA su Fatture in Cloud: niente fatture vere e niente SdI. */
const rpc = async (fn, args) => {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: intest({ "Content-Type": "application/json" }), body: JSON.stringify(args) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.message || `Errore ${r.status}`);
  return j;
};
const AVVISI_DATI = (a) => /dati dell'ospite|nome dell'ospite|indirizzo|codice fiscale|paese|città|CAP|partita IVA/i.test(a);
function messaggioDati(p) {
  const it = !p.lingua || String(p.lingua).toLowerCase().startsWith("it");
  return it
    ? `Ciao ${String(p.ospite || "").split(" ")[0]}, per emettere la fattura del soggiorno a ${p.appartamento} ci servono questi dati: nome e cognome (o ragione sociale), indirizzo completo con CAP e città, codice fiscale (o partita IVA). Grazie!`
    : `Hi ${String(p.ospite || "").split(" ")[0]}, to issue the invoice for your stay at ${p.appartamento} we need: full name (or company name), full address with postcode, city and country. Thank you!`;
}
function Fatture({ modello }) {
  const sub = modello === "sublocazione";
  const meseScorso = (() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7); })();
  const [mese, setMese] = useState(meseScorso);
  const [boz, setBoz] = useState(null);
  const [pren, setPren] = useState({});
  const [storni, setStorni] = useState([]);
  const [sel, setSel] = useState(new Set());
  const [lav, setLav] = useState("");
  const [msg, setMsg] = useState("");
  const [filtro, setFiltro] = useState("tutte");
  const [copiato, setCopiato] = useState(null);
  const [ricevute, setRicevute] = useState({});
  const tipo = sub ? "ospite_sublocazione" : "ospite_gestione";
  const carica = useCallback(async () => {
    const [b, st] = await Promise.all([
      leggiTutto("fat_bozze", `?select=*&tipo=eq.${tipo}&mese_rendiconto=eq.${mese}&order=creato_il`),
      leggi("v_fat_da_stornare", "?select=*"),
    ]);
    const ric = sub ? [] : await leggiTutto("fat_bozze", `?select=*&tipo=eq.ricevuta_proprietario&mese_rendiconto=eq.${mese}`);
    setRicevute(Object.fromEntries(ric.map((x) => [x.id_reservation, x])));
    const ids = b.map((x) => x.id_reservation);
    let pr = [];
    for (let i = 0; i < ids.length; i += 150) pr = pr.concat(await leggi("kross_prenotazioni", `?select=id_reservation,cod_reservation,ospite,email,telefono,lingua,appartamento,arrivo,partenza,canale&id_reservation=in.(${ids.slice(i, i + 150).join(",")})`));
    setPren(Object.fromEntries(pr.map((x) => [x.id_reservation, x]))); setBoz(b); setStorni(st); setSel(new Set());
  }, [tipo, mese, sub]);
  useEffect(() => { setBoz(null); carica(); }, [carica]);

  const prepara = async () => {
    setLav("prepara"); setMsg("");
    try { const n = await rpc("fat_prepara_mese", { p_mese: mese, p_modello: modello }); setMsg(`Preparate ${n} bozze per ${meseEsteso(mese)}.`); }
    catch (e) { setMsg("Errore: " + e.message); }
    setLav(""); carica();
  };
  const approva = async () => {
    const ok = (boz || []).filter((b) => sel.has(b.id) && b.stato === "bozza" && !(b.avvisi || []).length);
    if (!ok.length) { setMsg("Seleziona bozze senza avvisi."); return; }
    setLav("approva");
    for (let i = 0; i < ok.length; i += 100) await aggiorna("fat_bozze", `id=in.(${ok.slice(i, i + 100).map((b) => b.id).join(",")})&stato=eq.bozza`, { stato: "approvata", approvato_il: new Date().toISOString() });
    setLav(""); setMsg(`Approvate ${ok.length} bozze.`); carica();
  };
  const proforma = async () => {
    const lista = (boz || []).filter((b) => sel.has(b.id) && ["bozza", "approvata"].includes(b.stato) && !b.fic_id);
    if (!lista.length) { setMsg("Seleziona le bozze da mandare su Fatture in Cloud."); return; }
    if (lista.length > 5 && !window.confirm(`Creo ${lista.length} proforma su Fatture in Cloud?`)) return;
    let ok = 0, ko = [];
    for (const b of lista) {
      setLav(`proforma ${ok + ko.length + 1}/${lista.length}`);
      const x = await fetch(`/.netlify/functions/fic`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessione()}` }, body: JSON.stringify({ azione: "proforma", id: b.id }) });
      const j = await x.json().catch(() => ({}));
      if (j.ok) ok++; else ko.push(`${b.intestatario?.denominazione || b.id_reservation}: ${j.errore || x.status}`);
    }
    setLav(""); setMsg(`Proforma create: ${ok}.${ko.length ? " Non riuscite: " + ko.join(" · ") : ""}`); carica();
  };
  const scarta = async (b) => {
    if (!window.confirm(`Scartare la bozza di ${b.intestatario?.denominazione || b.id_reservation}? Non va a nessuno: si potrà rifare.`)) return;
    await fetch(`${SUPABASE_URL}/rest/v1/fat_bozze?id=eq.${b.id}&stato=in.(bozza,errore)`, { method: "DELETE", headers: intest() }); carica();
  };
  const rifai = async (b) => { setLav(b.id); try { await rpc("fat_crea_bozza", { p_id: b.id_reservation }); } catch (e) { setMsg("Errore: " + e.message); } setLav(""); carica(); };

  if (!boz) return <Vuoto t="Carico le fatture…" />;
  const pulite = boz.filter((b) => !(b.avvisi || []).length);
  const conDati = boz.filter((b) => (b.avvisi || []).some(AVVISI_DATI));
  const vis = boz.filter((b) => filtro === "tutte" || (filtro === "pronte" ? !(b.avvisi || []).length : filtro === "avvisi" ? (b.avvisi || []).length : b.stato !== "bozza"));
  const tot = boz.reduce((t, b) => t + (Number(b.totale) || 0), 0);
  const tutteSel = vis.length && vis.every((b) => sel.has(b.id));
  const mesi = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 1 - i); return d.toISOString().slice(0, 7); });

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="note info"><Ico n="doc" />Da qui si preparano le bozze e si creano <b>proforma</b> su Fatture in Cloud. Le fatture vere e l'invio allo SdI restano a te, su Fatture in Cloud.</div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <select value={mese} onChange={(e) => setMese(e.target.value)} style={{ width: 200 }}>{mesi.map((m) => <option key={m} value={m}>{meseEsteso(m)}</option>)}</select>
        <button className="btn pri" disabled={!!lav} onClick={prepara}>{lav === "prepara" ? "Preparo…" : `Prepara le fatture di ${meseEsteso(mese).toLowerCase()}`}</button>
        <span className="muted">Solo soggiorni conclusi, con check-in nel mese. Le bozze già approvate o su Fatture in Cloud non si toccano.</span>
      </div>
      {msg && <div className="note"><Ico n="check" />{msg}</div>}
      <div className="kpis">
        {!sub && <Kpi t="Pagato dagli ospiti" v={euro(Object.values(ricevute).reduce((t, x) => t + (Number(x.dati?.pagato_ospite) || 0), 0))} n="soggiorni del mese" />}
        <Kpi info="Le fatture di Valente agli ospiti: commissione del portale, pulizie e nostra provvigione, con IVA. Totale del mese." t="Fatture elettroniche" v={euro(tot)} n={`${boz.length} fatture di Valente`} />
        {!sub && <Kpi info="Le ricevute che il proprietario fa all'ospite per il resto dell'importo, cedolare compresa. Noi versiamo la cedolare per lui e gli bonifichiamo il netto." t="Ricevute proprietari" v={euro(Object.values(ricevute).reduce((t, x) => t + (Number(x.totale) || 0), 0))} n={`${Object.keys(ricevute).length} ricevute`} />}
        <Kpi info="Fatture senza nessun avviso: si possono approvare e mandare su Fatture in Cloud. Le altre hanno qualcosa da sistemare, scritto in arancione nella riga." t="Pronte" v={pulite.length} n={`da sistemare: ${boz.length - pulite.length}`} tono={pulite.length ? "ok" : undefined} />
        <Kpi info="Fatture a cui mancano dati dell'ospite (indirizzo, codice fiscale, paese…). Sotto trovi il messaggio già pronto da mandargli in chat." t="Dati ospite mancanti" v={conDati.length} n="vedi sotto" tono={conDati.length ? "warn" : "ok"} />
      </div>
      <div className="card" style={{ overflow: "hidden" }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", padding: 14, borderBottom: "1px solid var(--line)" }}>
          <div className="seg">{[["tutte", "Tutte"], ["pronte", "Pronte"], ["avvisi", "Con avvisi"], ["fatte", "Approvate / su FiC"]].map(([k, t]) => <button key={k} className={filtro === k ? "on" : ""} onClick={() => setFiltro(k)}>{t}</button>)}</div>
          <span style={{ flex: 1 }} />
          <span className="muted">{sel.size} selezionate</span>
          <button className="btn" disabled={!!lav || !sel.size} onClick={approva}>{lav === "approva" ? "Approvo…" : "Approva"}</button>
          <button className="btn pri" disabled={!!lav || !sel.size} onClick={proforma}>{lav.startsWith("proforma") ? lav : "Crea proforma su Fatture in Cloud"}</button>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="tab-fatture">
            <thead><tr>
              <th style={{ width: 30 }}><input type="checkbox" checked={!!tutteSel} onChange={() => setSel(tutteSel ? new Set() : new Set(vis.map((b) => b.id)))} /></th>
              <th>Ospite</th><th>Soggiorno</th>
              <th className="num">Fattura elettronica<div className="th-sub">Valente · con IVA</div></th>
              {!sub && <th className="num">Ricevuta proprietario<div className="th-sub">fuori campo IVA</div></th>}
              {!sub && <th className="num">Pagato dall'ospite<div className="th-sub">fattura + ricevuta</div></th>}
              <th>Stato</th><th className="num">Documenti</th>
            </tr></thead>
            <tbody>
              {vis.map((b) => { const p = pren[b.id_reservation] || {}; const rc = ricevute[b.id_reservation];
                const av = [...(b.avvisi || []), ...((rc?.avvisi || []).filter((a) => /proprietario|tornano/.test(a)))];
                const pagato = rc?.dati?.pagato_ospite != null ? Number(rc.dati.pagato_ospite) : null;
                const torna = pagato != null && Math.abs((Number(b.totale) || 0) + (Number(rc.totale) || 0) - pagato) < 0.03;
                const fatta = !["bozza", "errore"].includes(b.stato);
                return (
                <tr key={b.id} style={{ cursor: "default" }}>
                  <td><input type="checkbox" checked={sel.has(b.id)} onChange={() => { const n = new Set(sel); n.has(b.id) ? n.delete(b.id) : n.add(b.id); setSel(n); }} /></td>
                  <td style={{ whiteSpace: "normal", minWidth: 150 }}><div className="cifra-n">{b.intestatario?.denominazione || "—"}</div><div className="cifra-s">{[b.intestatario?.citta, b.intestatario?.nazione].filter(Boolean).join(" · ") || "dati mancanti"}</div></td>
                  <td style={{ whiteSpace: "normal", minWidth: 160 }}><div className="cifra-n" style={{ fontWeight: 500 }}>{p.appartamento || "—"}</div><div className="cifra-s">{dataBreve(p.arrivo)} – {dataBreve(p.partenza)} · {p.cod_reservation}</div></td>
                  <td className="num"><div className="cifra">{euro(b.totale)}</div><div className="cifra-s">{euro(b.imponibile)} + IVA {euro(b.iva)}</div></td>
                  {!sub && <td className="num">{rc ? <><div className="cifra">{euro(rc.totale)}</div><div className="cifra-s">netto {euro(rc.dati?.netto_proprietario)} · ced. {euro(rc.dati?.cedolare)}</div></> : <div className="cifra muted">—</div>}</td>}
                  {!sub && <td className="num">{pagato != null ? <><div className="cifra">{euro(pagato)}</div><div className="cifra-s" style={{ color: torna ? "var(--ok)" : "var(--err)", fontWeight: 600 }}>{torna ? "✓ torna" : "✗ non torna"}</div></> : <div className="cifra muted">—</div>}</td>}
                  <td style={{ whiteSpace: "normal", minWidth: 200 }}>
                    <span className={"pill " + (fatta ? "acc" : av.length ? "warn" : "ok")}>{b.stato === "su_fic" ? `su Fatture in Cloud${b.fic_numero ? " · " + b.fic_numero : ""}` : fatta ? b.stato : av.length ? `${av.length} da sistemare` : "pronta"}</span>
                    {av.map((a, k) => <div key={k} style={{ color: "var(--warn)", fontSize: 11.5, marginTop: 3 }}>⚠ {a}</div>)}
                  </td>
                  <td className="num" style={{ whiteSpace: "nowrap" }}>
                    <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                      <button className="btn btn-xs" onClick={() => stampaFattura(b, p.cod_reservation)}>Fattura</button>
                      {rc && <button className="btn btn-xs" onClick={() => stampaRicevuta(rc, p.cod_reservation)}>Ricevuta</button>}
                    </div>
                    {!fatta && <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", marginTop: 6 }}>
                      <button className="btn btn-xs" disabled={!!lav} onClick={() => rifai(b)}>{lav === b.id ? "…" : "Rifai"}</button>
                      <button className="btn btn-xs" style={{ color: "var(--err)" }} onClick={() => scarta(b)}>Scarta</button>
                    </div>}
                  </td>
                </tr>); })}
            </tbody>
          </table>
          {!boz.length && <Vuoto t={`Nessuna bozza per ${meseEsteso(mese).toLowerCase()}: premi «Prepara le fatture».`} />}
        </div>
      </div>
      {conDati.length > 0 && <div className="card" style={{ overflow: "hidden" }}>
        <div className="sec"><h2>Dati dell'ospite mancanti</h2><div className="sub">Il messaggio è pronto: copialo e mandalo all'ospite dalla chat della prenotazione. Quando l'ospite compila il check-in su Kross, premi «Rifai».</div></div>
        <table><tbody>{conDati.map((b) => { const p = pren[b.id_reservation] || {}; const m = messaggioDati(p); return (
          <tr key={b.id} style={{ cursor: "default" }}>
            <td><div style={{ fontWeight: 500 }}>{p.ospite}</div><div className="muted">{p.appartamento} · {p.cod_reservation} · {String(p.canale || "").toLowerCase()}</div><div className="muted" style={{ color: "var(--warn)" }}>{(b.avvisi || []).filter(AVVISI_DATI).join(", ")}</div></td>
            <td style={{ whiteSpace: "normal", maxWidth: 460 }} className="muted">{m}</td>
            <td className="num"><button className="btn" onClick={() => { navigator.clipboard?.writeText(m); setCopiato(b.id); setTimeout(() => setCopiato(null), 1500); }}>{copiato === b.id ? "Copiato ✓" : "Copia messaggio"}</button></td>
          </tr>); })}</tbody></table>
      </div>}
      <div className="card" style={{ overflow: "hidden" }}>
        <div className="sec"><h2>Note di credito da fare</h2><div className="sub">Prenotazioni già fatturate (o su Fatture in Cloud) che poi sono state cancellate o hanno cambiato importo.</div></div>
        {storni.length ? <table><thead><tr><th>Ospite</th><th>Motivo</th><th className="num">Fatturato</th><th className="num">Importo ora</th><th>Documento</th></tr></thead><tbody>
          {storni.map((x) => <tr key={x.id} style={{ cursor: "default" }}><td>{x.ospite}<div className="muted">{x.cod_reservation}</div></td><td><span className="pill warn">{x.motivo}</span></td><td className="num">{euro(x.importo_prenotazione)}</td><td className="num">{x.annullata ? "—" : euro(x.importo_attuale)}</td><td>{x.fic_numero || x.stato}</td></tr>)}
        </tbody></table> : <Vuoto t="Nessuna: tutto in ordine." />}
      </div>
    </div>
  );
}


/* ───────────────────────────── Controlli ─────────────────────────────
   Le cose da sistemare, il confronto con i conti di Kross e l'imposta di soggiorno per comune. */
function Controlli({ modello, vai }) {
  const [d, setD] = useState(null);
  const [appSel, setAppSel] = useState(null);
  const [anno, setAnno] = useState(new Date().getFullYear());
  useEffect(() => { (async () => {
    const da = (() => { const x = new Date(); x.setMonth(x.getMonth() - 3); x.setDate(1); return x.toISOString().slice(0, 10); })();
    const oggi = new Date().toISOString().slice(0, 10);
    const [regole, app, conf, imp, bozAvv, bon, storni, sett] = await Promise.all([
      leggi("fat_regole", "?select=id_room_type,modello,confermata,costo_pulizia,pulizie_dipendente,pulizie_proprietario_diretto,commissione"),
      leggi("kross_appartamenti", "?select=id_room_type,nome_kross,tipo_gestione"),
      leggiTutto("v_fat_confronto_kross", `?select=*&arrivo=gte.${da}&arrivo=lte.${oggi}&order=arrivo.desc`),
      leggi("v_fat_imposta_comune", "?select=*"),
      conta("fat_bozze", "&stato=eq.bozza&avvisi=neq.{}"),
      conta("v_fin_movimenti_da_abbinare"),
      conta("v_fat_da_stornare"),
      leggi("v_fat_da_sistemare", "?select=*"),
    ]);
    setD({ regole, app, conf, imp, bozAvv, bon, storni, sett });
  })(); }, []);
  if (!d) return <Vuoto t="Preparo i controlli…" />;
  const nome = Object.fromEntries(d.app.map((a) => [a.id_room_type, a.nome_kross]));
  const mieReg = d.regole.filter((r) => (r.modello || "gestione") === modello && nome[r.id_room_type] && !/eliminare/i.test(nome[r.id_room_type]));
  const nonConf = mieReg.filter((r) => !r.confermata);
  const senzaPul = mieReg.filter((r) => !r.pulizie_dipendente && !r.pulizie_proprietario_diretto && r.costo_pulizia == null);
  const senzaProv = modello === "gestione" ? mieReg.filter((r) => r.commissione == null) : [];
  const todo = [
    [nonConf.length, "appartamenti con la regola non confermata", "appartamenti", nonConf.map((r) => nome[r.id_room_type])],
    [senzaPul.length, "appartamenti senza costo pulizia", "appartamenti", senzaPul.map((r) => nome[r.id_room_type])],
    [senzaProv.length, "appartamenti senza provvigione", "appartamenti", senzaProv.map((r) => nome[r.id_room_type])],
    [d.bozAvv || 0, "bozze di fattura con avvisi", "fatture", []],
    [d.storni || 0, "note di credito da fare", "fatture", []],
    [d.bon || 0, "bonifici Finom non abbinati", "cassa", []],
  ];
  const perApp = Object.values(d.conf.reduce((m, r) => {
    const k = r.id_room_type; m[k] = m[k] || { id: k, nome: r.nome_kross, n: 0, ok: 0, app: 0, kross: 0, righe: [] };
    const x = m[k]; x.n++; if (Math.abs(Number(r.differenza)) <= 0.05) x.ok++; x.app += Number(r.quota_app) || 0; x.kross += Number(r.quota_kross) || 0; x.righe.push(r); return m;
  }, {})).sort((a, b) => Math.abs(b.app - b.kross) - Math.abs(a.app - a.kross));
  const totOk = perApp.reduce((t, x) => t + x.ok, 0), totN = perApp.reduce((t, x) => t + x.n, 0);
  const sel = perApp.find((x) => x.id === appSel);
  const anni = [...new Set(d.imp.map((x) => x.anno))].sort().reverse();
  const imp = d.imp.filter((x) => x.anno === anno && Number(x.imposta) > 0);
  const comuni = [...new Set(imp.map((x) => x.comune))].sort((a, b) => a.localeCompare(b, "it"));
  const cella = (c, t) => imp.find((x) => x.comune === c && x.trimestre === t);
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="card" style={{ overflow: "hidden" }}>
        <div className="sec"><h2>Lista della settimana</h2><div className="sub">Tutto quello che è rimasto indietro, con chi se ne occupa. Ogni lunedì mattina arriva anche come riepilogo.</div></div>
        {(d.sett || []).map((x, k) => (
          <div key={k} className="aitem" onClick={() => vai(x.dove)} style={{ alignItems: "center" }}>
            <span className={"pill " + (x.numero ? "warn" : "ok")} style={{ minWidth: 34, justifyContent: "center" }}>{x.numero}</span>
            <div style={{ flex: 1 }}>{x.voce}{x.importo != null && x.numero > 0 && <span className="muted"> · {euro(x.importo)}</span>}</div>
            <span className="pill">{x.chi}</span>
          </div>))}
      </div>
      <div className="card" style={{ overflow: "hidden" }}>
        <div className="sec"><h2>Cose da sistemare</h2><div className="sub">Il riepilogo di quello che blocca o sporca la fatturazione. Clicca per andare a sistemarlo.</div></div>
        {todo.map(([n, t, dove, nomi], k) => (
          <div key={k} className="aitem" onClick={() => vai(dove)} style={{ alignItems: "flex-start" }}>
            <span className={"pill " + (n ? "warn" : "ok")} style={{ minWidth: 34, justifyContent: "center" }}>{n}</span>
            <div style={{ flex: 1 }}><div>{t}</div>{n > 0 && nomi.length > 0 && <div className="muted" style={{ fontSize: 11.5 }}>{nomi.slice(0, 12).join(" · ")}{nomi.length > 12 ? ` e altri ${nomi.length - 12}` : ""}</div>}</div>
          </div>))}
      </div>
      {modello === "gestione" && <div className="card" style={{ overflow: "hidden" }}>
        <div className="sec"><h2>Quota proprietario: app e Kross a confronto</h2>
          <div className="sub">Ultimi 3 mesi, soggiorni già iniziati. {totOk} prenotazioni su {totN} uguali al centesimo. Le differenze vengono quasi sempre da pulizie, quote fisse o addebiti messi a mano in Kross.</div></div>
        <table><thead><tr><th>Appartamento</th><th className="num">Uguali</th><th className="num">Quota app</th><th className="num">Quota Kross</th><th className="num">Differenza</th></tr></thead><tbody>
          {perApp.map((x) => <tr key={x.id} className={appSel === x.id ? "sel" : ""} onClick={() => setAppSel(appSel === x.id ? null : x.id)}>
            <td>{x.nome}</td><td className="num"><span className={"pill " + (x.ok === x.n ? "ok" : "warn")}>{x.ok}/{x.n}</span></td>
            <td className="num">{euro(x.app)}</td><td className="num">{euro(x.kross)}</td><td className="num" style={{ fontWeight: 600, color: Math.abs(x.app - x.kross) > 1 ? "var(--warn)" : undefined }}>{euro(x.app - x.kross)}</td></tr>)}
        </tbody></table>
        {sel && <div className="sec" style={{ background: "#FAFAFB" }}>
          <h2 style={{ marginBottom: 8 }}>{sel.nome}: prenotazione per prenotazione</h2>
          <table style={{ fontSize: 12.5 }}><thead><tr><th>Ospite</th><th className="num">Base app</th><th className="num">Base Kross</th><th className="num">Provv. app</th><th className="num">Provv. Kross</th><th className="num">Quota app</th><th className="num">Quota Kross</th><th className="num">Diff.</th></tr></thead><tbody>
            {sel.righe.map((r) => <tr key={r.id_reservation} style={{ cursor: "default" }}><td>{r.ospite}<div className="muted">{r.cod_reservation} · {dataBreve(r.arrivo)}</div></td>
              <td className="num">{euro(r.base_app)}</td><td className="num">{euro(r.base_kross)}</td><td className="num">{euro(r.prov_app)}</td><td className="num">{euro(r.prov_kross)}</td>
              <td className="num">{euro(r.quota_app)}</td><td className="num">{euro(r.quota_kross)}</td><td className="num" style={{ color: Math.abs(r.differenza) > 0.05 ? "var(--warn)" : "#15803D", fontWeight: 600 }}>{euro(r.differenza)}</td></tr>)}
          </tbody></table>
        </div>}
      </div>}
      <div className="card" style={{ overflow: "hidden" }}>
        <div className="sec" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <div><h2>Imposta di soggiorno per comune</h2><div className="sub">Quanto hanno pagato gli ospiti, per trimestre di check-in. Tutti gli appartamenti, gestioni e sublocazioni.</div></div>
          <select value={anno} onChange={(e) => setAnno(Number(e.target.value))} style={{ width: 110 }}>{anni.map((a) => <option key={a} value={a}>{a}</option>)}</select>
        </div>
        <table><thead><tr><th>Comune</th>{[1, 2, 3, 4].map((t) => <th key={t} className="num">{t}° trimestre</th>)}<th className="num">Anno</th></tr></thead><tbody>
          {comuni.map((c) => <tr key={c} style={{ cursor: "default" }}><td>{c}</td>{[1, 2, 3, 4].map((t) => { const x = cella(c, t); return <td key={t} className="num">{x ? <>{euro(x.imposta)}<div className="muted" style={{ fontSize: 11 }}>{x.prenotazioni} pren.</div></> : "—"}</td>; })}
            <td className="num" style={{ fontWeight: 600 }}>{euro(imp.filter((x) => x.comune === c).reduce((t, x) => t + Number(x.imposta), 0))}</td></tr>)}
          <tr className="tot" style={{ cursor: "default" }}><td style={{ fontWeight: 650 }}>Totale</td>{[1, 2, 3, 4].map((t) => <td key={t} className="num" style={{ fontWeight: 650 }}>{euro(imp.filter((x) => x.trimestre === t).reduce((s2, x) => s2 + Number(x.imposta), 0))}</td>)}<td className="num" style={{ fontWeight: 650 }}>{euro(imp.reduce((s2, x) => s2 + Number(x.imposta), 0))}</td></tr>
        </tbody></table>
        <div className="sec hint">Sono gli importi che risultano su Kross: per la dichiarazione conta quanto incassato davvero (esenti e ospiti che non hanno pagato si controllano sul portale del Comune).</div>
      </div>
    </div>
  );
}

/* ───────────────────────────── Aggiungi / collega appartamenti ─────────────────────────────
   Un appartamento nasce nel CRM come "proprietà" (con proprietario, PM, agente). Quando esiste anche
   su Kross si collega: da lì arrivano le prenotazioni e si impostano i criteri di fatturazione. */

async function inserisci(tabella, corpo) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${tabella}`, {
    method: "POST", headers: intest({ "Content-Type": "application/json", Prefer: "return=representation" }), body: JSON.stringify(corpo),
  });
  const d = await r.json().catch(() => null);
  return r.ok && Array.isArray(d) ? d[0] : null;
}
async function collegaKross(idRoom, proprietaId, modello, commissione) {
  const ok = await aggiorna("kross_appartamenti", `id_room_type=eq.${idRoom}`, { proprieta_id: proprietaId });
  if (!ok) return false;
  const corpo = { id_room_type: Number(idRoom), modello, aggiornato_il: new Date().toISOString() };
  if (commissione !== "" && commissione != null) corpo.commissione = Number(commissione);
  return inserisciOAggiorna("fat_regole", corpo, "id_room_type");
}

function NuovoAppartamento({ modello, team, owners, krossLiberi, chiudi, creato }) {
  const [d, setD] = useState({ nome: "", indirizzo: "", citta: "", provincia: "", modello, stato: "da avviare", commissione: modello === "sublocazione" ? "0" : "",
    ownSel: "", ownNome: "", ownCognome: "", ownCf: "", ownEmail: "", ownTel: "", gestore: "", agente: "", kross: "" });
  const [err, setErr] = useState(""); const [lav, setLav] = useState(false);
  const s = (k, v) => setD((x) => ({ ...x, [k]: v }));
  const nuovoOwn = d.ownSel === "__nuovo";

  const scegliKross = (id) => {
    s("kross", id);
    const k = krossLiberi.find((x) => String(x.id_room_type) === String(id));
    if (k) setD((x) => ({ ...x, kross: id, nome: x.nome || k.nome_kross.trim(), indirizzo: x.indirizzo || k.indirizzo || "", citta: x.citta || k.citta || "", provincia: x.provincia || k.provincia || "" }));
  };

  const salva = async () => {
    if (!d.nome.trim()) { setErr("Scrivi il nome dell'appartamento."); return; }
    if (nuovoOwn && !d.ownNome.trim() && !d.ownCognome.trim()) { setErr("Scrivi almeno nome o cognome del proprietario."); return; }
    setLav(true); setErr("");
    let proprietarioId = d.ownSel && !nuovoOwn ? d.ownSel : null;
    if (nuovoOwn) {
      const o = await inserisci("proprietari", { nome: d.ownNome.trim() || null, cognome: d.ownCognome.trim() || null, codice_fiscale: d.ownCf.trim() || null,
        email: d.ownEmail.trim() || null, telefono: d.ownTel.trim() || null });
      if (!o) { setErr("Non sono riuscito a creare il proprietario."); setLav(false); return; }
      proprietarioId = o.id;
    }
    const p = await inserisci("proprieta", { nome: d.nome.trim(), indirizzo: d.indirizzo.trim() || null, citta: d.citta.trim() || null, provincia: d.provincia.trim() || null,
      tipo_contratto: d.modello, stato: d.stato, commissione: d.commissione === "" ? null : Number(d.commissione), proprietario_id: proprietarioId,
      gestore_interno: d.gestore || null, agente: d.agente || null, nome_kross: d.kross ? (krossLiberi.find((k) => String(k.id_room_type) === String(d.kross))?.nome_kross || null) : null });
    if (!p) { setErr("Non sono riuscito a creare l'appartamento."); setLav(false); return; }
    if (d.kross && !(await collegaKross(d.kross, p.id, d.modello, d.commissione))) { setErr("Appartamento creato, ma il collegamento a Kross non è riuscito: riprova dalla sua scheda."); setLav(false); creato(); return; }
    setLav(false); creato(d.kross ? `k${d.kross}` : `p${p.id}`);
  };

  return (
    <>
      <div className="drawer-bg" onClick={chiudi} />
      <aside className="drawer" style={{ width: "min(640px,100vw)" }}>
        <div style={{ padding: "20px 22px", borderBottom: "1px solid var(--line)", display: "flex", justifyContent: "space-between", gap: 12 }}>
          <div><h2 style={{ fontSize: 18 }}>Nuovo appartamento</h2><div className="sub">Si crea anche nel CRM, tra le Proprietà.</div></div>
          <button className="btn" onClick={chiudi} aria-label="Chiudi" style={{ padding: 7, height: 34 }}><Ico n="x" /></button>
        </div>
        <div style={{ overflow: "auto", flex: 1 }}>
          <div className="sec">
            <h2 style={{ marginBottom: 12 }}>Kross</h2>
            <Campo l="È già su Kross?" h={krossLiberi.length ? "Qui compaiono solo gli appartamenti di Kross non ancora collegati." : "Tutti gli appartamenti di Kross sono già collegati."}>
              <select value={d.kross} onChange={(e) => scegliKross(e.target.value)}>
                <option value="">No, non ancora</option>
                {krossLiberi.map((k) => <option key={k.id_room_type} value={k.id_room_type}>Sì: {k.nome_kross.trim()}{k.citta ? ` · ${k.citta}` : ""}</option>)}
              </select>
            </Campo>
          </div>
          <div className="sec">
            <h2 style={{ marginBottom: 12 }}>Appartamento</h2>
            <div className="grid2">
              <Campo l="Nome"><input value={d.nome} onChange={(e) => s("nome", e.target.value)} placeholder="es. Lucca Via Fillungo" /></Campo>
              <Campo l="Modello"><select value={d.modello} onChange={(e) => s("modello", e.target.value)}><option value="gestione">Gestione per conto terzi</option><option value="sublocazione">Sublocazione</option></select></Campo>
              <Campo l="Indirizzo"><input value={d.indirizzo} onChange={(e) => s("indirizzo", e.target.value)} /></Campo>
              <Campo l="Città"><input value={d.citta} onChange={(e) => s("citta", e.target.value)} /></Campo>
              <Campo l="Provincia"><input value={d.provincia} onChange={(e) => s("provincia", e.target.value)} placeholder="es. LU" /></Campo>
              <Campo l="Stato"><select value={d.stato} onChange={(e) => s("stato", e.target.value)}>{["da avviare", "mandato firmato", "in lancio", "attivo"].map((x) => <option key={x} value={x}>{x}</option>)}</select></Campo>
              {d.modello !== "sublocazione" && <Campo l="Commissione (%)"><input type="number" step="0.01" value={d.commissione} onChange={(e) => s("commissione", e.target.value)} placeholder="es. 20" /></Campo>}
            </div>
          </div>
          <div className="sec">
            <h2 style={{ marginBottom: 12 }}>{d.modello === "sublocazione" ? "Proprietario (locatore)" : "Proprietario"}</h2>
            <Campo l="Proprietario">
              <select value={d.ownSel} onChange={(e) => s("ownSel", e.target.value)}>
                <option value="">Da indicare dopo</option>
                <option value="__nuovo">+ Nuovo proprietario</option>
                {owners.map((o) => <option key={o.id} value={o.id}>{nomeOwn(o) || "(senza nome)"}{o.citta ? ` · ${o.citta}` : ""}</option>)}
              </select>
            </Campo>
            {nuovoOwn && (
              <div className="grid2" style={{ marginTop: 12 }}>
                <Campo l="Nome"><input value={d.ownNome} onChange={(e) => s("ownNome", e.target.value)} /></Campo>
                <Campo l="Cognome"><input value={d.ownCognome} onChange={(e) => s("ownCognome", e.target.value)} /></Campo>
                <Campo l="Codice fiscale / P.IVA"><input value={d.ownCf} onChange={(e) => s("ownCf", e.target.value)} /></Campo>
                <Campo l="Email"><input value={d.ownEmail} onChange={(e) => s("ownEmail", e.target.value)} /></Campo>
                <Campo l="Telefono"><input value={d.ownTel} onChange={(e) => s("ownTel", e.target.value)} /></Campo>
              </div>
            )}
          </div>
          <div className="sec">
            <h2 style={{ marginBottom: 12 }}>Chi lo segue</h2>
            <div className="grid2">
              <Campo l="Property manager"><SceltaPersona v={d.gestore} onChange={(v) => s("gestore", v || "")} team={team} ph="Nessuno" /></Campo>
              <Campo l="Agente"><SceltaPersona v={d.agente} onChange={(v) => s("agente", v || "")} team={team} ph="Nessun agente" /></Campo>
            </div>
          </div>
        </div>
        <div style={{ padding: "14px 22px", borderTop: "1px solid var(--line)", display: "flex", gap: 10, alignItems: "center", justifyContent: "flex-end" }}>
          {err && <span style={{ color: "var(--err)", fontSize: 12.5, marginRight: "auto" }}>{err}</span>}
          <button className="btn" onClick={chiudi}>Annulla</button>
          <button className="btn pri" onClick={salva} disabled={lav}>{lav ? "Creo…" : "Crea appartamento"}</button>
        </div>
      </aside>
    </>
  );
}

/* Scheda di un appartamento che esiste nel CRM ma non ancora su Kross. */
function SchedaSoloCrm({ a, krossLiberi, salvato }) {
  const [k, setK] = useState(""); const [msg, setMsg] = useState(null);
  const collega = async () => {
    const ok = await collegaKross(k, a.prop.id, a.prop.tipo_contratto || "gestione", a.prop.commissione);
    setMsg(ok ? ["ok", "Collegato a Kross."] : ["err", "Collegamento non riuscito."]);
    if (ok) salvato(`k${k}`);
  };
  return (
    <div className="card" style={{ overflow: "hidden" }}>
      <div style={{ padding: "18px 22px", borderBottom: "1px solid var(--line)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}><h2 style={{ fontSize: 17 }}>{a.prop.nome}</h2><span className="pill">Non ancora su Kross</span></div>
        <div className="sub">{[a.prop.indirizzo, a.prop.citta].filter(Boolean).join(", ") || "Indirizzo non inserito"} · {a.prop.stato || "—"}</div>
      </div>
      <div className="sec">
        <h2 style={{ marginBottom: 6 }}>Persone</h2>
        <div className="row"><span>Proprietario</span><span>{nomeOwn(a.own) || "—"}</span></div>
        <div className="row"><span>Property manager</span><span>{a.prop.gestore_interno || "—"}</span></div>
        <div className="row"><span>Agente</span><span>{a.prop.agente || "—"}</span></div>
        <div className="row"><span>Commissione</span><span>{a.prop.commissione != null ? `${a.prop.commissione}%` : "—"}</span></div>
      </div>
      <div className="sec">
        <h2 style={{ marginBottom: 4 }}>Collega a Kross</h2>
        <div className="sub" style={{ marginBottom: 12 }}>Quando l'appartamento è stato creato su Kross, collegalo qui: arrivano le prenotazioni e si impostano i criteri di fatturazione.</div>
        {krossLiberi.length ? (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <select value={k} onChange={(e) => setK(e.target.value)} style={{ flex: "1 1 260px" }}>
              <option value="">Scegli l'appartamento di Kross…</option>
              {krossLiberi.map((x) => <option key={x.id_room_type} value={x.id_room_type}>{x.nome_kross.trim()}{x.citta ? ` · ${x.citta}` : ""}</option>)}
            </select>
            <button className="btn pri" disabled={!k} onClick={collega}>Collega</button>
          </div>
        ) : <div className="muted">Su Kross non ci sono appartamenti liberi da collegare: prima va creato lì.</div>}
        {msg && <div className="hint" style={{ color: msg[0] === "ok" ? "var(--ok)" : "var(--err)" }}>{msg[1]}</div>}
      </div>
    </div>
  );
}

/* ───────────────────────────── Appartamenti (criteri) ───────────────────────────── */

/* Anagrafica: appartamenti Kross + proprietà CRM (agente, property manager) + proprietario + regola. */
async function caricaAnagrafica() {
  const [k0, r, pr, ow, co] = await Promise.all([
    leggi("kross_appartamenti", "?select=id_room_type,nome_kross,citta,provincia,indirizzo,cin,tipo_gestione,proprieta_id&order=nome_kross"),
    leggi("fat_regole", "?select=*"),
    leggi("proprieta", "?select=id,nome,agente,gestore_interno,proprietario_id,indirizzo,citta,stato,tipo_contratto,commissione&order=nome"),
    leggi("proprietari", "?select=id,nome,cognome,codice_fiscale,email,telefono,pec,indirizzo,citta"),
    leggi("collaboratori", "?select=nome,ruolo,attivo&order=nome"),
  ]);
  const k = k0.filter((a) => !/eliminare/i.test(a.nome_kross || ""));   // tipologie Kross da buttare
  const reg = Object.fromEntries(r.map((x) => [x.id_room_type, x]));
  const prop = Object.fromEntries(pr.map((x) => [x.id, x]));
  const own = Object.fromEntries(ow.map((x) => [x.id, x]));
  const app = k.map((a) => {
    const p = prop[a.proprieta_id] || null;
    return { ...a, regola: reg[a.id_room_type] || null, prop: p, own: p ? own[p.proprietario_id] || null : null };
  });
  const team = co.filter((c) => c.attivo !== false).map((c) => ({ nome: String(c.nome || "").trim(), ruolo: c.ruolo || "" })).filter((c) => c.nome);
  const collegate = new Set(k.map((a) => a.proprieta_id).filter(Boolean));
  /* Appartamenti del CRM non ancora su Kross (esclusi quelli chiusi o solo in trattativa). */
  const soloCrm = pr.filter((p) => !collegate.has(p.id) && !["inattivo", "in trattativa"].includes(String(p.stato || "").toLowerCase()))
    .map((p) => ({ soloCrm: true, id_room_type: null, nome_kross: p.nome, citta: p.citta, indirizzo: p.indirizzo, tipo_gestione: p.tipo_contratto || "gestione", prop: p, own: own[p.proprietario_id] || null, regola: null }));
  const krossLiberi = k.filter((a) => !a.proprieta_id || !prop[a.proprieta_id]);
  return { app, team, soloCrm, krossLiberi, owners: ow };
}
const nomeOwn = (o) => (o ? [o.nome, o.cognome].filter(Boolean).join(" ") : "");

const DEFAULT_REGOLA = {
  modello: "gestione", commissione: null, commissione_iva_inclusa: true, commissione_mandato: null, commissione_mandato_iva_inclusa: true, base_calcolo: "alloggio_meno_ota",
  addebita_ota_al_proprietario: true, addebita_pulizie_al_proprietario: true, sostituto_imposta: true, cedolare_pct: 21,
  chi_fattura_ospite: "valente", iva_alloggio: null, pulizie_iva_inclusa: true, attiva_fatturazione: false, confermata: false, note: null, agente_pct: null, pm_pct: null, base_meno_pulizie: false, costo_pulizia: null, pulizie_dipendente: false, pulizie_proprietario_diretto: false, biancheria_costo: null, biancheria_a_carico: "valente", biancheria_regola: "soggiorno", biancheria_fornitore: null, pulizie_fornitore: null, fattura_quando: "partenza", fattura_righe: "separate", fattura_descrizione: null, iva_pulizie: null, iva_extra: null,
};
const statoRegola = (r) => (r.attiva_fatturazione ? ["ok", "Attiva"] : r.confermata ? ["acc", "Confermata"] : ["warn", "Da confermare"]);
const triVal = (v) => (v === null || v === undefined ? "" : String(v));
const triOut = (s) => (s === "" ? null : s === "true");

function Appartamenti({ modello, apri }) {
  const [app, setApp] = useState(null);
  const [cerca, setCerca] = useState("");
  const [filtro, setFiltro] = useState("tutti");
  const [sel, setSel] = useState(null);
  const [team, setTeam] = useState([]);
  const [extra, setExtra] = useState({ soloCrm: [], krossLiberi: [], owners: [] });
  const [nuovo, setNuovo] = useState(false);

  const carica = useCallback(async (selezione) => {
    const { app: lista, team: t, soloCrm, krossLiberi, owners } = await caricaAnagrafica();
    setApp(lista); setTeam(t); setExtra({ soloCrm, krossLiberi, owners });
    if (typeof selezione === "string") setSel(selezione);
    return lista;
  }, []);
  const chiave = (a) => (a.soloCrm ? `p${a.prop.id}` : `k${a.id_room_type}`);
  useEffect(() => { carica(); }, [carica]);
  useEffect(() => { if (apri) setSel(`k${apri}`); }, [apri]);

  const elenco = useMemo(() => {
    const q = cerca.trim().toLowerCase();
    return [...(app || []), ...extra.soloCrm].filter((a) => {
      const r = a.regola || DEFAULT_REGOLA;
      if (a.soloCrm && filtro !== "tutti") return false;
      if ((a.regola?.modello || a.tipo_gestione || "gestione") !== modello) return false;
      if (filtro === "attivi" && !r.attiva_fatturazione) return false;
      if (filtro === "daconf" && r.confermata) return false;
      return !q || [a.nome_kross, a.citta, a.indirizzo, nomeOwn(a.own), a.prop?.agente, a.prop?.gestore_interno].some((x) => String(x || "").toLowerCase().includes(q));
    });
  }, [app, extra, cerca, filtro, modello]);

  const conti = useMemo(() => {
    const r = (app || []).filter((a) => (a.regola?.modello || a.tipo_gestione || "gestione") === modello).map((a) => a.regola || DEFAULT_REGOLA);
    return { tot: r.length, conf: r.filter((x) => x.confermata).length, att: r.filter((x) => x.attiva_fatturazione).length,
      aperti: r.filter((x) => x.sostituto_imposta === null || x.chi_fattura_ospite === null).length };
  }, [app, modello]);
  useEffect(() => { if (elenco.length && !elenco.some((a) => chiave(a) === sel)) setSel(chiave(elenco[0])); }, [elenco, sel]);

  if (!app) return <Vuoto t="Carico gli appartamenti da Kross…" />;
  const scelto = elenco.find((a) => chiave(a) === sel);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="kpis">
        <Kpi t={modello === "sublocazione" ? "Sublocazioni su Kross" : "Gestioni su Kross"} v={conti.tot} />
        <Kpi t="Regole confermate" v={`${conti.conf} / ${conti.tot}`} tono={conti.conf < conti.tot ? "warn" : "ok"} />
        <Kpi t="Fatturazione attiva" v={conti.att} />
        <Kpi t="Decisioni fiscali aperte" v={conti.aperti} n="sostituto d'imposta o chi fattura l'ospite" tono={conti.aperti ? "warn" : "ok"} />
      </div>
      <div className="split">
        <div className="card" style={{ overflow: "hidden" }}>
          <div style={{ padding: 12, borderBottom: "1px solid var(--line)", display: "grid", gap: 10 }}>
            <div style={{ display: "flex", gap: 8 }}>
              <Cerca v={cerca} set={setCerca} ph="Cerca appartamento, città, proprietario…" w={400} />
              <button className="btn pri" onClick={() => setNuovo(true)} title="Aggiungi appartamento" style={{ whiteSpace: "nowrap" }}>+ Aggiungi</button>
            </div>
            <div className="seg">
              {[["tutti", "Tutti"], ["daconf", "Da confermare"], ["attivi", "Attivi"]].map(([k, t]) => <button key={k} className={filtro === k ? "on" : ""} onClick={() => setFiltro(k)}>{t}</button>)}
            </div>
          </div>
          <div className="alist">
            {elenco.map((a) => {
              const [tono, eti] = a.soloCrm ? ["", "Non su Kross"] : !a.prop ? ["err", "Da collegare"] : statoRegola(a.regola || DEFAULT_REGOLA);
              return (
                <div key={chiave(a)} className={"aitem" + (sel === chiave(a) ? " on" : "")} onClick={() => setSel(chiave(a))}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.nome_kross}</div>
                    <div className="muted" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{[a.citta, nomeOwn(a.own)].filter(Boolean).join(" · ") || "—"}</div>
                  </div>
                  <span className={"pill " + tono}>{eti}</span>
                </div>
              );
            })}
            {elenco.length === 0 && <Vuoto t="Nessun appartamento." />}
          </div>
        </div>
        {!scelto ? <div className="card"><Vuoto t="Scegli un appartamento dall'elenco." /></div>
          : scelto.soloCrm ? <SchedaSoloCrm key={chiave(scelto)} a={scelto} krossLiberi={extra.krossLiberi} salvato={carica} />
          : <SchedaRegola key={chiave(scelto)} a={scelto} team={team} salvato={carica} proprietaLibere={extra.soloCrm} />}
      {nuovo && <NuovoAppartamento modello={modello} team={team} owners={extra.owners} krossLiberi={extra.krossLiberi} chiudi={() => setNuovo(false)} creato={(k) => { setNuovo(false); carica(k); }} />}
      </div>
    </div>
  );
}

const CAMPI_OWN = [["nome", "Nome"], ["cognome", "Cognome"], ["codice_fiscale", "Codice fiscale / P.IVA"], ["email", "Email"], ["telefono", "Telefono"], ["pec", "PEC"], ["indirizzo", "Indirizzo"], ["citta", "Città"]];

/* Quote fisse dell'appartamento: voci in più, con la loro regola di calcolo e chi le paga. */
const CALCOLI_VOCE = [["soggiorno", "Fisso a prenotazione"], ["notte", "A notte"], ["ospite", "A ospite"], ["mese", "Fisso al mese"], ["pct_alloggio", "% dell'alloggio"]];
function VociApp({ idRoom, sub }) {
  const [voci, setVoci] = useState(null);
  const [f, setF] = useState(null);
  const [err, setErr] = useState("");
  const carica = useCallback(() => leggi("fat_voci", `?id_room_type=eq.${idRoom}&select=*&order=id`).then(setVoci), [idRoom]);
  useEffect(() => { setF(null); carica(); }, [carica]);
  const vuota = { nome: "", importo: "", calcolo: "soggiorno", a_carico: sub ? "valente" : "proprietario", iva_pct: 22, dal: "", al: "", note: "" };
  const salva = async () => {
    const corpo = { id_room_type: idRoom, nome: f.nome.trim(), importo: Number(f.importo) || 0, calcolo: f.calcolo, a_carico: sub ? "valente" : f.a_carico, iva_pct: Number(f.iva_pct) || 0, dal: f.dal || null, al: f.al || null, note: f.note || null };
    if (!corpo.nome || !corpo.importo) { setErr("Servono nome e importo."); return; }
    const r = await fetch(`${SUPABASE_URL}/rest/v1/fat_voci${f.id ? `?id=eq.${f.id}` : ""}`, { method: f.id ? "PATCH" : "POST", headers: intest({ "Content-Type": "application/json", Prefer: "return=minimal" }), body: JSON.stringify(corpo) });
    if (r.ok) { setErr(""); setF(null); carica(); } else setErr("Salvataggio non riuscito.");
  };
  const elimina = async (v) => {
    if (!window.confirm(`Eliminare la quota «${v.nome}»?`)) return;
    const r = await fetch(`${SUPABASE_URL}/rest/v1/fat_voci?id=eq.${v.id}`, { method: "DELETE", headers: intest() });
    if (r.ok) carica(); else setErr("Eliminazione non riuscita.");
  };
  const desc = (v) => v.calcolo === "pct_alloggio" ? `${String(v.importo).replace(".", ",")}% dell'alloggio` : `${euro(v.importo)} + IVA ${v.iva_pct}% · ${(CALCOLI_VOCE.find(([k]) => k === v.calcolo) || [0, v.calcolo])[1].toLowerCase()}`;
  return (
    <div className="sec">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 10 }}>
        <div><h2>Quote fisse</h2><div className="sub">Voci in più per questo appartamento (kit cortesia, quota di gestione, manutenzione…). Si salvano subito, senza «Salva modifiche».</div></div>
        <button className="btn" onClick={() => setF({ ...vuota })}>+ Aggiungi quota</button>
      </div>
      {err && <div className="note warn" style={{ marginBottom: 10 }}><Ico n="warn" />{err}</div>}
      {(voci || []).map((v) => (
        <div key={v.id} className="row" style={{ alignItems: "center" }}>
          <span><b style={{ fontWeight: 550 }}>{v.nome}</b> <span className="muted">· {desc(v)} · paga {v.a_carico === "valente" ? "Valente" : "il proprietario"}{v.note ? ` · ${v.note}` : ""}</span></span>
          <span style={{ whiteSpace: "nowrap" }}><button className="btn" style={{ padding: "4px 10px" }} onClick={() => setF({ ...vuota, ...v, dal: v.dal || "", al: v.al || "", note: v.note || "" })}>Modifica</button>{" "}
            <button className="btn" style={{ padding: "4px 10px", color: "var(--err)" }} onClick={() => elimina(v)}>Elimina</button></span>
        </div>))}
      {voci && !voci.length && !f && <div className="muted">Nessuna quota fissa.</div>}
      {f && <div style={{ background: "#FAFAFB", border: "1px solid var(--line)", borderRadius: 10, padding: 14, marginTop: 10, display: "grid", gap: 12 }}>
        <div className="grid2">
          <Campo l="Nome della voce"><input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} placeholder="es. Kit cortesia" /></Campo>
          <Campo l="Come si calcola"><select value={f.calcolo} onChange={(e) => setF({ ...f, calcolo: e.target.value })}>{CALCOLI_VOCE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Campo>
          <Campo l={f.calcolo === "pct_alloggio" ? "Percentuale (%)" : "Importo (€ IVA esclusa)"}><input type="number" step="0.01" value={f.importo} onChange={(e) => setF({ ...f, importo: e.target.value })} /></Campo>
          <Campo l="IVA (%)"><input type="number" step="0.01" value={f.iva_pct} onChange={(e) => setF({ ...f, iva_pct: e.target.value })} /></Campo>
          {!sub && <Campo l="Chi la paga" h="Proprietario: si toglie dalla sua quota. Valente: è un nostro costo."><select value={f.a_carico} onChange={(e) => setF({ ...f, a_carico: e.target.value })}><option value="proprietario">Il proprietario</option><option value="valente">Valente</option></select></Campo>}
          <Campo l="Valida dal"><input type="date" value={f.dal} onChange={(e) => setF({ ...f, dal: e.target.value })} /></Campo>
          <Campo l="Valida fino al"><input type="date" value={f.al} onChange={(e) => setF({ ...f, al: e.target.value })} /></Campo>
          <Campo l="Note"><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Campo>
        </div>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}><button className="btn" onClick={() => setF(null)}>Annulla</button><button className="btn pri" onClick={salva}>Salva quota</button></div>
      </div>}
    </div>
  );
}

function SceltaPersona({ v, onChange, team, ph }) {
  const nomi = team.map((t) => t.nome);
  const fuori = v && !nomi.some((n) => n.toLowerCase() === String(v).trim().toLowerCase());
  return (
    <>
      <select value={v || ""} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">{ph}</option>
        {fuori && <option value={v}>{v} (non è nel team)</option>}
        {team.map((t) => <option key={t.nome} value={t.nome}>{t.nome}{t.ruolo ? ` · ${t.ruolo.trim()}` : ""}</option>)}
      </select>
      {fuori && <div className="hint" style={{ color: "var(--warn)" }}>Il nome non corrisponde a nessun collaboratore: sceglilo dall'elenco, così vede l'appartamento nel CRM.</div>}
    </>
  );
}

function SchedaRegola({ a, team, salvato, proprietaLibere = [] }) {
  const [propSel, setPropSel] = useState("");
  const iniziale = useMemo(() => ({ ...DEFAULT_REGOLA, ...(a.regola || {}), id_room_type: a.id_room_type }), [a]);
  const [b, setB] = useState(iniziale);
  const persIniz = useMemo(() => ({ agente: a.prop?.agente || null, gestore_interno: a.prop?.gestore_interno || null }), [a]);
  const [pers, setPers] = useState(persIniz);
  const ownIniz = useMemo(() => Object.fromEntries(CAMPI_OWN.map(([k]) => [k, a.own?.[k] || ""])), [a]);
  const [own, setOwn] = useState(ownIniz);
  const [msg, setMsg] = useState(null);
  const [lavoro, setLavoro] = useState(false);
  const set = (k, v) => { setB((x) => ({ ...x, [k]: v })); setMsg(null); };
  const [fornitori, setFornitori] = useState([]);
  useEffect(() => { leggi("fat_regole", "?select=pulizie_fornitore,biancheria_fornitore").then((x) => setFornitori([...new Set(["Valente", ...x.flatMap((r) => [r.pulizie_fornitore, r.biancheria_fornitore])].filter(Boolean))].sort())); }, []);
  const sub = b.modello === "sublocazione";
  const num = (v) => (v === "" || v == null ? null : Number(v));

  /* Affitto al proprietario (sublocazioni): sta in fat_costi, categoria «affitto», con lo storico per date. */
  const oggiMese = new Date().toISOString().slice(0, 7);
  const primoDelMese = `${oggiMese}-01`;
  const [affitti, setAffitti] = useState(null);
  const [aff, setAff] = useState({ importo: "", dal: primoDelMese, iniz: "" });
  const caricaAffitti = useCallback(async () => {
    const r = await leggi("fat_costi", `?id_room_type=eq.${a.id_room_type}&categoria=eq.affitto&select=*&order=dal.asc.nullsfirst`);
    setAffitti(r);
    const attivi = r.filter((c) => Number(c.importo_mensile) > 0 && attivoNelMese(c, oggiMese));
    const v = attivi.length ? String(attivi.reduce((x, c) => x + Number(c.importo_mensile), 0)) : "";
    setAff({ importo: v, dal: primoDelMese, iniz: v });
  }, [a.id_room_type, oggiMese, primoDelMese]);
  useEffect(() => { caricaAffitti(); }, [caricaAffitti]);
  const affModificato = sub && aff.importo !== aff.iniz;
  const modificato = JSON.stringify(b) !== JSON.stringify(iniziale) || JSON.stringify(pers) !== JSON.stringify(persIniz) || JSON.stringify(own) !== JSON.stringify(ownIniz) || affModificato;
  const salvaAffitto = async () => {
    const attivi = (affitti || []).filter((c) => Number(c.importo_mensile) > 0 && attivoNelMese(c, oggiMese));
    const dal = aff.dal || primoDelMese;
    const giornoPrima = new Date(new Date(dal + "T00:00:00").getTime() - 86400000).toISOString().slice(0, 10);
    for (const c of attivi) {
      const ok = c.dal && c.dal >= dal
        ? (await fetch(`${SUPABASE_URL}/rest/v1/fat_costi?id=eq.${c.id}`, { method: "DELETE", headers: intest() })).ok
        : await aggiorna("fat_costi", `id=eq.${c.id}`, { al: giornoPrima, aggiornato_il: new Date().toISOString() });
      if (!ok) return false;
    }
    if (aff.importo === "" || Number(aff.importo) <= 0) return true;
    const r = await fetch(`${SUPABASE_URL}/rest/v1/fat_costi`, {
      method: "POST", headers: intest({ "Content-Type": "application/json", Prefer: "return=minimal" }),
      body: JSON.stringify({ id_room_type: a.id_room_type, voce: `Affitto ${a.nome_kross.trim()}`, categoria: "affitto", importo_mensile: Number(aff.importo), dal: attivi.length || (affitti || []).length ? dal : null }),
    });
    return r.ok;
  };

  const salva = async () => {
    setLavoro(true);
    const corpo = {
      id_room_type: a.id_room_type, modello: b.modello, commissione: num(b.commissione), commissione_iva_inclusa: !!b.commissione_iva_inclusa,
      commissione_mandato: num(b.commissione_mandato), commissione_mandato_iva_inclusa: b.commissione_mandato_iva_inclusa !== false,
      base_calcolo: b.base_calcolo, addebita_ota_al_proprietario: true,
      addebita_pulizie_al_proprietario: true, sostituto_imposta: b.sostituto_imposta,
      cedolare_pct: num(b.cedolare_pct), chi_fattura_ospite: b.chi_fattura_ospite || null, iva_alloggio: num(b.iva_alloggio), fattura_quando: b.fattura_quando || "partenza", fattura_righe: b.fattura_righe || "separate", fattura_descrizione: String(b.fattura_descrizione || "").trim() || null, iva_pulizie: num(b.iva_pulizie), iva_extra: num(b.iva_extra),
      pulizie_iva_inclusa: !!b.pulizie_iva_inclusa, confermata: !!b.confermata, attiva_fatturazione: !!b.confermata && !!b.attiva_fatturazione,
      note: b.note || null, agente_pct: num(b.agente_pct), pm_pct: num(b.pm_pct), base_meno_pulizie: !!b.base_meno_pulizie, costo_pulizia: b.pulizie_dipendente ? null : num(b.costo_pulizia), pulizie_dipendente: !!b.pulizie_dipendente, pulizie_proprietario_diretto: b.modello !== "sublocazione" && !!b.pulizie_proprietario_diretto, biancheria_costo: b.biancheria_regola === "mese" ? null : num(b.biancheria_costo), biancheria_regola: b.biancheria_regola || "soggiorno", biancheria_fornitore: String(b.biancheria_fornitore || "").trim() || null, pulizie_fornitore: String(b.pulizie_fornitore || "").trim() || null, biancheria_a_carico: b.modello === "sublocazione" ? "valente" : (b.biancheria_a_carico || "valente"), aggiornato_il: new Date().toISOString(),
    };
    let ok = a.regola ? await aggiorna("fat_regole", `id_room_type=eq.${a.id_room_type}`, corpo) : await inserisciOAggiorna("fat_regole", corpo, "id_room_type");
    if (ok && a.prop && JSON.stringify(pers) !== JSON.stringify(persIniz)) ok = await aggiorna("proprieta", `id=eq.${a.prop.id}`, pers);
    if (ok && affModificato) { ok = await salvaAffitto(); if (ok) await caricaAffitti(); }
    if (ok && a.own && JSON.stringify(own) !== JSON.stringify(ownIniz)) ok = await aggiorna("proprietari", `id=eq.${a.own.id}`, Object.fromEntries(Object.entries(own).map(([k, v]) => [k, String(v).trim() || null])));
    setLavoro(false);
    if (ok) { setMsg(["ok", "Modifiche salvate"]); salvato(); }
    else setMsg(["err", "Salvataggio non riuscito. Controlla di aver fatto l'accesso."]);
  };

  const [tono, eti] = statoRegola(a.regola || DEFAULT_REGOLA);

  return (
    <div className="card" style={{ overflow: "hidden" }}>
      <div style={{ padding: "18px 22px", borderBottom: "1px solid var(--line)", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}><h2 style={{ fontSize: 17 }}>{a.nome_kross}</h2><span className={"pill " + tono}>{eti}</span></div>
          <div className="sub">{[a.indirizzo, a.citta, a.provincia].filter(Boolean).join(", ") || "Indirizzo non presente su Kross"}{a.cin ? ` · CIN ${a.cin}` : ""}</div>
        </div>
        <div className="muted">ID Kross {a.id_room_type}</div>
      </div>

      <div className="sec">
        <h2 style={{ marginBottom: 4 }}>{sub ? "Proprietario (locatore)" : "Proprietario"}</h2>
        <div className="sub" style={{ marginBottom: 14 }}>{sub ? "Chi ci affitta l'immobile." : "Intestatario della fattura delle provvigioni e destinatario del rendiconto."}</div>
        {!a.prop ? (
          <div style={{ display: "grid", gap: 10 }}>
            <div className="note warn"><Ico n="warn" />Questo appartamento di Kross non è collegato a nessuna proprietà del CRM: niente proprietario, agente né property manager.</div>
            {proprietaLibere.length > 0 && (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <select value={propSel} onChange={(e) => setPropSel(e.target.value)} style={{ flex: "1 1 260px" }}>
                  <option value="">Collega a una proprietà del CRM…</option>
                  {proprietaLibere.map((x) => <option key={x.prop.id} value={x.prop.id}>{x.prop.nome}{nomeOwn(x.own) ? ` · ${nomeOwn(x.own)}` : ""}</option>)}
                </select>
                <button className="btn pri" disabled={!propSel} onClick={async () => {
                  const ok = await aggiorna("kross_appartamenti", `id_room_type=eq.${a.id_room_type}`, { proprieta_id: propSel });
                  setMsg(ok ? ["ok", "Collegato"] : ["err", "Collegamento non riuscito."]); if (ok) salvato(`k${a.id_room_type}`);
                }}>Collega</button>
              </div>
            )}
            <div className="hint">Se non è nell'elenco, crealo con «+ Aggiungi» e scegli questo appartamento di Kross.</div>
          </div>
        ) : !a.own ? (
          <div className="note warn"><Ico n="warn" />La proprietà «{a.prop.nome}» non ha un proprietario collegato nel CRM.</div>
        ) : (
          <>
            <div className="grid2">
              {CAMPI_OWN.map(([k, l]) => <Campo key={k} l={l}><input value={own[k]} onChange={(e) => { const v = e.target.value; setOwn((x) => ({ ...x, [k]: v })); setMsg(null); }} /></Campo>)}
            </div>
            {(() => {
              const manca = [["codice_fiscale", "codice fiscale"], ["indirizzo", "indirizzo"], ["email", "email"]].filter(([k]) => !String(own[k]).trim()).map(([, l]) => l);
              return manca.length > 0 && <div className="hint" style={{ color: "var(--warn)" }}>Per fatturare servono anche: {manca.join(", ")}.</div>;
            })()}
          </>
        )}
      </div>

      <div className="sec">
        <h2 style={{ marginBottom: 14 }}>Chi segue l'appartamento</h2>
        {!a.prop ? <div className="muted">Disponibile dopo il collegamento alla proprietà nel CRM.</div> : (
          <div className="grid2">
            <Campo l="Property manager" h="Segue l'appartamento e lo vede nel CRM.">
              <SceltaPersona v={pers.gestore_interno} onChange={(v) => { setPers((x) => ({ ...x, gestore_interno: v })); setMsg(null); }} team={team} ph="Nessuno" />
            </Campo>
            <Campo l="Agente" h="Chi ha portato il mandato.">
              <SceltaPersona v={pers.agente} onChange={(v) => { setPers((x) => ({ ...x, agente: v })); setMsg(null); }} team={team} ph="Nessun agente" />
            </Campo>
            <Campo l="% property manager solo per questo appartamento" h="Vuoto = vale la % generale della persona (Costi e compensi).">
              <input type="number" step="0.01" value={b.pm_pct ?? ""} onChange={(e) => set("pm_pct", e.target.value)} placeholder="come da compenso" />
            </Campo>
            {!sub && pers.agente && (
              <Campo l="Quota dell'agente (% sulla provvigione netta)" h="Regola: sempre 20%. Vuoto = 20%. Metti 0 se l'agente sei tu.">
                <input type="number" step="0.01" value={b.agente_pct ?? ""} onChange={(e) => set("agente_pct", e.target.value)} placeholder="20" />
              </Campo>
            )}
          </div>
        )}
      </div>

      <div className="sec">
        <h2 style={{ marginBottom: 14 }}>{b.modello === "sublocazione" ? "Contratto" : "Contratto e commissione"}</h2>
        <div className="grid2">
          <Campo l="Modello"><select value={b.modello} onChange={(e) => set("modello", e.target.value)}><option value="gestione">Gestione per conto terzi</option><option value="sublocazione">Sublocazione</option></select></Campo>
          {sub && <>
            <Campo l="Affitto mensile al proprietario (€)" h={aff.iniz ? `Oggi: ${euro(Number(aff.iniz))} al mese.` : "Non ancora inserito."}>
              <input type="number" step="0.01" value={aff.importo} onChange={(e) => { const v = e.target.value; setAff((x) => ({ ...x, importo: v })); setMsg(null); }} placeholder="es. 1250" />
            </Campo>
            {aff.iniz !== "" && affModificato && (
              <Campo l="Il nuovo affitto vale dal" h="Il vecchio importo resta per i mesi prima: i margini passati non cambiano.">
                <input type="date" value={aff.dal} onChange={(e) => setAff((x) => ({ ...x, dal: e.target.value }))} />
              </Campo>
            )}
            {(affitti || []).length > 0 && (
              <div style={{ gridColumn: "1 / -1" }}>
                <label className="lab">Storico affitto</label>
                {(affitti || []).map((c) => (
                  <div className="row" key={c.id}><span>{c.voce}{c.note ? <span className="muted"> · {c.note}</span> : ""}</span>
                    <span>{euro(c.importo_mensile)} <span className="muted">{c.dal ? `dal ${dataIt(c.dal)}` : "da sempre"}{c.al ? ` al ${dataIt(c.al)}` : ""}</span></span></div>
                ))}
              </div>
            )}
          </>}
          {b.modello !== "sublocazione" && <>
          <Campo l="Provvigione scritta nel mandato (%)" h="Quella firmata dal proprietario. Serve solo da riferimento.">
            <input type="number" step="0.01" value={b.commissione_mandato ?? ""} onChange={(e) => set("commissione_mandato", e.target.value)} placeholder="es. 22" />
          </Campo>
          <Campo l="Nel mandato è"><SiNo v={b.commissione_mandato_iva_inclusa !== false} onChange={(x) => set("commissione_mandato_iva_inclusa", x)} si="IVA inclusa" no="+ IVA" /></Campo>
          <Campo l="Provvigione applicata da Valente Living (%)" h="Quella che usi davvero nei conti e nei rendiconti (anche scontata).">
            <input type="number" step="0.01" value={b.commissione ?? ""} onChange={(e) => set("commissione", e.target.value)} placeholder="es. 20" />
          </Campo>
          <Campo l="Quella applicata è"><SiNo v={b.commissione_iva_inclusa} onChange={(x) => set("commissione_iva_inclusa", x)} si="IVA inclusa" no="+ IVA" /></Campo>
          {(() => {
            const lordo = (v, inc) => (v === "" || v == null ? null : Number(v) * (inc === false ? 1.22 : 1));
            const m = lordo(b.commissione_mandato, b.commissione_mandato_iva_inclusa), ap = lordo(b.commissione, b.commissione_iva_inclusa);
            if (m == null || ap == null) return null;
            const d = Math.round((m - ap) * 100) / 100, f = (x) => String(Math.round(x * 100) / 100).replace(".", ",");
            return (
              <div className={"note " + (Math.abs(d) < 0.05 ? "" : d > 0 ? "warn" : "")} style={{ gridColumn: "1 / -1" }}>
                {Math.abs(d) < 0.05 ? `Applichi la provvigione del mandato (${f(m)}% IVA inclusa).`
                  : d > 0 ? `Sconto di ${f(d)} punti: mandato ${f(m)}%, applicata ${f(ap)}% (entrambe IVA inclusa).`
                  : `Attenzione: applichi ${f(ap)}%, più del mandato (${f(m)}%, IVA inclusa).`}
              </div>
            );
          })()}
          <Campo l="Base di calcolo" h={b.base_calcolo === "ospite_meno_ota_pulizie" ? "Al proprietario va: pagato dall'ospite − commissione OTA con IVA − costo pulizia con IVA − nostra provvigione con IVA. Serve il costo pulizia." : "Su cosa si applica la commissione."}>
            <select value={b.base_calcolo} onChange={(e) => set("base_calcolo", e.target.value)}>
              <option value="alloggio_meno_ota">Alloggio meno commissione OTA</option><option value="alloggio_lordo">Alloggio lordo</option><option value="lordo_ospite">Totale pagato dall'ospite</option><option value="ospite_meno_ota_pulizie">Pagato dall'ospite − OTA (+IVA) − pulizia (+IVA)</option>
            </select>
          </Campo>
          </>}
        </div>
      </div>

      <div className="sec">
        <h2 style={{ marginBottom: 4 }}>Pulizie</h2>
        <datalist id="fornitori-pulizie">{fornitori.map((f) => <option key={f} value={f} />)}</datalist>
        <div className="sub" style={{ marginBottom: 14 }}>Due cose diverse: quanto <b>paghiamo noi</b> l'impresa e quanto <b>paga l'ospite</b> come costo di pulizia sulla prenotazione.</div>
        {b.modello === "sublocazione" && <div className="note info" style={{ marginBottom: 14 }}>Sublocazione: costo pulizie e biancheria servono solo alla rendicontazione interna (margini). Non entrano in fattura: all'ospite si fattura tutto quello che ha pagato.</div>}
        <div className="grid2">
          <Campo l="Chi fa le pulizie">
            <select value={b.pulizie_dipendente ? "dip" : "imp"} onChange={(e) => set("pulizie_dipendente", e.target.value === "dip")}>
              <option value="imp">Un'impresa (si paga a pulizia)</option><option value="dip">Il nostro personale assunto</option>
            </select>
          </Campo>
          {!b.pulizie_dipendente && <Campo l="Costo dell'impresa per ogni pulizia (€ + IVA)" h={`Scrivi l'importo senza IVA: ${b.costo_pulizia ? `${euro(Number(b.costo_pulizia))} + IVA = ${euro(Number(b.costo_pulizia) * 1.22)}` : "es. 85 → 103,70 € con IVA"}. Sulla singola prenotazione si può cambiare.`}>
            <input type="number" step="0.01" value={b.costo_pulizia ?? ""} onChange={(e) => set("costo_pulizia", e.target.value)} placeholder="es. 85" />
          </Campo>}
          {b.pulizie_dipendente && <div style={{ gridColumn: "span 2" }} className="note info">Nessun costo a pulizia: il costo è lo stipendio, inserito in «Costi e compensi» e diviso sugli appartamenti che pulisce.</div>}
          {b.modello !== "sublocazione" && (
            <Campo l="Chi paga le pulizie" h={b.pulizie_proprietario_diretto ? "Le pulizie non passano da noi: niente costo per Valente e le pulizie pagate dall'ospite vanno al proprietario. In fattura solo il nostro servizio." : b.base_meno_pulizie ? "Paghiamo noi l'impresa e la rifatturiamo al proprietario: il costo con IVA si toglie dalla sua quota." : "Paghiamo noi l'impresa; le pulizie pagate dall'ospite restano a Valente."}>
              <select value={b.pulizie_proprietario_diretto ? "diretto" : b.base_meno_pulizie ? "rifattura" : "valente"} onChange={(e) => { const v = e.target.value; set("pulizie_proprietario_diretto", v === "diretto"); set("base_meno_pulizie", v === "rifattura"); }}>
                <option value="valente">Valente</option><option value="rifattura">Valente, e la rifattura al proprietario</option><option value="diretto">Il proprietario, da solo (fuori dai nostri conti)</option>
              </select>
            </Campo>
          )}
          {!b.pulizie_dipendente && !b.pulizie_proprietario_diretto && <Campo l="Ditta delle pulizie" h="Chi fa le pulizie qui (es. Federica). Serve per sapere a chi va il costo.">
            <input value={b.pulizie_fornitore ?? ""} onChange={(e) => set("pulizie_fornitore", e.target.value)} placeholder="es. Federica" list="fornitori-pulizie" />
          </Campo>}
          <Campo l="Biancheria fornita da" h="Lascia «Valente» se la biancheria è nostra; altrimenti scrivi la lavanderia o la ditta.">
            <input value={b.biancheria_fornitore ?? ""} onChange={(e) => set("biancheria_fornitore", e.target.value)} placeholder="Valente" list="fornitori-pulizie" />
          </Campo>
          <Campo l="Come si calcola la biancheria" h={b.biancheria_regola === "ospite" ? "Costo × numero di ospiti del soggiorno (es. 10 € × 5 ospiti = 50 €)." : b.biancheria_regola === "mese" ? "Ogni mese inserisci in «Costi» la fattura della lavanderia: si divide sui check-in del mese degli appartamenti scelti." : "Un costo fisso per ogni soggiorno."}>
            <select value={b.biancheria_regola || "soggiorno"} onChange={(e) => set("biancheria_regola", e.target.value)}>
              <option value="soggiorno">Fisso a soggiorno</option><option value="ospite">A ospite (× numero ospiti)</option><option value="mese">Fattura del mese divisa sui check-in</option>
            </select>
          </Campo>
          <Campo l="Chi paga la biancheria" h={!b.biancheria_costo && b.biancheria_regola !== "mese" ? "Lascia vuoto il costo se la biancheria non c'è o non la gestiamo noi." : b.biancheria_a_carico === "proprietario" ? "La paghiamo noi e la rifatturiamo al proprietario: si toglie dalla sua quota." : "La paghiamo noi ed è un costo di Valente."}>
            <select value={b.biancheria_a_carico || "valente"} onChange={(e) => set("biancheria_a_carico", e.target.value)}>
              <option value="valente">La paga Valente</option>{b.modello !== "sublocazione" && <option value="proprietario">Valente, e la rifattura al proprietario</option>}
            </select>
          </Campo>
          {b.biancheria_regola !== "mese" && <Campo l={b.biancheria_regola === "ospite" ? "Costo biancheria a ospite (€ + IVA)" : "Costo biancheria a soggiorno (€ + IVA)"} h={b.biancheria_costo ? `${euro(Number(b.biancheria_costo))} + IVA = ${euro(Number(b.biancheria_costo) * 1.22)}` : "vuoto = niente biancheria"}>
            <input type="number" step="0.01" value={b.biancheria_costo ?? ""} onChange={(e) => set("biancheria_costo", e.target.value)} placeholder={b.biancheria_regola === "ospite" ? "es. 10" : "es. 15"} />
          </Campo>}
          <Campo l="Le pulizie pagate dall'ospite comprendono l'IVA?" h="Serve solo a calcolare quanto resta a Valente senza IVA.">
            <SiNo v={b.pulizie_iva_inclusa} onChange={(x) => set("pulizie_iva_inclusa", x)} si="Sì, IVA compresa" no="No, IVA da aggiungere" />
          </Campo>
        </div>
      </div>

      <div className="sec">
        <h2 style={{ marginBottom: 14 }}>Aspetti fiscali</h2>
        <div className="grid2">
          {b.modello !== "sublocazione" && <>
          <Campo l="Facciamo da sostituto d'imposta" h="Da decidere con il commercialista.">
            <select value={triVal(b.sostituto_imposta)} onChange={(e) => set("sostituto_imposta", triOut(e.target.value))}><option value="">Da decidere</option><option value="true">Sì</option><option value="false">No</option></select>
          </Campo>
          <Campo l="Cedolare secca (%)"><input type="number" step="0.01" value={b.cedolare_pct ?? ""} onChange={(e) => set("cedolare_pct", e.target.value)} /></Campo>
          </>}
          <Campo l="IVA sull'alloggio (%)" h="Vuoto = valore generale delle impostazioni."><input type="number" step="0.01" value={b.iva_alloggio ?? ""} onChange={(e) => set("iva_alloggio", e.target.value)} /></Campo>
        </div>
      </div>

      <div className="sec">
        <h2 style={{ marginBottom: 14 }}>Fattura all'ospite</h2>
        <div className="grid2">
          <Campo l="Chi emette la fattura all'ospite" h="Da decidere con il commercialista.">
            <select value={b.chi_fattura_ospite ?? ""} onChange={(e) => set("chi_fattura_ospite", e.target.value || null)}>
              <option value="">Da decidere</option><option value="valente">Valente Living</option><option value="proprietario">Il proprietario</option><option value="non_emessa">Nessuna fattura</option>
            </select>
          </Campo>
          <Campo l="Quando si emette">
            <select value={b.fattura_quando || "partenza"} onChange={(e) => set("fattura_quando", e.target.value)}>
              <option value="partenza">Alla partenza</option><option value="arrivo">All'arrivo</option><option value="prenotazione">Alla prenotazione</option>
            </select>
          </Campo>
          <Campo l="Righe della fattura" h="Separate: alloggio, pulizie ed extra su righe diverse. Unica: tutto in una riga.">
            <select value={b.fattura_righe || "separate"} onChange={(e) => set("fattura_righe", e.target.value)}>
              <option value="separate">Righe separate</option><option value="unica">Una riga sola</option>
            </select>
          </Campo>
          <Campo l="Descrizione in fattura" h="Puoi usare {appartamento}, {arrivo}, {partenza}, {notti}, {ospite}. Vuoto = testo standard.">
            <input value={b.fattura_descrizione ?? ""} onChange={(e) => set("fattura_descrizione", e.target.value)} placeholder="Soggiorno presso {appartamento} dal {arrivo} al {partenza}" />
          </Campo>
          <Campo l="IVA sulle pulizie (%)" h="Vuoto = uguale all'alloggio."><input type="number" step="0.01" value={b.iva_pulizie ?? ""} onChange={(e) => set("iva_pulizie", e.target.value)} /></Campo>
          <Campo l="IVA sugli extra (%)" h="Vuoto = uguale all'alloggio."><input type="number" step="0.01" value={b.iva_extra ?? ""} onChange={(e) => set("iva_extra", e.target.value)} /></Campo>
          <Campo l="Note"><textarea rows={3} value={b.note || ""} onChange={(e) => set("note", e.target.value)} placeholder="Accordi particolari, eccezioni…" /></Campo>
        </div>
      </div>

      <VociApp idRoom={a.id_room_type} sub={b.modello === "sublocazione"} />

      <div style={{ padding: "16px 22px", background: "#FAFAFB", borderTop: "1px solid var(--line)", display: "flex", alignItems: "center", gap: 20, flexWrap: "wrap" }}>
        <label style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
          <input type="checkbox" checked={!!b.confermata} onChange={(e) => { const c = e.target.checked; setB((x) => ({ ...x, confermata: c, attiva_fatturazione: c ? x.attiva_fatturazione : false })); setMsg(null); }} /> Regola confermata
        </label>
        <label style={{ display: "flex", gap: 8, alignItems: "center", cursor: b.confermata ? "pointer" : "default", opacity: b.confermata ? 1 : .45 }}>
          <input type="checkbox" disabled={!b.confermata} checked={!!b.attiva_fatturazione && !!b.confermata} onChange={(e) => set("attiva_fatturazione", e.target.checked)} /> Fatturazione attiva
        </label>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 12 }}>
          {msg && <span style={{ fontSize: 12.5, color: msg[0] === "ok" ? "var(--ok)" : "var(--err)", display: "inline-flex", gap: 5, alignItems: "center" }}>{msg[0] === "ok" && <Ico n="check" s={14} />}{msg[1]}</span>}
          <button className="btn" disabled={!modificato || lavoro} onClick={() => { setB(iniziale); setPers(persIniz); setOwn(ownIniz); setMsg(null); }}>Annulla</button>
          <button className="btn pri" disabled={!modificato || lavoro} onClick={salva}>{lavoro ? "Salvo…" : "Salva modifiche"}</button>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────────── Impostazioni ───────────────────────────── */

const PARAMETRI = {
  modalita: ["Modalità", "«prova»: si preparano solo bozze, nulla parte verso Fatture in Cloud."],
  iva_ordinaria: ["IVA ordinaria (%)", "Aliquota standard su provvigioni e servizi."],
  iva_sublocazione: ["IVA sublocazione (%)", "Da confermare con il commercialista."],
  pulizie_iva_inclusa: ["Pulizie con IVA inclusa", "Le pulizie addebitate all'ospite sono già comprensive di IVA."],
  metodo_competenza: ["Competenza", "Il rendiconto va nel mese del check-in, per l'intera prenotazione."],
  fic_sezionale: ["Sezionale Fatture in Cloud", "Lo stabilisce il commercialista."],
  fic_company_id: ["ID azienda Fatture in Cloud", "Si compila al collegamento."],
};

function Impostazioni({ stato, sincronizza, lavoro, esitoSync }) {
  const [conf, setConf] = useState(null);
  const [num, setNum] = useState(null);
  useEffect(() => {
    leggi("fat_config", "?select=*&order=chiave").then(setConf);
    Promise.all([conta("fat_kross_billing"), conta("fat_bozze", "&stato=eq.bozza"), conta("fat_bozze", "&stato=eq.emessa"), conta("v_fat_prenotazione", "&avvisi=neq.{}")])
      .then(([b, bo, em, av]) => setNum({ billing: b, bozze: bo, emesse: em, avvisi: av }));
  }, []);
  const salvaConf = async (c, v) => {
    const ok = await aggiorna("fat_config", `chiave=eq.${encodeURIComponent(c)}`, { valore: v === "" ? null : v, aggiornato_il: new Date().toISOString() });
    if (ok) setConf((x) => x.map((r) => (r.chiave === c ? { ...r, valore: v === "" ? null : v } : r)));
    return ok;
  };
  const fic = conf?.find((c) => c.chiave === "fic_company_id")?.valore;
  const [ficStato, setFicStato] = useState(null);
  const [ficLav, setFicLav] = useState(false);
  const provaFic = async () => {
    setFicLav(true);
    try {
      const r = await fetch("/.netlify/functions/fic", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${sessione() || ""}` }, body: JSON.stringify({ azione: "stato" }) });
      const j = await r.json().catch(() => ({ ok: false, errore: "Risposta non valida" }));
      setFicStato(j);
      if (j.azienda && String(j.azienda.id) !== String(fic || "")) await salvaConf("fic_company_id", String(j.azienda.id));
    } catch { setFicStato({ ok: false, errore: "Collegamento non riuscito." }); }
    setFicLav(false);
  };

  return (
    <div style={{ display: "grid", gap: 16, maxWidth: 980 }}>
      <div className="kpis">
        <Kpi t="Dati di fatturazione letti" v={num?.billing ?? "…"} n="prenotazioni con dati da Kross" />
        <Kpi t="Bozze da approvare" v={num?.bozze ?? "…"} />
        <Kpi t="Fatture emesse" v={num?.emesse ?? "…"} />
        <Kpi t="Prenotazioni con avvisi" v={num?.avvisi ?? "…"} tono={num?.avvisi ? "warn" : undefined} />
      </div>

      <div className="card">
        <div className="sec" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <div>
            <h2>Sincronizzazione con Kross</h2>
            <div className="sub">Automatica una volta al giorno alle 6:20. Ultima: <b style={{ color: "var(--ink)" }}>{oraIt(stato?.ultimo_sync)}</b>{stato?.ultimo_esito ? ` · ${stato.ultimo_esito}` : ""}</div>
            {esitoSync && <div className="hint">{esitoSync}</div>}
          </div>
          <button className="btn pri" onClick={sincronizza} disabled={lavoro}><Ico n="sync" s={15} />{lavoro ? "Sincronizzo…" : "Sincronizza adesso"}</button>
        </div>
      </div>

      <div className="card">
        <div className="sec">
          <h2>Regole di fatturazione all'ospite</h2>
          <div className="sub" style={{ marginBottom: 10 }}>Le regole decise finora. Quelle con «da confermare» vanno chiuse col commercialista.</div>
          {[
            ["Sublocazione", "Fattura per tutto quello che ha pagato l'ospite: pernottamento al 10%, pulizie al 22%. Il costo pulizia serve solo per i nostri margini."],
            ["Gestione", "All'ospite fattura Valente Living: commissioni OTA, pulizie e provvigione. Valente fa da sostituto d'imposta su tutte le gestioni."],
            ["Imposta di soggiorno", "Sempre su una riga separata, IVA 0%, natura «Esclusa ex art. 15» (N1). Sta nel totale del documento ma non nell'imponibile e non è un nostro ricavo."],
            ["Importi", "Sempre sull'importo lordo pagato dall'ospite, non sul netto dopo le commissioni OTA."],
            ["Ospite straniero", "Codice destinatario XXXXXXX, niente codice fiscale italiano, CAP 00000 e provincia EE (il CAP vero resta nell'indirizzo), paese con la sigla ISO. Servono nome, indirizzo, città e paese. Azienda estera: serve il VAT number. Una copia PDF va mandata all'ospite per email."],
            ["Ospite italiano", "Privato: codice destinatario 0000000 e codice fiscale di 16 caratteri. Azienda: partita IVA di 11 cifre e codice SDI o PEC. Sempre indirizzo, CAP di 5 cifre e città."],
            ["Da confermare", "Nelle gestioni, ora che fattura Valente all'ospite: stesso schema di righe e imposta di soggiorno esclusa art. 15."],
          ].map(([k, v]) => <div className="row" key={k} style={{ alignItems: "flex-start", gap: 16 }}><span style={{ color: "var(--ink)", fontWeight: 600, minWidth: 150 }}>{k}</span><span style={{ textAlign: "left", flex: 1 }}>{v}</span></div>)}
        </div>
      </div>

      <div className="card">
        <div className="sec"><h2>Parametri generali</h2><div className="sub">Valgono per tutti gli appartamenti, salvo diversa regola sulla scheda.</div></div>
        {!conf ? <Vuoto t="…" /> : conf.map((c) => <Parametro key={c.chiave} c={c} salva={salvaConf} />)}
      </div>

      <div className="card">
        <div className="sec" style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
          <div>
            <h2>Fatture in Cloud</h2>
            <div className="sub">{ficStato?.azienda ? `Collegato a «${ficStato.azienda.nome}». Per ora solo lettura: l'invio allo SdI lo approvi sempre tu.` : fic ? `Collegato all'azienda ${fic}.` : "Non ancora collegato."}</div>
            {ficStato && !ficStato.ok && <div className="hint" style={{ color: "var(--warn)" }}>{ficStato.errore}</div>}
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <span className={"pill " + (ficStato?.collegato || fic ? "ok" : "warn")}>{ficStato?.collegato || fic ? "Collegato" : "Non collegato"}</span>
            <button className="btn" disabled={ficLav} onClick={provaFic}>{ficLav ? "Verifico…" : "Verifica collegamento"}</button>
          </div>
        </div>
        {ficStato?.ultime?.length > 0 && (
          <div className="sec">
            <label className="lab">Ultime fatture lette da Fatture in Cloud</label>
            {ficStato.ultime.map((f, i) => <div className="row" key={i}><span>{f.numero} · {dataIt(f.data)} · {f.cliente || "—"}</span><span>{euro(f.totale)}</span></div>)}
          </div>
        )}
      </div>
    </div>
  );
}

function Parametro({ c, salva }) {
  const [v, setV] = useState(c.valore ?? "");
  const [ok, setOk] = useState(null);
  const [nome, spiega] = PARAMETRI[c.chiave] || [c.chiave, c.nota || ""];
  return (
    <div style={{ display: "flex", gap: 16, alignItems: "center", padding: "14px 22px", borderTop: "1px solid var(--line2)", flexWrap: "wrap" }}>
      <div style={{ flex: "1 1 300px" }}><div style={{ fontWeight: 500 }}>{nome}</div><div className="muted">{spiega}</div></div>
      <input value={v} onChange={(e) => { setV(e.target.value); setOk(null); }} style={{ width: 200 }} placeholder="non impostato" />
      <button className="btn" style={{ minWidth: 86, justifyContent: "center" }} disabled={v === (c.valore ?? "")} onClick={async () => setOk(await salva(c.chiave, v))}>
        {ok === true ? <><Ico n="check" s={14} />Salvato</> : ok === false ? "Errore" : "Salva"}
      </button>
    </div>
  );
}

/* ───────────────────────────── Margini (conto economico per appartamento) ─────────────────────────────

   Per ogni appartamento, nel periodo scelto (prenotazioni per mese di check-in):
     Incasso ospiti − commissioni OTA = netto OTA
     Ricavo Valente: gestione = provvigione netta IVA; sublocazione = incasso al netto IVA alloggio − OTA
     − property manager (fisso ripartito sui suoi appartamenti + % sul ricavo)
     − agente (% sulla provvigione, solo gestione)
     − costi: quelli dell'appartamento (affitto, bollette, …) + quota dei costi generali (gestionale, …)
     = margine Valente  */

const CATEGORIE_COSTO = [["affitto", "Affitto"], ["bollette", "Bollette e utenze"], ["gestionale", "Gestionale e software"], ["pulizie", "Pulizie"], ["manutenzione", "Manutenzione"], ["personale", "Personale"], ["altro", "Altro"]];
const etiCat = (c) => ({ biancheria: "Biancheria", quote: "Quote fisse a carico di Valente" })[c] || (CATEGORIE_COSTO.find(([k]) => k === c) || [c, c])[1];
const mesiDi = (periodo) => (periodo.length === 4 ? Array.from({ length: 12 }, (_, i) => `${periodo}-${String(i + 1).padStart(2, "0")}`) : [periodo]);
const attivoNelMese = (c, m) => c.attivo !== false && (!c.dal || c.dal.slice(0, 7) <= m) && (!c.al || c.al.slice(0, 7) >= m);
const pct = (v) => (v == null || !isFinite(v) ? "—" : `${v.toFixed(1).replace(".", ",")}%`);

async function caricaEconomia() {
  const [pren, { app, team }, costi, compensi, conf, bollette] = await Promise.all([
    leggiTutto("v_fat_prenotazione", "?select=id_reservation,id_room_type,mese_rendiconto,totale_ospite,ota,pulizie,alloggio,notti,prov_netta,quota_proprietario_lorda,tipo_gestione,costo_pulizia,base_meno_pulizie,biancheria_netto,costo_pulizia_lordo,valente_reale_netto"),
    caricaAnagrafica(),
    leggi("fat_costi", "?select=*&order=categoria,voce"),
    leggi("fat_compensi", "?select=*&order=persona"),
    leggi("fat_config", "?select=chiave,valore"),
    leggi("fat_bollette", "?select=*"),
  ]);
  const cfg = Object.fromEntries(conf.map((c) => [c.chiave, c.valore]));
  return { pren, app, team, costi, compensi, bollette, ivaSub: Number(cfg.iva_sublocazione) || 0 };
}

function calcolaMargini(eco, periodo) {
  const mesi = mesiDi(periodo);
  const { pren, app, costi, compensi, bollette = [], ivaSub } = eco;
  const comp = Object.fromEntries(compensi.map((c) => [c.persona.toLowerCase(), c]));
  const pmDi = (a) => String(a.prop?.gestore_interno || "").trim();
  const seguiti = {};
  app.forEach((a) => { const p = pmDi(a).toLowerCase(); if (p) seguiti[p] = (seguiti[p] || 0) + 1; });
  const nApp = app.length || 1;

  const righe = app.map((a) => {
    const sub = (a.regola?.modello || a.tipo_gestione) === "sublocazione";
    const ivaAll = a.regola?.iva_alloggio != null ? Number(a.regola.iva_alloggio) : ivaSub;
    const mie = pren.filter((p) => p.id_room_type === a.id_room_type && mesi.includes(p.mese_rendiconto));
    const incasso = mie.reduce((s, p) => s + (Number(p.totale_ospite) || 0), 0);
    const ota = mie.reduce((s, p) => s + (Number(p.ota) || 0), 0);
    const proprietario = sub ? 0 : mie.reduce((s, p) => s + (Number(p.quota_proprietario_lorda) || 0), 0);
    const pm = pmDi(a), c = comp[pm.toLowerCase()];
    const pmGen = c?.pct_provvigione != null ? Number(c.pct_provvigione) : 0;
    const conti = mie.map((p) => contoPrenotazione({ ...p, tipo_gestione: sub ? "sublocazione" : "gestione" }, a, undefined, ivaSub, pctPmAllaData(c, p)));
    const ricavo = conti.reduce((x, k) => x + k.ricavo, 0);
    const pmPct = a.regola?.pm_pct != null ? Number(a.regola.pm_pct) : pmGen;
    const pmFisso = c?.fisso_mensile ? (Number(c.fisso_mensile) / (seguiti[pm.toLowerCase()] || 1)) * mesi.length : 0;
    const costoPm = pmFisso + conti.reduce((x, k) => x + k.pm, 0);
    const agPct = !sub && a.prop?.agente ? (a.regola?.agente_pct != null ? Number(a.regola.agente_pct) : 20) : 0;
    const costoAg = conti.reduce((x, k) => x + k.agente, 0);
    const pulizieCosto = conti.reduce((x, k) => x + (k.aCaricoProprietario ? 0 : (k.pulizia || 0)), 0);
    const senzaCostoPul = conti.filter((k) => k.pulizia == null && !k.aCaricoProprietario).length;
    const biancheria = conti.reduce((x, k) => x + (k.biancheriaNoi || 0), 0);
    const quoteFisse = conti.reduce((x, k) => x + (k.vociValente || 0), 0);
    const pulInc = conti.reduce((x, k) => x + (k.pulizieNoi || 0), 0);
    const provv = sub ? 0 : ricavo - pulInc;
    const pmVar = conti.reduce((x, k) => x + k.pm, 0);

    const perCat = {}, perDir = {}, perGen = {};
    const metti = (dove, cat, v) => { perCat[cat] = (perCat[cat] || 0) + v; dove[cat] = (dove[cat] || 0) + v; };
    mesi.forEach((m) => costi.forEach((k) => {
      if (!attivoNelMese(k, m)) return;
      let v = 0, dir = false;
      if (k.id_room_type === a.id_room_type) { v = Number(k.importo_mensile) || 0; dir = true; }
      else if (k.id_room_type == null && (k.ripartisci_su || []).length) v = k.ripartisci_su.includes(a.id_room_type) ? (Number(k.importo_mensile) || 0) / k.ripartisci_su.length : 0;
      else if (k.id_room_type == null) v = (Number(k.importo_mensile) || 0) / nApp;
      if (v) metti(dir ? perDir : perGen, k.categoria, v);
    }));
    const cp = Number(a.regola?.costo_pulizia) || 0;
    if (pulizieCosto) metti(perDir, "pulizie", pulizieCosto);
    if (biancheria) metti(perDir, "biancheria", biancheria);
    if (quoteFisse) metti(perDir, "quote", quoteFisse);
    bollette.forEach((b) => {
      const ids = b.id_room_types || [];
      if (!ids.includes(a.id_room_type)) return;
      const v = mesi.reduce((s, m) => s + quotaBollettaNelMese(b, m), 0) / ids.length;
      if (v) metti(perDir, "bollette", v);
    });
    const costiTot = Object.values(perCat).reduce((s, v) => s + v, 0);
    const margine = ricavo - costoPm - costoAg - costiTot;
    return {
      a, sub, n: mie.length, incasso, ota, netto: incasso - ota, proprietario, ricavo, provv, pulInc, pmVar, perDir, perGen, pm, pmPct, pmFisso, costoPm,
      agente: a.prop?.agente || null, agPct, agPctMancante: false, costoAg,
      perCat, costiTot, margine, margPct: ricavo > 0 ? (margine / ricavo) * 100 : null, ivaAll, costoPulizia: cp, senzaCostoPul,
    };
  });
  return righe;
}

/* Statistiche per appartamento, come il report di Kross, con il confronto tra pulizie pagate dagli ospiti e quanto ci costano. */
const KIT_BIANCHERIA = 15;
function Statistiche({ modello }) {
  const [eco, setEco] = useState(null);
  const [pulSingole, setPulSingole] = useState({});
  const anno = String(new Date().getFullYear());
  const [periodo, setPeriodo] = useState(anno);
  const [ordine, setOrdine] = useState("costoPul");
  useEffect(() => {
    caricaEconomia().then(setEco);
    leggiTutto("fat_pulizie", "?select=id_reservation,costo").then((x) => setPulSingole(Object.fromEntries(x.map((p) => [p.id_reservation, Number(p.costo)]))));
  }, []);
  const periodi = useMemo(() => {
    const ms = [...new Set((eco?.pren || []).map((p) => p.mese_rendiconto).filter(Boolean))].sort().reverse();
    return { anni: [...new Set([anno, ...ms.map((m) => m.slice(0, 4))])].sort().reverse(), ms };
  }, [eco, anno]);

  const righe = useMemo(() => {
    if (!eco) return [];
    const mesi = mesiDi(periodo);
    const sub = modello === "sublocazione";
    const giorni = mesi.reduce((t, m) => { const [y, mm] = m.split("-").map(Number); return t + new Date(y, mm, 0).getDate(); }, 0);
    const personale = eco.costi.filter((k) => k.categoria === "personale" && (k.ripartisci_su || []).length);
    // prenotazioni per appartamento e mese, per dividere lo stipendio in base alle pulizie fatte
    const nPer = {};
    eco.pren.forEach((p) => { if (mesi.includes(p.mese_rendiconto)) { const k = `${p.id_room_type}|${p.mese_rendiconto}`; nPer[k] = (nPer[k] || 0) + 1; } });
    return eco.app.filter((a) => ((a.regola?.modello || a.tipo_gestione || "gestione") === "sublocazione") === sub && !chiusoApp(a)).map((a) => {
      const reg = a.regola || {};
      const ivaAll = reg.iva_alloggio != null ? Number(reg.iva_alloggio) : eco.ivaSub;
      const mie = eco.pren.filter((p) => p.id_room_type === a.id_room_type && mesi.includes(p.mese_rendiconto));
      const notti = mie.reduce((t, p) => t + (Number(p.notti) || 0), 0);
      const room = mie.reduce((t, p) => t + (Number(p.alloggio) || 0), 0);
      const extra = mie.reduce((t, p) => t + (Number(p.pulizie) || 0), 0);
      const extraNetto = extra / (1 + (sub ? ivaAll : 22) / 100);
      let costoPul = 0, senzaCosto = 0, extraCon = 0;
      const netto = (p) => (Number(p.pulizie) || 0) / (1 + (sub ? ivaAll : 22) / 100);
      if (reg.pulizie_dipendente) {
        mesi.forEach((m) => {
          const qui = nPer[`${a.id_room_type}|${m}`] || 0;
          if (!qui) return;
          const stip = personale.filter((k) => k.ripartisci_su.includes(a.id_room_type) && attivoNelMese(k, m));
          if (!stip.length) { senzaCosto += qui; return; }
          stip.forEach((k) => {
            const tot = k.ripartisci_su.reduce((t, id) => t + (nPer[`${id}|${m}`] || 0), 0) || 1;
            costoPul += (Number(k.importo_mensile) || 0) * qui / tot;
          });
          costoPul += qui * (reg.biancheria_costo != null ? Number(reg.biancheria_costo) : KIT_BIANCHERIA);
          mie.filter((p) => p.mese_rendiconto === m).forEach((p) => { extraCon += netto(p); });
        });
      } else {
        mie.forEach((p) => {
          if (!sub && (p.base_meno_pulizie || reg.pulizie_proprietario_diretto)) return; // la paga il proprietario
          const c = pulSingole[p.id_reservation] ?? (p.costo_pulizia != null ? Number(p.costo_pulizia) : reg.costo_pulizia != null ? Number(reg.costo_pulizia) : null);
          if (c == null) senzaCosto++; else { costoPul += c + (reg.biancheria_a_carico !== "proprietario" ? Number(p.biancheria_netto) || 0 : 0); extraCon += netto(p); }
        });
      }
      const n = mie.length, conCosto = n - senzaCosto;
      return {
        a, n, notti, occ: giorni ? (notti / giorni) * 100 : null, room, extra, extraNetto, adr: notti ? room / notti : null,
        costoPul, senzaCosto, medioPul: conCosto ? costoPul / conCosto : null, diffPul: conCosto ? extraCon - costoPul : null,
        personale: !!reg.pulizie_dipendente,
      };
    }).filter((r) => r.n > 0)
      .sort((x, y) => (ordine === "nome" ? x.a.nome_kross.localeCompare(y.a.nome_kross, "it") : (y[ordine] ?? -1e9) - (x[ordine] ?? -1e9)));
  }, [eco, periodo, modello, ordine, pulSingole]);

  if (!eco) return <Vuoto t="Preparo le statistiche…" />;
  const tot = righe.reduce((t, r) => { ["n", "notti", "room", "extra", "extraNetto", "costoPul", "senzaCosto", "diffPul"].forEach((k) => { t[k] = (t[k] || 0) + (r[k] || 0); }); return t; }, {});
  const conCostoTot = (tot.n || 0) - (tot.senzaCosto || 0);
  const Th = ({ k, children }) => <th className="num" style={{ cursor: "pointer", color: ordine === k ? "var(--ink)" : undefined }} onClick={() => setOrdine(k)}>{children}{ordine === k ? " ↓" : ""}</th>;
  const piu = (v) => v == null ? <span className="muted">—</span> : <span style={{ color: v < 0 ? "var(--err)" : "#16A34A", fontWeight: 600 }}>{v > 0 ? "+ " : ""}{euro(v)}</span>;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <select value={periodo} onChange={(e) => setPeriodo(e.target.value)} style={{ width: 200 }}>
          {periodi.anni.map((y) => <option key={y} value={y}>Anno {y}</option>)}
          <option disabled>──────────</option>
          {periodi.ms.map((m) => <option key={m} value={m}>{meseEsteso(m)}</option>)}
        </select>
        <span className="muted">Prenotazioni per mese di check-in. Occupazione = notti vendute su giorni del periodo.</span>
      </div>

      <div className="kpis">
        <Kpi t="Prenotazioni" v={tot.n || 0} n={`${tot.notti || 0} notti`} />
        <Kpi t="Pernottamenti (Room)" v={euro(tot.room)} n={tot.notti ? `prezzo medio ${euro(tot.room / tot.notti)} a notte` : null} />
        <Kpi t="Pulizie pagate dagli ospiti" v={euro(tot.extra)} n={`senza IVA ${euro(tot.extraNetto)}`} />
        <Kpi t="Costo pulizie" v={euro(tot.costoPul)} n={conCostoTot ? `in media ${euro(tot.costoPul / conCostoTot)} a pulizia` : null} />
        <Kpi t="Pulizie: guadagno o perdita" v={euro(tot.diffPul)} tono={tot.diffPul < 0 ? "warn" : "ok"} n="solo sulle pulizie con costo inserito" />
      </div>

      {tot.senzaCosto > 0 && <div className="note warn"><Ico n="warn" />{tot.senzaCosto} pulizie senza costo inserito: il costo è sottostimato. Mettilo in Costi → Costi pulizia o sulla prenotazione.</div>}

      <div className="card" style={{ overflow: "hidden" }}>
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead><tr>
              <th style={{ cursor: "pointer" }} onClick={() => setOrdine("nome")}>Appartamento{ordine === "nome" ? " ↓" : ""}</th>
              <Th k="n">Pren.</Th><Th k="notti">Notti</Th><Th k="occ">% occ.</Th><Th k="room">Room</Th><Th k="adr">ADR</Th>
              <Th k="extra">Pulizie ospiti</Th><Th k="costoPul">Costo pulizie</Th><Th k="medioPul">A pulizia</Th><Th k="diffPul">Differenza</Th>
            </tr></thead>
            <tbody>
              {righe.map((r) => (
                <tr key={r.a.id_room_type}>
                  <td><div style={{ fontWeight: 500 }}>{r.a.nome_kross}</div><div className="muted">{r.personale ? "pulizie: personale assunto + 15 € biancheria" : "pulizie: impresa"}</div></td>
                  <td className="num">{r.n}</td>
                  <td className="num">{r.notti}</td>
                  <td className="num muted">{pct(r.occ)}</td>
                  <td className="num">{euro(r.room)}</td>
                  <td className="num">{r.adr != null ? euro(r.adr) : "—"}</td>
                  <td className="num">{euro(r.extra)}<div className="muted" style={{ fontSize: 11 }}>senza IVA {euro(r.extraNetto)}</div></td>
                  <td className="num">{euro(r.costoPul)}{r.senzaCosto > 0 && <div><span className="pill warn">{r.senzaCosto} senza costo</span></div>}</td>
                  <td className="num">{r.medioPul != null ? euro(r.medioPul) : "—"}</td>
                  <td className="num">{piu(r.diffPul)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr>
              <td style={{ fontWeight: 600 }}>Totale</td>
              <td className="num">{tot.n || 0}</td><td className="num">{tot.notti || 0}</td><td></td>
              <td className="num">{euro(tot.room)}</td><td className="num">{tot.notti ? euro(tot.room / tot.notti) : "—"}</td>
              <td className="num">{euro(tot.extra)}</td><td className="num">{euro(tot.costoPul)}</td>
              <td className="num">{conCostoTot ? euro(tot.costoPul / conCostoTot) : "—"}</td><td className="num">{piu(tot.diffPul || 0)}</td>
            </tr></tfoot>
          </table>
        </div>
      </div>
      <div className="hint">Costo pulizie IVA esclusa. Personale assunto: lo stipendio del mese si divide sugli appartamenti in base alle pulizie fatte, più 15 € di biancheria a pulizia. Nelle gestioni non conta le pulizie pagate dal proprietario.</div>
    </div>
  );
}

/* Controllo di gestione: le due linee (fatturato, costi variabili, margine operativo), sotto i costi fissi dell'azienda voce per voce e l'EBITDA. */
function ControlloGestione() {
  const [eco, setEco] = useState(null);
  const anno = String(new Date().getFullYear());
  const [periodo, setPeriodo] = useState(anno);
  useEffect(() => { caricaEconomia().then(setEco); }, []);
  const periodi = useMemo(() => {
    const ms = [...new Set((eco?.pren || []).map((p) => p.mese_rendiconto).filter(Boolean))].sort().reverse();
    return { anni: [...new Set([anno, ...ms.map((m) => m.slice(0, 4))])].sort().reverse(), ms };
  }, [eco, anno]);

  const d = useMemo(() => {
    if (!eco) return null;
    const mesi = mesiDi(periodo);
    const righe = calcolaMargini(eco, periodo);
    const linea = (sub) => {
      const r = righe.filter((x) => x.sub === sub);
      const S = (f) => r.reduce((t, x) => t + (f(x) || 0), 0);
      const ota = S((x) => x.ota), ricavo = S((x) => x.ricavo);
      const fatt = ricavo + ota;
      const v = {
        ota, pul: S((x) => x.perDir.pulizie), bia: S((x) => x.perDir.biancheria), quote: S((x) => x.perDir.quote),
        pm: S((x) => x.pmVar), ag: S((x) => x.costoAg),
      };
      const variabili = v.ota + v.pul + v.bia + v.quote + v.pm + v.ag;
      return { n: r.filter((x) => x.n > 0).length, pren: S((x) => x.n), incasso: S((x) => x.incasso), proprietario: S((x) => x.proprietario), provv: S((x) => x.provv), pulInc: S((x) => x.pulInc), fatt, ricavo, v, variabili, mo: fatt - variabili };
    };
    const g = linea(false), sb = linea(true);

    // costi fissi voce per voce
    const ids = new Set(eco.app.map((a) => a.id_room_type));
    const subIds = new Set(eco.app.filter((a) => (a.regola?.modello || a.tipo_gestione) === "sublocazione").map((a) => a.id_room_type));
    const gruppi = { pm: [], persone: [], app: {}, struttura: [] };
    const seguiti = {};
    eco.app.forEach((a) => { const p = String(a.prop?.gestore_interno || "").trim().toLowerCase(); if (p) seguiti[p] = 1; });
    eco.compensi.forEach((c) => {
      const f = Number(c.fisso_mensile) || 0;
      if (f && seguiti[c.persona.toLowerCase()]) gruppi.pm.push([`${c.persona} (fisso mensile)`, f * mesi.length, `${euro(f)} al mese`]);
    });
    eco.costi.forEach((k) => {
      const tot = mesi.reduce((t, m) => t + (attivoNelMese(k, m) ? Number(k.importo_mensile) || 0 : 0), 0);
      if (!tot) return;
      if (k.id_room_type != null) {
        if (!ids.has(k.id_room_type)) return;
        const chiave = k.categoria === "affitto" ? (subIds.has(k.id_room_type) ? "Affitti degli appartamenti in sublocazione" : "Affitti di appartamenti") : `${etiCat(k.categoria)} degli appartamenti`;
        gruppi.app[chiave] = (gruppi.app[chiave] || 0) + tot;
      } else if (k.categoria === "personale") gruppi.persone.push([k.voce, tot, `${euro(Number(k.importo_mensile))} al mese`]);
      else gruppi.struttura.push([k.voce, tot, `${euro(Number(k.importo_mensile))} al mese`]);
    });
    let bol = 0, bolNonAss = 0;
    (eco.bollette || []).forEach((b) => { const v = mesi.reduce((t, m) => t + quotaBollettaNelMese(b, m), 0); bol += v; if (!(b.id_room_types || []).length) bolNonAss += v; });
    if (bol) gruppi.app["Bollette e utenze degli appartamenti"] = (gruppi.app["Bollette e utenze degli appartamenti"] || 0) + bol;
    const sez = [
      ["Compensi fissi dei property manager", gruppi.pm],
      ["Personale e amministratore", gruppi.persone.sort((a, b) => b[1] - a[1])],
      ["Appartamenti (ci sono anche se non affittiamo)", Object.entries(gruppi.app).map(([l, v]) => [l, v, l.startsWith("Bollette") && bolNonAss > 1 ? `di cui ${euro(bolNonAss)} ancora da assegnare a un appartamento` : ""]).sort((a, b) => b[1] - a[1])],
      ["Ufficio, consulenti e software", gruppi.struttura.sort((a, b) => b[1] - a[1])],
    ].filter((x) => x[1].length);
    const fissi = sez.reduce((t, [, l]) => t + l.reduce((u, x) => u + x[1], 0), 0);
    return { g, sb, sez, fissi, mo: g.mo + sb.mo, fatt: g.fatt + sb.fatt, ebitda: g.mo + sb.mo - fissi };
  }, [eco, periodo]);

  if (!d) return <Vuoto t="Preparo il controllo di gestione…" />;
  const P = (v, b) => (b > 0 ? pct((v / b) * 100) : "—");
  const N = (v) => <span style={{ fontVariantNumeric: "tabular-nums" }}>{euro(v)}</span>;
  const cell = { padding: "5px 8px", textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
  const R = ({ l, nota, gv, sv, forte, meno, pctBase, colore }) => (
    <tr style={{ borderTop: forte ? "1.5px solid var(--ink)" : "1px solid var(--line2)", fontWeight: forte ? 700 : 400 }}>
      <td style={{ padding: "5px 8px" }}>{l}{nota && <div className="muted" style={{ fontSize: 11.5, fontWeight: 400 }}>{nota}</div>}</td>
      {[[gv, d.g], [sv, d.sb]].map(([v, L], i) => (
        <td key={i} style={{ ...cell, color: colore ? (v < 0 ? "var(--err)" : colore) : undefined }}>
          {v == null ? "" : <>{meno && v > 0 ? "− " : ""}{euro(Math.abs(v))}{pctBase && <div className="muted" style={{ fontSize: 11, fontWeight: 400 }}>{P(v, pctBase(L))}</div>}</>}
        </td>
      ))}
      <td style={{ ...cell, color: colore ? ((gv || 0) + (sv || 0) < 0 ? "var(--err)" : colore) : undefined }}>{gv == null && sv == null ? "" : <>{meno && (gv || 0) + (sv || 0) > 0 ? "− " : ""}{euro(Math.abs((gv || 0) + (sv || 0)))}</>}</td>
    </tr>
  );
  const Sez = ({ t }) => <tr><td colSpan={4} className="muted" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".04em", padding: "12px 8px 2px" }}>{t}</td></tr>;
  const g = d.g, sb = d.sb;
  const verde = "var(--ok, #15803D)";
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <select value={periodo} onChange={(e) => setPeriodo(e.target.value)} style={{ width: 200 }}>
          {periodi.anni.map((y) => <option key={y} value={y}>Anno {y}</option>)}
          <option disabled>──────────</option>
          {periodi.ms.map((m) => <option key={m} value={m}>{meseEsteso(m)}</option>)}
        </select>
        <span className="muted">Gestioni e sublocazioni insieme · prenotazioni per mese di check-in · importi senza IVA</span>
      </div>
      <div className="kpis">
        <Kpi t="Fatturato" iva="senza" v={euro(d.fatt)} n={`gestioni ${euro(g.fatt)} · sub ${euro(sb.fatt)}`} info="Quello che Valente fattura agli ospiti, senza IVA. Nelle gestioni la quota del proprietario non è nostro fatturato." />
        <Kpi t="Margine operativo" iva="senza" v={euro(d.mo)} tono={d.mo < 0 ? "warn" : "ok"} n={`${P(d.mo, g.ricavo + sb.ricavo)} dei ricavi netti`} info="Fatturato meno i costi variabili delle due linee: quelli che non avremmo senza quelle prenotazioni." />
        <Kpi t="Costi fissi" iva="senza" v={euro(d.fissi)} n="ci sono anche senza prenotazioni" info="Compensi fissi, personale, amministratore, affitti, bollette, ufficio, consulenti e software." />
        <Kpi t="EBITDA" iva="senza" v={euro(d.ebitda)} tono={d.ebitda < 0 ? "warn" : "ok"} n={`${P(d.ebitda, d.fatt)} del fatturato`} info="Margine operativo meno costi fissi: l'utile prima di interessi, tasse, ammortamenti e royalties." />
      </div>
      <div className="card" style={{ padding: 16, overflowX: "auto" }}>
        <h2 style={{ margin: "0 0 4px" }}>Controllo di gestione · {periodo.length === 4 ? `anno ${periodo}` : meseEsteso(periodo)}</h2>
        <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>Senza IVA. Sotto ogni margine la % sui ricavi netti (fatturato meno commissioni dei portali).</div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
          <thead><tr className="muted" style={{ fontSize: 12 }}><th style={{ textAlign: "left", padding: "4px 8px" }}></th><th style={{ ...cell }}>Gestioni</th><th style={{ ...cell }}>Sublocazioni</th><th style={{ ...cell }}>Totale</th></tr></thead>
          <tbody>
            <R l="Prenotazioni" gv={null} sv={null} />
            <tr><td className="muted" style={{ padding: "0 8px 4px", fontSize: 12 }}>appartamenti con prenotazioni</td><td style={cell}>{g.pren} · {g.n} app.</td><td style={cell}>{sb.pren} · {sb.n} app.</td><td style={cell}>{g.pren + sb.pren}</td></tr>
            <Sez t="Fatturato della linea" />
            <R l="Fatturato" nota="gestioni: commissioni portali + provvigione + pulizie · sub: incasso senza IVA" gv={g.fatt} sv={sb.fatt} forte />
            <R l="di cui provvigioni" gv={g.provv} sv={null} />
            <R l="di cui pulizie pagate dagli ospiti" gv={g.pulInc} sv={null} />
            <Sez t="Costi variabili" />
            <R l="Commissioni dei portali" nota="Airbnb, Booking" gv={g.v.ota} sv={sb.v.ota} meno />
            <R l="Ditte di pulizie" nota="costo di ogni pulizia" gv={g.v.pul} sv={sb.v.pul} meno />
            {(g.v.bia + sb.v.bia + g.v.quote + sb.v.quote) > 1 && <R l="Biancheria e quote a carico nostro" gv={g.v.bia + g.v.quote} sv={sb.v.bia + sb.v.quote} meno />}
            <R l="Property manager, parte variabile" nota="la sua % su ogni prenotazione" gv={g.v.pm} sv={sb.v.pm} meno />
            <R l="Agenti" nota="la loro % sulla provvigione" gv={g.v.ag} sv={sb.v.ag} meno />
            <R l="Totale costi variabili" gv={g.variabili} sv={sb.variabili} meno />
            <R l="Margine operativo" gv={g.mo} sv={sb.mo} forte colore={verde} pctBase={(L) => L.ricavo} />
            <Sez t="Costi fissi dell'azienda" />
            {d.sez.map(([t, l]) => (
              <Fragment key={t}>
                <tr><td colSpan={4} style={{ padding: "8px 8px 2px", fontWeight: 600 }}>{t}</td></tr>
                {l.map(([v, imp, nota]) => (
                  <tr key={v} style={{ borderTop: "1px solid var(--line2)" }}>
                    <td style={{ padding: "4px 8px 4px 20px" }}>{v}{nota && <div className="muted" style={{ fontSize: 11.5 }}>{nota}</div>}</td><td></td><td></td><td style={cell}>− {euro(imp)}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
            <tr style={{ borderTop: "1px solid var(--line2)" }}><td style={{ padding: "5px 8px", fontWeight: 600 }}>Totale costi fissi</td><td></td><td></td><td style={{ ...cell, fontWeight: 600 }}>− {euro(d.fissi)}</td></tr>
            <tr style={{ borderTop: "1.5px solid var(--ink)", fontWeight: 700 }}><td style={{ padding: "8px" }}>EBITDA<div className="muted" style={{ fontSize: 11.5, fontWeight: 400 }}>margine operativo delle due linee meno i costi fissi</div></td><td></td><td></td><td style={{ ...cell, color: d.ebitda < 0 ? "var(--err)" : verde }}>{euro(d.ebitda)}<div className="muted" style={{ fontSize: 11, fontWeight: 400 }}>{P(d.ebitda, d.fatt)} del fatturato</div></td></tr>
          </tbody>
        </table>
        <div className="hint">Restano fuori dall'EBITDA: royalties, interessi, tasse sull'utile e ammortamenti (arredi). I costi fissi vengono dalla scheda «Costi»: se una voce manca o è sbagliata si corregge lì e questa pagina si aggiorna.</div>
      </div>
    </div>
  );
}

/* Conto economico di una linea di business (gestioni o sublocazioni): ricavi, costi variabili, margine operativo, costi fissi, EBITDA. */
function ContoEconomico({ tot, sub, periodo }) {
  const d = tot.perDir || {}, g = tot.perGen || {};
  const ricavi = tot.ricavo || 0;
  const fatturato = sub ? ricavi + (tot.ota || 0) : (tot.ota || 0) + ricavi;
  const variabili = [
    ["Ditte di pulizie", d.pulizie, "costo di ogni pulizia pagata da Valente"],
    ["Biancheria", d.biancheria, "a carico di Valente"],
    ["Property manager, parte variabile", tot.pmVar, sub ? "la sua percentuale sul ricavo" : "la sua percentuale sulla provvigione senza IVA"],
    ["Agenti", tot.costoAg, "la loro percentuale sulla provvigione senza IVA"],
    ["Quote fisse a carico di Valente", d.quote, "voci della prenotazione pagate da noi"],
  ].filter((x) => Math.abs(x[1] || 0) > 0.5);
  const diretti = [
    ["Affitto ai proprietari", d.affitto, "canoni delle sublocazioni"],
    ["Bollette e utenze", d.bollette, "dell'appartamento"],
    ["Altri costi dell'appartamento", (d.manutenzione || 0) + (d.gestionale || 0) + (d.altro || 0) + (d.personale || 0), "caricati sul singolo appartamento"],
  ].filter((x) => Math.abs(x[1] || 0) > 0.5);
  const fissi = [
    ["Property manager, parte fissa", tot.pmFisso, "fisso mensile diviso sugli appartamenti che segue"],
    ["Personale", g.personale, "stipendi, divisi sugli appartamenti dove lavorano"],
    ["Ufficio", g.affitto, "quota dell'affitto dell'ufficio"],
    ["Software e gestionale", g.gestionale, "Kross, PriceLabs, Google, Claude…"],
    ["Bollette generali", g.bollette, ""],
    ["Manutenzione generale", g.manutenzione, ""],
    ["Amministrazione e altri costi", (g.altro || 0) + (g.pulizie || 0), "commercialista, Pachino, varie"],
  ].filter((x) => Math.abs(x[1] || 0) > 0.5);
  const sum = (l) => l.reduce((t, x) => t + (x[1] || 0), 0);
  const mo = ricavi - sum(variabili) - sum(diretti);
  const ebitda = mo - sum(fissi);
  const P = (v) => (ricavi > 0 ? pct((v / ricavi) * 100) : "—");
  const moPct = ricavi > 0 ? (mo / ricavi) * 100 : 0;
  const Riga = ({ l, v, nota, forte, meno, rientro, colore }) => (
    <div className="row" style={{ alignItems: "baseline", padding: forte ? "8px 0" : "4px 0", paddingLeft: rientro ? 16 : 0, borderTop: forte ? "1.5px solid var(--ink)" : "1px solid var(--line2)" }}>
      <span style={{ flex: 1, fontWeight: forte ? 700 : 400, color: rientro ? "var(--ink2)" : undefined }}>{l}{nota && <div className="muted" style={{ fontSize: 11.5, fontWeight: 400 }}>{nota}</div>}</span>
      <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: forte ? 700 : 400, color: colore, minWidth: 110, textAlign: "right" }}>{meno && v > 0 ? "− " : ""}{euro(Math.abs(v))}</span>
      <span className="muted" style={{ minWidth: 56, textAlign: "right", fontSize: 12 }}>{forte ? P(v) : ""}</span>
    </div>
  );
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="kpis">
        <Kpi t="Ricavi netti" iva="senza" v={euro(ricavi)} info={sub ? "Incasso senza IVA meno le commissioni dei portali." : "Provvigioni più pulizie pagate dagli ospiti, senza IVA. Le commissioni dei portali che fatturiamo all'ospite sono escluse: le giriamo ad Airbnb e Booking."} n={`fatturato ${euro(fatturato)} senza IVA`} />
        <Kpi t="Margine operativo" iva="senza" v={euro(mo)} tono={moPct >= 40 ? "ok" : "warn"} info="Ricavi netti meno i costi variabili (pulizie, biancheria, parte variabile di property manager e agenti) e i costi diretti degli appartamenti (affitti e bollette). È quanto rende la linea prima dei costi fissi dell'azienda." n={`${P(mo)} dei ricavi netti · obiettivo almeno 40%`} />
        <Kpi t="Costi fissi" iva="senza" v={euro(sum(fissi))} info="Costi che ci sono comunque: parte fissa del property manager, personale, ufficio, software, amministrazione. Sono divisi in parti uguali su tutti gli appartamenti e questa è la parte di questa linea." n={`${P(sum(fissi))} dei ricavi netti`} />
        <Kpi t="EBITDA" iva="senza" v={euro(ebitda)} tono={ebitda < 0 ? "warn" : "ok"} info="Margine operativo meno costi fissi. È il risultato della linea prima di ammortamenti, interessi, tasse sull'utile e royalties." n={`${P(ebitda)} dei ricavi netti`} />
      </div>
      <div className="card" style={{ padding: 16 }}>
        <div className="row" style={{ alignItems: "baseline" }}><h2 style={{ margin: 0 }}>Conto economico · {sub ? "sublocazioni" : "gestioni"} · {periodo.length === 4 ? `anno ${periodo}` : meseEsteso(periodo)}</h2><span className="muted" style={{ fontSize: 12 }}>senza IVA · % sui ricavi netti</span></div>
        <div className="muted" style={{ fontSize: 12, margin: "4px 0 8px" }}>Pagato dagli ospiti: {euro(tot.incasso)} IVA compresa{sub ? "" : `, di cui ${euro(tot.proprietario)} quota dei proprietari`}.</div>
        <Riga l="Fatturato Valente all'ospite" v={fatturato} nota={sub ? "incasso senza IVA" : "commissione del portale + provvigione + pulizie, senza IVA"} />
        <Riga l="Commissioni dei portali" v={tot.ota || 0} meno nota={sub ? "trattenute da Airbnb e Booking: per noi sono un costo vero" : "partita di giro: le fatturiamo all'ospite e le giriamo ad Airbnb e Booking"} />
        <Riga l="Ricavi netti" v={ricavi} forte />
        {!sub && <><Riga l="provvigioni" v={tot.provv || 0} rientro /><Riga l="pulizie pagate dagli ospiti" v={tot.pulInc || 0} rientro /></>}
        <div className="muted" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".04em", margin: "10px 0 2px" }}>Costi variabili</div>
        {variabili.map(([l, v, n]) => <Riga key={l} l={l} v={v} nota={n} meno />)}
        {diretti.length > 0 && <div className="muted" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".04em", margin: "10px 0 2px" }}>Costi diretti degli appartamenti</div>}
        {diretti.map(([l, v, n]) => <Riga key={l} l={l} v={v} nota={n} meno />)}
        <Riga l="Margine operativo" v={mo} forte colore={moPct >= 40 ? "var(--ok, #15803D)" : "var(--warn)"} />
        <div className="muted" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".04em", margin: "10px 0 2px" }}>Costi fissi (parte di questa linea)</div>
        {fissi.map(([l, v, n]) => <Riga key={l} l={l} v={v} nota={n} meno />)}
        <Riga l="EBITDA" v={ebitda} forte colore={ebitda < 0 ? "var(--err)" : "var(--ok, #15803D)"} />
        <div className="hint">Prenotazioni contate nel mese di check-in; nei mesi futuri solo quelle già fatte. I costi fissi dell'azienda sono divisi in parti uguali su tutti gli appartamenti, quindi ogni linea ne porta una parte proporzionale al numero di appartamenti.</div>
      </div>
    </div>
  );
}

function Margini({ modello }) {
  const [eco, setEco] = useState(null);
  const anno = String(new Date().getFullYear());
  const [periodo, setPeriodo] = useState(anno);
  const [aperta, setAperta] = useState(null);
  const [ordine, setOrdine] = useState("margine");
  useEffect(() => { caricaEconomia().then(setEco); }, []);

  const periodi = useMemo(() => {
    const ms = [...new Set((eco?.pren || []).map((p) => p.mese_rendiconto).filter(Boolean))].sort().reverse();
    const anni = [...new Set([anno, ...ms.map((m) => m.slice(0, 4))])].sort().reverse();
    return { anni, ms };
  }, [eco, anno]);

  const righe = useMemo(() => {
    if (!eco) return [];
    return calcolaMargini(eco, periodo).filter((r) => (r.sub ? "sublocazione" : "gestione") === modello)
      .sort((x, y) => (ordine === "nome" ? x.a.nome_kross.localeCompare(y.a.nome_kross, "it") : y[ordine] - x[ordine]));
  }, [eco, periodo, modello, ordine]);

  const tot = useMemo(() => righe.reduce((t, r) => {
    ["incasso", "ota", "netto", "proprietario", "ricavo", "costoPm", "costoAg", "costiTot", "margine", "provv", "pulInc", "pmVar", "pmFisso"].forEach((k) => { t[k] = (t[k] || 0) + (r[k] || 0); });
    ["perDir", "perGen"].forEach((g) => { t[g] = t[g] || {}; Object.entries(r[g] || {}).forEach(([c, v]) => { t[g][c] = (t[g][c] || 0) + v; }); });
    return t;
  }, {}), [righe]);
  const chiudi = useCallback(() => setAperta(null), []);

  if (!eco) return <Vuoto t="Calcolo i margini…" />;
  const sub = modello === "sublocazione";
  const mancaAg = righe.filter((r) => r.agPctMancante).length;
  const senzaCosti = righe.filter((r) => sub && !r.perCat.affitto).length;
  const bolDaAss = sub ? (eco.bollette || []).filter((b) => !(b.id_room_types || []).length).length : 0;
  const senzaPul = righe.filter((r) => r.senzaCostoPul > 0).length;
  const Th = ({ k, children }) => <th className="num" style={{ cursor: "pointer", color: ordine === k ? "var(--ink)" : undefined }} onClick={() => setOrdine(k)}>{children}{ordine === k ? " ↓" : ""}</th>;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <select value={periodo} onChange={(e) => setPeriodo(e.target.value)} style={{ width: 200 }}>
          {periodi.anni.map((y) => <option key={y} value={y}>Anno {y}</option>)}
          <option disabled>──────────</option>
          {periodi.ms.map((m) => <option key={m} value={m}>{meseEsteso(m)}</option>)}
        </select>
        <span className="muted">Prenotazioni per mese di check-in. Costi fissi e compensi contati per {mesiDi(periodo).length === 1 ? "1 mese" : "12 mesi"}.</span>
      </div>

      <ContoEconomico tot={tot} sub={sub} periodo={periodo} />

      {(mancaAg > 0 || senzaCosti > 0 || bolDaAss > 0 || senzaPul > 0) && (
        <div className="note warn"><Ico n="warn" /><div>
          {mancaAg > 0 && <div>{mancaAg} appartamenti hanno un agente ma la sua quota è «da decidere»: il costo agente qui vale zero.</div>}
          {senzaPul > 0 && <div>{senzaPul} appartamenti hanno prenotazioni senza costo pulizia: inseriscilo nella scheda dell'appartamento (costo standard) o sulla singola prenotazione.</div>}
          {bolDaAss > 0 && <div>{bolDaAss} bollette non sono assegnate a nessun appartamento: assegnale in «Costi e compensi».</div>}
          {senzaCosti > 0 && <div>{senzaCosti} sublocazioni non hanno l'affitto inserito: il margine è sovrastimato. Inseriscilo in «Costi e compensi».</div>}
        </div></div>
      )}

      <div className="card" style={{ overflow: "hidden" }}>
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead><tr>
              <th style={{ cursor: "pointer" }} onClick={() => setOrdine("nome")}>Appartamento{ordine === "nome" ? " ↓" : ""}</th>
              <Th k="incasso">Incasso</Th><Th k="netto">Netto OTA</Th>
              {!sub && <Th k="proprietario">Al proprietario</Th>}
              <Th k="ricavo">{sub ? "Ricavo" : "Provvigione"}</Th>
              <Th k="costoPm">PM</Th><Th k="costoAg">Agente</Th><Th k="costiTot">Costi fissi</Th><Th k="margine">Margine</Th>
              <th className="num">%</th>
            </tr></thead>
            <tbody>
              {righe.map((r) => (
                <tr key={r.a.id_room_type} onClick={() => setAperta(r)} className={aperta?.a.id_room_type === r.a.id_room_type ? "sel" : ""}>
                  <td><div style={{ fontWeight: 500 }}>{r.a.nome_kross}</div><div className="muted">{[r.n ? `${r.n} prenotazioni` : "nessuna prenotazione", r.pm && `PM ${r.pm}`].filter(Boolean).join(" · ")}</div></td>
                  <td className="num">{euro(r.incasso)}</td>
                  <td className="num">{euro(r.netto)}</td>
                  {!sub && <td className="num muted">{euro(r.proprietario)}</td>}
                  <td className="num">{euro(r.ricavo)}</td>
                  <td className="num">{r.costoPm ? "− " + euro(r.costoPm) : "—"}</td>
                  <td className="num">{r.agPctMancante ? <span className="pill warn">da decidere</span> : r.costoAg ? "− " + euro(r.costoAg) : "—"}</td>
                  <td className="num">{r.costiTot ? "− " + euro(r.costiTot) : "—"}</td>
                  <td className="num" style={{ fontWeight: 600, color: r.margine < 0 ? "var(--err)" : "var(--ink)" }}>{euro(r.margine)}</td>
                  <td className="num muted">{pct(r.margPct)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr>
              <td style={{ fontWeight: 600, padding: "12px 14px", borderTop: "1px solid var(--line)" }}>Totale</td>
              {["incasso", "netto", ...(sub ? [] : ["proprietario"]), "ricavo", "costoPm", "costoAg", "costiTot", "margine"].map((k) => (
                <td key={k} className="num" style={{ fontWeight: 600, padding: "12px 14px", borderTop: "1px solid var(--line)", color: k === "margine" && tot.margine < 0 ? "var(--err)" : undefined }}>
                  {["costoPm", "costoAg", "costiTot"].includes(k) && tot[k] ? "− " : ""}{euro(tot[k])}</td>
              ))}
              <td className="num muted" style={{ padding: "12px 14px", borderTop: "1px solid var(--line)" }}>{tot.ricavo > 0 ? pct((tot.margine / tot.ricavo) * 100) : "—"}</td>
            </tr></tfoot>
          </table>
        </div>
      </div>
      <div className="hint">{sub
        ? `Ricavo sublocazioni = incasso ospiti senza IVA (${eco.ivaSub}% salvo diversa regola sulla scheda, da confermare col commercialista) meno commissioni OTA. Pulizie pagate all'impresa: inseriscile come costo dell'appartamento.`
        : "Provvigione = quanto resta a Valente dopo la quota del proprietario, IVA esclusa. Le commissioni OTA sono a carico del proprietario."}</div>
      {aperta && <DettaglioMargine r={aperta} periodo={periodo} chiudi={chiudi} eco={eco} />}
    </div>
  );
}

function DettaglioMargine({ r, periodo, chiudi, eco }) {
  /* Mese per mese: si rifà il calcolo dei margini per ogni mese dell'anno e si prende questo appartamento. */
  const trend = useMemo(() => {
    if (!eco || periodo.length !== 4) return null;
    return mesiDi(periodo).map((m) => { const x = calcolaMargini(eco, m).find((y) => y.a.id_room_type === r.a.id_room_type); return { m, n: x?.n || 0, ricavo: x?.ricavo || 0, margine: x?.margine || 0 }; });
  }, [eco, periodo, r]);
  useEffect(() => { const k = (e) => e.key === "Escape" && chiudi(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [chiudi]);
  const Riga = ({ l, v, meno, tot }) => <div className={"row" + (tot ? " tot" : "")}><span style={tot ? { color: "var(--ink)" } : undefined}>{l}</span><span>{meno && v ? "− " : ""}{euro(v)}</span></div>;
  return (
    <>
      <div className="drawer-bg" onClick={chiudi} />
      <aside className="drawer">
        <div style={{ padding: "20px 22px", borderBottom: "1px solid var(--line)", display: "flex", justifyContent: "space-between", gap: 12 }}>
          <div>
            <div className="muted">{r.sub ? "Sublocazione" : "Gestione"} · {periodo.length === 4 ? `Anno ${periodo}` : meseEsteso(periodo)}</div>
            <h2 style={{ fontSize: 18, marginTop: 4 }}>{r.a.nome_kross}</h2>
            <div className="sub">{r.n} prenotazioni · {nomeOwn(r.a.own) || "proprietario non collegato"}</div>
          </div>
          <button className="btn" onClick={chiudi} aria-label="Chiudi" style={{ padding: 7, height: 34 }}><Ico n="x" /></button>
        </div>
        <div style={{ overflow: "auto", flex: 1 }}>
          {trend && <div className="sec">
            <h2 style={{ marginBottom: 8 }}>Mese per mese</h2>
            {(() => { const max = Math.max(1, ...trend.map((t) => Math.abs(t.margine))); return trend.map((t) => (
              <div key={t.m} className="row" style={{ alignItems: "center", gap: 10 }}>
                <span style={{ width: 70 }}>{meseEsteso(t.m).slice(0, 3)}</span>
                <span style={{ flex: 1, height: 8, background: "var(--line2)", borderRadius: 9, position: "relative" }}><span style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${(Math.abs(t.margine) / max) * 100}%`, background: t.margine < 0 ? "#EF4444" : "#22C55E", borderRadius: 9 }} /></span>
                <span className="muted" style={{ width: 50, textAlign: "right" }}>{t.n} pren.</span>
                <span style={{ width: 90, textAlign: "right", fontWeight: 600, color: t.margine < 0 ? "var(--err)" : undefined }}>{euro(t.margine)}</span>
              </div>)); })()}
            <div className="hint">Margine del mese dopo costi fissi e compensi, per mese di check-in.</div>
          </div>}
          <div className="sec">
            <h2 style={{ marginBottom: 6 }}>Incassi</h2>
            <Riga l="Pagato dagli ospiti" v={r.incasso} />
            <Riga l="Commissioni OTA" v={r.ota} meno />
            <Riga l="Netto OTA" v={r.netto} tot />
          </div>
          <div className="sec">
            <h2 style={{ marginBottom: 6 }}>Ricavo di Valente Living</h2>
            {r.sub ? <>
              <Riga l={`Incasso senza IVA (${r.ivaAll}%)`} v={r.incasso / (1 + r.ivaAll / 100)} />
              <Riga l="Commissioni OTA" v={r.ota} meno />
            </> : <>
              <Riga l="Netto OTA" v={r.netto} />
              <Riga l="Quota al proprietario" v={r.proprietario} meno />
              <div className="hint" style={{ marginBottom: 4 }}>Dalla differenza si toglie anche l'IVA sulla provvigione.</div>
            </>}
            <Riga l={r.sub ? "Ricavo" : "Provvigione netta"} v={r.ricavo} tot />
          </div>
          <div className="sec">
            <h2 style={{ marginBottom: 6 }}>Compensi</h2>
            <Riga l={`Property manager${r.pm ? ` · ${r.pm}` : ""}${r.pmFisso ? " · quota del fisso" : ""}`} v={r.pmFisso} meno />
            {r.pmPct > 0 && <Riga l={`Property manager · ${String(r.pmPct).replace(".", ",")}% del ricavo`} v={r.costoPm - r.pmFisso} meno />}
            {!r.pm && <div className="muted">Nessun property manager assegnato.</div>}
            {r.agente && <Riga l={`Agente · ${r.agente}${r.agPctMancante ? " · % da decidere" : ` · ${String(r.agPct).replace(".", ",")}%`}`} v={r.costoAg} meno />}
          </div>
          <div className="sec">
            <h2 style={{ marginBottom: 6 }}>Costi fissi</h2>
            {Object.keys(r.perCat).length ? Object.entries(r.perCat).map(([k, v]) => <Riga key={k} l={k === "pulizie" ? "Pulizie pagate all'impresa (IVA esclusa)" : etiCat(k)} v={v} meno />) : <div className="muted">Nessun costo inserito per questo appartamento.</div>}
            <div className="hint">I costi generali (es. il gestionale) sono divisi in parti uguali su tutti gli appartamenti di Kross.</div>
          </div>
          <div className="sec">
            <Riga l="Resta a Valente Living" v={r.margine} tot />
            {r.margPct != null && <div className="hint">{pct(r.margPct)} del ricavo.</div>}
          </div>
        </div>
      </aside>
    </>
  );
}

/* Bollette (solo sublocazioni): ogni bolletta copre un periodo e si divide in parti uguali sugli
   appartamenti indicati; nei margini va nei mesi in proporzione ai giorni del periodo. */
const TIPI_BOLLETTA = [["luce", "Luce"], ["gas", "Gas"], ["acqua", "Acqua"], ["internet", "Internet"], ["rifiuti", "Rifiuti"], ["altro", "Altro"]];
const GG = 86400000;
function quotaBollettaNelMese(b, m) {
  const d0 = new Date(b.periodo_dal + "T00:00:00"), d1 = new Date(b.periodo_al + "T00:00:00");
  const giorni = Math.round((d1 - d0) / GG) + 1;
  const [y, mm] = m.split("-").map(Number);
  const m0 = new Date(y, mm - 1, 1), m1 = new Date(y, mm, 0);
  const a = d0 > m0 ? d0 : m0, z = d1 < m1 ? d1 : m1;
  const sovr = z >= a ? Math.round((z - a) / GG) + 1 : 0;
  return giorni > 0 ? (Number(b.importo) || 0) * sovr / giorni : 0;
}

function Bollette({ app, bollette, ricarica }) {
  const [nuova, setNuova] = useState(null);
  const [mod, setMod] = useState(null);
  const [err, setErr] = useState("");
  const nome = Object.fromEntries(app.map((a) => [a.id_room_type, a.nome_kross]));
  const daAssegnare = bollette.filter((b) => !(b.id_room_types || []).length).length;

  const salva = async (b) => {
    const corpo = { fornitore: b.fornitore.trim(), tipo: b.tipo, numero: b.numero || null, emessa_il: b.emessa_il || null,
      periodo_dal: b.periodo_dal, periodo_al: b.periodo_al, importo: Number(b.importo) || 0, indirizzo: b.indirizzo || null,
      codice_utenza: b.codice_utenza || null, id_room_types: b.id_room_types || [], note: b.note || null };
    if (!corpo.fornitore || !corpo.periodo_dal || !corpo.periodo_al) { setErr("Servono fornitore e periodo."); return; }
    const r = await fetch(`${SUPABASE_URL}/rest/v1/fat_bollette${b.id ? `?id=eq.${b.id}` : ""}`, {
      method: b.id ? "PATCH" : "POST", headers: intest({ "Content-Type": "application/json", Prefer: "return=minimal" }), body: JSON.stringify(corpo),
    });
    if (r.ok) { setErr(""); setNuova(null); setMod(null); ricarica(); } else setErr("Salvataggio non riuscito.");
  };
  const elimina = async (b) => {
    if (!window.confirm(`Eliminare la bolletta ${b.fornitore} ${b.numero || ""}?`)) return;
    const r = await fetch(`${SUPABASE_URL}/rest/v1/fat_bollette?id=eq.${b.id}`, { method: "DELETE", headers: intest() });
    if (r.ok) ricarica(); else setErr("Eliminazione non riuscita.");
  };
  const vuota = { fornitore: "", tipo: "luce", numero: "", emessa_il: "", periodo_dal: "", periodo_al: "", importo: "", indirizzo: "", codice_utenza: "", id_room_types: [], note: "" };

  return (
    <div className="card" style={{ overflow: "hidden" }}>
      <div className="sec" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h2>Bollette</h2>
          <div className="sub">Quelle arrivate per email. Ogni bolletta si divide in parti uguali sugli appartamenti scelti e va nei mesi del suo periodo.</div>
          {daAssegnare > 0 && <div className="hint" style={{ color: "var(--warn)" }}>{daAssegnare} bollette senza appartamento: non entrano nei margini finché non le assegni.</div>}
        </div>
        <button className="btn pri" onClick={() => { setMod(null); setNuova({ ...vuota }); }}>+ Aggiungi bolletta</button>
      </div>
      {err && <div className="sec"><div className="note warn"><Ico n="warn" />{err}</div></div>}
      {nuova && <div className="sec" style={{ background: "#FAFAFB" }}><FormBolletta b={nuova} set={setNuova} app={app} salva={() => salva(nuova)} annulla={() => setNuova(null)} /></div>}
      <div style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Fornitore</th><th>Periodo</th><th className="num">Importo</th><th>Appartamenti</th><th></th></tr></thead>
          <tbody>
            {bollette.map((b) => mod?.id === b.id ? (
              <tr key={b.id} style={{ cursor: "default" }}><td colSpan={5} style={{ background: "#FAFAFB" }}><FormBolletta b={mod} set={setMod} app={app} salva={() => salva(mod)} annulla={() => setMod(null)} /></td></tr>
            ) : (
              <tr key={b.id} style={{ cursor: "default" }}>
                <td><div style={{ fontWeight: 500 }}>{b.fornitore} <span className="pill">{(TIPI_BOLLETTA.find(([k]) => k === b.tipo) || [0, b.tipo])[1]}</span></div>
                  <div className="muted">{[b.numero, b.indirizzo].filter(Boolean).join(" · ")}</div>
                  {b.note && <div className="muted">{b.note}</div>}</td>
                <td style={{ whiteSpace: "nowrap" }}>{dataIt(b.periodo_dal)} → {dataIt(b.periodo_al)}</td>
                <td className="num">{euro(b.importo)}</td>
                <td>{(b.id_room_types || []).length ? (b.id_room_types || []).map((id) => <span key={id} className="pill" style={{ marginRight: 4, marginBottom: 3 }}>{nome[id] || `#${id}`}</span>) : <span className="pill warn">da assegnare</span>}</td>
                <td className="num" style={{ whiteSpace: "nowrap" }}>
                  <button className="btn" style={{ padding: "4px 10px" }} onClick={() => { setNuova(null); setMod({ ...vuota, ...b, numero: b.numero || "", emessa_il: b.emessa_il || "", indirizzo: b.indirizzo || "", codice_utenza: b.codice_utenza || "", note: b.note || "" }); }}>Modifica</button>{" "}
                  <button className="btn" style={{ padding: "4px 10px", color: "var(--err)" }} onClick={() => elimina(b)}>Elimina</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!bollette.length && <Vuoto t="Nessuna bolletta." />}
      </div>
    </div>
  );
}

function FormBolletta({ b, set, app, salva, annulla }) {
  const s = (k, v) => set((x) => ({ ...x, [k]: v }));
  const scelti = new Set(b.id_room_types || []);
  const tocca = (id) => { const n = new Set(scelti); n.has(id) ? n.delete(id) : n.add(id); s("id_room_types", [...n]); };
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className="grid2">
        <Campo l="Fornitore"><input value={b.fornitore} onChange={(e) => s("fornitore", e.target.value)} placeholder="es. Enel" /></Campo>
        <Campo l="Tipo"><select value={b.tipo} onChange={(e) => s("tipo", e.target.value)}>{TIPI_BOLLETTA.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Campo>
        <Campo l="Importo totale (€)"><input type="number" step="0.01" value={b.importo} onChange={(e) => s("importo", e.target.value)} /></Campo>
        <Campo l="Periodo dal"><input type="date" value={b.periodo_dal} onChange={(e) => s("periodo_dal", e.target.value)} /></Campo>
        <Campo l="Periodo al"><input type="date" value={b.periodo_al} onChange={(e) => s("periodo_al", e.target.value)} /></Campo>
        <Campo l="Numero bolletta"><input value={b.numero} onChange={(e) => s("numero", e.target.value)} /></Campo>
        <Campo l="Indirizzo fornitura"><input value={b.indirizzo} onChange={(e) => s("indirizzo", e.target.value)} /></Campo>
        <Campo l="POD / PDR / codice cliente"><input value={b.codice_utenza} onChange={(e) => s("codice_utenza", e.target.value)} /></Campo>
        <Campo l="Note"><input value={b.note} onChange={(e) => s("note", e.target.value)} /></Campo>
      </div>
      <div>
        <label className="lab">Appartamenti su cui dividerla</label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {app.map((a) => (
            <label key={a.id_room_type} className={"pill" + (scelti.has(a.id_room_type) ? " acc" : "")} style={{ cursor: "pointer", padding: "5px 10px", gap: 6 }}>
              <input type="checkbox" checked={scelti.has(a.id_room_type)} onChange={() => tocca(a.id_room_type)} style={{ width: 13, height: 13 }} />{a.nome_kross}
            </label>
          ))}
        </div>
      </div>
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        <button className="btn" onClick={annulla}>Annulla</button>
        <button className="btn pri" onClick={salva}>Salva</button>
      </div>
    </div>
  );
}

/* Biancheria a consumo: la fattura del mese della lavanderia si divide sui check-in del mese
   degli appartamenti scelti (come fa Kross). Vale per gli appartamenti con regola «fattura del mese». */
function BiancheriaMese({ app }) {
  const [righe, setRighe] = useState(null);
  const [form, setForm] = useState(null);
  const [err, setErr] = useState("");
  const carica = useCallback(() => leggi("fat_biancheria_mese", "?select=*&order=mese.desc,id.desc").then(setRighe), []);
  useEffect(() => { carica(); }, [carica]);
  const nome = Object.fromEntries(app.map((a) => [a.id_room_type, a.nome_kross]));
  const aMese = app.filter((a) => a.regola?.biancheria_regola === "mese");
  const vuota = { mese: new Date().toISOString().slice(0, 7), fornitore: "", importo: "", ripartisci_su: aMese.map((a) => a.id_room_type), note: "" };
  const salva = async () => {
    const corpo = { mese: form.mese, fornitore: form.fornitore.trim() || null, importo: Number(form.importo) || 0, ripartisci_su: form.ripartisci_su, note: form.note || null };
    if (!/^\d{4}-\d{2}$/.test(corpo.mese) || !corpo.importo || !corpo.ripartisci_su.length) { setErr("Servono mese, importo e almeno un appartamento."); return; }
    const r = await fetch(`${SUPABASE_URL}/rest/v1/fat_biancheria_mese${form.id ? `?id=eq.${form.id}` : ""}`, {
      method: form.id ? "PATCH" : "POST", headers: intest({ "Content-Type": "application/json", Prefer: "return=minimal" }), body: JSON.stringify(corpo),
    });
    if (r.ok) { setErr(""); setForm(null); carica(); } else setErr("Salvataggio non riuscito.");
  };
  const elimina = async (x) => {
    if (!window.confirm(`Eliminare la biancheria di ${meseEsteso(x.mese)}?`)) return;
    const r = await fetch(`${SUPABASE_URL}/rest/v1/fat_biancheria_mese?id=eq.${x.id}`, { method: "DELETE", headers: intest() });
    if (r.ok) carica(); else setErr("Eliminazione non riuscita.");
  };
  const scelti = new Set(form?.ripartisci_su || []);
  const tocca = (id) => { const n = new Set(scelti); n.has(id) ? n.delete(id) : n.add(id); setForm((f) => ({ ...f, ripartisci_su: [...n] })); };
  return (
    <div className="card" style={{ overflow: "hidden" }}>
      <div className="sec" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h2>Biancheria del mese</h2>
          <div className="sub">Per la lavanderia a consumo: inserisci la fattura del mese (IVA esclusa) e si divide sui check-in del mese degli appartamenti scelti.</div>
          {!aMese.length && <div className="hint">Nessun appartamento usa ancora la regola «fattura del mese divisa sui check-in».</div>}
        </div>
        <button className="btn pri" onClick={() => setForm({ ...vuota })}>+ Aggiungi mese</button>
      </div>
      {err && <div className="sec"><div className="note warn"><Ico n="warn" />{err}</div></div>}
      {form && <div className="sec" style={{ background: "#FAFAFB", display: "grid", gap: 14 }}>
        <div className="grid2">
          <Campo l="Mese"><input type="month" value={form.mese} onChange={(e) => setForm({ ...form, mese: e.target.value })} /></Campo>
          <Campo l="Lavanderia / fornitore"><input value={form.fornitore} onChange={(e) => setForm({ ...form, fornitore: e.target.value })} placeholder="es. Le Commercial" /></Campo>
          <Campo l="Importo della fattura (€ IVA esclusa)"><input type="number" step="0.01" value={form.importo} onChange={(e) => setForm({ ...form, importo: e.target.value })} /></Campo>
          <Campo l="Note"><input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Campo>
        </div>
        <div><label className="lab">Appartamenti su cui dividerla</label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {app.map((a) => <label key={a.id_room_type} className={"pill" + (scelti.has(a.id_room_type) ? " acc" : "")} style={{ cursor: "pointer", padding: "5px 10px", gap: 6 }}>
              <input type="checkbox" checked={scelti.has(a.id_room_type)} onChange={() => tocca(a.id_room_type)} style={{ width: 13, height: 13 }} />{a.nome_kross}</label>)}
          </div></div>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}><button className="btn" onClick={() => setForm(null)}>Annulla</button><button className="btn pri" onClick={salva}>Salva</button></div>
      </div>}
      <div style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Mese</th><th>Fornitore</th><th className="num">Importo</th><th>Appartamenti</th><th></th></tr></thead>
          <tbody>{(righe || []).map((x) => (
            <tr key={x.id} style={{ cursor: "default" }}>
              <td>{meseEsteso(x.mese)}</td><td>{x.fornitore || "—"}{x.note && <div className="muted">{x.note}</div>}</td><td className="num">{euro(x.importo)}</td>
              <td>{(x.ripartisci_su || []).map((id) => <span key={id} className="pill" style={{ marginRight: 4, marginBottom: 3 }}>{nome[id] || `#${id}`}</span>)}</td>
              <td className="num" style={{ whiteSpace: "nowrap" }}><button className="btn" style={{ padding: "4px 10px" }} onClick={() => setForm({ ...vuota, ...x, fornitore: x.fornitore || "", note: x.note || "" })}>Modifica</button>{" "}
                <button className="btn" style={{ padding: "4px 10px", color: "var(--err)" }} onClick={() => elimina(x)}>Elimina</button></td>
            </tr>))}</tbody>
        </table>
        {righe && !righe.length && <Vuoto t="Nessuna fattura di biancheria inserita." />}
      </div>
    </div>
  );
}

/* ───────────────────────────── Costi e compensi ───────────────────────────── */

/* Riepilogo dei costi fissi dell'azienda (quelli non legati a un singolo appartamento), raggruppati. */
const GRUPPI_FISSI = [
  ["Struttura e consulenti", (c) => ["affitto", "altro", "bollette", "manutenzione"].includes(c.categoria)],
  ["Software e abbonamenti", (c) => c.categoria === "gestionale"],
  ["Personale", (c) => ["personale", "pulizie"].includes(c.categoria)],
];
const FORSE_MANCANO = [
  ["Compenso amministratore", "personale", /compenso amm/i], ["Royalties 5% sul fatturato", "altro", /royalt/i],
  ["Assicurazioni", "altro", /assicur/i], ["Commissioni banca Finom", "altro", /finom|banca/i],
  ["Telefono (Iliad)", "bollette", /telefon|iliad/i], ["Auto / furgone", "altro", /auto|furgon|carbur/i],
  ["Marketing e fotografo", "altro", /marketing|fotograf|pubblicit/i],
];
function CostiFissiTop() {
  const [costi, setCosti] = useState(null);
  const carica = useCallback(() => leggi("fat_costi", "?select=*&order=categoria,voce").then(setCosti), []);
  useEffect(() => { carica(); }, [carica]);
  const aggiungi = async (voce, categoria) => {
    const v = window.prompt(`${voce}: quanto al mese, senza IVA? (per costi annuali dividi per 12)`);
    const n = Number(String(v || "").replace(",", "."));
    if (!v || !isFinite(n)) return;
    await fetch(`${SUPABASE_URL}/rest/v1/fat_costi`, { method: "POST", headers: intest({ "Content-Type": "application/json", Prefer: "return=minimal" }),
      body: JSON.stringify({ id_room_type: null, voce, categoria, importo_mensile: n, note: `Inserito dall'app il ${new Date().toLocaleDateString("it-IT")}`, aggiornato_il: new Date().toISOString() }) });
    carica();
  };
  if (!costi) return null;
  return <CostiFissi costi={costi} aggiungi={aggiungi} />;
}
function CostiFissi({ costi, aggiungi }) {
  const m = new Date().toISOString().slice(0, 7);
  const gen = costi.filter((c) => c.id_room_type == null);
  const attivi = gen.filter((c) => attivoNelMese(c, m));
  const tolti = gen.filter((c) => !attivoNelMese(c, m));
  const tot = attivi.reduce((t, c) => t + (Number(c.importo_mensile) || 0), 0);
  const affitti = costi.filter((c) => c.id_room_type != null && c.categoria === "affitto" && attivoNelMese(c, m)).reduce((t, c) => t + (Number(c.importo_mensile) || 0), 0);
  const mancano = FORSE_MANCANO.filter(([, , re]) => !gen.some((c) => re.test(c.voce)));
  const usati = new Set();
  return (
    <div className="card" style={{ padding: 16, display: "grid", gap: 14 }}>
      <div className="row" style={{ alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
        <div><h2 style={{ margin: 0 }}>Costi fissi dell'azienda</h2><div className="sub">Quelli che paghi ogni mese comunque, a prescindere dalle prenotazioni · {meseEsteso(m)} · senza IVA</div></div>
        <div style={{ textAlign: "right" }}><div style={{ fontSize: 24, fontWeight: 700 }}>{euro(tot)}</div><div className="muted" style={{ fontSize: 12 }}>al mese · {euro(tot * 12)} all'anno</div></div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 20 }}>
        {GRUPPI_FISSI.map(([nome, f]) => {
          const lista = attivi.filter((c) => !usati.has(c.id) && f(c)).sort((a, b) => b.importo_mensile - a.importo_mensile);
          lista.forEach((c) => usati.add(c.id));
          const sub = lista.reduce((t, c) => t + (Number(c.importo_mensile) || 0), 0);
          return (
            <div key={nome}>
              <div className="row" style={{ borderBottom: "1px solid var(--line)", paddingBottom: 4, marginBottom: 4 }}><b>{nome}</b><b>{euro(sub)}</b></div>
              {lista.length ? lista.map((c) => (
                <div key={c.id} className="row" style={{ padding: "4px 0", alignItems: "baseline" }}>
                  <span style={{ flex: 1 }}>{c.voce}{c.note && <div className="muted" style={{ fontSize: 11 }}>{c.note.length > 90 ? c.note.slice(0, 90) + "…" : c.note}</div>}</span>
                  <span style={{ fontVariantNumeric: "tabular-nums" }}>{euro(Number(c.importo_mensile) || 0)}</span>
                </div>
              )) : <div className="muted" style={{ fontSize: 12 }}>Nessuna voce.</div>}
            </div>
          );
        })}
      </div>
      {affitti > 0 && <div className="muted" style={{ fontSize: 12 }}>A parte, non contati qui: affitti delle sublocazioni {euro(affitti)} al mese (si tolgono appartamento per appartamento).</div>}
      {tolti.length > 0 && <div className="muted" style={{ fontSize: 12 }}>Non più attivi: {tolti.map((c) => c.voce).join(", ")}.</div>}
      {mancano.length > 0 && (
        <div className="note warn" style={{ display: "grid", gap: 8 }}>
          <div><Ico n="warn" />Forse mancano queste voci. Se le paghi, clicca e metti l'importo al mese:</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{mancano.map(([v, cat]) => <button key={v} className="btn" onClick={() => aggiungi(v, cat)}>+ {v}</button>)}</div>
        </div>
      )}
    </div>
  );
}

function Costi({ modello }) {
  const [dati, setDati] = useState(null);
  const [nuovo, setNuovo] = useState(null);
  const [msg, setMsg] = useState("");
  const carica = useCallback(async () => {
    const [costi, compensi, { app, team }, bollette] = await Promise.all([
      leggi("fat_costi", "?select=*&order=categoria,voce"), leggi("fat_compensi", "?select=*&order=persona"), caricaAnagrafica(),
      leggi("fat_bollette", "?select=*&order=periodo_dal.desc"),
    ]);
    setDati({ costi, compensi, app, team, bollette });
  }, []);
  useEffect(() => { carica(); }, [carica]);
  if (!dati) return <Vuoto t="Carico i costi…" />;

  const nomeApp = Object.fromEntries(dati.app.map((a) => [a.id_room_type, a.nome_kross]));
  const appModello = dati.app.filter((a) => (a.regola?.modello || a.tipo_gestione || "gestione") === modello);
  const idsModello = new Set(appModello.map((a) => a.id_room_type));
  const generali = dati.costi.filter((c) => c.id_room_type == null);
  const perApp = dati.costi.filter((c) => c.id_room_type != null && idsModello.has(c.id_room_type));
  const totGen = generali.filter((c) => attivoNelMese(c, new Date().toISOString().slice(0, 7))).reduce((s, c) => s + Number(c.importo_mensile || 0), 0);
  const pms = [...new Set(dati.app.map((a) => String(a.prop?.gestore_interno || "").trim()).filter(Boolean))].sort();

  const salvaCosto = async (c) => {
    const corpo = { id_room_type: c.id_room_type === "" || c.id_room_type == null ? null : Number(c.id_room_type), voce: c.voce.trim(), categoria: c.categoria,
      ripartisci_su: c.id_room_type == null && (c.ripartisci_su || []).length ? c.ripartisci_su : null,
      importo_mensile: Number(c.importo_mensile) || 0, dal: c.dal || null, al: c.al || null, note: c.note || null, aggiornato_il: new Date().toISOString() };
    if (!corpo.voce) { setMsg("Scrivi il nome della voce."); return false; }
    const r = await fetch(`${SUPABASE_URL}/rest/v1/fat_costi${c.id ? `?id=eq.${c.id}` : ""}`, {
      method: c.id ? "PATCH" : "POST", headers: intest({ "Content-Type": "application/json", Prefer: "return=minimal" }), body: JSON.stringify(corpo),
    });
    setMsg(r.ok ? "" : "Salvataggio non riuscito."); if (r.ok) { setNuovo(null); carica(); }
    return r.ok;
  };
  const eliminaCosto = async (c) => {
    if (!window.confirm(`Eliminare «${c.voce}»?`)) return;
    const r = await fetch(`${SUPABASE_URL}/rest/v1/fat_costi?id=eq.${c.id}`, { method: "DELETE", headers: intest() });
    if (r.ok) carica(); else setMsg("Eliminazione non riuscita.");
  };
  const salvaCompenso = async (persona, campi) => inserisciOAggiorna("fat_compensi", { persona, ...campi, aggiornato_il: new Date().toISOString() }, "persona");

  const Tabella = ({ righe, conApp }) => (
    <table>
      <thead><tr>{conApp && <th>Appartamento</th>}<th>Voce</th><th>Categoria</th><th className="num">Al mese</th><th>Periodo</th><th></th></tr></thead>
      <tbody>{righe.map((c) => <RigaCosto key={c.id} c={c} conApp={conApp} nomeApp={nomeApp} salva={salvaCosto} elimina={eliminaCosto} />)}</tbody>
    </table>
  );

  return (
    <div style={{ display: "grid", gap: 16, maxWidth: 1180 }}>
      {msg && <div className="note warn"><Ico n="warn" />{msg}</div>}

      {modello === "sublocazione" && <Bollette app={appModello} bollette={dati.bollette} ricarica={carica} />}
      <BiancheriaMese app={appModello} />

      <div className="card" style={{ overflow: "hidden" }}>
        <div className="sec" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div><h2>Costi dei singoli appartamenti</h2><div className="sub">{modello === "sublocazione" ? "Affitto al proprietario, pulizie, manutenzione… (le bollette stanno sopra)." : "Eventuali costi che restano a carico di Valente."}</div></div>
          <button className="btn pri" onClick={() => setNuovo({ id_room_type: appModello[0]?.id_room_type ?? "", voce: "", categoria: modello === "sublocazione" ? "affitto" : "altro", importo_mensile: "", dal: "", al: "", note: "" })}>+ Aggiungi costo</button>
        </div>
        {nuovo && nuovo.id_room_type !== null && (
          <div className="sec" style={{ background: "#FAFAFB" }}>
            <FormCosto c={nuovo} set={setNuovo} app={appModello} salva={() => salvaCosto(nuovo)} annulla={() => setNuovo(null)} />
          </div>
        )}
        {perApp.length ? <div style={{ overflowX: "auto" }}><Tabella righe={perApp} conApp /></div> : <Vuoto t="Nessun costo inserito per questi appartamenti." />}
      </div>

      <div className="card" style={{ overflow: "hidden" }} id="costi-generali">
        <div className="sec" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div><h2>Costi generali</h2><div className="sub">Gestionale, software, abbonamenti: divisi in parti uguali sui {dati.app.length} appartamenti di Kross. Oggi {euro(totGen)} al mese, {euro(totGen / (dati.app.length || 1))} ad appartamento.</div></div>
          <button className="btn" onClick={() => setNuovo({ id_room_type: null, voce: "", categoria: "gestionale", importo_mensile: "", dal: "", al: "", note: "" })}>+ Aggiungi costo generale</button>
        </div>
        {nuovo && nuovo.id_room_type === null && (
          <div className="sec" style={{ background: "#FAFAFB" }}>
            <FormCosto c={nuovo} set={setNuovo} generale tutti={dati.app} salva={() => salvaCosto(nuovo)} annulla={() => setNuovo(null)} />
          </div>
        )}
        {generali.length ? <div style={{ overflowX: "auto" }}><Tabella righe={generali} /></div> : <Vuoto t="Nessun costo generale." />}
      </div>

      <div className="card" style={{ overflow: "hidden" }}>
        <div className="sec"><h2>Compensi dei property manager</h2><div className="sub">Il fisso mensile si divide sugli appartamenti che la persona segue; la % si applica al ricavo di Valente di quegli appartamenti. Una % diversa per un singolo appartamento si imposta sulla sua scheda.</div></div>
        {pms.map((p) => <RigaCompenso key={p} persona={p} c={dati.compensi.find((x) => x.persona.toLowerCase() === p.toLowerCase())} n={dati.app.filter((a) => String(a.prop?.gestore_interno || "").trim() === p).length} salva={salvaCompenso} />)}
      </div>
    </div>
  );
}

function FormCosto({ c, set, app, generale, salva, annulla, tutti = [] }) {
  const s = (k, v) => set((x) => ({ ...x, [k]: v }));
  const scelti = new Set(c.ripartisci_su || []);
  const tocca = (id) => { const n = new Set(scelti); n.has(id) ? n.delete(id) : n.add(id); s("ripartisci_su", [...n]); };
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className="grid2">
        {!generale && <Campo l="Appartamento"><select value={c.id_room_type ?? ""} onChange={(e) => s("id_room_type", e.target.value)}>{app.map((a) => <option key={a.id_room_type} value={a.id_room_type}>{a.nome_kross}</option>)}</select></Campo>}
        <Campo l="Voce"><input value={c.voce} onChange={(e) => s("voce", e.target.value)} placeholder={generale ? "es. Kross Booking" : "es. Luce Enel"} /></Campo>
        <Campo l="Categoria"><select value={c.categoria} onChange={(e) => s("categoria", e.target.value)}>{CATEGORIE_COSTO.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Campo>
        <Campo l="Importo al mese (€)" h="Per costi annuali o bimestrali, dividi per mese."><input type="number" step="0.01" value={c.importo_mensile} onChange={(e) => s("importo_mensile", e.target.value)} /></Campo>
        <Campo l="Dal (facoltativo)"><input type="date" value={c.dal || ""} onChange={(e) => s("dal", e.target.value)} /></Campo>
        <Campo l="Al (facoltativo)"><input type="date" value={c.al || ""} onChange={(e) => s("al", e.target.value)} /></Campo>
        <Campo l="Note"><input value={c.note || ""} onChange={(e) => s("note", e.target.value)} /></Campo>
      </div>
      {generale && tutti.length > 0 && (
        <div>
          <label className="lab">Su quali appartamenti si divide <Info t="Nessuno spuntato = diviso su tutti gli appartamenti. Spunta solo quelli interessati, es. lo stipendio dell'addetta alle pulizie sugli appartamenti che pulisce." /></label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {tutti.map((a) => (
              <label key={a.id_room_type} className={"pill" + (scelti.has(a.id_room_type) ? " acc" : "")} style={{ cursor: "pointer", padding: "5px 10px", gap: 6 }}>
                <input type="checkbox" checked={scelti.has(a.id_room_type)} onChange={() => tocca(a.id_room_type)} style={{ width: 13, height: 13 }} />{a.nome_kross.trim()}
              </label>
            ))}
          </div>
          <div className="hint">{scelti.size ? `Diviso su ${scelti.size} appartamenti.` : "Diviso su tutti gli appartamenti."}</div>
        </div>
      )}
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        <button className="btn" onClick={annulla}>Annulla</button>
        <button className="btn pri" onClick={salva}>Salva</button>
      </div>
    </div>
  );
}

function RigaCosto({ c, conApp, nomeApp, salva, elimina }) {
  const [mod, setMod] = useState(null);
  if (mod) return (
    <tr style={{ cursor: "default" }}><td colSpan={conApp ? 6 : 5} style={{ background: "#FAFAFB" }}>
      <FormCosto c={mod} set={setMod} generale={!conApp} tutti={Object.entries(nomeApp).map(([id, n]) => ({ id_room_type: Number(id), nome_kross: n }))} app={Object.entries(nomeApp).map(([id, n]) => ({ id_room_type: Number(id), nome_kross: n }))} salva={async () => { if (await salva(mod)) setMod(null); }} annulla={() => setMod(null)} />
    </td></tr>
  );
  const periodo = c.dal || c.al ? `${c.dal ? dataIt(c.dal) : "…"} → ${c.al ? dataIt(c.al) : "…"}` : "sempre";
  return (
    <tr style={{ cursor: "default" }}>
      {conApp && <td style={{ fontWeight: 500 }}>{nomeApp[c.id_room_type] || `#${c.id_room_type}`}</td>}
      <td>{c.voce}{c.note && <div className="muted">{c.note}</div>}{(c.ripartisci_su || []).length > 0 && <div className="muted">diviso su: {c.ripartisci_su.map((id) => nomeApp[id] || `#${id}`).join(", ")}</div>}</td>
      <td><span className="pill">{etiCat(c.categoria)}</span></td>
      <td className="num">{euro(c.importo_mensile)}</td>
      <td className="muted">{periodo}</td>
      <td className="num" style={{ whiteSpace: "nowrap" }}>
        <button className="btn" style={{ padding: "4px 10px" }} onClick={() => setMod({ ...c, dal: c.dal || "", al: c.al || "", note: c.note || "" })}>Modifica</button>{" "}
        <button className="btn" style={{ padding: "4px 10px", color: "var(--err)" }} onClick={() => elimina(c)}>Elimina</button>
      </td>
    </tr>
  );
}

function RigaCompenso({ persona, c, n, salva }) {
  const [f, setF] = useState(c?.fisso_mensile ?? "");
  const [p, setP] = useState(c?.pct_provvigione ?? "");
  const [nota, setNota] = useState(c?.note ?? "");
  const [per, setPer] = useState(() => (c?.periodi || []).map((x) => ({ dal: x.dal || "", al: x.al || "", pct: x.pct ?? "" })));
  const [ok, setOk] = useState(null);
  const pulisci = (l) => l.filter((x) => x.pct !== "" && x.pct != null).map((x) => ({ dal: x.dal || null, al: x.al || null, pct: Number(x.pct) }));
  const cambiato = String(f) !== String(c?.fisso_mensile ?? "") || String(p) !== String(c?.pct_provvigione ?? "") || nota !== (c?.note ?? "")
    || JSON.stringify(pulisci(per)) !== JSON.stringify(c?.periodi || []);
  const setRiga = (i, k, v) => { setPer(per.map((x, n) => (n === i ? { ...x, [k]: v } : x))); setOk(null); };
  return (
    <div style={{ padding: "14px 22px", borderTop: "1px solid var(--line2)" }}>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(180px,1.2fr) 150px 170px minmax(180px,2fr) auto", gap: 12, alignItems: "end" }}>
        <div><div style={{ fontWeight: 500 }}>{persona}</div><div className="muted">{n} appartamenti</div></div>
        <Campo l="Fisso al mese (€)"><input type="number" step="0.01" value={f} onChange={(e) => { setF(e.target.value); setOk(null); }} placeholder="nessuno" /></Campo>
        <Campo l="% sulla nostra provvigione"><input type="number" step="0.01" value={p} onChange={(e) => { setP(e.target.value); setOk(null); }} placeholder="nessuna" /></Campo>
        <Campo l="Note"><input value={nota} onChange={(e) => { setNota(e.target.value); setOk(null); }} /></Campo>
        <button className="btn" disabled={!cambiato} style={{ minWidth: 90, justifyContent: "center" }}
          onClick={async () => setOk(await salva(persona, { fisso_mensile: f === "" ? null : Number(f), pct_provvigione: p === "" ? null : Number(p), note: nota || null, periodi: pulisci(per) }))}>
          {ok === true ? <><Ico n="check" s={14} />Salvato</> : ok === false ? "Errore" : "Salva"}
        </button>
      </div>
      <div style={{ marginTop: 10 }}>
        <div className="muted" style={{ fontSize: 12.5, marginBottom: 6 }}>% diverse per periodo (conta la data di arrivo della prenotazione; fuori dai periodi vale la % qui sopra)</div>
        {per.map((x, i) => (
          <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6, flexWrap: "wrap" }}>
            <span className="muted">dal</span><input type="date" value={x.dal} onChange={(e) => setRiga(i, "dal", e.target.value)} style={{ width: 150 }} />
            <span className="muted">al</span><input type="date" value={x.al} onChange={(e) => setRiga(i, "al", e.target.value)} style={{ width: 150 }} />
            <input type="number" step="0.01" value={x.pct} onChange={(e) => setRiga(i, "pct", e.target.value)} style={{ width: 90 }} placeholder="%" /><span className="muted">%</span>
            <button className="btn btn-xs" onClick={() => { setPer(per.filter((_, n) => n !== i)); setOk(null); }}>Togli</button>
          </div>
        ))}
        <button className="btn btn-xs" onClick={() => { setPer([...per, { dal: "", al: "", pct: "" }]); setOk(null); }}>+ Aggiungi periodo</button>
      </div>
    </div>
  );
}

/* ───────────────────────────── Agenti: quali appartamenti ha portato ognuno ─────────────────────────────
   L'agente di un appartamento sta in proprieta.agente (uno solo per appartamento); la sua quota
   in fat_regole.agente_pct, % sulla provvigione di Valente senza IVA (20% per i mandati attuali). */

function Persone({ ruolo }) {
  const pm = ruolo === "pm";
  const campo = pm ? "gestore_interno" : "agente";
  const [dati, setDati] = useState(null);
  const [sel, setSel] = useState("");
  const [cerca, setCerca] = useState("");
  const [lav, setLav] = useState(null);
  const [msg, setMsg] = useState("");
  const anno = String(new Date().getFullYear());

  const carica = useCallback(async () => {
    const [{ app, team, soloCrm }, pren, compensi] = await Promise.all([
      caricaAnagrafica(),
      leggiTutto("v_fat_prenotazione", `?select=id_room_type,mese_rendiconto,prov_netta,valente_reale_netto&mese_rendiconto=like.${anno}-*`),
      leggi("fat_compensi", "?select=*"),
    ]);
    setDati({ app: app.filter((a) => !chiusoApp(a)), team, soloCrm, pren, compensi });
  }, [anno]);
  useEffect(() => { carica(); }, [carica]);

  const agenti = useMemo(() => {
    if (!dati) return [];
    const nomi = new Map();
    dati.team.filter((t) => (pm ? /property|pm|manager|burocr|titolare/i : /agent/i).test(t.ruolo)).forEach((t) => nomi.set(t.nome.toLowerCase(), t.nome));
    [...dati.app, ...dati.soloCrm].forEach((a) => { const n = String(a.prop?.[campo] || "").trim(); if (n && !nomi.has(n.toLowerCase())) nomi.set(n.toLowerCase(), n); });
    return [...nomi.values()].sort((a, b) => a.localeCompare(b, "it")).map((nome) => {
      const mie = [...dati.app, ...dati.soloCrm].filter((a) => String(a.prop?.[campo] || "").trim().toLowerCase() === nome.toLowerCase());
      const comp = dati.compensi.find((c) => c.persona.toLowerCase() === nome.toLowerCase());
      const maturato = mie.filter((a) => a.id_room_type != null).reduce((s, a) => {
        const pctDi = (p) => pm ? (a.regola?.pm_pct != null ? Number(a.regola.pm_pct) : pctPmAllaData(comp, p)) : Number(a.regola?.agente_pct) || 0;
        return s + dati.pren.filter((p) => p.id_room_type === a.id_room_type).reduce((x, p) => x + (Number(p.valente_reale_netto ?? p.prov_netta) || 0) * pctDi(p) / 100, 0);
      }, 0);
      return { nome, n: mie.length, maturato, comp, nelTeam: dati.team.some((t) => t.nome.toLowerCase() === nome.toLowerCase()) };
    }).filter((x) => x.n > 0 || x.comp);
  }, [dati]);
  useEffect(() => { if (!sel && agenti.length) setSel(agenti[0].nome); }, [agenti, sel]);

  if (!dati) return <Vuoto t="Carico gli agenti…" />;
  const tutti = [...dati.app, ...dati.soloCrm].sort((a, b) => String(a.nome_kross).localeCompare(String(b.nome_kross), "it"));
  const q = cerca.trim().toLowerCase();
  const lista = tutti.filter((a) => !q || [a.nome_kross, a.citta, nomeOwn(a.own), a.prop?.[campo]].some((x) => String(x || "").toLowerCase().includes(q)));
  const suo = (a) => String(a.prop?.[campo] || "").trim().toLowerCase() === sel.toLowerCase();
  const chiave = (a) => (a.soloCrm ? `p${a.prop.id}` : `k${a.id_room_type}`);

  const spunta = async (a) => {
    if (!a.prop) return;
    const togli = suo(a);
    const altro = String(a.prop[campo] || "").trim();
    if (!togli && altro && !window.confirm(`«${a.nome_kross.trim()}» oggi è di ${altro}. Lo passo a ${sel}?`)) return;
    setLav(chiave(a)); setMsg("");
    let ok = await aggiorna("proprieta", `id=eq.${a.prop.id}`, { [campo]: togli ? null : sel });
    const gestione = (a.regola?.modello || a.tipo_gestione || "gestione") === "gestione";
    if (ok && !pm && a.id_room_type != null && gestione) {
      const pct = togli ? null : a.regola?.agente_pct > 0 ? a.regola.agente_pct : 20;
      ok = await inserisciOAggiorna("fat_regole", { id_room_type: a.id_room_type, agente_pct: pct, aggiornato_il: new Date().toISOString() }, "id_room_type");
    }
    if (!ok) setMsg("Salvataggio non riuscito.");
    await carica(); setLav(null);
  };
  const cambiaPct = async (a, v) => {
    const ok = await inserisciOAggiorna("fat_regole", { id_room_type: a.id_room_type, [pm ? "pm_pct" : "agente_pct"]: v === "" ? null : Number(v), aggiornato_il: new Date().toISOString() }, "id_room_type");
    if (!ok) setMsg("Salvataggio non riuscito."); else carica();
  };
  const ag = agenti.find((x) => x.nome === sel);

  return (
    <div className="split">
      <div className="card" style={{ overflow: "hidden" }}>
        <div className="sec" style={{ padding: "14px 16px" }}><h2>{pm ? "Property manager" : "Agenti"}</h2><div className="sub">{pm ? `Parte variabile maturata nel ${anno} (% sul ricavo); il fisso è indicato a parte.` : `Provvigione maturata nel ${anno} (sulla nostra provvigione, IVA esclusa).`}</div></div>
        <div className="alist" style={{ minHeight: 0 }}>
          {agenti.map((x) => (
            <div key={x.nome} className={"aitem" + (sel === x.nome ? " on" : "")} onClick={() => setSel(x.nome)}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 500 }}>{x.nome}</div>
                <div className="muted">{x.n} appartamenti{pm && x.comp?.fisso_mensile ? ` · fisso ${euro(x.comp.fisso_mensile)}/mese` : ""}{!x.nelTeam ? " · non è nel team" : ""}</div>
              </div>
              <span className="num" style={{ fontWeight: 600, fontSize: 13 }}>{euro(x.maturato)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="card" style={{ overflow: "hidden" }}>
        <div className="sec" style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div>
            <h2 style={{ fontSize: 17 }}>{sel || "—"}</h2>
            <div className="sub">{pm ? "Spunta gli appartamenti che gestisce. Sulla riga puoi mettere una % diversa solo per quell'appartamento; fisso e % generali stanno in «Costi e compensi»." : "Spunta gli appartamenti che ha portato. La quota parte dal 20% e si cambia sulla riga."}</div>
            {pm && ag && <div className="hint">Compenso: {ag.comp?.fisso_mensile ? `${euro(ag.comp.fisso_mensile)} al mese` : "nessun fisso"} · {ag.comp?.pct_provvigione != null ? `${String(ag.comp.pct_provvigione).replace(".", ",")}% della nostra provvigione` : "nessuna %"}{(ag.comp?.periodi || []).length ? ` · per periodo: ${ag.comp.periodi.map((x) => `${x.pct}% ${x.dal ? "dal " + x.dal.split("-").reverse().join("/") : ""}${x.al ? " fino al " + x.al.split("-").reverse().join("/") : ""}`.trim()).join(" · ")}` : ""}</div>}
            {ag && !ag.nelTeam && <div className="hint" style={{ color: "var(--warn)" }}>Questo nome non corrisponde a nessun collaboratore del CRM: conviene spostare i suoi appartamenti sul nome giusto.</div>}
          </div>
          <Cerca v={cerca} set={setCerca} ph="Cerca appartamento…" w={280} />
        </div>
        {msg && <div className="sec"><div className="note warn"><Ico n="warn" />{msg}</div></div>}
        <div style={{ maxHeight: "calc(100vh - 300px)", overflow: "auto" }}>
          <table>
            <thead><tr><th style={{ width: 40 }}></th><th>Appartamento</th><th>Modello</th><th>Oggi è di</th><th className="num">{pm ? "% solo qui" : "Quota"}</th></tr></thead>
            <tbody>
              {lista.map((a) => {
                const mio = suo(a), gest = (a.regola?.modello || a.tipo_gestione || "gestione") === "gestione";
                const altro = String(a.prop?.[campo] || "").trim();
                return (
                  <tr key={chiave(a)} style={{ cursor: a.prop ? "pointer" : "default", opacity: lav === chiave(a) ? 0.5 : 1 }} className={mio ? "sel" : ""} onClick={() => spunta(a)}>
                    <td><input type="checkbox" checked={mio} disabled={!a.prop} readOnly /></td>
                    <td><div style={{ fontWeight: 500 }}>{a.nome_kross.trim()}</div><div className="muted">{[a.citta, nomeOwn(a.own), a.soloCrm && "non ancora su Kross", !a.prop && "da collegare a una proprietà"].filter(Boolean).join(" · ")}</div></td>
                    <td><span className="pill">{gest ? "Gestione" : "Sublocazione"}</span></td>
                    <td className="muted">{altro && !mio ? altro : mio ? "—" : "nessuno"}</td>
                    <td className="num" onClick={(e) => e.stopPropagation()}>
                      {mio && (gest || pm) && a.id_room_type != null
                        ? <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><input type="number" step="0.5" defaultValue={(pm ? a.regola?.pm_pct : a.regola?.agente_pct) ?? ""} placeholder={pm ? "—" : ""} onBlur={(e) => e.target.value !== String((pm ? a.regola?.pm_pct : a.regola?.agente_pct) ?? "") && cambiaPct(a, e.target.value)} style={{ width: 80, padding: "5px 8px", textAlign: "right" }} />%</span>
                        : <span className="muted">{mio && !gest ? "—" : ""}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────────── Rendiconto mensile ─────────────────────────────
   Una riga per prenotazione (mese del check-in), voce per voce fino al netto, raggruppate per
   appartamento con i subtotali. Si scarica in Excel o si stampa. */

const COLONNE_G = [
  ["arrivo", "Arrivo"], ["ospite", "Ospite"], ["canale", "Canale"], ["notti", "Notti"],
  ["pernottamenti", "Pernottamenti"], ["pulizieOspite", "Pulizie ospite"], ["ota", "Comm. OTA + IVA"], ["costoPul", "Costo ditta pulizie"],
  ["base", "Base di calcolo"], ["percValente", "% Valente"], ["proprietario", "Totale proprietario"], ["imposta", "Imposta trattenuta"],
  ["netto", "Netto proprietario"], ["agente", "Agente"], ["pm", "Property manager"], ["resta", "Resta a Valente"],
];
const COLONNE_S = [
  ["arrivo", "Arrivo"], ["ospite", "Ospite"], ["canale", "Canale"], ["notti", "Notti"],
  ["pernottamenti", "Pernottamenti"], ["pulizieOspite", "Pulizie ospite"], ["totale", "Totale ospite"], ["ota", "Comm. OTA + IVA"],
  ["ricavo", "Ricavo (senza IVA, − OTA)"], ["costoPul", "Costo pulizia"], ["pm", "Property manager"], ["resta", "Resta a Valente"],
];
/* Per ogni colonna del rendiconto: con IVA, senza IVA o IVA non prevista (soldi del proprietario, imposte). */
const IVA_COL_G = { pernottamenti: "no", pulizieOspite: "con", ota: "con", costoPul: "senza", base: "no", percValente: "con", proprietario: "no", imposta: "no", netto: "no", agente: "senza", pm: "senza", resta: "senza" };
const IVA_COL_S = { pernottamenti: "con", pulizieOspite: "con", totale: "con", ota: "senza", ricavo: "senza", costoPul: "senza", pm: "senza", resta: "senza" };
const NUMERICHE = new Set(["notti", "pernottamenti", "pulizieOspite", "ota", "costoPul", "base", "percValente", "proprietario", "imposta", "netto", "agente", "pm", "resta", "totale", "ricavo"]);

/* Notti di un soggiorno che cadono nel mese m (YYYY-MM): l'ultima notte è quella prima della partenza. */
function nottiNelMese(r, m) {
  if (!r.arrivo || !r.partenza || !m) return 0;
  const [y, mm] = m.split("-").map(Number);
  const ini = Date.UTC(y, mm - 1, 1), fin = Date.UTC(y, mm, 1);
  const a = Date.parse(r.arrivo.slice(0, 10) + "T00:00:00Z"), p = Date.parse(r.partenza.slice(0, 10) + "T00:00:00Z");
  return Math.max(0, Math.round((Math.min(p, fin) - Math.max(a, ini)) / 864e5));
}
const mesiDelSoggiorno = (r) => {
  const out = new Set(); if (!r.arrivo || !r.partenza) return out;
  const d = new Date(r.arrivo.slice(0, 10) + "T00:00:00Z"), p = new Date(r.partenza.slice(0, 10) + "T00:00:00Z");
  while (d < p) { out.add(d.toISOString().slice(0, 7)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
};

/* Rendiconto mensile: come si dividono i soldi del mese, sommando tutte le prenotazioni mostrate.
   Ogni importo è già moltiplicato per la quota del mese (competenza). */
function RipartoMese({ voci, sub }) {
  const t = { tot: 0, ota: 0, prop: 0, imposta: 0, netto: 0, provv: 0, pulOsp: 0, pulDitta: 0, bianc: 0, altre: 0, pm: 0, agente: 0, resta: 0, ivaVal: 0, ricavo: 0, s: {} };
  voci.forEach(({ r, c, f }) => {
    const n = (x) => (Number(x) || 0) * f;
    const { tot, s } = scomponi(r, c);
    t.tot += tot * f; SOLDI.forEach(([k]) => { t.s[k] = (t.s[k] || 0) + (s[k] || 0) * f; });
    t.pm += c.pm * f; t.agente += c.agente * f; t.resta += c.resta * f; t.ricavo += c.ricavo * f;
    t.pulDitta += (c.aCaricoProprietario ? 0 : (c.pulizia || 0)) * f; t.bianc += (c.biancheriaNoi || 0) * f; t.altre += (c.vociValente || 0) * f;
    if (c.sub) { t.ota += n(r.ota); t.ivaVal += Math.max(tot - c.ricavo - (Number(r.ota) || 0), 0) * f; }
    else {
      t.ota += n(r.ota) + n(r.ota_iva);
      t.prop += n(r.quota_proprietario_lorda); t.imposta += n(r.cedolare);
      t.netto += r.netto_proprietario != null ? n(r.netto_proprietario) : n(r.quota_proprietario_lorda) - n(r.cedolare);
      t.provv += (c.ricavo - c.pulizieNoi) * f; t.pulOsp += c.pulizieNoi * f;
      t.ivaVal += ((c.ricavo - c.pulizieNoi) * 0.22 + (c.pulizieNoi > 0 ? (Number(r.pulizie) || 0) - c.pulizieNoi : 0)) * f;
    }
  });
  const pos = SOLDI.map(([k, l, col]) => [k, l, col, Math.max(t.s[k] || 0, 0)]).filter((x) => x[3] > 0.5);
  const somma = pos.reduce((a, x) => a + x[3], 0) || 1;
  const P = (v) => (t.tot > 0 ? `${pct((v / t.tot) * 100)}` : "");
  const Riga = ({ l, v, segno, iva, forte, nota, colore }) => (
    <div className="row" style={{ alignItems: "baseline", padding: "5px 0", borderTop: forte ? "1px solid var(--line)" : "none", fontWeight: forte ? 700 : 400 }}>
      <span style={{ flex: 1 }}>{colore && <i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 3, background: colore, marginRight: 7 }} />}{l}{iva && <> <Iva k={iva} /></>}{nota && <div className="muted" style={{ fontSize: 11.5, fontWeight: 400 }}>{nota}</div>}</span>
      <span style={{ fontVariantNumeric: "tabular-nums", color: forte && v < 0 ? "var(--err)" : undefined }}>{segno}{euro(Math.abs(v))}</span>
    </div>
  );
  const prov3 = [["Valente", t.provv - t.pm - t.agente, "#16A34A"], ["Property manager", t.pm, "#EAB308"], ["Agenti", t.agente, "#8B5CF6"]];
  return (
    <div className="card" style={{ padding: 16, display: "grid", gap: 16, breakInside: "avoid" }}>
      <div>
        <h3 style={{ fontSize: 15, margin: 0 }}>Come si dividono i soldi del mese</h3>
        <div className="muted" style={{ fontSize: 12 }}>Pagato dagli ospiti {euro(t.tot)} · somma di tutte le prenotazioni qui sotto</div>
      </div>
      <div style={{ display: "flex", height: 18, borderRadius: 99, overflow: "hidden", background: "var(--line2)" }}>
        {pos.map(([k, l, col, v]) => <div key={k} title={`${l}: ${euro(v)}`} style={{ width: `${(v / somma) * 100}%`, background: col }} />)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 24 }}>
        <div>
          <div className="muted" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 4 }}>Dove vanno i soldi degli ospiti</div>
          {pos.map(([k, l, col, v]) => <Riga key={k} l={<>{l} <span className="muted">{P(v)}</span></>} v={v} colore={col} />)}
          {Math.abs(t.tot - somma) > 1 && <Riga l={<>Altro, non ripartito <span className="muted">{P(t.tot - somma)}</span></>} v={t.tot - somma} segno={t.tot - somma < 0 ? "− " : ""} colore="var(--line)" nota="differenze tra il pagato e il rendiconto Kross (tassa di soggiorno, sconti, arrotondamenti): da controllare" />}
          <Riga l="Pagato dagli ospiti" v={t.tot} forte />
        </div>
        <div>
          <div className="muted" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 4 }}>Il conto di Valente · tutto senza IVA</div>
          {sub ? <>
            <Riga l="Ricavo" iva="senza" v={t.ricavo} nota="incasso senza IVA meno commissione del portale" />
            <Riga l="Ditta pulizie" v={t.pulDitta} segno="− " />
            {t.bianc > 0.005 && <Riga l="Biancheria" v={t.bianc} segno="− " />}
            <Riga l="Property manager" v={t.pm} segno="− " />
          </> : <>
            <div style={{ display: "flex", gap: 10, alignItems: "stretch", margin: "2px 0 6px" }}>
              <div style={{ minWidth: 150 }}>
                <div className="muted" style={{ fontSize: 12 }}>Provvigione <Iva k="senza" /></div>
                <div style={{ fontSize: 20, fontWeight: 700 }}>{euro(t.provv)}</div>
                <div className="muted" style={{ fontSize: 11.5 }}>{euro(t.provv * 1.22)} con IVA</div>
              </div>
              <div style={{ fontSize: 46, lineHeight: 1, color: "var(--line)", fontWeight: 200 }}>{"{"}</div>
              <div style={{ flex: 1, display: "grid", alignContent: "center" }}>
                {prov3.map(([l, v, col]) => <div key={l} className="row" style={{ padding: "2px 0" }}><span><i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 3, background: col, marginRight: 7 }} />{l}</span><span><b>{euro(v)}</b> <span className="muted">{t.provv > 0 ? pct((v / t.provv) * 100) : ""}</span></span></div>)}
              </div>
            </div>
            <Riga l="Provvigione Valente" v={t.provv} nota="% sulla base di calcolo (dalla fattura Kross quando c'è)" />
            <Riga l="Pulizie pagate dagli ospiti" v={t.pulOsp} segno="+ " />
            <Riga l="Ditta pulizie" v={t.pulDitta} segno="− " nota={t.pulOsp ? `margine pulizie ${euro(t.pulOsp - t.pulDitta)}` : null} />
            {t.bianc > 0.005 && <Riga l="Biancheria" v={t.bianc} segno="− " />}
            {t.altre > 0.005 && <Riga l="Altre voci a carico nostro" v={t.altre} segno="− " />}
            <Riga l="Property manager" v={t.pm} segno="− " />
            <Riga l="Agenti" v={t.agente} segno="− " />
          </>}
          <Riga l="Resta a Valente" iva="senza" v={t.resta} forte nota="prima dei costi fissi (affitto ufficio, stipendi, software…)" />
          <div className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>IVA incassata da versare allo Stato: {euro(t.ivaVal)}{!sub && <> · imposta trattenuta ai proprietari: {euro(t.imposta)}</>}</div>
        </div>
      </div>
    </div>
  );
}

function RendicontoMensile({ modello }) {
  const sub = modello === "sublocazione";
  const [criterio, setCriterio] = useState("checkin");
  const basi = useBasi();
  const [aperta, setAperta] = useState(null);   // "checkin" = tutto nel mese di arrivo; "competenza" = diviso per notti
  const [righe, setRighe] = useState(null);
  const [ana, setAna] = useState({});
  const [cfg, setCfg] = useState({ ivaSub: 10, comp: {} });
  const [mese, setMese] = useState("");
  const [app, setApp] = useState("");
  const [own, setOwn] = useState("");
  const [affitti, setAffitti] = useState([]);
  useEffect(() => { if (sub) leggi("fat_costi", "?categoria=eq.affitto&select=*").then(setAffitti); }, [sub]);
  const affittoDel = (idRoom) => affitti.filter((c) => c.id_room_type === idRoom && attivoNelMese(c, mese)).reduce((x, c) => x + (Number(c.importo_mensile) || 0), 0);
  useEffect(() => {
    Promise.all([
      leggiTutto("v_fat_prenotazione", "?select=*&order=arrivo.asc"), caricaAnagrafica(),
      leggi("fat_config", "?select=chiave,valore"), leggi("fat_compensi", "?select=*"),
    ]).then(([r, { app }, c, k]) => {
      setRighe(r); setAna(Object.fromEntries(app.map((a) => [a.id_room_type, a])));
      setCfg({ ivaSub: Number((c.find((x) => x.chiave === "iva_sublocazione") || {}).valore) || 0, comp: Object.fromEntries(k.map((x) => [x.persona.toLowerCase(), x])) });
      const oggi = new Date(); oggi.setMonth(oggi.getMonth() - 1);
      setMese(oggi.toISOString().slice(0, 7));
    });
  }, []);

  const mesi = useMemo(() => {
    const m = new Set((righe || []).map((r) => r.mese_rendiconto).filter(Boolean));
    if (criterio === "competenza") (righe || []).forEach((r) => mesiDelSoggiorno(r).forEach((x) => m.add(x)));
    return [...m].sort().reverse();
  }, [righe, criterio]);
  const delMese = useMemo(() => (righe || []).filter((r) => (r.tipo_gestione || "gestione") === modello
    && (criterio === "competenza" ? nottiNelMese(r, mese) > 0 : r.mese_rendiconto === mese)), [righe, modello, mese, criterio]);
  const appartamenti = useMemo(() => [...new Set(delMese.map((r) => r.nome_proprieta || r.nome_kross))].sort((a, b) => a.localeCompare(b, "it")), [delMese]);

  const proprietari = useMemo(() => [...new Set(delMese.map((r) => nomeOwn(ana[r.id_room_type]?.own)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it")), [delMese, ana]);
  const voci = useMemo(() => delMese.filter((r) => (!app || (r.nome_proprieta || r.nome_kross) === app) && (!own || nomeOwn(ana[r.id_room_type]?.own) === own)).map((r) => {
    const a = ana[r.id_room_type];
    const pmGen = pctPmAllaData(cfg.comp[String(a?.prop?.gestore_interno || "").trim().toLowerCase()], r);
    const c = contoPrenotazione(r, a, undefined, cfg.ivaSub, pmGen);
    const otaTot = (Number(r.ota) || 0) + (Number(r.ota_iva) || 0);
    /* Per competenza ogni importo si divide in proporzione alle notti che cadono nel mese. */
    const nTot = Number(r.notti) || 0, nMese = criterio === "competenza" ? nottiNelMese(r, mese) : nTot;
    const f = criterio === "competenza" && nTot > 0 ? nMese / nTot : 1;
    const quota = (v) => { if (f === 1) return v; const o = { ...v }; NUMERICHE.forEach((k) => { if (k !== "notti" && o[k] != null) o[k] = o[k] * f; }); o.notti = nMese; return o; };
    return {
      gruppo: r.nome_proprieta || r.nome_kross, proprietario: nomeOwn(a?.own), r, c, f, parz: f !== 1 ? `${nMese} di ${nTot} notti nel mese` : "",
      v: quota({
        arrivo: dataBreve(r.arrivo) + " – " + dataBreve(r.partenza), ospite: r.ospite || "—", canale: canale(r.canale)[1], notti: Number(r.notti) || 0,
        pernottamenti: Number(r.alloggio) || 0, pulizieOspite: Number(r.pulizie) || 0, totale: Number(r.totale_ospite) || 0, ota: otaTot,
        costoPul: sub ? (c.pulizia ?? null) : (r.base_meno_pulizie ? Number(r.costo_pulizia_lordo) || null : c.pulizia),
        base: Number(r.base_importo) || 0, percValente: (Number(r.prov_netta) || 0) + (Number(r.prov_iva) || 0),
        proprietario: r.quota_proprietario_lorda != null ? Number(r.quota_proprietario_lorda) : null, imposta: r.cedolare != null ? Number(r.cedolare) : null,
        netto: r.netto_proprietario != null ? Number(r.netto_proprietario) : null, agente: c.agente, pm: c.pm, ricavo: c.ricavo, resta: c.resta,
      }),
    };
  }), [delMese, app, own, ana, cfg, sub, criterio, mese]);

  const gruppi = useMemo(() => {
    const m = new Map();
    voci.forEach((x) => { if (!m.has(x.gruppo)) m.set(x.gruppo, []); m.get(x.gruppo).push(x); });
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "it"));
  }, [voci]);
  const COL = sub ? COLONNE_S : COLONNE_G;
  // A video; nell'Excel ci sono tutte. Per il proprietario si tolgono le colonne interne di Valente.
  const INTERNE = ["agente", "pm", "resta", "costoPul", "ricavo"];
  const VIS = COL.filter(([k]) => !["canale"].includes(k) && !(own && INTERNE.includes(k)));
  const somma = (lista, k) => lista.reduce((t, x) => t + (Number(x.v[k]) || 0), 0);
  const fmt = (k, v) => (v == null ? "—" : !NUMERICHE.has(k) ? v : k === "notti" ? v : euro(v));
  const mancano = voci.filter((x) => x.c.pulizia == null && !x.c.personale && !(x.r.base_meno_pulizie && !sub)).length;

  const esportaExcel = async () => {
    const XLSX = await import("xlsx");
    const dati = [];
    gruppi.forEach(([g, lista]) => {
      lista.forEach((x) => dati.push({ Appartamento: g, Proprietario: x.proprietario, Codice: x.r.cod_reservation, ...(criterio === "competenza" ? { "Notti nel mese": x.v.notti, "Notti totali": Number(x.r.notti) || 0 } : {}), ...Object.fromEntries(COL.map(([k, l]) => [l, x.v[k] == null ? "" : NUMERICHE.has(k) ? Math.round(x.v[k] * 100) / 100 : x.v[k]])) }));
      dati.push({ Appartamento: `Totale ${g}`, ...Object.fromEntries(COL.filter(([k]) => NUMERICHE.has(k)).map(([k, l]) => [l, Math.round(somma(lista, k) * 100) / 100])) });
    });
    dati.push({ Appartamento: "TOTALE MESE", ...Object.fromEntries(COL.filter(([k]) => NUMERICHE.has(k)).map(([k, l]) => [l, Math.round(somma(voci, k) * 100) / 100])) });
    const ws = XLSX.utils.json_to_sheet(dati); const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Rendiconto");
    XLSX.writeFile(wb, `Rendiconto ${sub ? "sublocazioni" : "gestioni"} ${mese}${criterio === "competenza" ? " competenza" : ""}${app ? " - " + app : ""}.xlsx`);
  };

  if (!righe) return <Vuoto t="Preparo il rendiconto…" />;
  return (
    <div style={{ display: "grid", gap: 16 }} className="rend">
      {aperta && basi.pronto && <div className="noprint"><DettaglioPrenotazione r={aperta} a={basi.ana[aperta.id_room_type]} chiudi={() => setAperta(null)} conto={basi.conto(aperta)} costoSalvato={basi.pul[aperta.id_reservation]} salvato={() => basi.caricaPulizie()} /></div>}
      <style>{`.rend table{font-size:12px}.rend th,.rend td{padding:8px 8px;white-space:nowrap}.rend th{font-size:10.5px}.rend td:nth-child(2){white-space:normal;min-width:110px}@media print{body *{visibility:hidden}.rend,.rend *{visibility:visible}.rend{position:absolute;left:0;top:0;width:100%}.rend .noprint{display:none!important}.fx table{font-size:9px}.fx td,.fx th{padding:4px 5px}}`}</style>
      <div className="noprint" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <select value={mese} onChange={(e) => { setMese(e.target.value); setApp(""); }} style={{ width: 190 }}>
          {!mesi.includes(mese) && <option value={mese}>{meseEsteso(mese)}</option>}
          {mesi.map((m) => <option key={m} value={m}>{meseEsteso(m)}</option>)}
        </select>
        {!sub && <select value={own} onChange={(e) => { setOwn(e.target.value); setApp(""); }} style={{ width: 220 }}>
          <option value="">Tutti i proprietari</option>
          {proprietari.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>}
        <select value={app} onChange={(e) => setApp(e.target.value)} style={{ width: 260 }}>
          <option value="">Tutti gli appartamenti</option>
          {appartamenti.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <div className="seg">
          <button className={criterio === "checkin" ? "on" : ""} onClick={() => setCriterio("checkin")}>Per data di check-in</button>
          <button className={criterio === "competenza" ? "on" : ""} onClick={() => setCriterio("competenza")}>Per competenza</button>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <button className="btn" onClick={() => window.print()}>{own ? "PDF per il proprietario" : "Stampa / PDF"}</button>
          <button className="btn pri" onClick={esportaExcel} disabled={!voci.length}>Scarica Excel</button>
        </div>
      </div>
      <div>
        {own && <div style={{ marginBottom: 6 }}><b style={{ fontSize: 15 }}>Valente Living SRL</b><div className="muted">Via di Valdibrana 175, 51100 Pistoia · P.IVA 02123860476</div></div>}
        <h2 style={{ fontSize: 18 }}>{own ? `Rendiconto per ${own}` : `Rendiconto ${sub ? "sublocazioni" : "gestioni"}`} · {meseEsteso(mese)}{app ? ` · ${app}` : ""}</h2>
        <div style={{ marginTop: 6, display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center", fontSize: 12 }} className="muted">Ogni colonna ha l'etichetta:<Iva k="con" /><Iva k="senza" /><Iva k="no" /><span>(soldi del proprietario e imposte: l'IVA non c'entra)</span></div>
        <div className="sub">{criterio === "competenza" ? `${voci.length} prenotazioni con notti nel mese · importi divisi per notti (competenza)` : `${voci.length} prenotazioni con check-in nel mese`} · importi in euro</div>
      </div>
      <div className="kpis">
        <Kpi t="Pernottamenti" v={euro(somma(voci, "pernottamenti"))} iva={sub ? "con" : "no"} />
        <Kpi t="Commissioni OTA" v={euro(somma(voci, "ota"))} iva={sub ? "senza" : "con"} />
        {!sub && <Kpi t="Netto ai proprietari" iva="no" v={euro(somma(voci, "netto"))} n={`imposta trattenuta ${euro(somma(voci, "imposta"))}`} />}
        {sub && <Kpi t="Ricavo" iva="senza" v={euro(somma(voci, "ricavo"))} />}
        {!sub && !own && <Kpi t="Provvigione Valente" iva="con" v={euro(somma(voci, "percValente"))} n={`Senza IVA ${euro(somma(voci, "percValente") / 1.22)} · dopo PM e agenti ${euro(somma(voci, "percValente") / 1.22 - somma(voci, "pm") - somma(voci, "agente"))} senza IVA`} info="È la «Percentuale Property Manager» di Kross: la % di Valente sulla base di calcolo (pernottamenti meno commissione OTA con IVA meno pulizie). Le pulizie non ci sono dentro. «Dopo PM e agenti» toglie la quota di Francesco e degli agenti." />}
        {!own && <Kpi t="Resta a Valente" iva="senza" v={euro(somma(voci, "resta"))} n="prima dei costi fissi" tono={somma(voci, "resta") < 0 ? "warn" : "ok"} />}
      </div>
      {!own && voci.length > 0 && <RipartoMese voci={voci} sub={sub} />}
      {mancano > 0 && !own && <div className="note warn noprint"><Ico n="warn" />{mancano} prenotazioni non hanno il costo pulizia: il «Resta a Valente» è più alto del vero. Inseriscilo dalla scheda dell'appartamento o sulla singola prenotazione.</div>}
      {!voci.length ? <div className="card"><Vuoto t="Nessuna prenotazione in questo mese." /></div> : gruppi.map(([g, lista]) => (
        <div key={g} className="card" style={{ overflow: "hidden", breakInside: "avoid" }}>
          <div style={{ padding: "12px 14px", borderBottom: "1px solid var(--line)", display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div><b>{g}</b>{lista[0].proprietario && <span className="muted"> · {lista[0].proprietario}</span>}</div>
            <span className="muted">{lista.length} prenotazioni{sub && (() => { const af = affittoDel(lista[0].r.id_room_type); const resta = somma(lista, "resta") - af; return <> · affitto del mese <b style={{ color: "var(--ink)" }}>{af ? euro(af) : "non inserito"}</b> · resta dopo l'affitto <b style={{ color: resta < 0 ? "var(--err)" : "var(--ink)" }}>{euro(resta)}</b></>; })()}</span>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead><tr>{VIS.map(([k, l]) => <th key={k} className={NUMERICHE.has(k) ? "num" : ""} style={{ verticalAlign: "bottom" }}>{l}{(sub ? IVA_COL_S : IVA_COL_G)[k] && <div style={{ marginTop: 3 }}><Iva k={(sub ? IVA_COL_S : IVA_COL_G)[k]} /></div>}</th>)}</tr></thead>
              <tbody>
                {lista.map((x) => (
                  <tr key={x.r.id_reservation} style={{ cursor: "pointer" }} onClick={() => setAperta(x.r)} title="Apri la prenotazione">
                    {VIS.map(([k]) => <td key={k} className={NUMERICHE.has(k) ? "num" : ""} style={k === "resta" ? { fontWeight: 600, color: x.v.resta < 0 ? "var(--err)" : undefined } : undefined}>
                      {k === "costoPul" && x.c.personale ? <span className="pill">personale</span> : k === "costoPul" && x.v.costoPul == null ? <span className="pill warn">manca</span> : fmt(k, x.v[k])}{k === "arrivo" && x.parz && <div className="muted" style={{ fontSize: 11 }}>{x.parz}</div>}</td>)}
                  </tr>
                ))}
              </tbody>
              <tfoot><tr>{VIS.map(([k], i) => <td key={k} className={NUMERICHE.has(k) ? "num" : ""} style={{ fontWeight: 600, borderTop: "1px solid var(--line)", padding: "10px 14px" }}>
                {i === 0 ? "Totale" : NUMERICHE.has(k) ? fmt(k, somma(lista, k)) : ""}</td>)}</tr></tfoot>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ───────────────────────────── Pagina ───────────────────────────── */


/* ───────────── Cassa: quando arrivano e quando escono i soldi ───────────── */
const isoG = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
const lunedi = (s) => { const d = new Date(s + "T00:00:00"); const g = (d.getDay() + 6) % 7; d.setDate(d.getDate() - g); return isoG(d); };
const piuGiorni = (s, n) => { const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + n); return isoG(d); };

/* Cassa: avvisi automatici (incassi OTA in ritardo, calo incassi e prenotato, spese anomale). */
function AllerteCassa() {
  const [d, setD] = useState(null);
  const oggi = isoG(new Date());
  useEffect(() => { (async () => {
    const [ota, mov, pren] = await Promise.all([
      leggiTutto("v_fin_incassi_ota", "?select=*&order=arrivo.desc"),
      leggiTutto("fin_movimenti", `?select=eseguito,importo,direzione,tipo,controparte,descrizione&eseguito=gte.${piuGiorni(oggi, -150)}`),
      leggiTutto("kross_prenotazioni", `?select=arrivo,totale_addebiti,tassa_soggiorno,annullata&annullata=is.false&arrivo=gte.${piuGiorni(oggi, -400)}&arrivo=lte.${piuGiorni(oggi, 60)}`),
    ]);
    setD({ ota, mov, pren });
  })(); }, [oggi]);
  const a = useMemo(() => {
    if (!d) return null;
    const giorno = (x) => String(x || "").slice(0, 10);
    const tra = (x, da, al) => x > da && x <= al;
    const somma = (l) => l.reduce((t, m) => t + (Number(m.importo) || 0), 0);
    const ent = d.mov.filter((m) => m.direzione === "Incoming" && ["airbnb", "booking", "diretto", "stripe"].includes(m.tipo));
    const usc = d.mov.filter((m) => m.direzione === "Outgoing" && m.tipo === "uscita");
    const e30 = somma(ent.filter((m) => tra(giorno(m.eseguito), piuGiorni(oggi, -30), oggi)));
    const ePrima = somma(ent.filter((m) => tra(giorno(m.eseguito), piuGiorni(oggi, -60), piuGiorni(oggi, -30))));
    const u30l = usc.filter((m) => tra(giorno(m.eseguito), piuGiorni(oggi, -30), oggi));
    const u30 = somma(u30l);
    const uMedia = somma(usc.filter((m) => tra(giorno(m.eseguito), piuGiorni(oggi, -120), piuGiorni(oggi, -30)))) / 3;
    const netto = (p) => (Number(p.totale_addebiti) || 0) - (Number(p.tassa_soggiorno) || 0);
    const pr60 = d.pren.filter((p) => tra(p.arrivo, piuGiorni(oggi, -1), piuGiorni(oggi, 60))).reduce((t, p) => t + netto(p), 0);
    const pr60aa = d.pren.filter((p) => tra(p.arrivo, piuGiorni(oggi, -366), piuGiorni(oggi, -305))).reduce((t, p) => t + netto(p), 0);
    // fornitori nuovi o spese molto più alte del solito
    const prima = usc.filter((m) => giorno(m.eseguito) <= piuGiorni(oggi, -30));
    const chi = (m) => String(m.controparte || m.descrizione || "").trim().toLowerCase();
    const viste = new Map(); prima.forEach((m) => { const k = chi(m); viste.set(k, Math.max(viste.get(k) || 0, Number(m.importo) || 0)); });
    const strane = u30l.filter((m) => Number(m.importo) >= 300 && (!viste.has(chi(m)) || Number(m.importo) > viste.get(chi(m)) * 1.5))
      .sort((x, y) => y.importo - x.importo).slice(0, 8);
    const ritardo = d.ota.filter((x) => x.stato === "in ritardo");
    const lista = [];
    if (ritardo.length) lista.push({ liv: "err", t: `${ritardo.length} incassi Airbnb/Booking non arrivati sul conto`, v: euro(ritardo.reduce((t, x) => t + Number(x.pagato_da_airbnb || x.atteso || 0), 0)), n: "Il portale li ha già pagati (o avrebbe dovuto) ma su Finom non li trovo. Elenco qui sotto, filtro «In ritardo»." });
    if (ePrima > 0 && e30 < ePrima * 0.8) lista.push({ liv: "warn", t: "Incassi in calo rispetto al mese prima", v: `${pct((e30 / ePrima - 1) * 100)}`, n: `Ultimi 30 giorni ${euro(e30)} contro ${euro(ePrima)} dei 30 giorni prima (bonifici arrivati su Finom).` });
    if (pr60aa > 0 && pr60 < pr60aa * 0.85) lista.push({ liv: "warn", t: "Prenotato dei prossimi 60 giorni sotto l'anno scorso", v: `${pct((pr60 / pr60aa - 1) * 100)}`, n: `Prenotazioni già fatte con arrivo nei prossimi 60 giorni ${euro(pr60)}, stesso periodo dell'anno scorso ${euro(pr60aa)} (senza tassa di soggiorno).` });
    if (uMedia > 0 && u30 > uMedia * 1.25) lista.push({ liv: "warn", t: "Spese più alte del solito", v: `+${pct((u30 / uMedia - 1) * 100)}`, n: `Uscite (bonifici e addebiti, esclusi i proprietari) negli ultimi 30 giorni ${euro(u30)} contro una media di ${euro(uMedia)} al mese.` });
    strane.forEach((m) => lista.push({ liv: "info", t: `${viste.has(chi(m)) ? "Spesa più alta del solito" : "Fornitore nuovo"}: ${m.controparte || "—"}`, v: euro(m.importo), n: `${dataIt(giorno(m.eseguito))} · ${String(m.descrizione || "").slice(0, 80)}` }));
    return { lista, e30, ePrima, u30, uMedia, pr60, pr60aa };
  }, [d, oggi]);
  if (!a) return null;
  const col = { err: ["#FEF3F2", "#B42318"], warn: ["#FFFAEB", "#B54708"], info: ["#F5F5F4", "#44403C"] };
  return (
    <div className="card" style={{ padding: 16, display: "grid", gap: 10 }}>
      <div className="row" style={{ alignItems: "baseline" }}><h2 style={{ margin: 0 }}>Avvisi</h2><span className="muted" style={{ fontSize: 12 }}>si aggiornano da soli con i movimenti Finom di ogni mattina</span></div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 10 }}>
        <Kpi t="Entrate ultimi 30 gg" v={euro(a.e30)} n={`30 gg prima: ${euro(a.ePrima)}`} />
        <Kpi t="Uscite ultimi 30 gg" v={euro(a.u30)} n={`media mensile: ${euro(a.uMedia)}`} />
        <Kpi t="Prenotato prossimi 60 gg" v={euro(a.pr60)} n={`anno scorso: ${euro(a.pr60aa)}`} />
      </div>
      {a.lista.length ? a.lista.map((x, i) => (
        <div key={i} style={{ background: col[x.liv][0], borderRadius: 10, padding: "10px 12px", display: "flex", gap: 12, alignItems: "baseline" }}>
          <div style={{ flex: 1 }}><b style={{ color: col[x.liv][1] }}>{x.t}</b><div className="muted" style={{ fontSize: 12 }}>{x.n}</div></div>
          <b style={{ color: col[x.liv][1], whiteSpace: "nowrap" }}>{x.v}</b>
        </div>
      )) : <div className="note info">Nessun avviso: incassi, prenotato e spese nella norma.</div>}
    </div>
  );
}

/* Ogni prenotazione Airbnb/Booking: incassata (con data del bonifico), in attesa o in ritardo. */
function IncassiOta() {
  const [righe, setRighe] = useState(null);
  const [filtro, setFiltro] = useState("in ritardo");
  const [can, setCan] = useState("");
  useEffect(() => { leggiTutto("v_fin_incassi_ota", "?select=*&order=arrivo.desc").then(setRighe); }, []);
  if (!righe) return null;
  const conta = (st) => righe.filter((r) => (!can || r.canale === can) && r.stato === st);
  const vis = righe.filter((r) => (!can || r.canale === can) && (!filtro || r.stato === filtro));
  const PILL = { incassato: "ok", "in attesa": "", "in ritardo": "err" };
  return (
    <div className="card" style={{ overflow: "hidden" }}>
      <div className="sec" style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
        <div><h2>Incassi Airbnb e Booking, prenotazione per prenotazione</h2>
          <div className="sub">Ogni bonifico Finom viene abbinato da solo alle sue prenotazioni. Airbnb: dal pagamento registrato su Kross. Booking: dalla struttura nella causale e dall'importo (prenotazioni partite nei giorni prima). Arrivi dal 1° novembre 2026.</div></div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <select value={can} onChange={(e) => setCan(e.target.value)} style={{ width: 130 }}><option value="">Airbnb e Booking</option><option value="AIRBNB">Airbnb</option><option value="BOOKING">Booking</option></select>
          <div className="seg">
            {["in ritardo", "in attesa", "incassato", ""].map((st) => <button key={st} className={filtro === st ? "on" : ""} onClick={() => setFiltro(st)}>{st ? `${st[0].toUpperCase() + st.slice(1)} (${conta(st).length} · ${euro(conta(st).reduce((t, r) => t + Number(r.atteso || 0), 0))})` : "Tutte"}</button>)}
          </div>
        </div>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Canale</th><th>Appartamento</th><th>Ospite</th><th>Soggiorno</th><th className="num">Atteso</th><th>Stato</th><th>Bonifico</th></tr></thead>
          <tbody>
            {vis.map((r) => (
              <tr key={r.id_reservation} style={{ cursor: "default" }}>
                <td>{canale(r.canale)[1]}</td>
                <td>{r.nome_kross || "—"}</td>
                <td>{r.ospite || "—"}<div className="muted" style={{ fontSize: 11 }}>{r.cod_reservation}</div></td>
                <td>{dataBreve(r.arrivo)} – {dataBreve(r.partenza)}</td>
                <td className="num">{euro(r.atteso)}</td>
                <td><span className={"pill " + (PILL[r.stato] || "")}>{r.stato}</span>{r.certezza === "probabile" && <span className="pill warn" style={{ marginLeft: 4 }}>da controllare</span>}</td>
                <td className="muted" style={{ fontSize: 12, whiteSpace: "normal" }}>
                  {r.stato === "incassato" ? <>arrivato il {dataIt(r.data_incasso)}{r.incassato && Math.abs(r.incassato - r.atteso) > 1 ? ` · ${euro(r.incassato)}` : ""}</>
                    : r.emesso_da_airbnb ? <>Airbnb l'ha pagato il {dataIt(r.emesso_da_airbnb)} ({euro(r.pagato_da_airbnb)}), su Finom non c'è</>
                    : r.canale === "BOOKING" ? <>atteso verso il {dataIt(r.data_attesa)}</> : <>Airbnb non l'ha ancora pagato</>}
                </td>
              </tr>
            ))}
            {!vis.length && <tr><td colSpan={7} className="muted">Niente qui.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Cassa() {
  const [d, setD] = useState(null);
  const [aperta, setAperta] = useState(null);
  const [sett, setSett] = useState(10);
  const oggi = isoG(new Date());
  useEffect(() => { (async () => {
    const da = piuGiorni(oggi, -70), a = piuGiorni(oggi, 200);
    const meseDa = da.slice(0, 7) + "-01";
    const [inc, prop, costi, comp] = await Promise.all([
      leggiTutto("v_fat_cassa_incassi", `?select=*&data_incasso=gte.${da}&data_incasso=lte.${a}&order=data_incasso`),
      leggiTutto("v_fat_prenotazione", `?select=id_reservation,arrivo,quota_proprietario_lorda&tipo_gestione=eq.gestione&arrivo=gte.${piuGiorni(meseDa, -40)}`),
      leggi("fat_costi", "?select=*&attivo=eq.true"),
      leggi("fat_compensi", "?select=*"),
    ]);
    setD({ inc, prop, costi, comp });
  })(); }, [oggi]);

  const conto = useMemo(() => {
    if (!d) return null;
    const incassoDi = Object.fromEntries(d.inc.map((r) => [r.id_reservation, r.data_incasso]));
    // Uscite: proprietari il 10 del mese dopo il check-in; costi mensili il 10; compensi fissi il 5.
    const uscite = [];
    const perMese = {};
    d.prop.forEach((r) => { const m = String(r.arrivo).slice(0, 7); perMese[m] = (perMese[m] || 0) + (Number(r.quota_proprietario_lorda) || 0); });
    Object.entries(perMese).forEach(([m, v]) => {
      const [y, mm] = m.split("-").map(Number); const g = isoG(new Date(y, mm, 10));
      uscite.push({ data: g, voce: `Proprietari · ${meseEsteso(m)}`, tipo: "proprietari", importo: v });
    });
    const inizio = piuGiorni(oggi, -70), fine = piuGiorni(oggi, 200);
    for (let x = new Date(inizio.slice(0, 7) + "-01T00:00:00"); isoG(x) <= fine; x.setMonth(x.getMonth() + 1)) {
      const g10 = isoG(new Date(x.getFullYear(), x.getMonth(), 10)), g5 = isoG(new Date(x.getFullYear(), x.getMonth(), 5));
      let tot = 0;
      d.costi.forEach((c) => {
        if (c.dal && c.dal > g10) return; if (c.al && c.al < isoG(new Date(x.getFullYear(), x.getMonth(), 1))) return;
        tot += Number(c.importo_mensile) || 0;
      });
      if (tot) uscite.push({ data: g10, voce: "Affitti, personale e costi fissi", tipo: "costi", importo: tot });
      const fissi = d.comp.reduce((t, c) => t + (Number(c.fisso_mensile) || 0), 0);
      if (fissi) uscite.push({ data: g5, voce: "Compensi fissi", tipo: "costi", importo: fissi });
    }
    const primo = lunedi(piuGiorni(oggi, -28));
    const settimane = Array.from({ length: 4 + sett }, (_, i) => piuGiorni(primo, i * 7));
    const righe = settimane.map((w) => {
      const fineW = piuGiorni(w, 6);
      const dentro = (x) => x >= w && x <= fineW;
      const inc = d.inc.filter((r) => dentro(r.data_incasso));
      const usc = uscite.filter((u) => dentro(u.data));
      const g = inc.filter((r) => r.tipo_gestione !== "sublocazione").reduce((t, r) => t + Number(r.importo || 0), 0);
      const s = inc.filter((r) => r.tipo_gestione === "sublocazione").reduce((t, r) => t + Number(r.importo || 0), 0);
      const pr = usc.filter((u) => u.tipo === "proprietari").reduce((t, u) => t + u.importo, 0);
      const co = usc.filter((u) => u.tipo === "costi").reduce((t, u) => t + u.importo, 0);
      return { w, fineW, inc, usc, g, s, pr, co, netto: g + s - pr - co, passata: fineW < oggi, corrente: dentro(oggi) };
    });
    let cum = 0; righe.forEach((r) => { if (!r.passata) { cum += r.netto; r.cum = cum; } });
    // Soldi dei proprietari già arrivati e non ancora girati
    const daGirare = d.prop.filter((r) => {
      const di = incassoDi[r.id_reservation]; if (!di || di > oggi) return false;
      const [y, mm] = String(r.arrivo).slice(0, 7).split("-").map(Number);
      return isoG(new Date(y, mm, 10)) >= oggi;
    }).reduce((t, r) => t + (Number(r.quota_proprietario_lorda) || 0), 0);
    const somma = (f) => d.inc.filter(f).reduce((t, r) => t + Number(r.importo || 0), 0);
    const p30 = piuGiorni(oggi, 30), m30 = piuGiorni(oggi, -30);
    return {
      righe, daGirare,
      incassati30: somma((r) => r.data_incasso > m30 && r.data_incasso <= oggi),
      arrivo30: somma((r) => r.data_incasso > oggi && r.data_incasso <= p30),
      uscite30: uscite.filter((u) => u.data > oggi && u.data <= p30).reduce((t, u) => t + u.importo, 0),
    };
  }, [d, sett, oggi]);

  if (!conto) return <Vuoto t="Calcolo il flusso di cassa…" />;
  const r0 = aperta != null ? conto.righe[aperta] : null;
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="kpis">
        <Kpi t="Incassato ultimi 30 giorni" v={euro(conto.incassati30)} n="netto commissioni OTA" />
        <Kpi t="In arrivo prossimi 30 giorni" v={euro(conto.arrivo30)} n="solo prenotazioni già fatte" />
        <Kpi t="Da girare ai proprietari" v={euro(conto.daGirare)} tono="warn" n="già incassati, si pagano il 10" />
        <Kpi t="Uscite prossimi 30 giorni" v={euro(conto.uscite30)} n="proprietari, affitti, personale, fissi" />
      </div>
      <AllerteCassa />
      <PrevisioneCassa costi={d.costi} comp={d.comp} daGirare={conto.daGirare} />
      <div className="note info"><Ico n="warn" /><div>
        Quando arrivano i soldi: <b>Airbnb</b> il giorno dopo il check-in, <b>Booking</b> il giovedì (o venerdì) dopo il check-out, <b>dirette</b> alla prenotazione. Importi già senza commissione OTA e senza tassa di soggiorno.
        Uscite stimate: proprietari il 10 del mese dopo il check-in, affitti/personale/costi fissi il 10, compensi fissi il 5. Bollette e spese una tantum non sono contate; le prenotazioni che arriveranno in futuro non ci sono ancora.
      </div></div>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <span className="muted">Settimane future:</span>
        <select value={sett} onChange={(e) => setSett(Number(e.target.value))} style={{ width: 120 }}>
          {[6, 10, 16, 26].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </div>
      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Settimana</th><th className="num">Incassi gestioni</th><th className="num">Incassi sublocazioni</th><th className="num">Ai proprietari</th><th className="num">Affitti e costi</th><th className="num">Netto settimana</th><th className="num">Cumulato da oggi</th></tr></thead>
          <tbody>
            {conto.righe.map((r, i) => (
              <tr key={r.w} onClick={() => setAperta(i)} style={{ cursor: "pointer", opacity: r.passata ? 0.6 : 1, background: r.corrente ? "var(--soft, #F4F1EA)" : undefined }}>
                <td>{dataBreve(r.w)} – {dataBreve(r.fineW)}{r.corrente && <span className="pill acc" style={{ marginLeft: 6 }}>oggi</span>}{r.passata && <span className="muted"> · già avvenuta</span>}</td>
                <td className="num">{euro(r.g)}</td>
                <td className="num">{euro(r.s)}</td>
                <td className="num">{r.pr ? "−" + euro(r.pr) : "—"}</td>
                <td className="num">{r.co ? "−" + euro(r.co) : "—"}</td>
                <td className="num" style={{ color: r.netto < 0 ? "#B42318" : undefined, fontWeight: 600 }}>{euro(r.netto)}</td>
                <td className="num">{r.cum != null ? euro(r.cum) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r0 && (
        <div className="card" style={{ padding: 18 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <b>Settimana {dataBreve(r0.w)} – {dataBreve(r0.fineW)}</b>
            <button className="btn" onClick={() => setAperta(null)}>Chiudi</button>
          </div>
          <table>
            <thead><tr><th>Data</th><th>Canale</th><th>Appartamento</th><th>Ospite</th><th>Regola</th><th className="num">Importo</th></tr></thead>
            <tbody>
              {r0.inc.map((x) => (
                <tr key={x.id_reservation}><td>{dataBreve(x.data_incasso)}</td><td>{canale(x.canale)[1]}</td><td>{x.appartamento}</td><td>{x.ospite}</td><td className="muted">{x.regola}</td><td className="num">{euro(x.importo)}</td></tr>
              ))}
              {r0.usc.map((u, k) => (
                <tr key={"u" + k}><td>{dataBreve(u.data)}</td><td>Uscita</td><td colSpan={3}>{u.voce}</td><td className="num">−{euro(u.importo)}</td></tr>
              ))}
              {!r0.inc.length && !r0.usc.length && <tr><td colSpan={6} className="muted">Niente in questa settimana.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      <IncassiOta />
      <BonificiFinom />
    </div>
  );
}



/* Previsione della cassa libera mese per mese: parte dai saldi Finom e usa, per i mesi futuri,
   il più alto fra prenotazioni già fatte e lo stesso mese dell'anno prima. */
const SOGLIA_CASSA = 10000;
const meseISO = (y, m) => { const d = new Date(y, m, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const meseSposta = (m, n) => { const [y, mm] = m.split("-").map(Number); return meseISO(y, mm - 1 + n); };
const MANCANO_CASSA = [...FORSE_MANCANO.slice(0, 2), ["Rate arredi Villa Valente (Valente SRL)", "altro", /arred|rata/i]];

function PrevisioneCassa({ costi, comp, daGirare }) {
  const [d, setD] = useState(null);
  const oggi = isoG(new Date());
  const m0 = oggi.slice(0, 7);
  const [mesi, setMesi] = useState(6);
  useEffect(() => { (async () => {
    const da = meseSposta(m0, -13) + "-01", a = meseSposta(m0, 13) + "-01";
    const [saldi, inc, prop] = await Promise.all([
      leggi("v_fin_saldi_ultimi", "?select=*"),
      leggiTutto("v_fat_cassa_incassi", `?select=data_incasso,importo,tipo_gestione&data_incasso=gte.${da}&data_incasso=lt.${a}`),
      leggiTutto("v_fat_prenotazione", `?select=arrivo,quota_proprietario_lorda&tipo_gestione=eq.gestione&arrivo=gte.${da}&arrivo=lt.${a}`),
    ]);
    setD({ saldi, inc, prop });
  })(); }, [m0]);

  const p = useMemo(() => {
    if (!d) return null;
    const conti = d.saldi.filter((s) => /gestion|sublocaz/i.test(s.nome || ""));
    const saldo = conti.reduce((t, s) => t + Number(s.saldo || 0), 0);
    const altri = d.saldi.filter((s) => !/gestion|sublocaz/i.test(s.nome || "") && Number(s.saldo));
    const giornoSaldo = conti.map((s) => s.giorno).sort().pop();
    const inc = {}, incFin = {}, q = {};
    d.inc.forEach((r) => {
      const m = String(r.data_incasso).slice(0, 7), k = r.tipo_gestione === "sublocazione" ? "s" : "g", v = Number(r.importo) || 0;
      inc[m] = inc[m] || { g: 0, s: 0 }; inc[m][k] += v;
      if (m === m0 && r.data_incasso <= oggi) incFin[k] = (incFin[k] || 0) + v;
    });
    d.prop.forEach((r) => { const m = String(r.arrivo).slice(0, 7); q[m] = (q[m] || 0) + (Number(r.quota_proprietario_lorda) || 0); });
    const stimaInc = (m, k) => Math.max(inc[m]?.[k] || 0, inc[meseSposta(m, -12)]?.[k] || 0);
    const stimaQ = (m) => (m < m0 ? q[m] || 0 : Math.max(q[m] || 0, q[meseSposta(m, -12)] || 0));
    const stimato = (m, k) => (inc[meseSposta(m, -12)]?.[k] || 0) > (inc[m]?.[k] || 0);
    const costiMese = (m) => {
      const primo = m + "-01", g10 = m + "-10";
      const c = costi.reduce((t, x) => (x.dal && x.dal > g10) || (x.al && x.al < primo) ? t : t + (Number(x.importo_mensile) || 0), 0);
      return c + comp.reduce((t, x) => t + (Number(x.fisso_mensile) || 0), 0);
    };
    const giorno = Number(oggi.slice(8, 10));
    let lorda = saldo;
    const righe = Array.from({ length: mesi + 1 }, (_, i) => {
      const m = meseSposta(m0, i);
      let g = stimaInc(m, "g"), s = stimaInc(m, "s");
      if (i === 0) { g = Math.max(0, g - (incFin.g || 0)); s = Math.max(0, s - (incFin.s || 0)); }
      const pr = i === 0 && giorno > 10 ? 0 : stimaQ(meseSposta(m, -1));
      const co = i === 0 && giorno > 10 ? 0 : costiMese(m);
      lorda += g + s - pr - co;
      const devo = stimaQ(m);
      const libera = lorda - devo;
      return { m, g, s, pr, co, netto: g + s - pr - co, lorda, devo, libera, stima: stimato(m, "g") || stimato(m, "s") };
    });
    const minimo = righe.reduce((a, r) => (r.libera < a.libera ? r : a), righe[0]);
    const sotto = righe.filter((r) => r.libera < SOGLIA_CASSA);
    const mancano = MANCANO_CASSA.filter(([, , re]) => !costi.some((c) => re.test(c.voce || "")));
    return { saldo, altri, giornoSaldo, liberaOggi: saldo - daGirare, righe, minimo, sotto, mancano };
  }, [d, costi, comp, daGirare, mesi, oggi, m0]);

  if (!p) return <div className="card"><Vuoto t="Calcolo la previsione…" /></div>;
  if (!p.giornoSaldo) return <div className="card"><Vuoto t="Mancano i saldi dei conti Finom: si caricano col giro automatico dei movimenti." /></div>;
  const max = Math.max(...p.righe.map((r) => Math.abs(r.libera)), SOGLIA_CASSA, 1);
  return (
    <div className="card" style={{ overflow: "hidden" }}>
      <div className="sec"><h2>Previsione cassa libera, mese per mese</h2>
        <div className="sub">Parte dai saldi Finom del {dataIt(p.giornoSaldo)} (conti Gestioni e Sublocazioni). «Cassa libera» = soldi sui conti meno quelli dei proprietari non ancora girati. IVA e imposta di soggiorno stanno nei loro conti e non sono contate.</div></div>
      <div className="kpis" style={{ padding: "0 16px" }}>
        <Kpi t="Sui conti oggi" v={euro(p.saldo)} n="Gestioni + Sublocazioni" />
        <Kpi t="Cassa libera oggi" v={euro(p.liberaOggi)} tono={p.liberaOggi < SOGLIA_CASSA ? "warn" : undefined} n="tolti i soldi dei proprietari" />
        <Kpi t="Punto più basso" v={euro(p.minimo.libera)} tono={p.minimo.libera < SOGLIA_CASSA ? "warn" : undefined} n={`fine ${meseEsteso(p.minimo.m).toLowerCase()}`} />
        <Kpi t={`Mesi sotto ${euro(SOGLIA_CASSA)}`} v={String(p.sotto.length)} tono={p.sotto.length ? "warn" : undefined} n={p.sotto.length ? p.sotto.map((r) => meseEsteso(r.m).split(" ")[0]).join(", ") : "nessuno"} />
      </div>
      {p.mancano.length > 0 && <div className="note warn" style={{ margin: "12px 16px" }}><Ico n="warn" /><div>
        Nelle uscite mancano: <b>{p.mancano.map(([v]) => v).join(", ")}</b>. Finché non le inserisci nella scheda Costi la previsione è troppo ottimista.
      </div></div>}
      <div style={{ display: "flex", gap: 10, alignItems: "center", padding: "0 16px 10px" }}>
        <span className="muted">Mesi:</span>
        <select value={mesi} onChange={(e) => setMesi(Number(e.target.value))} style={{ width: 100 }}>{[3, 6, 9, 12].map((n) => <option key={n} value={n}>{n}</option>)}</select>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Mese</th><th className="num">Entrate</th><th className="num">Ai proprietari</th><th className="num">Affitti e costi</th><th className="num">Netto</th><th className="num">Cassa libera a fine mese</th><th style={{ width: "28%" }}></th></tr></thead>
          <tbody>
            {p.righe.map((r, i) => (
              <tr key={r.m} style={{ cursor: "default" }}>
                <td>{meseEsteso(r.m)}{i === 0 && <span className="muted"> · da oggi</span>}{r.stima && <span className="pill" style={{ marginLeft: 6 }} title="Entrate prese dallo stesso mese dell'anno prima">stima</span>}</td>
                <td className="num">{euro(r.g + r.s)}</td>
                <td className="num">{r.pr ? "−" + euro(r.pr) : "—"}</td>
                <td className="num">{r.co ? "−" + euro(r.co) : "—"}</td>
                <td className="num" style={{ color: r.netto < 0 ? "#B42318" : undefined }}>{euro(r.netto)}</td>
                <td className="num" style={{ fontWeight: 700, color: r.libera < SOGLIA_CASSA ? "#B42318" : "#067647" }}>{euro(r.libera)}</td>
                <td><div style={{ height: 10, borderRadius: 5, background: "var(--soft, #F1F5F9)", position: "relative" }}>
                  <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${Math.max(0, r.libera) / max * 100}%`, borderRadius: 5, background: r.libera < SOGLIA_CASSA ? "#F04438" : "#12B76A" }} />
                  <div title={`Soglia ${euro(SOGLIA_CASSA)}`} style={{ position: "absolute", left: `${SOGLIA_CASSA / max * 100}%`, top: -3, bottom: -3, width: 2, background: "#0F172A" }} />
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="muted" style={{ fontSize: 11.5, padding: "10px 16px 14px" }}>
        Entrate: per ogni mese il più alto fra prenotazioni già fatte e incassato nello stesso mese dell'anno prima («stima»). Proprietari: il 10 del mese dopo il check-in. Costi: quelli attivi nella scheda Costi più i compensi fissi.
        Non sono contate: IVA da versare, F24 e imposte, bollette non inserite, spese una tantum.
        {p.altri.length > 0 && <> Fuori dal conto: {p.altri.map((s) => `${s.nome} ${euro(s.saldo)}`).join(" · ")}.</>}
      </div>
    </div>
  );
}

/* Bonifici entrati su Finom: quali sono abbinati a prenotazioni e quali no. */
function BonificiFinom() {
  const [d, setD] = useState(null);
  useEffect(() => { Promise.all([leggi("v_fin_movimenti_da_abbinare", "?select=*&order=data.desc"), leggi("fin_movimenti", "?select=eseguito&order=eseguito.desc&limit=1"), conta("v_fin_incasso_prenotazione")]).then(([x, u, n]) => setD({ x, ultimo: u[0]?.eseguito, n })); }, []);
  if (!d) return null;
  return (
    <div className="card" style={{ overflow: "hidden" }}>
      <div className="sec"><h2>Bonifici da abbinare</h2>
        <div className="sub">Entrate su Finom che non tornano con nessuna prenotazione. {d.n ?? 0} incassi già abbinati alle prenotazioni. Ultimo movimento caricato: {d.ultimo ? dataIt(String(d.ultimo).slice(0, 10)) : "—"}.</div></div>
      {d.x.length ? <table><thead><tr><th>Data</th><th>Da</th><th>Tipo</th><th className="num">Importo</th><th className="num">Non abbinato</th></tr></thead><tbody>
        {d.x.map((m) => <tr key={m.id} style={{ cursor: "default" }}><td>{dataIt(m.data)}</td><td style={{ whiteSpace: "normal" }}>{m.controparte || "—"}<div className="muted">{String(m.descrizione || "").slice(0, 80)}</div></td><td>{m.tipo || "—"}</td><td className="num">{euro(m.importo)}</td><td className="num" style={{ color: "var(--warn)", fontWeight: 600 }}>{euro(m.resto)}</td></tr>)}
      </tbody></table> : <Vuoto t="Nessun bonifico in sospeso." />}
    </div>
  );
}

/* Costo che l'impresa ci fattura per ogni pulizia, tutti gli appartamenti in una tabella. */
function CostiPulizia() {
  const [righe, setRighe] = useState(null);
  const [val, setVal] = useState({});
  const [stato, setStato] = useState("");
  const carica = useCallback(async () => {
    const [k, r, pr] = await Promise.all([
      leggi("kross_appartamenti", "?select=id_room_type,nome_kross,citta,tipo_gestione,proprieta_id&order=citta,nome_kross"),
      leggi("fat_regole", "?select=id_room_type,costo_pulizia,pulizie_dipendente,modello"),
      leggi("proprieta", "?select=id,stato,personale_pulizie"),
    ]);
    const reg = Object.fromEntries(r.map((x) => [x.id_room_type, x])), prop = Object.fromEntries(pr.map((x) => [x.id, x]));
    const lista = k.map((a) => ({ ...a, reg: reg[a.id_room_type] || {}, prop: prop[a.proprieta_id] || {} }))
      .filter((a) => !/eliminare/i.test(a.nome_kross) && String(a.prop.stato || "").toLowerCase() !== "inattivo");
    setRighe(lista);
    setVal(Object.fromEntries(lista.map((a) => [a.id_room_type, a.reg.costo_pulizia ?? ""])));
  }, []);
  useEffect(() => { carica(); }, [carica]);
  if (!righe) return <Vuoto t="Carico gli appartamenti…" />;
  const cambiati = righe.filter((a) => !a.reg.pulizie_dipendente && String(val[a.id_room_type] ?? "") !== String(a.reg.costo_pulizia ?? ""));
  const mancano = righe.filter((a) => !a.reg.pulizie_dipendente && (val[a.id_room_type] === "" || val[a.id_room_type] == null)).length;
  const salva = async () => {
    setStato("salvo");
    let ok = true;
    for (const a of cambiati) {
      const v = val[a.id_room_type] === "" ? null : Number(String(val[a.id_room_type]).replace(",", "."));
      const corpo = { costo_pulizia: v, aggiornato_il: new Date().toISOString() };
      const r = a.reg.id_room_type ? await aggiorna("fat_regole", `id_room_type=eq.${a.id_room_type}`, corpo)
        : await inserisciOAggiorna("fat_regole", { id_room_type: a.id_room_type, modello: a.tipo_gestione || "gestione", ...corpo }, "id_room_type");
      ok = ok && r;
    }
    setStato(ok ? "ok" : "err"); await carica();
  };
  return (
    <div className="card" style={{ overflow: "hidden" }}>
      <div style={{ padding: "16px 18px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", borderBottom: "1px solid var(--line)" }}>
        <div>
          <h2>Costo delle pulizie per appartamento</h2>
          <div className="hint">Quanto l'impresa ci fattura per ogni pulizia, IVA esclusa. {mancano ? `Mancano ${mancano} appartamenti.` : "Tutti inseriti."}</div>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          {stato === "ok" && <span className="pill ok">Salvato</span>}
          {stato === "err" && <span className="pill err">Non tutto salvato</span>}
          <button className="btn pri" disabled={!cambiati.length || stato === "salvo"} onClick={salva}>{stato === "salvo" ? "Salvo…" : `Salva${cambiati.length ? ` (${cambiati.length})` : ""}`}</button>
        </div>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Appartamento</th><th>Città</th><th>Tipo</th><th>Chi pulisce</th><th className="num">€ a pulizia + IVA</th></tr></thead>
          <tbody>
            {righe.map((a) => (
              <tr key={a.id_room_type} style={{ cursor: "default" }}>
                <td style={{ fontWeight: 500 }}>{a.nome_kross}</td>
                <td className="muted">{a.citta || "—"}</td>
                <td><span className="pill" style={{ background: TEMI[(a.reg.modello || a.tipo_gestione || "gestione")]?.acc2, color: TEMI[(a.reg.modello || a.tipo_gestione || "gestione")]?.acc }}>{(a.reg.modello || a.tipo_gestione) === "sublocazione" ? "Sublocazione" : "Gestione"}</span></td>
                <td className="muted">{a.reg.pulizie_dipendente ? "Personale assunto" : a.prop.personale_pulizie || "—"}</td>
                <td className="num">{a.reg.pulizie_dipendente ? <span className="pill">stipendio</span> : (
                  <input type="number" step="0.01" value={val[a.id_room_type] ?? ""} placeholder="—" onChange={(e) => { setVal((x) => ({ ...x, [a.id_room_type]: e.target.value })); setStato(""); }}
                    style={{ width: 110, textAlign: "right", borderColor: val[a.id_room_type] === "" ? "#FCD34D" : undefined }} />)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
/* ───────────── Panoramica: la prima cosa che si vede ───────────── */
const MESI_BREVI = ["gen","feb","mar","apr","mag","giu","lug","ago","set","ott","nov","dic"];
const chiusoApp = (a) => /eliminare/i.test(a.nome_kross || "") || String(a.prop?.stato || "").toLowerCase() === "inattivo";

function saluteApp(a, affitti) {
  const r = a.regola;
  const sub = (r?.modello || a.tipo_gestione || "gestione") === "sublocazione";
  const v = [];
  const add = (ok, t) => v.push({ ok: !!ok, t });
  add(a.prop, "Collegato a un appartamento del CRM");
  add(r?.confermata, "Regola di fatturazione confermata");
  add(r?.costo_pulizia != null || r?.pulizie_dipendente, "Costo delle pulizie");
  add(a.prop?.gestore_interno, "Property manager");
  add(a.cin, "CIN");
  if (sub) add(affitti.has(a.id_room_type), "Affitto al proprietario");
  else {
    add(r?.commissione_mandato != null, "Provvigione del mandato");
    add(r?.commissione != null, "Provvigione applicata da Valente");
    add(a.own, "Proprietario");
    add(a.own?.codice_fiscale, "Codice fiscale / P.IVA del proprietario");
    add(a.own?.indirizzo && a.own?.citta, "Indirizzo del proprietario");
    add(a.own?.email, "Email del proprietario");
        add(r?.sostituto_imposta != null, "Sostituto d'imposta (col commercialista)");
  }
  return v;
}

function GraficoMesi({ dati }) {
  const max = Math.max(1, ...dati.map((d) => Math.abs(d.v)));
  const W = 640, H = 190, pad = 22, bw = (W - pad * 2) / dati.length;
  return (
    <svg viewBox={`0 0 ${W} ${H + 34}`} style={{ width: "100%", height: "auto", display: "block" }}>
      <line x1={pad} x2={W - pad} y1={H} y2={H} stroke="#E5E7EB" />
      {dati.map((d, i) => {
        const h = (Math.abs(d.v) / max) * (H - 26);
        const x = pad + i * bw + bw * 0.18, w = bw * 0.64;
        const col = d.v < 0 ? "#DC2626" : d.futuro ? "#BBF7D0" : d.corrente ? "#15803D" : "#22C55E";
        return (
          <g key={d.m}>
            <title>{`${meseEsteso(d.m)}: ${euro(d.v)}${d.futuro ? " (solo prenotazioni già fatte)" : ""}`}</title>
            <rect x={x} y={H - h} width={w} height={h} rx="4" fill={col} />
            {d.v !== 0 && <text x={x + w / 2} y={H - h - 6} textAnchor="middle" fontSize="10" fill="#64748B">{Math.round(d.v / 100) / 10}k</text>}
            <text x={x + w / 2} y={H + 16} textAnchor="middle" fontSize="11" fill={d.corrente ? "#0F172A" : "#94A3B8"} fontWeight={d.corrente ? 600 : 400}>{MESI_BREVI[Number(d.m.slice(5)) - 1]}</text>
            {d.m.endsWith("-01") && <text x={x + w / 2} y={H + 30} textAnchor="middle" fontSize="10" fill="#94A3B8">{d.m.slice(0, 4)}</text>}
          </g>
        );
      })}
    </svg>
  );
}

/* ───────────── Fatture ricevute dai fornitori (da Fatture in Cloud, comprese quelle arrivate dallo SdI) ─────────────
   All'apertura si riallinea da solo se l'ultimo aggiornamento ha più di 6 ore. Sola lettura su Fatture in Cloud. */
async function chiamaFic(corpo) {
  let tok = ""; try { tok = JSON.parse(localStorage.getItem("vl_sessione") || "{}").access_token || ""; } catch { /* */ }
  const r = await fetch("/.netlify/functions/fic", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}` }, body: JSON.stringify(corpo) });
  return r.json().catch(() => ({ ok: false, errore: "Risposta non valida" }));
}
function FattureRicevute() {
  const [righe, setRighe] = useState(null);
  const [stato, setStato] = useState("");
  const [cerca, setCerca] = useState("");
  const [mese, setMese] = useState("");
  const [soloDaPagare, setSoloDaPagare] = useState(false);
  const [usc, setUsc] = useState([]);
  useEffect(() => { leggiTutto("fin_movimenti", "?select=id,eseguito,importo,descrizione,controparte&direzione=eq.Outgoing").then(setUsc); }, []);
  /* Pagata: segnata su Fatture in Cloud, oppure un'uscita Finom che cita il numero della fattura
     (stesso fornitore) o con lo stesso importo verso lo stesso fornitore nei 150 giorni dopo. */
  const norm = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const parola = (f) => norm(String(f || "").split(/[\s,.]+/).find((w) => w.length > 3) || f);
  const pagamento = useCallback((x) => {
    const forn = parola(x.fornitore), num = String(x.numero || "").trim();
    const cand = usc.filter((m) => norm(m.controparte).includes(forn) || (forn && norm(m.descrizione).includes(forn)));
    const perNumero = num ? cand.find((m) => new RegExp(`(^|[^0-9a-z])${num.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}([^0-9a-z]|$)`, "i").test(String(m.descrizione || ""))) : null;
    if (perNumero) return perNumero;
    const d0 = x.data || "0000"; const d1 = x.data ? new Date(new Date(x.data).getTime() + 150 * 864e5).toISOString().slice(0, 10) : "9999";
    return cand.find((m) => Math.abs(Number(m.importo) - Number(x.totale)) < 0.02 && String(m.eseguito).slice(0, 10) >= d0 && String(m.eseguito).slice(0, 10) <= d1) || null;
  }, [usc]);
  const pagataDi = useCallback((x) => (x.pagata ? { da: "Fatture in Cloud" } : pagamento(x)), [pagamento]);
  const carica = useCallback(async () => setRighe(await leggiTutto("fat_fatture_ricevute", "?select=*&order=data.desc")), []);
  const sincronizza = useCallback(async () => {
    setStato("Scarico da Fatture in Cloud…");
    let pagina = 1, n = 0, ultima = 1;
    do {
      const j = await chiamaFic({ azione: "ricevute", pagina });
      if (!j.ok) { setStato("Errore: " + (j.errore || "non riesco a leggere Fatture in Cloud")); return; }
      ultima = j.ultima || 1;
      const corpo = (j.righe || []).map(({ allegato, ...x }) => ({ ...x, sincronizzato_il: new Date().toISOString() }));
      if (corpo.length) await inserisciOAggiorna("fat_fatture_ricevute", corpo, "fic_id");
      n += corpo.length; pagina++;
    } while (pagina <= ultima && pagina <= 30);
    setStato(`Aggiornate ${n} fatture.`); carica();
  }, [carica]);
  useEffect(() => { (async () => {
    const r = await leggiTutto("fat_fatture_ricevute", "?select=*&order=data.desc"); setRighe(r);
    const ultimo = r.reduce((m, x) => (x.sincronizzato_il > m ? x.sincronizzato_il : m), "");
    if (!ultimo || Date.now() - new Date(ultimo).getTime() > 6 * 3600e3) sincronizza();
  })(); }, [sincronizza]);
  const apri = async (id) => { const w = window.open("", "_blank"); const j = await chiamaFic({ azione: "allegato", fic_id: id }); if (j.ok && j.url) w.location = j.url; else { w.close(); setStato("PDF non disponibile per questa fattura."); } };
  const filtrate = useMemo(() => (righe || []).filter((x) => (!mese || String(x.data || "").startsWith(mese)) && (!soloDaPagare || !pagataDi(x))
    && (!cerca || `${x.fornitore} ${x.numero} ${x.descrizione} ${x.piva}`.toLowerCase().includes(cerca.toLowerCase()))), [righe, mese, soloDaPagare, cerca, pagataDi]);
  const mesi = useMemo(() => [...new Set((righe || []).map((x) => String(x.data || "").slice(0, 7)).filter(Boolean))].sort().reverse(), [righe]);
  const tot = (k) => filtrate.reduce((t, x) => t + (Number(x[k]) || 0), 0);
  const esporta = async () => {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.json_to_sheet(filtrate.map((x) => ({ Data: x.data, Numero: x.numero, Fornitore: x.fornitore, "P.IVA": x.piva, Descrizione: x.descrizione, Imponibile: Number(x.imponibile) || 0, IVA: Number(x.iva) || 0, Totale: Number(x.totale) || 0, Scadenza: x.scadenza, Pagata: pagataDi(x) ? "sì" : "no", Elettronica: x.elettronica ? "sì" : "no" })));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Fatture ricevute"); XLSX.writeFile(wb, `Fatture ricevute${mese ? " " + mese : ""}.xlsx`);
  };
  if (!righe) return <Vuoto t="Carico le fatture ricevute…" />;
  const oggi = new Date().toISOString().slice(0, 10);
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="kpis">
        <Kpi t="Fatture" v={String(filtrate.length)} n={mese ? meseEsteso(mese) : "tutte"} />
        <Kpi t="Imponibile" v={euro(tot("imponibile"))} n={`IVA ${euro(tot("iva"))}`} />
        <Kpi t="Totale" v={euro(tot("totale"))} />
        <Kpi t="Senza pagamento trovato" v={euro(filtrate.filter((x) => !pagataDi(x)).reduce((t, x) => t + (Number(x.totale) || 0), 0))} tono="warn"
          n={`${filtrate.filter((x) => !pagataDi(x)).length} fatture · ${filtrate.filter((x) => !pagataDi(x) && x.scadenza && x.scadenza < oggi).length} scadute`} />
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <Cerca v={cerca} set={setCerca} ph="Cerca fornitore, numero, descrizione…" w={300} />
        <select value={mese} onChange={(e) => setMese(e.target.value)} style={{ width: 180 }}><option value="">Tutti i mesi</option>{mesi.map((m) => <option key={m} value={m}>{meseEsteso(m)}</option>)}</select>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={soloDaPagare} onChange={(e) => setSoloDaPagare(e.target.checked)} />solo senza pagamento</label>
        <span className="muted">{stato}</span>
        <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <button className="btn" onClick={sincronizza}>Aggiorna da Fatture in Cloud</button>
          <button className="btn pri" onClick={esporta} disabled={!filtrate.length}>Scarica Excel</button>
        </div>
      </div>
      <div className="card" style={{ overflowX: "auto" }}>
        <table>
          <thead><tr><th>Data</th><th>Fornitore</th><th>Numero</th><th className="num">Imponibile</th><th className="num">IVA</th><th className="num">Totale</th><th>Scadenza</th><th>Stato</th><th></th></tr></thead>
          <tbody>{filtrate.map((x) => (
            <tr key={x.fic_id} style={{ cursor: "default" }}>
              <td>{dataIt(x.data)}</td>
              <td style={{ whiteSpace: "normal" }}>{x.fornitore || "—"}<div className="muted">{String(x.descrizione || "").slice(0, 90)}</div></td>
              <td>{x.numero || "—"}</td>
              <td className="num">{euro(x.imponibile)}</td><td className="num">{euro(x.iva)}</td><td className="num" style={{ fontWeight: 600 }}>{euro(x.totale)}</td>
              <td>{x.scadenza ? dataIt(x.scadenza) : "—"}</td>
              <td>{(() => { const p = pagataDi(x); return p ? <span className="pill ok" title={p.descrizione || ""}>pagata{p.eseguito ? ` · ${dataBreve(String(p.eseguito).slice(0, 10))}` : ""}</span> : x.scadenza && x.scadenza < oggi ? <span className="pill warn">scaduta</span> : <span className="pill">da pagare</span>; })()}</td>
              <td><button className="btn btn-xs" onClick={() => apri(x.fic_id)}>PDF</button></td>
            </tr>))}</tbody>
        </table>
        {!filtrate.length && <Vuoto t="Nessuna fattura con questi filtri." />}
      </div>
    </div>
  );
}

/* ───────────── Proprietari: rendiconti, bonifici, cedolare, imposta di soggiorno ─────────────
   Tutto per mese di rendiconto (check-in). I bonifici si riconoscono dai movimenti Finom
   (fin_movimenti tipo «proprietario», IBAN del proprietario + mese nella causale).
   Le spunte (rendiconto inviato, cedolare versata, imposta presentata) stanno in fat_adempimenti. */
const MESI_IT = ["Gennaio","Febbraio","Marzo","Aprile","Maggio","Giugno","Luglio","Agosto","Settembre","Ottobre","Novembre","Dicembre"];
const causaleMese = (m) => `${MESI_IT[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;
const f2 = (n) => (Number(n) || 0).toFixed(2).replace(".", ",");

function stampaRendicontoProprietario(own, righe, mese) {
  const w = window.open("", "_blank"); if (!w) return;
  const tot = (k) => righe.reduce((t, r) => t + (Number(r[k]) || 0), 0);
  const nome = nomeOwn(own);
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Rendiconto ${esc(nome)} ${esc(causaleMese(mese))}</title><style>
    body{font-family:Arial,Helvetica,sans-serif;color:#222;margin:32px;font-size:12px}h1{font-size:18px;margin:0}.m{color:#666}
    table{width:100%;border-collapse:collapse;margin-top:18px}th,td{padding:6px 5px;border-bottom:1px solid #ddd;text-align:right;white-space:nowrap}
    th{font-size:10px;text-transform:uppercase;color:#666}th:nth-child(-n+2),td:nth-child(-n+2){text-align:left;white-space:normal}
    tfoot td{font-weight:bold;border-top:2px solid #222}.box{margin-top:22px;display:flex;gap:16px}.box div{flex:1;border:1px solid #ccc;border-radius:6px;padding:10px}
    .box b{display:block;font-size:10px;color:#888;text-transform:uppercase}.big{font-size:18px;font-weight:bold}@media print{button{display:none}}</style></head><body>
    <b>Valente Living SRL</b><div class="m">Via di Valdibrana 175, 51100 Pistoia · P.IVA 02123860476</div><br>
    <h1>Rendiconto ${esc(causaleMese(mese))}</h1><div class="m">Per ${esc(nome)}${own?.codice_fiscale ? " · C.F. " + esc(own.codice_fiscale) : ""}</div>
    <table><thead><tr><th>Soggiorno</th><th>Appartamento / ospite</th><th>Notti</th><th>Pernottamenti</th><th>Pulizie ospite</th><th>Comm. OTA + IVA</th><th>Pulizie (+IVA)</th><th>Valente (IVA incl.)</th><th>Totale</th><th>Cedolare</th><th>Netto</th></tr></thead><tbody>
    ${righe.map((r) => `<tr><td>${esc(dataBreve(r.arrivo))} – ${esc(dataBreve(r.partenza))}</td><td>${esc(r.nome_proprieta || r.nome_kross)}<br><span class="m">${esc(r.ospite || "")}</span></td><td>${r.notti ?? ""}</td><td>${f2(r.alloggio)}</td><td>${f2(r.pulizie)}</td><td>${f2((Number(r.ota) || 0) + (Number(r.ota_iva) || 0))}</td><td>${f2(r.costo_pulizia_lordo)}</td><td>${f2((Number(r.prov_netta) || 0) + (Number(r.prov_iva) || 0))}</td><td>${f2(r.quota_proprietario_lorda)}</td><td>${f2(r.cedolare)}</td><td>${f2(r.netto_proprietario)}</td></tr>`).join("")}
    </tbody><tfoot><tr><td colspan="3">Totale</td><td>${f2(tot("alloggio"))}</td><td>${f2(tot("pulizie"))}</td><td>${f2(righe.reduce((t, r) => t + (Number(r.ota) || 0) + (Number(r.ota_iva) || 0), 0))}</td><td>${f2(tot("costo_pulizia_lordo"))}</td><td>${f2(righe.reduce((t, r) => t + (Number(r.prov_netta) || 0) + (Number(r.prov_iva) || 0), 0))}</td><td>${f2(tot("quota_proprietario_lorda"))}</td><td>${f2(tot("cedolare"))}</td><td>${f2(tot("netto_proprietario"))}</td></tr></tfoot></table>
    <div class="box"><div><b>Totale di competenza</b><span class="big">€ ${f2(tot("quota_proprietario_lorda"))}</span></div><div><b>Cedolare trattenuta e versata da Valente</b><span class="big">€ ${f2(tot("cedolare"))}</span></div><div><b>Netto bonificato</b><span class="big">€ ${f2(tot("netto_proprietario"))}</span></div></div>
    <p class="m">La cedolare secca è trattenuta da Valente Living SRL come sostituto d'imposta (art. 4, D.L. 50/2017).</p>
    <p><button onclick="print()">Stampa / salva PDF</button></p></body></html>`);
  w.document.close();
}

const testoMailRendiconto = (own, mese, netto, inglese) => {
  const nome = (own?.nome || "").split(" ")[0] || nomeOwn(own);
  return inglese
    ? `Subject: Statement ${causaleMese(mese)}\n\nHi ${nome},\nattached you find the statement for ${causaleMese(mese)}.\nNet amount to you: € ${f2(netto)}, we send the bank transfer by the 10th.\nThe flat tax (cedolare secca) is already withheld and paid by us.\nAny question just write me.\n\nBest,\nTommaso`
    : `Oggetto: Rendiconto ${causaleMese(mese)}\n\nCiao ${nome},\nti mando in allegato il rendiconto di ${causaleMese(mese).toLowerCase()}.\nIl netto per te è di € ${f2(netto)}, il bonifico parte entro il 10.\nLa cedolare la tratteniamo e la versiamo noi.\nPer qualsiasi dubbio scrivimi.\n\nSaluti,\nTommaso`;
};

function Proprietari() {
  const oggiM = new Date().toISOString().slice(0, 7);
  const [mese, setMese] = useState(meseShift(oggiM, -1));
  const [anno, setAnno] = useState(oggiM.slice(0, 4));
  const [d, setD] = useState(null);
  const [msg, setMsg] = useState("");
  const [ibanEdit, setIbanEdit] = useState({});
  const carica = useCallback(async () => {
    const [pren, owners, mov, ad, imp] = await Promise.all([
      leggiTutto("v_fat_prenotazione", "?select=id_reservation,proprietario_id,nome_proprieta,nome_kross,ospite,arrivo,partenza,notti,mese_rendiconto,alloggio,pulizie,ota,ota_iva,costo_pulizia_lordo,prov_netta,prov_iva,quota_proprietario_lorda,cedolare,netto_proprietario,sostituto_imposta,cedolare_pct&tipo_gestione=eq.gestione&arrivo=gte.2025-01-01"),
      leggi("proprietari", "?select=*"),
      leggi("fin_movimenti", "?select=*&tipo=eq.proprietario&order=eseguito.desc"),
      leggi("fat_adempimenti", "?select=*"),
      leggi("v_fat_imposta_comune", "?select=*"),
    ]);
    setD({ pren, owners: Object.fromEntries(owners.map((o) => [o.id, o])), mov, ad, imp });
  }, []);
  useEffect(() => { carica(); }, [carica]);

  const fatto = (tipo, periodo, chiave = "") => (d?.ad || []).find((x) => x.tipo === tipo && x.periodo === periodo && (x.chiave || "") === chiave);
  const segna = async (tipo, periodo, chiave, v, importo) => {
    const ok = await inserisciOAggiorna("fat_adempimenti", { tipo, periodo, chiave: chiave || "", fatto: v, fatto_il: v ? new Date().toISOString() : null, importo: importo ?? null, aggiornato_il: new Date().toISOString() }, "tipo,periodo,chiave");
    if (!ok) setMsg("Salvataggio non riuscito."); carica();
  };
  const salvaIban = async (id) => { const v = String(ibanEdit[id] || "").replace(/\s+/g, "").toUpperCase(); if (await aggiorna("proprietari", `id=eq.${id}`, { iban: v || null })) { setIbanEdit((x) => ({ ...x, [id]: undefined })); carica(); } else setMsg("IBAN non salvato."); };

  const perOwner = useMemo(() => {
    if (!d) return [];
    const m = new Map();
    d.pren.filter((r) => r.mese_rendiconto === mese).forEach((r) => {
      const k = r.proprietario_id || "senza"; if (!m.has(k)) m.set(k, []); m.get(k).push(r);
    });
    const causale = causaleMese(mese).toLowerCase();
    return [...m.entries()].map(([id, righe]) => {
      const own = d.owners[id] || null;
      const somma = (k) => righe.reduce((t, r) => t + (Number(r[k]) || 0), 0);
      const netto = somma("netto_proprietario");
      const pagati = own?.iban ? d.mov.filter((x) => (x.iban_controparte || "").replace(/\s/g, "") === own.iban && String(x.descrizione || "").toLowerCase().includes(causale)) : [];
      const pagato = pagati.reduce((t, x) => t + Number(x.importo || 0), 0);
      return { id, own, righe, lordo: somma("quota_proprietario_lorda"), ced: somma("cedolare"), netto, pagato, pagati, app: [...new Set(righe.map((r) => r.nome_proprieta || r.nome_kross))].join(", ") };
    }).sort((a, b) => nomeOwn(a.own).localeCompare(nomeOwn(b.own), "it"));
  }, [d, mese]);

  const distinta = async () => {
    const XLSX = await import("xlsx");
    const righe = perOwner.filter((o) => o.netto > 0.009 && o.pagato + 0.01 < o.netto).map((o) => ({
      Beneficiario: nomeOwn(o.own) || "—", IBAN: o.own?.iban || "MANCA IBAN", Importo: Math.round((o.netto - o.pagato) * 100) / 100,
      Causale: `Corrispettivo proprietario ${causaleMese(mese)}`, Appartamento: o.app,
    }));
    const ws = XLSX.utils.json_to_sheet(righe); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Bonifici");
    XLSX.writeFile(wb, `Bonifici proprietari ${mese}.xlsx`);
  };
  const annuale = async () => {
    const XLSX = await import("xlsx");
    const m = new Map();
    d.pren.filter((r) => String(r.mese_rendiconto || "").startsWith(anno)).forEach((r) => {
      const k = r.proprietario_id || "senza"; const x = m.get(k) || { lordo: 0, ced: 0, netto: 0, n: 0 };
      x.lordo += Number(r.quota_proprietario_lorda) || 0; x.ced += Number(r.cedolare) || 0; x.netto += Number(r.netto_proprietario) || 0; x.n += 1; m.set(k, x);
    });
    const righe = [...m.entries()].map(([id, x]) => { const o = d.owners[id]; return { Proprietario: nomeOwn(o) || "senza proprietario", "Codice fiscale": o?.codice_fiscale || "", Prenotazioni: x.n, "Corrispettivi lordi": Math.round(x.lordo * 100) / 100, "Cedolare trattenuta": Math.round(x.ced * 100) / 100, "Netto pagato": Math.round(x.netto * 100) / 100 }; });
    const ws = XLSX.utils.json_to_sheet(righe); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, `Anno ${anno}`);
    XLSX.writeFile(wb, `Riepilogo proprietari ${anno} (per certificazioni).xlsx`);
  };

  if (!d) return <Vuoto t="Preparo rendiconti e adempimenti…" />;
  const mesi = Array.from({ length: 18 }, (_, i) => meseShift(oggiM, -i));
  const tot = perOwner.reduce((t, o) => ({ netto: t.netto + o.netto, ced: t.ced + o.ced, pagato: t.pagato + o.pagato }), { netto: 0, ced: 0, pagato: 0 });
  const daPagare = perOwner.filter((o) => o.netto > 0.009 && o.pagato + 0.01 < o.netto);
  const senzaIban = perOwner.filter((o) => o.netto > 0.009 && !o.own?.iban).length;
  const inviati = perOwner.filter((o) => fatto("rendiconto_proprietario", mese, o.id)?.fatto).length;
  const mesePag = meseShift(mese, 1), meseVers = meseShift(mese, 2);
  const cedFatto = fatto("cedolare", mese)?.fatto;
  const ultimi = mesi.slice(1, 7).map((m) => ({ m, ced: d.pren.filter((r) => r.mese_rendiconto === m).reduce((t, r) => t + (Number(r.cedolare) || 0), 0), ok: fatto("cedolare", m)?.fatto }));
  const imp = d.imp.filter((x) => String(x.anno) === anno && Number(x.imposta) > 0).sort((a, b) => b.trimestre - a.trimestre || a.comune.localeCompare(b.comune, "it"));

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <select value={mese} onChange={(e) => setMese(e.target.value)} style={{ width: 190 }}>{mesi.map((m) => <option key={m} value={m}>{meseEsteso(m)}</option>)}</select>
        <span className="muted">Mese di rendiconto (check-in). I bonifici si pagano il mese dopo.</span>
        {msg && <span className="pill warn">{msg}</span>}
      </div>
      <div className="kpis">
        <Kpi t="Netto ai proprietari" iva="no" v={euro(tot.netto)} n={`${perOwner.length} proprietari`} />
        <Kpi t="Già bonificato" v={euro(tot.pagato)} tono={daPagare.length ? "warn" : "ok"} n={daPagare.length ? `${daPagare.length} da pagare · ${euro(daPagare.reduce((t, o) => t + o.netto - o.pagato, 0))}` : "tutto pagato"} />
        <Kpi t="Rendiconti inviati" v={`${inviati} / ${perOwner.length}`} tono={inviati < perOwner.length ? "warn" : "ok"} />
        <Kpi t="Cedolare trattenuta" iva="no" v={euro(tot.ced)} tono={cedFatto ? "ok" : "warn"} n={cedFatto ? "segnata come versata" : `da versare entro il 16 ${meseEsteso(meseVers).toLowerCase()}`} />
      </div>

      <div className="card" style={{ overflow: "hidden" }}>
        <div className="sec" style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div><h2>Rendiconti e bonifici · {meseEsteso(mese)}</h2>
            <div className="sub">Il bonifico risulta pagato quando su Finom c'è un'uscita all'IBAN del proprietario con «{causaleMese(mese)}» nella causale.{senzaIban ? ` ${senzaIban} proprietari senza IBAN: inseriscilo sulla riga.` : ""}</div></div>
          <button className="btn pri" onClick={distinta} disabled={!daPagare.length}>Scarica distinta bonifici ({daPagare.length})</button>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead><tr><th>Proprietario</th><th className="num">Totale</th><th className="num">Cedolare</th><th className="num">Netto</th><th>Bonifico</th><th>IBAN</th><th>Rendiconto</th></tr></thead>
            <tbody>{perOwner.map((o) => {
              const inv = fatto("rendiconto_proprietario", mese, o.id);
              const stato = o.netto <= 0.009 ? <span className="muted">niente da pagare</span>
                : o.pagato > o.netto + 1 ? <span className="pill warn">pagati {euro(o.pagato)}: {euro(o.pagato - o.netto)} in più dell'app</span>
                : o.pagato + 0.01 >= o.netto ? <span className="pill ok">pagato {euro(o.pagato)} · {dataBreve(String(o.pagati[0]?.eseguito).slice(0, 10))}</span>
                : o.pagato > 0 ? <span className="pill warn">pagati {euro(o.pagato)}, mancano {euro(o.netto - o.pagato)}</span>
                : <span className="pill warn">da pagare</span>;
              const straniero = o.own?.iban && !o.own.iban.startsWith("IT");
              return (
                <tr key={o.id} style={{ cursor: "default" }}>
                  <td style={{ whiteSpace: "normal" }}>{nomeOwn(o.own) || <span className="pill warn">proprietario non collegato</span>}<div className="muted">{o.app} · {o.righe.length} prenotazioni</div></td>
                  <td className="num">{euro(o.lordo)}</td><td className="num">{euro(o.ced)}</td><td className="num" style={{ fontWeight: 600 }}>{euro(o.netto)}</td>
                  <td>{stato}</td>
                  <td>{o.own ? (ibanEdit[o.id] !== undefined
                    ? <span style={{ display: "flex", gap: 6 }}><input value={ibanEdit[o.id]} onChange={(e) => setIbanEdit((x) => ({ ...x, [o.id]: e.target.value }))} style={{ width: 220 }} /><button className="btn btn-xs" onClick={() => salvaIban(o.id)}>Salva</button></span>
                    : <span className="muted" style={{ cursor: "pointer" }} onClick={() => setIbanEdit((x) => ({ ...x, [o.id]: o.own.iban || "" }))}>{o.own.iban || <span className="pill warn">manca · clicca</span>}</span>) : "—"}</td>
                  <td><span style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <button className="btn btn-xs" onClick={() => stampaRendicontoProprietario(o.own, o.righe, mese)}>PDF</button>
                    <button className="btn btn-xs" onClick={async () => { try { await navigator.clipboard.writeText(testoMailRendiconto(o.own, mese, o.netto, straniero)); setMsg("Testo mail copiato."); } catch { setMsg("Copia non riuscita."); } }}>Testo mail{straniero ? " (EN)" : ""}</button>
                    {o.own?.email && <a className="btn btn-xs" href={`mailto:${o.own.email}?subject=${encodeURIComponent("Rendiconto " + causaleMese(mese))}&body=${encodeURIComponent(testoMailRendiconto(o.own, mese, o.netto, straniero).split("\n").slice(2).join("\n"))}`}>Apri mail</a>}
                    <label style={{ display: "flex", gap: 4, alignItems: "center", fontSize: 12 }}><input type="checkbox" checked={!!inv?.fatto} onChange={(e) => segna("rendiconto_proprietario", mese, o.id, e.target.checked, o.netto)} />inviato</label>
                  </span></td>
                </tr>);
            })}</tbody>
          </table>
        </div>
        <div className="hint" style={{ padding: "0 18px 14px" }}>«Apri mail» prepara la mail nel tuo programma di posta: il PDF va allegato a mano (dal tasto PDF → salva come PDF). Niente parte da solo.</div>
      </div>

      <div className="card" style={{ padding: 18 }}>
        <h2>Cedolare trattenuta ai proprietari</h2>
        <div className="sub" style={{ marginBottom: 10 }}>Rendiconto di {meseEsteso(mese).toLowerCase()} → bonifici a {meseEsteso(mesePag).toLowerCase()} → ritenuta da versare con F24 entro il 16 {meseEsteso(meseVers).toLowerCase()}. Scadenza e codice tributo da confermare col commercialista.</div>
        <table><thead><tr><th>Rendiconto</th><th className="num">Cedolare</th><th>Scadenza indicativa</th><th>Versata</th></tr></thead><tbody>
          {[{ m: mese, ced: tot.ced, ok: cedFatto }, ...ultimi].map((x) => (
            <tr key={x.m} style={{ cursor: "default" }}><td>{meseEsteso(x.m)}</td><td className="num">{euro(x.ced)}</td><td>16 {meseEsteso(meseShift(x.m, 2)).toLowerCase()}</td>
              <td><input type="checkbox" checked={!!x.ok} onChange={(e) => segna("cedolare", x.m, "", e.target.checked, x.ced)} /></td></tr>))}
        </tbody></table>
      </div>

      <div className="card" style={{ padding: 18 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div><h2>Imposta di soggiorno per Comune · {anno}</h2><div className="sub">Somma della tassa di soggiorno incassata, per trimestre. Ogni Comune ha le sue scadenze: spunta quando la dichiarazione è fatta.</div></div>
          <select value={anno} onChange={(e) => setAnno(e.target.value)} style={{ width: 110 }}>{[...new Set([oggiM.slice(0, 4), String(Number(oggiM.slice(0, 4)) - 1), String(Number(oggiM.slice(0, 4)) + 1)])].map((y) => <option key={y} value={y}>{y}</option>)}</select>
        </div>
        <table style={{ marginTop: 10 }}><thead><tr><th>Trimestre</th><th>Comune</th><th className="num">Prenotazioni</th><th className="num">Notti</th><th className="num">Imposta</th><th>Fatta</th></tr></thead><tbody>
          {imp.length ? imp.map((x) => { const per = `${x.anno}-T${x.trimestre}`; return (
            <tr key={per + x.comune} style={{ cursor: "default" }}><td>{x.trimestre}° trimestre</td><td>{x.comune}</td><td className="num">{x.prenotazioni}</td><td className="num">{x.notti ?? "—"}</td><td className="num">{euro(x.imposta)}</td>
              <td><input type="checkbox" checked={!!fatto("imposta_soggiorno", per, x.comune)?.fatto} onChange={(e) => segna("imposta_soggiorno", per, x.comune, e.target.checked, Number(x.imposta))} /></td></tr>); })
            : <tr><td colSpan={6} className="muted">Nessuna imposta in questo anno.</td></tr>}
        </tbody></table>
      </div>

      <div className="card" style={{ padding: 18, display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <div><h2>Riepilogo annuale per proprietario</h2><div className="sub">Corrispettivi lordi, cedolare trattenuta e netto pagato per ogni proprietario nel {anno}: la base per le certificazioni di fine anno, da girare al commercialista.</div></div>
        <button className="btn" onClick={annuale}>Scarica Excel {anno}</button>
      </div>
    </div>
  );
}

/* ───────────── Andamento: come va l'azienda, mese per mese ─────────────
   Tutto da calcolaMargini (stessi numeri della scheda Margini): ricavo di Valente,
   costi (PM, agenti, pulizie, affitti, fissi, bollette) e margine, gestioni + sublocazioni. */
const meseShift = (m, d) => { const [y, mm] = m.split("-").map(Number); const x = new Date(Date.UTC(y, mm - 1 + d, 1)); return x.toISOString().slice(0, 7); };
/* Andamento: cosa vuol dire ogni numero e come si calcola. */
const SPIEGA_ANDAMENTO = {
  incasso: "Tutto quello che hanno pagato gli ospiti per le prenotazioni con check-in nel periodo, IVA, pulizie e commissioni dei portali comprese (tassa di soggiorno esclusa). Una parte è dei proprietari.",
  ricavo: "La parte che resta a Valente, senza IVA. Gestioni: la nostra provvigione (dalla fattura Kross quando c'è) più le pulizie pagate dagli ospiti. Sublocazioni: tutto l'incasso senza IVA meno la commissione del portale.",
  costi: "Tutto quello che si toglie dal Ricavo Valente: property manager (fisso + percentuale), agenti, ditte di pulizie, affitti delle sublocazioni, personale, bollette e i costi fissi dell'azienda (ufficio, software, commercialista…) divisi sugli appartamenti. Il dettaglio è nel riquadro «Come si calcola il margine».",
  margine: "Ricavo Valente meno tutti i costi. È quello che l'azienda guadagna davvero nel periodo, prima delle tasse sull'utile e delle royalties.",
  g: "Il margine dei soli appartamenti in gestione per conto dei proprietari: provvigione + pulizie pagate dagli ospiti, meno pulizie, property manager, agenti e la loro parte dei costi fissi.",
  s: "Il margine dei soli appartamenti in sublocazione: incasso senza IVA meno portali, affitto al proprietario, pulizie, personale, bollette e la loro parte dei costi fissi.",
  n: "Numero di prenotazioni con check-in nel periodo (non annullate).",
  rossi: "Appartamenti con margine sotto zero nel periodo: i costi che pesano su di loro superano quello che resta a Valente.",
  grafico: "Margine mese per mese, contando le prenotazioni nel mese di check-in. Nei mesi futuri entrano solo le prenotazioni già fatte, mentre i costi fissi del mese ci sono già tutti: per questo appaiono in rosso finché non arrivano altre prenotazioni.",
  costiApp: "Costi che pesano su questo appartamento: pulizie, property manager, agente, affitto e bollette suoi, più la sua parte dei costi fissi dell'azienda (divisi in parti uguali su tutti gli appartamenti) e del personale (diviso sugli appartamenti che pulisce).",
  margineApp: "Ricavo Valente dell'appartamento meno i suoi costi.",
};
function ComeSiCalcola({ t, titolo }) {
  const [aperto, setAperto] = useState(true);
  const cat = t.cat || {};
  const righe = [
    ["Ricavo Valente", t.ricavo, "provvigioni e pulizie delle gestioni + incasso delle sublocazioni, tutto senza IVA e senza commissioni dei portali", true],
    ["di cui gestioni", t.ricG, "provvigione (dalla fattura Kross quando c'è) + pulizie pagate dagli ospiti", "sub"],
    ["di cui sublocazioni", t.ricS, "incasso senza IVA meno la commissione del portale", "sub"],
    ["Ditte di pulizie", -(cat.pulizie || 0), "costo di ogni pulizia, quando la paga Valente"],
    ["Biancheria e quote fisse", -((cat.biancheria || 0) + (cat.quote || 0)), "biancheria e voci della prenotazione pagate da Valente"],
    ["Property manager", -t.pm, "fisso mensile diviso sugli appartamenti che segue + la sua percentuale"],
    ["Agenti", -t.ag, "la loro percentuale sulla nostra provvigione senza IVA"],
    ["Affitti", -(cat.affitto || 0), "canoni delle sublocazioni e quota dell'ufficio"],
    ["Personale", -(cat.personale || 0), "stipendi del personale delle pulizie e altri costi del personale"],
    ["Bollette e utenze", -(cat.bollette || 0), "bollette caricate in Costi, divise sugli appartamenti e sui mesi"],
    ["Software e gestionale", -(cat.gestionale || 0), "Kross, PriceLabs, Google, Claude…"],
    ["Manutenzione", -(cat.manutenzione || 0), "interventi caricati in Costi"],
    ["Altri costi fissi", -(cat.altro || 0), "commercialista, amministrazione, varie"],
  ].filter((r) => r[3] || Math.abs(r[1]) > 0.5);
  return (
    <div className="card" style={{ padding: 16 }}>
      <div className="row" style={{ alignItems: "baseline", cursor: "pointer" }} onClick={() => setAperto(!aperto)}>
        <h2 style={{ margin: 0 }}>Come si calcola il margine · {titolo}</h2>
        <span className="muted" style={{ fontSize: 12 }}>{aperto ? "nascondi" : "mostra"}</span>
      </div>
      {aperto && <>
        <div className="muted" style={{ fontSize: 12.5, margin: "4px 0 8px" }}>Tutto senza IVA. Prenotazioni contate nel mese di check-in. I costi fissi dell'azienda sono divisi in parti uguali su tutti gli appartamenti.</div>
        {righe.map(([l, v, d, tipo]) => (
          <div key={l} className="row" style={{ alignItems: "baseline", padding: "5px 0", paddingLeft: tipo === "sub" ? 18 : 0, borderTop: tipo === true ? "none" : "1px solid var(--line2)" }}>
            <span style={{ flex: 1, fontWeight: tipo === true ? 700 : 400, color: tipo === "sub" ? "var(--mute)" : undefined }}>{l}<div className="muted" style={{ fontSize: 11.5, fontWeight: 400 }}>{d}</div></span>
            <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: tipo === true ? 700 : 400, color: tipo === "sub" ? "var(--mute)" : undefined }}>{tipo === "sub" ? euro(v) : `${v < 0 ? "− " : ""}${euro(Math.abs(v))}`}</span>
          </div>
        ))}
        <div className="row" style={{ alignItems: "baseline", padding: "8px 0 0", borderTop: "2px solid var(--ink)", marginTop: 4 }}>
          <b style={{ flex: 1 }}>= Margine<div className="muted" style={{ fontSize: 11.5, fontWeight: 400 }}>quello che l'azienda guadagna, prima delle tasse sull'utile e delle royalties</div></b>
          <b style={{ fontVariantNumeric: "tabular-nums", color: t.margine < 0 ? "var(--err)" : "var(--ok, #15803D)" }}>{euro(t.margine)}</b>
        </div>
      </>}
    </div>
  );
}

function Andamento() {
  const [eco, setEco] = useState(null);
  const oggiM = new Date().toISOString().slice(0, 7);
  const [mese, setMese] = useState(meseShift(oggiM, -1));
  const [vista, setVista] = useState("mese");   // mese | anno
  useEffect(() => { caricaEconomia().then(setEco); }, []);

  const somma = useCallback((periodo) => {
    const r = calcolaMargini(eco, periodo);
    const t = { incasso: 0, ricavo: 0, costi: 0, margine: 0, n: 0, g: 0, s: 0, pm: 0, ag: 0, cat: {}, ricG: 0, ricS: 0 };
    r.forEach((x) => {
      t.incasso += x.incasso; t.ricavo += x.ricavo; t.costi += x.costoPm + x.costoAg + x.costiTot; t.margine += x.margine; t.n += x.n;
      t.pm += x.costoPm; t.ag += x.costoAg;
      if (x.sub) { t.s += x.margine; t.ricS += x.ricavo; } else { t.g += x.margine; t.ricG += x.ricavo; }
      Object.entries(x.perCat).forEach(([k, v]) => { t.cat[k] = (t.cat[k] || 0) + v; });
    });
    return { t, righe: r };
  }, [eco]);

  const dati = useMemo(() => {
    if (!eco) return null;
    const periodo = vista === "anno" ? mese.slice(0, 4) : mese;
    const prec = vista === "anno" ? String(Number(mese.slice(0, 4)) - 1) : meseShift(mese, -1);
    const annoPrima = vista === "anno" ? null : meseShift(mese, -12);
    const ora = somma(periodo), p = somma(prec), a = annoPrima ? somma(annoPrima) : null;
    const serie = Array.from({ length: 12 }, (_, i) => meseShift(oggiM, i - 9)).map((m) => ({ m, v: somma(m).t.margine, corrente: m === oggiM, futuro: m > oggiM }));
    const app = ora.righe.filter((x) => x.n > 0 || x.costiTot > 0).sort((x, y) => y.margine - x.margine);
    return { periodo, prec, annoPrima, ora: ora.t, p: p.t, a: a?.t, serie, app };
  }, [eco, mese, vista, somma, oggiM]);

  const mesi = useMemo(() => Array.from({ length: 24 }, (_, i) => meseShift(oggiM, 2 - i)), [oggiM]);
  if (!dati) return <Vuoto t="Calcolo l'andamento…" />;
  const delta = (x, y) => { if (y == null || !isFinite(y) || Math.abs(y) < 1) return null; const d = ((x - y) / Math.abs(y)) * 100; return `${d >= 0 ? "+" : ""}${d.toFixed(0)}%`; };
  const Conf = ({ k, label }) => {
    const v = dati.ora[k], vp = dati.p[k], va = dati.a?.[k];
    const dp = delta(v, vp), da = va != null ? delta(v, va) : null;
    return <Kpi t={label} info={SPIEGA_ANDAMENTO[k]} iva={k === "incasso" ? "con" : k === "n" ? undefined : "senza"} v={euro(v)} tono={k === "margine" ? (v < 0 ? "warn" : "ok") : undefined}
      n={[dp && `${dp} vs ${vista === "anno" ? dati.prec : meseEsteso(dati.prec).toLowerCase()}`, da && `${da} vs ${meseEsteso(dati.annoPrima).toLowerCase()}`].filter(Boolean).join(" · ") || "nessun confronto disponibile"} />;
  };
  const rossi = dati.app.filter((x) => x.margine < 0);
  const Riga = ({ x }) => (
    <tr style={{ cursor: "default" }}>
      <td>{x.a.nome_kross}<div className="muted">{x.sub ? "sublocazione" : "gestione"} · {x.n} prenotazioni</div></td>
      <td className="num">{euro(x.incasso)}</td><td className="num">{euro(x.ricavo)}</td>
      <td className="num">−{euro(x.costoPm + x.costoAg + x.costiTot)}</td>
      <td className="num" style={{ fontWeight: 600, color: x.margine < 0 ? "var(--err)" : "var(--ok, #15803D)" }}>{euro(x.margine)}</td>
    </tr>
  );
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <div className="seg">
          <button className={vista === "mese" ? "on" : ""} onClick={() => setVista("mese")}>Mese</button>
          <button className={vista === "anno" ? "on" : ""} onClick={() => setVista("anno")}>Anno</button>
        </div>
        {vista === "mese" ? <select value={mese} onChange={(e) => setMese(e.target.value)} style={{ width: 190 }}>{mesi.map((m) => <option key={m} value={m}>{meseEsteso(m)}</option>)}</select>
          : <select value={mese.slice(0, 4)} onChange={(e) => setMese(e.target.value + mese.slice(4))} style={{ width: 120 }}>{[...new Set(mesi.map((m) => m.slice(0, 4)))].map((y) => <option key={y} value={y}>{y}</option>)}</select>}
        <span className="muted">Prenotazioni contate nel mese di check-in. Tocca la «i» accanto a ogni voce per sapere cos'è e come si calcola.</span>
      </div>
      <div className="kpis">
        <Conf k="incasso" label="Pagato dagli ospiti" />
        <Conf k="ricavo" label="Ricavo Valente" />
        <Conf k="costi" label="Costi" />
        <Conf k="margine" label="Margine" />
      </div>
      <div className="kpis">
        <Kpi t="Margine gestioni" info={SPIEGA_ANDAMENTO.g} iva="senza" v={euro(dati.ora.g)} tono={dati.ora.g < 0 ? "warn" : "ok"} />
        <Kpi t="Margine sublocazioni" info={SPIEGA_ANDAMENTO.s} iva="senza" v={euro(dati.ora.s)} tono={dati.ora.s < 0 ? "warn" : "ok"} />
        <Kpi t="Prenotazioni" info={SPIEGA_ANDAMENTO.n} v={String(dati.ora.n)} n={delta(dati.ora.n, dati.p.n) ? `${delta(dati.ora.n, dati.p.n)} vs periodo prima` : ""} />
        <Kpi t="Appartamenti in perdita" info={SPIEGA_ANDAMENTO.rossi} v={String(rossi.length)} tono={rossi.length ? "warn" : "ok"} n={rossi.length ? rossi.slice(0, 3).map((x) => x.a.nome_kross).join(", ") + (rossi.length > 3 ? "…" : "") : "nessuno"} />
      </div>
      <ComeSiCalcola t={dati.ora} titolo={vista === "anno" ? dati.periodo : meseEsteso(dati.periodo)} />
      <div className="card" style={{ padding: 18 }}>
        <h2 style={{ marginBottom: 8 }}>Margine degli ultimi mesi<InfoI t="Margine degli ultimi mesi" testo={SPIEGA_ANDAMENTO.grafico} /></h2>
        <GraficoMesi dati={dati.serie} />
        <div className="hint">Ogni barra è il margine del mese: quello che resta a Valente dopo tutti i costi, compresi i costi fissi dell'azienda. I mesi futuri contano solo le prenotazioni già fatte ma tutti i costi del mese: per questo gennaio e febbraio sono in rosso.</div>
      </div>
      <div className="card" style={{ overflow: "hidden" }}>
        <div className="sec"><h2>Appartamenti · {vista === "anno" ? dati.periodo : meseEsteso(dati.periodo)}</h2><div className="sub">Dal più redditizio al meno redditizio. In rosso quelli in perdita.</div></div>
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead><tr><th>Appartamento</th><th className="num">Pagato dagli ospiti<Info t={SPIEGA_ANDAMENTO.incasso} /></th><th className="num">Ricavo Valente<Info t={SPIEGA_ANDAMENTO.ricavo} /></th><th className="num">Costi<Info t={SPIEGA_ANDAMENTO.costiApp} /></th><th className="num">Margine<Info t={SPIEGA_ANDAMENTO.margineApp} /></th></tr></thead>
            <tbody>{dati.app.map((x) => <Riga key={x.a.id_room_type} x={x} />)}</tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Panoramica({ modello, idsModello, vai }) {
  const { ana, pronto, conto, pul, caricaPulizie } = useBasi();
  const [aperta, setAperta] = useState(null);
  /* Dal planner si apre lo stesso dettaglio della scheda Prenotazioni (dove vanno i soldi, rendicontazione). */
  const apriDaPlanner = useCallback(async (p) => {
    const x = await leggi("v_fat_prenotazione", `?id_reservation=eq.${p.id_reservation}&select=*`);
    if (x[0]) setAperta(x[0]);
  }, []);
  const chiudiAperta = useCallback(() => setAperta(null), []);
  const [righe, setRighe] = useState(null);
  const [affitti, setAffitti] = useState(new Set());
  const oggi = new Date();
  const mOggi = `${oggi.getFullYear()}-${String(oggi.getMonth() + 1).padStart(2, "0")}`;
  useEffect(() => {
    const da = new Date(oggi.getFullYear(), oggi.getMonth() - 11, 1);
    leggiTutto("v_fat_prenotazione", `?select=*&arrivo=gte.${da.getFullYear()}-${String(da.getMonth() + 1).padStart(2, "0")}-01`).then(setRighe);
    leggi("fat_costi", "?select=id_room_type&categoria=eq.affitto&attivo=eq.true").then((x) => setAffitti(new Set(x.map((k) => k.id_room_type))));
  }, []); // eslint-disable-line

  const dati = useMemo(() => {
    if (!righe || !pronto) return null;
    const mie = righe.filter((r) => (r.tipo_gestione || "gestione") === modello);
    const mesi = Array.from({ length: 15 }, (_, i) => { const d = new Date(oggi.getFullYear(), oggi.getMonth() - 11 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; });
    const per = Object.fromEntries(mesi.map((m) => [m, { v: 0, ospite: 0, n: 0, notti: 0 }]));
    mie.forEach((r) => { const x = per[r.mese_rendiconto]; if (!x) return; x.v += conto(r).resta; x.ospite += Number(r.totale_ospite) || 0; x.n += 1; x.notti += Number(r.notti) || 0; });
    const nApp = Object.values(ana).filter((a) => (a.regola?.modello || a.tipo_gestione || "gestione") === modello && !chiusoApp(a)).length;
    const giorni = new Date(oggi.getFullYear(), oggi.getMonth() + 1, 0).getDate();
    const cur = per[mOggi] || { v: 0, ospite: 0, n: 0, notti: 0 };
    const salute = Object.values(ana).filter((a) => (a.regola?.modello || a.tipo_gestione || "gestione") === modello && !chiusoApp(a))
      .map((a) => { const c = saluteApp(a, affitti); const ok = c.filter((x) => x.ok).length; return { a, c, ok, pct: Math.round((ok / c.length) * 100) }; })
      .sort((x, y) => x.pct - y.pct || x.a.nome_kross.localeCompare(y.a.nome_kross, "it"));
    return { grafico: mesi.map((m) => ({ m, v: per[m].v, corrente: m === mOggi, futuro: m > mOggi })), cur, occ: nApp ? Math.round((cur.notti / (nApp * giorni)) * 100) : 0, nApp, salute };
  }, [righe, pronto, ana, conto, modello, affitti]); // eslint-disable-line

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="card" style={{ padding: 16 }}><Planner compatto soloAppartamenti={idsModello} onApri={apriDaPlanner} /></div>
      {aperta && <DettaglioPrenotazione r={aperta} a={ana[aperta.id_room_type]} chiudi={chiudiAperta} conto={conto(aperta)} costoSalvato={pul[aperta.id_reservation]} salvato={async () => { await caricaPulizie(); apriDaPlanner(aperta); }} />}
      {!dati ? <Vuoto t="Preparo la panoramica…" /> : <>
        <div className="kpis">
          <Kpi t={`Prenotazioni di ${MESI[oggi.getMonth()]}`} v={dati.cur.n} n={`${dati.cur.notti} notti`} />
          <Kpi t="Occupazione del mese" v={`${dati.occ}%`} n={`su ${dati.nApp} appartamenti`} />
          <Kpi t="Pagato dagli ospiti" v={euro(dati.cur.ospite)} n="check-in del mese" />
          <Kpi t="Resta a Valente" v={euro(dati.cur.v)} tono={dati.cur.v < 0 ? "warn" : "ok"} n="prima dei costi fissi" />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16, alignItems: "start" }}>
          <div className="card" style={{ padding: 18 }}>
            <h2>Quanto resta a Valente, mese per mese</h2>
            <div className="hint" style={{ marginBottom: 10 }}>Per mese di check-in, prima dei costi fissi. In chiaro i mesi futuri: contano solo le prenotazioni già fatte.</div>
            <GraficoMesi dati={dati.grafico} />
          </div>
          <div className="card" style={{ overflow: "hidden" }}>
            <div style={{ padding: "18px 18px 12px" }}>
              <h2>Salute degli appartamenti</h2>
              <div className="hint">{dati.salute.filter((x) => x.pct === 100).length} su {dati.salute.length} hanno tutti i dati per fatturare senza problemi. Clicca per completarli.</div>
              <button className="btn" style={{ marginTop: 10 }} onClick={() => vai("costi")}>Inserisci i costi delle pulizie</button>
            </div>
            <div style={{ maxHeight: 340, overflow: "auto" }}>
              {dati.salute.map(({ a, c, pct }) => (
                <div key={a.id_room_type} className="aitem" onClick={() => vai("appartamenti", a.id_room_type)} style={{ alignItems: "flex-start" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.nome_kross}</span>
                      <span style={{ fontWeight: 600, color: pct === 100 ? "#15803D" : pct >= 70 ? "var(--warn)" : "var(--err)" }}>{pct}%</span>
                    </div>
                    <div style={{ height: 5, borderRadius: 9, background: "var(--line2)", margin: "6px 0" }}>
                      <div style={{ width: `${pct}%`, height: "100%", borderRadius: 9, background: pct === 100 ? "#22C55E" : pct >= 70 ? "#F59E0B" : "#EF4444" }} />
                    </div>
                    {pct < 100 && <div className="muted">Manca: {c.filter((x) => !x.ok).map((x) => x.t.toLowerCase()).join(", ")}</div>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </>}
    </div>
  );
}

function PersoneTab() {
  const [r, setR] = useState("pm");
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className="seg" style={{ justifySelf: "start" }}>
        {[["pm", "Property manager"], ["agente", "Agenti"]].map(([k, t]) => <button key={k} className={r === k ? "on" : ""} onClick={() => setR(k)}>{t}</button>)}
      </div>
      <Persone key={r} ruolo={r} />
    </div>
  );
}

const TEMI = {
  gestione: { acc: "#4F46E5", acc2: "#EEF2FF", nome: "Gestioni", desc: "Appartamenti dei proprietari · noi prendiamo la provvigione" },
  sublocazione: { acc: "#0F766E", acc2: "#E6F4F1", nome: "Sublocazioni", desc: "Appartamenti in affitto a noi · l'incasso è nostro" },
};
const TABS = [["panoramica", "Panoramica", "home"], ["andamento", "Andamento", "chart"], ["proprietari", "Proprietari", "user"], ["prenotazioni", "Prenotazioni", "list"], ["fatture", "Fatture", "doc"], ["rendiconto", "Rendiconto mensile", "doc"], ["controllo", "Controllo di gestione", "chart"], ["margini", "Margini", "chart"], ["statistiche", "Statistiche", "list"], ["cassa", "Cassa", "euro"], ["appartamenti", "Appartamenti", "home"]];
const TABS_ALTRO = [["ricevute", "Fatture ricevute", "doc"], ["controlli", "Controlli", "check"], ["persone", "Persone", "user"], ["costi", "Costi", "euro"], ["impostazioni", "Impostazioni", "gear"]];

export default function Fatturazione() {
  const [tab, setTab] = useState("panoramica");
  const [apri, setApri] = useState(null);
  const vai = useCallback((t, id) => { setApri(id ?? null); setTab(t); }, []);
  const [modello, setModello] = useState("gestione");
  const [perModello, setPerModello] = useState(null);
  useEffect(() => { leggi("kross_appartamenti", "?select=id_room_type,tipo_gestione").then((k) => setPerModello(k)); }, []);
  const idsModello = useMemo(() => (perModello ? new Set(perModello.filter((a) => (a.tipo_gestione || "gestione") === modello).map((a) => a.id_room_type)) : null), [perModello, modello]);
  const [stato, setStato] = useState(null);
  const [lavoro, setLavoro] = useState(false);
  const [esitoSync, setEsitoSync] = useState("");
  const loggato = !!sessione();

  const caricaStato = useCallback(async () => {
    const s = (await leggi("kross_stato", "?select=ultimo_sync,ultimo_esito&limit=1"))[0] || null;
    setStato(s); return s;
  }, []);
  useEffect(() => { caricaStato(); }, [caricaStato]);

  const sincronizza = async () => {
    setLavoro(true); setEsitoSync("Avviata, di solito servono un paio di minuti…");
    const prima = stato?.ultimo_sync;
    /* Dal file sul PC l'indirizzo relativo non esiste: si chiama il CRM online. */
    // La sincronizzazione Kross gira sul sito del CRM: l'app Fatturazione (sito suo o file) la chiama lì.
    const base = location.host === new URL(CRM_URL).host ? "" : CRM_URL;
    try { await fetch(`${base}/.netlify/functions/kross-sync-background`, { method: "POST", mode: "no-cors" }); } catch { /* parte comunque */ }
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 6000));
      const s = await caricaStato();
      if (s && s.ultimo_sync !== prima) { setEsitoSync("Sincronizzazione completata."); setLavoro(false); return; }
    }
    setEsitoSync("Non vedo ancora la fine: può essere solo lenta, ricarica fra un minuto.");
    setLavoro(false);
  };

  return (
    <div className="fx" style={{ "--acc": TEMI[modello].acc, "--acc2": TEMI[modello].acc2 }}>
      <style>{CSS}</style>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h1>Fatturazione</h1>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="muted">Kross {oraIt(stato?.ultimo_sync)}</span>
          <button className="btn" onClick={() => window.location.reload()} title="Ricarica i dati dell'app">Ricarica</button>
          <button className="btn" onClick={sincronizza} disabled={lavoro} title="Sincronizza con Kross" style={{ padding: "6px 10px" }}><Ico n="sync" s={15} />{lavoro ? "…" : ""}</button>
        </div>
      </div>
      {!loggato && <div className="note warn" style={{ marginTop: 16 }}><Ico n="warn" />Non risulti collegato: accedi per vedere i dati.</div>}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 16 }}>
        {["gestione", "sublocazione"].map((k) => {
          const t = TEMI[k], on = modello === k;
          return (
            <button key={k} onClick={() => setModello(k)} style={{ textAlign: "left", padding: "12px 16px", borderRadius: 12, border: `2px solid ${on ? t.acc : "var(--line)"}`, background: on ? t.acc : "#fff", color: on ? "#fff" : "var(--ink2)", boxShadow: on ? `0 6px 18px ${t.acc}33` : "none" }}>
              <div style={{ fontWeight: 650, fontSize: 15, display: "flex", alignItems: "center", gap: 8 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: on ? "#fff" : t.acc }} />{t.nome}</div>
              <div style={{ fontSize: 12, opacity: on ? 0.85 : 0.7, marginTop: 2 }}>{t.desc}</div>
            </button>
          );
        })}
      </div>
      <nav className="tabs">
        {TABS.map(([k, t, i]) => <button key={k} className={"tab" + (tab === k ? " on" : "")} onClick={() => vai(k)}><Ico n={i} s={15} />{t}</button>)}
        <span style={{ flex: 1 }} />
        {TABS_ALTRO.map(([k, t, i]) => <button key={k} className={"tab" + (tab === k ? " on" : "")} onClick={() => vai(k)} style={{ fontSize: 12.5 }}><Ico n={i} s={14} />{t}</button>)}
      </nav>
      {tab === "panoramica" && <Panoramica key={modello} modello={modello} idsModello={idsModello} vai={vai} />}
      {tab === "prenotazioni" && <Prenotazioni modello={modello} />}
      {tab === "fatture" && <Fatture key={modello} modello={modello} />}
      {tab === "controlli" && <Controlli key={modello} modello={modello} vai={vai} />}
      {tab === "appartamenti" && <Appartamenti modello={modello} apri={apri} />}
      {tab === "andamento" && <Andamento />}
      {tab === "ricevute" && <FattureRicevute />}
      {tab === "proprietari" && <Proprietari />}
      {tab === "margini" && <Margini modello={modello} />}
      {tab === "controllo" && <ControlloGestione />}
      {tab === "statistiche" && <Statistiche modello={modello} />}
      {tab === "cassa" && <Cassa />}
      {tab === "rendiconto" && <RendicontoMensile key={modello} modello={modello} />}
      {tab === "costi" && <div style={{ display: "grid", gap: 16 }}><CostiFissiTop /><CostiPulizia /><Costi modello={modello} /></div>}
      {tab === "persone" && <PersoneTab />}
      {tab === "impostazioni" && <Impostazioni stato={stato} sincronizza={sincronizza} lavoro={lavoro} esitoSync={esitoSync} />}
    </div>
  );
}
