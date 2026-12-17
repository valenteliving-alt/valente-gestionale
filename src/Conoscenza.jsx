import { useState, useEffect, useMemo, useCallback } from "react";

/* Conoscenza ospiti — quello che il bot sa di ogni appartamento, al posto di Ecco (17/12/2026).
   • "Da approvare": cose imparate dalle chat. Un ok e diventano una voce verificata.
   • "Appartamenti": ogni scheda con cosa manca, cosa va controllato e cosa è verificato.
   • "Vale per tutti": le regole uguali in ogni casa (biancheria, asciugacapelli…).
   • "Prova Airbnb e Booking": cosa risponderebbe il nostro bot accanto alla risposta vera (kb_prova_ota).
   Le voci verificate arrivano da sole al bot WhatsApp e all'assistente vocale (trigger kb_distribuisci).
   Tabelle: kb_voci, kb_suggerimenti, kb_giri; vista v_kb_copertura. Ogni modifica salva la
   versione precedente in kb_voci_storico (trigger). */

const SUPABASE_URL = "https://heabtbdmwbjlgujsisor.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhlYWJ0YmRtd2JqbGd1anNpc29yIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAzMjA4NDgsImV4cCI6MjA5NTg5Njg0OH0.FRk1tARhQHylLjfhACorn6O_E7ommm47tBTfJHOVxAU";

function tokenSessione() {
  try { return (JSON.parse(localStorage.getItem("vl_sessione") || "null") || {}).access_token || ""; }
  catch { return ""; }
}
async function api(method, percorso, body) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${percorso}`, {
    method,
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${tokenSessione() || SUPABASE_KEY}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error((data && data.message) || "Operazione non riuscita");
  return data;
}

const STATI = {
  manca: { testo: "Manca", colore: "#B91C1C", sfondo: "#FEF2F2" },
  da_verificare: { testo: "Da controllare", colore: "#B45309", sfondo: "#FFFBEB" },
  verificata: { testo: "Verificata", colore: "#047857", sfondo: "#ECFDF5" },
};
const SEZIONI = ["Ingresso del palazzo", "Accesso all’appartamento", "Wi-Fi", "Parcheggio e trasporti", "Elettrodomestici e impianti", "Regole e informazioni utili", "Accessibilità e spazi esterni"];
const RISERVATE = ["Ingresso del palazzo", "Accesso all’appartamento", "Wi-Fi"];

const card = { background: "var(--white)", border: "1px solid var(--gl)", borderRadius: 12, padding: 16, boxShadow: "var(--shadow)" };
const campo = { width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid var(--gl)", fontSize: 14, boxSizing: "border-box", fontFamily: "inherit", background: "var(--white)" };
const righe = (t) => Math.min(12, Math.max(3, Math.ceil(String(t || "").length / 80) + String(t || "").split("\n").length));

function Etichetta({ stato }) {
  const s = STATI[stato];
  return <span style={{ fontSize: 11.5, fontWeight: 600, color: s.colore, background: s.sfondo, padding: "3px 9px", borderRadius: 999, whiteSpace: "nowrap" }}>{s.testo}</span>;
}

function Voce({ v, onSalvata }) {
  const [apri, setApri] = useState(false);
  const [testo, setTesto] = useState(v.testo || "");
  const [attesa, setAttesa] = useState(false);
  const [err, setErr] = useState("");
  const salva = async (t) => {
    if (!t.trim()) { setErr("Scrivi il testo prima di salvare."); return; }
    setAttesa(true); setErr("");
    try {
      const [n] = await api("PATCH", `kb_voci?id=eq.${v.id}`, { testo: t.trim(), stato: "verificata", fonte: t.trim() === (v.testo || "").trim() ? v.fonte : "Scritta nel CRM" });
      if (!n) throw new Error("Non hai il permesso di modificare questa voce.");
      onSalvata(n); setApri(false);
    } catch (e) { setErr(e.message); }
    setAttesa(false);
  };
  return (
    <div style={{ padding: "12px 0", borderTop: "1px solid var(--gl)" }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <strong style={{ fontSize: 14 }}>{v.voce}</strong>
        <Etichetta stato={v.stato} />
        {v.solo_ospite_verificato && <span style={{ fontSize: 11.5, color: "var(--gray)" }}>🔒 solo a ospiti verificati</span>}
        <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          {!apri && v.stato === "da_verificare" && <button className="bp" disabled={attesa} onClick={() => salva(v.testo)}>È giusto</button>}
          {!apri && <button className="bg" onClick={() => { setTesto(v.testo || ""); setApri(true); }}>{v.stato === "manca" ? "Compila" : "Modifica"}</button>}
        </span>
      </div>
      {apri ? (
        <div style={{ marginTop: 8 }}>
          <textarea autoFocus aria-label={v.voce} value={testo} onChange={(e) => setTesto(e.target.value)} rows={righe(testo)} style={{ ...campo, resize: "vertical" }} placeholder="Scrivilo come lo diresti all'ospite" />
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button className="bp" disabled={attesa} onClick={() => salva(testo)}>{attesa ? "Salvo…" : "Salva"}</button>
            <button className="bg" onClick={() => { setApri(false); setErr(""); }}>Annulla</button>
          </div>
        </div>
      ) : v.testo ? <p style={{ margin: "6px 0 0", fontSize: 14, lineHeight: 1.55, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{v.testo}</p> : null}
      {err && <p role="alert" style={{ color: "var(--red)", fontSize: 13, margin: "6px 0 0" }}>{err}</p>}
    </div>
  );
}

function NuovaVoce({ rt, onAggiunta }) {
  const [apri, setApri] = useState(false);
  const [voce, setVoce] = useState(""); const [testo, setTesto] = useState(""); const [sezione, setSezione] = useState(SEZIONI[4]);
  const [err, setErr] = useState("");
  if (!apri) return <button className="bg" style={{ marginTop: 14 }} onClick={() => setApri(true)}>+ Aggiungi una voce</button>;
  const salva = async () => {
    if (!voce.trim() || !testo.trim()) { setErr("Servono titolo e testo."); return; }
    try {
      const [n] = await api("POST", "kb_voci", { id_room_type: rt, voce: voce.trim(), testo: testo.trim(), sezione, stato: "verificata", fonte: "Scritta nel CRM", solo_ospite_verificato: RISERVATE.includes(sezione) || /(codice|keybox|cassett|tastier|password)[^.]{0,80}[0-9]{3,}/i.test(testo) });
      onAggiunta(n); setApri(false); setVoce(""); setTesto(""); setErr("");
    } catch (e) { setErr(/duplicate|unica/.test(e.message) ? "Esiste già una voce con questo titolo: modificala." : e.message); }
  };
  return (
    <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--gl)", display: "grid", gap: 8 }}>
      <input aria-label="Titolo" style={campo} value={voce} onChange={(e) => setVoce(e.target.value)} placeholder="Titolo, es. Lavastoviglie" />
      <select aria-label="Sezione" style={campo} value={sezione} onChange={(e) => setSezione(e.target.value)}>{SEZIONI.map((s) => <option key={s}>{s}</option>)}</select>
      <textarea aria-label="Testo" style={{ ...campo, resize: "vertical" }} rows={3} value={testo} onChange={(e) => setTesto(e.target.value)} placeholder="Scrivilo come lo diresti all'ospite" />
      {err && <p role="alert" style={{ color: "var(--red)", fontSize: 13, margin: 0 }}>{err}</p>}
      <div style={{ display: "flex", gap: 8 }}><button className="bp" onClick={salva}>Salva</button><button className="bg" onClick={() => setApri(false)}>Annulla</button></div>
    </div>
  );
}

function Suggerimento({ s, nome, onGestito }) {
  const [titolo, setTitolo] = useState(s.titolo);
  const [testo, setTesto] = useState(s.proposta);
  const [modifica, setModifica] = useState(false);
  const [tutti, setTutti] = useState(false);
  const [attesa, setAttesa] = useState(false);
  const [err, setErr] = useState("");
  const fai = async (azione) => {
    setAttesa(true); setErr("");
    try {
      if (azione === "ok") {
        if (!titolo.trim() || !testo.trim()) throw new Error("Servono titolo e testo.");
        await api("POST", "rpc/kb_approva", { p_id: s.id, p_titolo: titolo, p_testo: testo, p_per_tutti: tutti });
      } else {
        const r = await api("PATCH", `kb_suggerimenti?id=eq.${s.id}&stato=eq.da_rivedere`, { stato: "scartato", gestito_il: new Date().toISOString() });
        if (!r.length) throw new Error("Già gestito da qualcun altro: ricarica la pagina.");
      }
      onGestito(s.id);
    } catch (e) { setErr(e.message); setAttesa(false); }
  };
  return (
    <div style={card}>
      <div style={{ fontSize: 12.5, color: "var(--gray)" }}>{nome}</div>
      {modifica ? (
        <div style={{ display: "grid", gap: 8, margin: "6px 0 10px" }}>
          <input aria-label="Titolo" style={campo} value={titolo} onChange={(e) => setTitolo(e.target.value)} />
          <textarea aria-label="Testo" style={{ ...campo, resize: "vertical" }} rows={righe(testo)} value={testo} onChange={(e) => setTesto(e.target.value)} />
          <label style={{ fontSize: 13.5, display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={tutti} onChange={(e) => setTutti(e.target.checked)} /> Vale per tutti gli appartamenti</label>
        </div>
      ) : (
        <>
          <h3 style={{ fontSize: 16, margin: "2px 0 6px" }}>{titolo}</h3>
          {s.domanda && <p style={{ fontSize: 13.5, color: "var(--gray)", margin: "0 0 6px" }}>L'ospite chiedeva: {s.domanda}</p>}
          <p style={{ fontSize: 14.5, lineHeight: 1.55, margin: "0 0 12px", overflowWrap: "anywhere" }}>{testo}</p>
        </>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className="bp" disabled={attesa} onClick={() => fai("ok")}>Approva</button>
        {!modifica && <button className="bg" disabled={attesa} onClick={() => setModifica(true)}>Modifica</button>}
        <button className="bg" disabled={attesa} onClick={() => fai("no")}>Scarta</button>
      </div>
      {err && <p role="alert" style={{ color: "var(--red)", fontSize: 13, margin: "8px 0 0" }}>{err}</p>}
    </div>
  );
}

const ESITI = { invia: ["Partirebbe da sola", "#047857", "#ECFDF5"], approvazione: ["Chiederebbe il tuo ok", "#B45309", "#FFFBEB"], nessuna_risposta: ["Non risponderebbe", "#475569", "#F1F5F9"] };

function Prova() {
  const [righeP, setRighe] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => { api("GET", "kb_prova_ota?select=*&order=creato_il.desc&limit=60").then(setRighe).catch((e) => setErr(e.message)); }, []);
  const vota = async (p, g) => {
    try { const [n] = await api("PATCH", `kb_prova_ota?id=eq.${p.id}`, { giudizio: p.giudizio === g ? null : g }); setRighe((x) => x.map((y) => (y.id === p.id ? n : y))); setErr(""); }
    catch (e) { setErr(e.message); }
  };
  const votate = (righeP || []).filter((p) => p.giudizio), buone = votate.filter((p) => p.giudizio === "bene").length;
  const blocco = (titolo, testo) => <div style={{ flex: "1 1 260px", minWidth: 0 }}><div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--gray)", marginBottom: 4 }}>{titolo}</div><div style={{ fontSize: 14, lineHeight: 1.55, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{testo}</div></div>;
  return (
    <>
      <p style={{ fontSize: 14, marginBottom: 14, lineHeight: 1.55 }}>
        Qui il tuo bot non manda niente: scrive cosa avrebbe risposto, accanto alla risposta arrivata davvero all'ospite. Segna se va bene, così capiamo quando può sostituire Ecco.
        {votate.length > 0 && <strong> Finora {buone} su {votate.length} vanno bene.</strong>}
      </p>
      {err && <p role="alert" style={{ color: "var(--red)", fontSize: 14 }}>{err}</p>}
      {!righeP && !err && <p style={{ color: "var(--gray)" }}>Carico…</p>}
      {righeP && !righeP.length && <p style={{ fontSize: 14, color: "var(--gray)" }}>Ancora nessuna risposta. Il bot controlla le chat ogni 15 minuti.</p>}
      <div style={{ display: "grid", gap: 12 }}>
        {(righeP || []).map((p) => {
          const [et, col, sf] = ESITI[p.azione] || ESITI.approvazione;
          return (
            <div key={p.id} style={card}>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 8 }}>
                <span style={{ fontSize: 12.5, color: "var(--gray)" }}>{p.appartamento} · {p.canale === "AIRBNB" ? "Airbnb" : p.canale === "BOOKING" ? "Booking" : "Diretta"} · {new Date(p.creato_il).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: col, background: sf, padding: "3px 9px", borderRadius: 999 }}>{et}</span>
              </div>
              <p style={{ fontSize: 14.5, fontWeight: 600, margin: "0 0 12px", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{p.domanda}</p>
              <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
                {blocco("Il tuo bot", p.bozza || "Nessuna risposta")}
                {blocco("Risposta arrivata all'ospite", p.risposta_data || "Nessuna, quando il bot ha letto la chat")}
              </div>
              {p.azione === "approvazione" && p.motivo && <p style={{ fontSize: 13, color: "var(--gray)", margin: "10px 0 0" }}>Perché chiede: {p.motivo}</p>}
              <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                <button className={p.giudizio === "bene" ? "bp" : "bg"} aria-pressed={p.giudizio === "bene"} onClick={() => vota(p, "bene")}>Va bene</button>
                <button className={p.giudizio === "male" ? "bp" : "bg"} aria-pressed={p.giudizio === "male"} onClick={() => vota(p, "male")}>Non va bene</button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

export default function Conoscenza() {
  const [tab, setTab] = useState("approva");
  const [app, setApp] = useState([]);
  const [sugg, setSugg] = useState([]);
  const [giro, setGiro] = useState(null);
  const [voci, setVoci] = useState([]);
  const [scelto, setScelto] = useState(undefined); // undefined = elenco, null = vale per tutti, numero = appartamento
  const [filtro, setFiltro] = useState("tutte");
  const [q, setQ] = useState("");
  const [carico, setCarico] = useState(true);
  const [err, setErr] = useState("");
  const [avviso, setAvviso] = useState("");

  const carica = useCallback(async () => {
    try {
      const [a, s, g] = await Promise.all([
        api("GET", "v_kb_copertura?select=*&order=bot_attivo.desc,appartamento.asc"),
        api("GET", "kb_suggerimenti?select=*&stato=eq.da_rivedere&order=creato_il.desc,id.asc"),
        api("GET", "kb_giri?select=*&order=id.desc&limit=1"),
      ]);
      setApp(a.filter((x) => x.verificate + x.da_verificare + x.mancano > 0)); setSugg(s); setGiro(g[0] || null); setErr("");
    } catch (e) { setErr(e.message); }
    setCarico(false);
  }, []);
  useEffect(() => { carica(); }, [carica]);

  useEffect(() => {
    if (scelto === undefined) return;
    let vivo = true;
    setVoci([]);
    api("GET", `kb_voci?select=*&id_room_type=${scelto === null ? "is.null" : "eq." + scelto}&order=id.asc`).then((v) => vivo && setVoci(v)).catch((e) => vivo && setErr(e.message));
    return () => { vivo = false; };
  }, [scelto]);

  const nomi = useMemo(() => new Map(app.map((a) => [a.id_room_type, a.appartamento])), [app]);
  const elenco = app.filter((a) => a.appartamento.toLowerCase().includes(q.toLowerCase()));
  const viste = voci.filter((v) => filtro === "tutte" || v.stato === filtro);
  const aggiorna = (n) => { setVoci((vs) => vs.some((x) => x.id === n.id) ? vs.map((x) => (x.id === n.id ? n : x)) : [...vs, n]); carica(); };

  const cerca = async () => {
    setAvviso("");
    try {
      const r = await fetch("/.netlify/functions/kb-impara-background", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: tokenSessione(), giorni: 7 }) });
      if (!r.ok) throw new Error("Non sono riuscito ad avviare la lettura delle chat.");
      setAvviso("Sto leggendo le chat degli ultimi 7 giorni. Ci vogliono alcuni minuti: poi premi Aggiorna.");
    } catch (e) { setErr(e.message); }
  };

  const schede = [["approva", `Da approvare${sugg.length ? ` (${sugg.length})` : ""}`], ["app", "Appartamenti"], ["tutti", "Vale per tutti"], ["prova", "Prova Airbnb e Booking"]];
  const vai = (t) => { setTab(t); setFiltro("tutte"); setScelto(t === "tutti" ? null : undefined); };
  const a = scelto != null ? app.find((x) => x.id_room_type === scelto) : null;

  return (
    <div style={{ maxWidth: 860 }}>
      <h1 style={{ fontSize: 26, fontWeight: 700, marginBottom: 4 }}>Conoscenza ospiti</h1>
      <p style={{ fontSize: 14, color: "var(--gray)", marginBottom: 16 }}>Quello che il bot può dire agli ospiti su ogni appartamento.</p>

      <div role="tablist" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 18 }}>
        {schede.map(([id, t]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "bp" : "bg"} onClick={() => vai(id)}>{t}</button>)}
      </div>

      {err && <p role="alert" style={{ color: "var(--red)", fontSize: 14, marginBottom: 12 }}>{err}</p>}
      {carico && <p style={{ color: "var(--gray)" }}>Carico…</p>}

      {!carico && tab === "approva" && (
        <>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
            <button className="bg" onClick={cerca}>Cerca nelle chat recenti</button>
            <button className="bg" onClick={carica}>Aggiorna</button>
            {giro && <span style={{ fontSize: 13, color: "var(--gray)" }}>
              {giro.finito_il ? `Ultima lettura ${new Date(giro.finito_il).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}: ${giro.chat_lette} chat, ${giro.proposte} proposte` : "Lettura delle chat in corso"}
              {giro.errore ? ` · problema: ${giro.errore}` : ""}
            </span>}
          </div>
          {avviso && <p role="status" style={{ fontSize: 14, marginBottom: 14 }}>{avviso}</p>}
          <div style={{ display: "grid", gap: 12 }}>
            {sugg.map((s) => <Suggerimento key={s.id} s={s} nome={nomi.get(s.id_room_type) || "Vale per tutti"} onGestito={(id) => { setSugg((x) => x.filter((y) => y.id !== id)); }} />)}
          </div>
          {!sugg.length && <p style={{ fontSize: 14, color: "var(--gray)" }}>Niente da approvare. Ogni notte leggo le chat nuove e qui trovi quello che vale la pena aggiungere.</p>}
        </>
      )}

      {tab === "prova" && <Prova />}

      {!carico && tab === "app" && scelto === undefined && (
        <>
          <input aria-label="Cerca appartamento" placeholder="Cerca appartamento" value={q} onChange={(e) => setQ(e.target.value)} style={{ ...campo, maxWidth: 320, marginBottom: 14 }} />
          <div style={{ ...card, padding: 0, overflow: "hidden" }}>
            {elenco.map((x, i) => {
              const tot = x.verificate + x.da_verificare + x.mancano;
              return (
                <button key={x.id_room_type} onClick={() => setScelto(x.id_room_type)} style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", borderTop: i ? "1px solid var(--gl)" : "none", borderRadius: 0, padding: "13px 16px", cursor: "pointer", color: "inherit" }}>
                  <span style={{ display: "flex", gap: 10, justifyContent: "space-between", flexWrap: "wrap" }}>
                    <span style={{ fontSize: 14.5, fontWeight: 600 }}>{x.appartamento}{x.bot_attivo && <span style={{ fontWeight: 500, fontSize: 12.5, color: "var(--gray)" }}> · bot attivo</span>}</span>
                    <span style={{ fontSize: 13, color: "var(--gray)" }}>{x.mancano} mancano · {x.da_verificare} da controllare</span>
                  </span>
                  <span aria-hidden="true" style={{ display: "flex", height: 5, borderRadius: 9, overflow: "hidden", marginTop: 8, background: "#FECACA" }}>
                    <span style={{ width: `${(x.verificate / tot) * 100}%`, background: "#10B981" }} />
                    <span style={{ width: `${(x.da_verificare / tot) * 100}%`, background: "#FCD34D" }} />
                  </span>
                </button>
              );
            })}
            {!elenco.length && <p style={{ padding: 16, fontSize: 14, color: "var(--gray)" }}>Nessun appartamento con questo nome.</p>}
          </div>
        </>
      )}

      {!carico && scelto !== undefined && (
        <div style={card}>
          {tab === "app" && <button className="bg" style={{ marginBottom: 12 }} onClick={() => setScelto(undefined)}>← Tutti gli appartamenti</button>}
          <h2 style={{ fontSize: 20, marginBottom: 10 }}>{a ? a.appartamento : "Vale per tutti gli appartamenti"}</h2>
          {tab === "app" && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
              {[["tutte", "Tutte"], ["manca", "Mancano"], ["da_verificare", "Da controllare"], ["verificata", "Verificate"]].map(([id, t]) => (
                <button key={id} aria-pressed={filtro === id} className={filtro === id ? "bp" : "bg"} onClick={() => setFiltro(id)}>{t} ({id === "tutte" ? voci.length : voci.filter((v) => v.stato === id).length})</button>
              ))}
            </div>
          )}
          {viste.map((v) => <Voce key={v.id} v={v} onSalvata={aggiorna} />)}
          <NuovaVoce key={String(scelto)} rt={scelto} onAggiunta={aggiorna} />
        </div>
      )}
    </div>
  );
}
