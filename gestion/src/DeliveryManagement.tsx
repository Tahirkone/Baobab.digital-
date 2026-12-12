import React, { useCallback, useEffect, useState } from "react";
import { sb } from "./supabase";

type Settings = {
  delivery_digital_enabled: boolean;
  delivery_home_enabled: boolean;
  delivery_home_cities: string[];
  delivery_home_fee_fcfa: number;
  delivery_pickup_enabled: boolean;
};
type PickupPoint = { id: string; name: string; city: string; address: string; instructions: string | null; active: boolean; sort_order: number };

export default function DeliveryManagement({ userId }: { userId: string }) {
  const [settings, setSettings] = useState<Settings>({
    delivery_digital_enabled: true, delivery_home_enabled: false,
    delivery_home_cities: [], delivery_home_fee_fcfa: 0, delivery_pickup_enabled: false
  });
  const [cities, setCities] = useState("");
  const [points, setPoints] = useState<PickupPoint[]>([]);
  const [form, setForm] = useState({ name: "", city: "", address: "", instructions: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const [cfg, pts] = await Promise.all([
      sb.from("app_settings").select("delivery_digital_enabled,delivery_home_enabled,delivery_home_cities,delivery_home_fee_fcfa,delivery_pickup_enabled").eq("id", 1).maybeSingle(),
      sb.from("cyber_pickup_points").select("id,name,city,address,instructions,active,sort_order").order("sort_order").order("city").order("name")
    ]);
    if (cfg.error) setError(cfg.error.message);
    else if (cfg.data) {
      const next = {
        delivery_digital_enabled: cfg.data.delivery_digital_enabled ?? true,
        delivery_home_enabled: cfg.data.delivery_home_enabled ?? false,
        delivery_home_cities: cfg.data.delivery_home_cities ?? [],
        delivery_home_fee_fcfa: Number(cfg.data.delivery_home_fee_fcfa ?? 0),
        delivery_pickup_enabled: cfg.data.delivery_pickup_enabled ?? false
      };
      setSettings(next); setCities(next.delivery_home_cities.join("\n"));
    }
    if (pts.error) setError(pts.error.message); else setPoints(pts.data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const saveSettings = async () => {
    const fee = Number(settings.delivery_home_fee_fcfa);
    if (!Number.isSafeInteger(fee) || fee < 0) { setError("Les frais doivent être un montant entier positif ou nul."); return; }
    const cityList = [...new Set(cities.split(/[\n,;]/).map(x => x.trim()).filter(Boolean))];
    setSaving(true); setError(""); setNotice("");
    const { error } = await sb.from("app_settings").update({
      delivery_digital_enabled: settings.delivery_digital_enabled,
      delivery_home_enabled: settings.delivery_home_enabled,
      delivery_home_cities: cityList,
      delivery_home_fee_fcfa: fee,
      delivery_pickup_enabled: settings.delivery_pickup_enabled
    }).eq("id", 1);
    if (error) setError(error.message);
    else { setSettings(v => ({ ...v, delivery_home_cities: cityList })); setNotice("Paramètres de livraison enregistrés."); }
    setSaving(false);
  };

  const addPoint = async () => {
    if (form.name.trim().length < 2 || form.city.trim().length < 2 || form.address.trim().length < 3) {
      setError("Renseignez le nom, la ville et l’adresse complète du point de retrait."); return;
    }
    setSaving(true); setError(""); setNotice("");
    const { error } = await sb.from("cyber_pickup_points").insert({
      name: form.name.trim(), city: form.city.trim(), address: form.address.trim(),
      instructions: form.instructions.trim() || null, active: false, created_by: userId
    });
    if (error) setError(error.message);
    else { setForm({ name: "", city: "", address: "", instructions: "" }); setNotice("Point de retrait ajouté. Il reste désactivé jusqu’à son activation."); await load(); }
    setSaving(false);
  };

  const togglePoint = async (point: PickupPoint) => {
    setError(""); setNotice("");
    const { error } = await sb.from("cyber_pickup_points").update({ active: !point.active, updated_at: new Date().toISOString() }).eq("id", point.id);
    if (error) setError(error.message);
    else { setNotice(point.active ? "Point de retrait désactivé." : "Point de retrait activé."); await load(); }
  };

  return <section className="org-form-panel">
    <h2>Livraisons et points de retrait</h2>
    <p className="muted">Configurez ici les modes proposés dans CYBER CLIENT. Les villes, frais et adresses restent sous votre contrôle. Aucun point n’est publié tant qu’il n’est pas activé.</p>
    {error && <div className="notice" role="alert">{error}</div>}
    {notice && <div className="uptodate" role="status">{notice}</div>}
    {loading ? <p className="muted">Chargement des paramètres…</p> : <>
      <div className="card">
        <h3>Modes de livraison</h3>
        <label className="row" style={{display:"flex",alignItems:"center",gap:10,margin:"12px 0"}}><input type="checkbox" checked={settings.delivery_digital_enabled} onChange={e=>setSettings(v=>({...v,delivery_digital_enabled:e.target.checked}))}/> <span><b>Livraison numérique</b><span className="small muted" style={{display:"block"}}>Le client récupère son document dans son espace après validation du paiement.</span></span></label>
        <label className="row" style={{display:"flex",alignItems:"center",gap:10,margin:"12px 0"}}><input type="checkbox" checked={settings.delivery_home_enabled} onChange={e=>setSettings(v=>({...v,delivery_home_enabled:e.target.checked}))}/> <span><b>Livraison à domicile</b><span className="small muted" style={{display:"block"}}>À activer seulement après avoir renseigné les villes et les frais.</span></span></label>
        <div className="field"><label>Villes desservies (une ville par ligne)</label><textarea rows={4} value={cities} onChange={e=>setCities(e.target.value)} placeholder="Vous ajouterez ici vos villes plus tard."/><small className="muted">Laissez vide tant que la couverture n’est pas définie.</small></div>
        <div className="field"><label>Frais de livraison à domicile (FCFA)</label><input type="number" min="0" step="1" value={settings.delivery_home_fee_fcfa} onChange={e=>setSettings(v=>({...v,delivery_home_fee_fcfa:Number(e.target.value)}))}/></div>
        <label className="row" style={{display:"flex",alignItems:"center",gap:10,margin:"16px 0"}}><input type="checkbox" checked={settings.delivery_pickup_enabled} onChange={e=>setSettings(v=>({...v,delivery_pickup_enabled:e.target.checked}))}/> <span><b>Retrait dans un point officiel CYBER</b><span className="small muted" style={{display:"block"}}>Seuls les points actifs seront visibles aux clients.</span></span></label>
        <button className="btn" disabled={saving} onClick={()=>void saveSettings()}>{saving?"Enregistrement…":"Enregistrer les modes et les frais"}</button>
      </div>
      <div className="card">
        <h3>Points officiels de retrait</h3>
        <p className="small muted">Ajoutez les lieux lorsque vous serez prêt. Un nouveau point est inactif par défaut.</p>
        <div className="field"><label>Nom du point</label><input value={form.name} onChange={e=>setForm(v=>({...v,name:e.target.value}))} placeholder="Nom du point CYBER"/></div>
        <div className="field"><label>Ville</label><input value={form.city} onChange={e=>setForm(v=>({...v,city:e.target.value}))} placeholder="Ville"/></div>
        <div className="field"><label>Adresse complète</label><textarea rows={2} value={form.address} onChange={e=>setForm(v=>({...v,address:e.target.value}))} placeholder="Adresse exacte du lieu de retrait"/></div>
        <div className="field"><label>Instructions complémentaires (facultatif)</label><textarea rows={2} value={form.instructions} onChange={e=>setForm(v=>({...v,instructions:e.target.value}))} placeholder="Repère, horaires ou consignes"/></div>
        <button className="btn second" disabled={saving} onClick={()=>void addPoint()}>{saving?"Enregistrement…":"Ajouter ce point de retrait"}</button>
        <h3 style={{marginTop:22}}>Points enregistrés</h3>
        {points.length===0 ? <p className="empty">Aucun point de retrait enregistré.</p> : points.map(point=><article className="org-record-card" key={point.id}>
          <div className="org-data-row"><b>{point.name}</b><span className="small">{point.active?"Actif":"Désactivé"}</span></div>
          <div className="small muted">{point.city} · {point.address}</div>
          {point.instructions && <p className="small">{point.instructions}</p>}
          <button className="btn small second" onClick={()=>void togglePoint(point)}>{point.active?"Désactiver ce point":"Activer ce point"}</button>
        </article>)}
      </div>
    </>}
  </section>;
}
