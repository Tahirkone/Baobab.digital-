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
      : visible.map((row) => <div key={row.id}>
        <article className="list-row">
          <span aria-hidden="true" style={{ fontSize: 24 }}>📄</span>
          <div className="grow" style={{ minWidth: 0 }}>
            <b style={{ overflowWrap: "anywhere" }}>{row.title}</b>
            <div className="small muted">{CATEGORIES.find(([value]) => value === row.category)?.[1] || "Autre"} · {formatSize(row.size_bytes)}</div>
            <div className="small muted">{new Date(row.created_at).toLocaleDateString("fr-FR")}{row.source === "staff_delivery" ? " · Livré par CYBER" : row.source === "imported" ? " · Document enregistré par CYBER" : ""}</div>
          </div>
          <button className="btn small" onClick={() => void openDocument(row)}>Ouvrir</button>
          {row.source === "client_upload" && <button className="btn small second" aria-label="Supprimer le document" onClick={() => void removeDocument(row)}>Supprimer</button>}
        </article>
        {(row.source === "staff_delivery" || row.source === "imported") && <>
          {revisionStates[row.id] && <p className="small muted" style={{ margin: "6px 0 0", textAlign: "right" }}>
            Suivi de modification : <b>{revisionStates[row.id] === "requested" ? "En attente d’examen" : revisionStates[row.id] === "in_progress" ? "En cours de traitement" : revisionStates[row.id] === "completed" ? "Nouvelle version livrée" : revisionStates[row.id] === "rejected" ? "Demande refusée" : revisionStates[row.id]}</b>
          </p>}
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
            <button className="btn small second" disabled={revisionStates[row.id] === "requested" || revisionStates[row.id] === "in_progress"} onClick={() => { setRevisionFor(revisionFor === row.id ? null : row.id); setRevisionReason(""); }}>
              {revisionFor === row.id ? "Fermer" : revisionStates[row.id] === "completed" ? "Demander une nouvelle modification" : "Demander une modification"}
            </button>
          </div>
          {revisionFor === row.id && <div className="card" style={{ marginTop: 8 }}>
            <h3>Quelle modification souhaitez-vous ?</h3>
            <p className="small muted">Expliquez clairement ce qu’il faut corriger. L’équipe CYBER examinera votre demande et vous communiquera le prix avant tout paiement.</p>
            <p className="small muted">Après l’envoi, vous pourrez joindre des fichiers ou enregistrer un message vocal directement dans la conversation de votre demande.</p>
            <textarea rows={4} maxLength={1500} value={revisionReason} onChange={(event) => setRevisionReason(event.target.value)} placeholder="Exemple : corriger mon numéro de téléphone et modifier mon adresse…" style={{ width: "100%" }} />
            <button className="btn" disabled={revisionBusy || revisionReason.trim().length < 3} onClick={() => void requestRevision(row)}>
              {revisionBusy ? "Envoi…" : "Envoyer ma demande"}
            </button>
          </div>}
        </>}
      </div>)}
  </div>;
}
