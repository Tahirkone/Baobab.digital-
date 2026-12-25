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

export default function PersonalLibrary({ userId, guest = false, onAuth, toast, onBack, onOpenOrder }: {
  userId: string;
  guest?: boolean;
  onAuth?: () => void;
  toast: (message: string) => void;
  onBack: () => void;
  onOpenOrder?: (orderId: string) => void;
}) {
  const [rows, setRows] = useState<DocumentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [category, setCategory] = useState<string>("cv");
  const [filter, setFilter] = useState<string>("tous");
  const [revisionFor, setRevisionFor] = useState<string | null>(null);
  const [revisionReason, setRevisionReason] = useState("");
  const [revisionBusy, setRevisionBusy] = useState(false);
  const [revisionStates, setRevisionStates] = useState<Record<string, string>>({});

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
    } else {
      const documents = (data ?? []) as DocumentRow[];
      setRows(documents);
      const { data: revisions, error: revisionError } = await sb.from("cyber_document_revision_requests")
        .select("document_id,status,created_at")
        .eq("owner_id", userId)
        .order("created_at", { ascending: false })
        .limit(300);
      if (!revisionError) {
        const latest: Record<string, string> = {};
        for (const revision of revisions ?? []) {
          if (!latest[revision.document_id]) latest[revision.document_id] = revision.status;
        }
        setRevisionStates(latest);
      }
    }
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

  const requestRevision = async (row: DocumentRow) => {
    if (revisionReason.trim().length < 3 || revisionBusy) return;
    setRevisionBusy(true);
    try {
      const { data, error } = await sb.rpc("request_cyber_document_revision", {
        p_document_id: row.id,
        p_reason: revisionReason.trim(),
      });
      if (error) throw error;
      const orderId = typeof data === "string" ? data : data?.order_id;
      if (!orderId) throw new Error("La demande a été créée, mais sa commande n’a pas pu être retrouvée.");
      setRevisionFor(null);
      setRevisionReason("");
      toast("Demande envoyée. Le prix sera confirmé par l’équipe CYBER.");
      onOpenOrder?.(orderId);
    } catch (error: any) {
      toast(error?.message || "Impossible d’envoyer la demande de modification.");
    } finally { setRevisionBusy(false); }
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
    <div className="card"><h1>Mes documents</h1>
      <p className="muted">Gardez vos CV et fichiers importants dans votre espace personnel. Connectez-vous pour les retrouver à tout moment.</p>
      <button className="btn" onClick={onAuth}>Se connecter / Créer un compte</button>
    </div>
  </div>;

  const visible = rows.filter((row) => filter === "tous" || row.category === filter);
  return <div className="screen personal-library-screen">
    <button className="back" onClick={onBack}>‹ Retour</button>

    <header className="library-heading">
      <div>
        <span className="small muted">ESPACE PERSONNEL</span>
        <h1>Mes documents</h1>
        <p>Vos fichiers importants, réunis au même endroit.</p>
      </div>
      <span className="library-heading-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H10l2 2h7.5A1.5 1.5 0 0 1 21 9.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5v-11Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/><path d="M3.5 10h17" stroke="currentColor" strokeWidth="1.7"/></svg>
      </span>
    </header>

    <section className="library-upload card">
      <div className="library-section-title">
        <span className="library-upload-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none"><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M4 15.5v3A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5v-3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
        </span>
        <div><h2>Ajouter un fichier</h2><p>Enregistrez un CV, une lettre ou un autre document.</p></div>
      </div>
      <label className="field library-category-field"><span>Type de document</span>
        <select value={category} onChange={(event) => setCategory(event.target.value)}>
          {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="btn second library-file-picker" style={{ display: "flex", textAlign: "center", cursor: busy ? "wait" : "pointer" }}>
        {busy ? "Enregistrement en cours…" : "Choisir un fichier"}
        <input type="file" multiple accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt" disabled={busy}
          style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
          onChange={(event) => { void addFiles(event.currentTarget.files); event.currentTarget.value = ""; }} />
      </label>
      <p className="library-hint">PDF, Word, Excel, PowerPoint ou image · 10 Mo maximum par fichier.</p>
    </section>

    <section className="library-files-section">
      <div className="library-files-heading">
        <div><h2>Mes fichiers</h2><span>{rows.length} document{rows.length > 1 ? "s" : ""} enregistré{rows.length > 1 ? "s" : ""}</span></div>
        <button className="btn small second library-refresh" onClick={() => void load()} disabled={loading} aria-label="Actualiser la liste">
          <svg viewBox="0 0 24 24" fill="none"><path d="M20 11a8 8 0 0 0-14.8-3L3 11m0-5v5h5m-4 2a8 8 0 0 0 14.8 3L21 13m0 5v-5h-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
          Actualiser
        </button>
      </div>
      <label className="field library-filter">
        <span className="small muted">Afficher</span>
        <select value={filter} onChange={(event) => setFilter(event.target.value)}>
          <option value="tous">Toutes les catégories</option>
          {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {loading ? <div className="library-empty"><span>Chargement…</span></div>
        : visible.length === 0 ? <div className="library-empty">
          <span className="library-empty-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none"><path d="M6 3.5h8l4 4V20H6a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/><path d="M14 3.5V8h4M8 12h8M8 15.5h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>
          </span>
          <b>{filter === "tous" ? "Votre espace est prêt" : "Aucun fichier dans cette catégorie"}</b>
          <p>{filter === "tous" ? "Ajoutez votre premier document pour le retrouver ici à tout moment." : "Essayez une autre catégorie ou ajoutez un document."}</p>
        </div>
        : <div className="library-file-list">{visible.map((row) => <article key={row.id} className="library-file-card">
          <span className="library-file-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none"><path d="M6 3.5h8l4 4V20H6a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/><path d="M14 3.5V8h4M8 12h8M8 15.5h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>
          </span>
          <div className="grow library-file-info">
            <b>{row.title}</b>
            <span>{CATEGORIES.find(([value]) => value === row.category)?.[1] || "Autre"} · {formatSize(row.size_bytes)}</span>
            <span>{new Date(row.created_at).toLocaleDateString("fr-FR")}{row.source === "staff_delivery" ? " · Livré par CYBER" : row.source === "imported" ? " · Enregistré par CYBER" : ""}</span>
            {revisionStates[row.id] && <span className="library-revision-state">Modification : <b>{revisionStates[row.id] === "requested" ? "En attente d’examen" : revisionStates[row.id] === "in_progress" ? "En cours de traitement" : revisionStates[row.id] === "completed" ? "Nouvelle version livrée" : revisionStates[row.id] === "rejected" ? "Demande refusée" : revisionStates[row.id]}</b></span>}
          </div>
          <div className="library-file-actions">
            <button className="btn small" onClick={() => void openDocument(row)}>Ouvrir</button>
            {row.source === "client_upload" && <button className="btn small second" aria-label="Supprimer le document" onClick={() => void removeDocument(row)}>Supprimer</button>}
          </div>
          {(row.source === "staff_delivery" || row.source === "imported") && <div className="library-revision">
            <button className="btn small second" disabled={revisionStates[row.id] === "requested" || revisionStates[row.id] === "in_progress"} onClick={() => { setRevisionFor(revisionFor === row.id ? null : row.id); setRevisionReason(""); }}>
              {revisionFor === row.id ? "Fermer" : revisionStates[row.id] === "completed" ? "Demander une nouvelle modification" : "Demander une modification"}
            </button>
            {revisionFor === row.id && <div className="card library-revision-form">
              <h3>Quelle modification souhaitez-vous ?</h3>
              <p className="small muted">Décrivez les corrections souhaitées. L’équipe CYBER vous indiquera le prix avant tout paiement. Vous pourrez ensuite joindre des fichiers ou un message vocal dans la conversation.</p>
              <textarea rows={4} maxLength={1500} value={revisionReason} onChange={(event) => setRevisionReason(event.target.value)} placeholder="Exemple : corriger mon numéro de téléphone et modifier mon adresse…" style={{ width: "100%" }} />
              <button className="btn" disabled={revisionBusy || revisionReason.trim().length < 3} onClick={() => void requestRevision(row)}>
                {revisionBusy ? "Envoi…" : "Envoyer ma demande"}
              </button>
            </div>}
          </div>}
        </article>)}</div>}
    </section>
  </div>;
}
