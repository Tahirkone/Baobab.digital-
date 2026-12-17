import { useCallback, useEffect, useState } from "react";
import { sb, checkFile, downloadUrl } from "./supabase";

type DocumentRow = {
  id: string;
  title: string;
  category: string;
  storage_path: string;
  mime_type: string | null;
  size_bytes: number;
  source: string;
  created_at: string;
  order_id: string | null;
};

const CATEGORIES = [
  ["cv", "CV et curriculum vitae"],
  ["lettre", "Lettres de motivation"],
  ["administratif", "Documents administratifs"],
  ["rapport", "Rapports et exposés"],
  ["diplome", "Diplômes et attestations"],
  ["autre", "Autres documents"],
] as const;

const formatSize = (bytes: number) => bytes < 1024 * 1024
  ? Math.max(1, Math.round(bytes / 1024)) + " Ko"
  : (bytes / 1024 / 1024).toFixed(1) + " Mo";

export default function PersonalLibrary({ userId, guest = false, onAuth, toast, onBack }: {
  userId: string;
  guest?: boolean;
  onAuth?: () => void;
  toast: (message: string) => void;
  onBack: () => void;
}) {
  const [rows, setRows] = useState<DocumentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [category, setCategory] = useState<string>("cv");
  const [filter, setFilter] = useState<string>("tous");

  const load = useCallback(async () => {
    if (guest || !userId) { setRows([]); setLoading(false); return; }
    setLoading(true);
    const { data, error } = await sb.from("cyber_personal_documents")
      .select("id,title,category,storage_path,mime_type,size_bytes,source,created_at,order_id")
      .eq("owner_id", userId)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) {
      toast("Impossible de charger votre bibliothèque. Réessayez.");
    } else setRows((data ?? []) as DocumentRow[]);
    setLoading(false);
  }, [guest, userId, toast]);

  useEffect(() => { void load(); }, [load]);

  const addFiles = async (files: FileList | null) => {
    if (!files?.length || busy) return;
    setBusy(true);
    let completed = 0;
    try {
      for (const file of Array.from(files).slice(0, 8)) {
        checkFile(file);
        const ext = file.name.split(".").pop()?.replace(/[^a-z0-9]/gi, "") || "dat";
        const path = userId + "/library/" + crypto.randomUUID() + "." + ext;
        const { error: uploadError } = await sb.storage.from("order-files").upload(path, file, {
          upsert: false, contentType: file.type || undefined,
        });
        if (uploadError) throw uploadError;
        const { error: insertError } = await sb.from("cyber_personal_documents").insert({
          owner_id: userId,
          title: file.name.slice(0, 180),
          category,
          storage_path: path,
          mime_type: file.type || null,
          size_bytes: file.size,
          source: "client_upload",
        });
        if (insertError) {
          await sb.storage.from("order-files").remove([path]);
          throw insertError;
        }
        completed++;
      }
      toast(completed + " document(s) ajouté(s) à votre bibliothèque.");
      await load();
    } catch (error: any) {
      toast(error?.message || "Ajout impossible. Vérifiez le format du fichier.");
      if (completed) await load();
    } finally { setBusy(false); }
  };

  const openDocument = async (row: DocumentRow) => {
    try {
      const url = await downloadUrl(row.storage_path, "order-files");
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (error: any) {
      toast(error?.message || "Ouverture du document impossible.");
    }
  };

  const removeDocument = async (row: DocumentRow) => {
    if (!window.confirm("Supprimer définitivement ce document de votre bibliothèque ?")) return;
    try {
      // Remove the private object while its owner-scoped metadata row still authorizes Storage deletion.
      const { error: storageError } = await sb.storage.from("order-files").remove([row.storage_path]);
      if (storageError) throw storageError;
      const { error } = await sb.from("cyber_personal_documents").delete().eq("id", row.id).eq("owner_id", userId);
      if (error) throw error;
      toast("Document supprimé.");
      await load();
    } catch (error: any) {
      toast(error?.message || "Suppression impossible.");
    }
  };

  if (guest) return <div className="screen">
    <button className="back" onClick={onBack}>‹ Retour</button>
    <div className="card"><h1>Ma bibliothèque de documents</h1>
      <p className="muted">Connectez-vous ou créez un compte pour conserver vos documents et les retrouver plus tard.</p>
      <button className="btn" onClick={onAuth}>Se connecter / Créer un compte</button>
    </div>
  </div>;

  const visible = rows.filter((row) => filter === "tous" || row.category === filter);
  return <div className="screen personal-library-screen">
    <button className="back" onClick={onBack}>‹ Retour</button>
    <div className="row between" style={{ alignItems: "center" }}>
      <div><span className="small muted">ESPACE PERSONNEL</span><h1>Mes documents</h1></div>
      <span aria-hidden="true" style={{ fontSize: 28 }}>📁</span>
    </div>
    <p className="muted">Retrouvez vos fichiers privés au même endroit. Ils restent liés à votre compte.</p>
    <div className="card">
      <h2>Ajouter un document</h2>
      <label className="field"><span>Catégorie</span>
        <select value={category} onChange={(event) => setCategory(event.target.value)}>
          {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="btn second" style={{ display: "block", textAlign: "center", cursor: busy ? "wait" : "pointer" }}>
        {busy ? "Envoi en cours…" : "＋ Choisir des fichiers"}
        <input type="file" multiple accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt" disabled={busy}
          style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
          onChange={(event) => { void addFiles(event.currentTarget.files); event.currentTarget.value = ""; }} />
      </label>
      <p className="small muted">PDF, Word, Excel, PowerPoint, texte ou image · 10 Mo maximum par fichier · 8 fichiers par ajout.</p>
    </div>
    <div className="row between" style={{ alignItems: "center" }}>
      <h2>Mes fichiers ({rows.length})</h2>
      <button className="btn small second" onClick={() => void load()} disabled={loading}>Actualiser</button>
    </div>
    <div className="field">
      <select value={filter} onChange={(event) => setFilter(event.target.value)}>
        <option value="tous">Toutes les catégories</option>
        {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>
    {loading ? <p className="muted">Chargement de vos documents…</p>
      : visible.length === 0 ? <div className="card"><p className="muted">Aucun document enregistré dans cette catégorie.</p></div>
      : visible.map((row) => <article className="list-row" key={row.id}>
        <span aria-hidden="true" style={{ fontSize: 24 }}>📄</span>
        <div className="grow" style={{ minWidth: 0 }}>
          <b style={{ overflowWrap: "anywhere" }}>{row.title}</b>
          <div className="small muted">{CATEGORIES.find(([value]) => value === row.category)?.[1] || "Autre"} · {formatSize(row.size_bytes)}</div>
          <div className="small muted">{new Date(row.created_at).toLocaleDateString("fr-FR")}{row.source === "staff_delivery" ? " · Livré par CYBER" : ""}</div>
        </div>
        <button className="btn small" onClick={() => void openDocument(row)}>Ouvrir</button>
        {row.source === "client_upload" && <button className="btn small second" aria-label="Supprimer le document" onClick={() => void removeDocument(row)}>Supprimer</button>}
      </article>)}
  </div>;
}
