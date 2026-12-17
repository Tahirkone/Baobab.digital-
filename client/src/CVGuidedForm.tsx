import React, { useState } from "react";

export type GuidedCVData = {
  firstName: string; lastName: string; jobTitle: string; phone: string; email: string;
  city: string; summary: string; education: string; experience: string;
  skills: string; languages: string; interests: string;
};

const steps = [
  { title: "Identité", subtitle: "Comment vous contacter ?", fields: [
    ["firstName","Prénom","Ex. : Awa"],["lastName","Nom","Ex. : OUÉDRAOGO"],["jobTitle","Poste recherché","Ex. : Assistante administrative"],["phone","Téléphone","Votre numéro de téléphone"],["email","Adresse e-mail","Ex. : awa@email.com"],["city","Ville","Ex. : Ouagadougou"]
  ] },
  { title: "Profil", subtitle: "Présentez-vous en quelques phrases.", fields: [
    ["summary","À propos de vous","Décrivez brièvement votre profil, vos qualités et votre objectif."]
  ] },
  { title: "Parcours", subtitle: "Ajoutez vos études et vos expériences.", fields: [
    ["education","Formation","Ex. : 2024 – BEPC, établissement, ville"],["experience","Expérience professionnelle","Ex. : 2025 – Stage en secrétariat, entreprise, missions réalisées"]
  ] },
  { title: "Compétences", subtitle: "Ajoutez vos atouts. Ces rubriques sont facultatives.", fields: [
    ["skills","Compétences","Ex. : Word, accueil, rédaction, travail en équipe"],["languages","Langues","Ex. : Français (bon niveau), Dioula (courant)"],["interests","Centres d’intérêt","Ex. : Lecture, sport, bénévolat"]
  ] }
] as const;

export default function CVGuidedForm({ value, onChange }: {
  value: GuidedCVData; onChange: (value: GuidedCVData) => void;
}) {
  const [step, setStep] = useState(0);
  const current = steps[step];
  const filled = current.fields.filter(([key]) => String(value[key as keyof GuidedCVData] || "").trim()).length;
  const update = (key: keyof GuidedCVData, next: string) => onChange({ ...value, [key]: next });

  return <section className="cv-guided" aria-label="Formulaire guidé de création du CV">
    <header className="cv-guided-heading">
      <div><span>CRÉATION GUIDÉE</span><h2>Construisons votre CV</h2><p>Complétez les informations tranquillement. Vous pourrez modifier le résultat ensuite.</p></div>
      <strong>{step + 1} / {steps.length}</strong>
    </header>
    <div className="cv-guided-progress" aria-label={`Étape ${step + 1} sur ${steps.length}`}>
      {steps.map((item,index)=><span key={item.title} className={index<=step?"done":""}/>)}
    </div>
    <div className="cv-guided-step-head"><div><span>ÉTAPE {step+1}</span><h3>{current.title}</h3><p>{current.subtitle}</p></div><small>{filled}/{current.fields.length} rempli(s)</small></div>
    <div className="cv-guided-fields">
      {current.fields.map(([key,label,placeholder])=><label className="cv-guided-field" key={key}>
        <span>{label}{["summary","education","experience","skills","languages","interests"].includes(key) && <small> · Facultatif</small>}</span>
        {["summary","education","experience","skills","languages","interests"].includes(key)
          ? <textarea rows={key==="summary"?4:3} value={value[key as keyof GuidedCVData]} onChange={event=>update(key as keyof GuidedCVData,event.target.value)} placeholder={placeholder}/>
          : <input value={value[key as keyof GuidedCVData]} onChange={event=>update(key as keyof GuidedCVData,event.target.value)} placeholder={placeholder} autoComplete={key==="email"?"email":key==="phone"?"tel":key==="firstName"?"given-name":key==="lastName"?"family-name":"off"}/>}
      </label>)}
    </div>
    <footer className="cv-guided-actions">
      <button type="button" className="cv-guided-prev" onClick={()=>setStep(current=>Math.max(0,current-1))} disabled={step===0}>Précédent</button>
      {step<steps.length-1
        ? <button type="button" className="cv-guided-next" onClick={()=>setStep(current=>Math.min(steps.length-1,current+1))}>Continuer <span>→</span></button>
        : <button type="button" className="cv-guided-next" onClick={()=>document.getElementById("cv-visual-editor")?.scrollIntoView({behavior:"smooth",block:"start"})}>Personnaliser mon CV <span>→</span></button>}
    </footer>
  </section>;
}
