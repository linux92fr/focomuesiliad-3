import { useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { BrowserRouter, Link, Route, Routes, useNavigate } from "react-router-dom";
import { Download, GraduationCap, LogOut, ShieldCheck, Info, Mail, Phone } from "lucide-react";
import * as XLSX from "@/lib/xlsx-compat";
import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesInsert, TablesUpdate } from "@/integrations/supabase/types";

type Session = { start: string; end: string };
type Course = { title: string; duration: string; capacity: string; prerequisite: string; sessions: Session[]; location: string };
type RequestRow = Tables<"formation_requests">;
type PublicFormState = {
  last_name: string;
  first_name: string;
  personal_address: string;
  postal_code: string;
  city: string;
  email: string;
  phone: string;
  job_title: string;
  company: string;
  work_location: string;
  department_name: string;
  hr_contact_name: string;
  company_address: string;
  company_postal_code: string;
  company_city: string;
  local_union: string;
  union_secretary: string;
  first_level_completed: boolean;
  fo_member_current: boolean;
  employer_notice_date: string;
};

const courses: Course[] = [
  { title: "FO 1er NIVEAU – Découverte de FO", duration: "5 jours", capacity: "12 à 20 participants", prerequisite: "Étape obligatoire avant les autres formations du catalogue.", location: "Paris", sessions: [
    {start:"2027-02-01",end:"2027-02-05"},{start:"2027-02-22",end:"2027-02-26"},{start:"2027-04-19",end:"2027-04-23"},{start:"2027-05-31",end:"2027-06-04"},{start:"2027-09-20",end:"2027-09-24"},{start:"2027-10-25",end:"2027-10-29"},{start:"2027-11-15",end:"2027-11-19"},{start:"2027-12-13",end:"2027-12-17"}] },
  { title: "Initiation au droit du travail", duration: "3 jours", capacity: "12 à 15 participants", prerequisite: "Avoir suivi le stage « Découverte de FO ». Priorité aux élus IRP du secteur privé et collègues du public sous contrat de droit privé.", location: "Paris", sessions: [
    {start:"2027-01-26",end:"2027-01-28"},{start:"2027-05-19",end:"2027-05-21"},{start:"2027-10-19",end:"2027-10-21"},{start:"2027-11-08",end:"2027-11-10"}] },
  { title: "Fonctionnement et communication du syndicat", duration: "5 jours", capacity: "12 à 15 participants", prerequisite: "Détenir ou être appelé à détenir un mandat dans une structure syndicale.", location: "Paris", sessions: [
    {start:"2027-03-15",end:"2027-03-19"},{start:"2027-06-07",end:"2027-06-11"},{start:"2027-10-04",end:"2027-10-08"}] },
  { title: "Savoir négocier", duration: "3 jours", capacity: "12 à 15 participants", prerequisite: "Avoir suivi « Découverte de FO et moyens d’action du syndicat ». Public principalement concerné : délégués syndicaux, délégués syndicaux centraux, secrétaires syndicaux et collègues impliqués dans la négociation.", location: "Paris", sessions: [
    {start:"2027-03-23",end:"2027-03-25"},{start:"2027-05-25",end:"2027-05-27"},{start:"2027-09-07",end:"2027-09-09"},{start:"2027-12-07",end:"2027-12-09"}] },
];

const dateFr = (value: string) => new Date(value + "T12:00:00").toLocaleDateString("fr-FR");
const inputClass = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100";
const labelClass = "mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-600";

function Shell({ children }: { children: ReactNode }) {
  return <div className="min-h-screen bg-slate-50 text-slate-900"><header className="border-b border-slate-200 bg-white"><div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4"><Link to="/" className="flex items-center gap-3"><img src="/logo-focom.png" alt="Logo FO COM UES ILIAD" className="h-12 w-auto max-w-[150px] object-contain" /><div><div className="font-extrabold tracking-tight">FO COM UES ILIAD</div><div className="text-xs font-semibold uppercase tracking-widest text-teal-700">Espace formation 2027</div></div></Link><div className="flex flex-wrap items-center gap-4"><a href="https://focomues-iliad.fr/" className="text-sm font-semibold text-red-700 hover:text-red-800" target="_blank" rel="noopener noreferrer">← Retour au portail FO COM</a><Link to="/gestion" className="text-sm font-semibold text-slate-600 hover:text-red-600">Espace gestionnaire</Link></div></div></header><main className="mx-auto max-w-6xl px-5 py-8">{children}</main><footer className="mt-12 border-t border-slate-200 bg-white"><div className="mx-auto grid max-w-6xl gap-5 px-5 py-7 text-sm text-slate-600 md:grid-cols-3"><div><b className="text-slate-900">Secteur Formation UD75</b><p className="mt-2">secteur.formation@udfo75.net</p><p>Jean-Luc CIRODE · 06 80 65 70 96</p><p>Guy PERROSSIER · 06 30 20 52 82</p></div><div><b className="text-slate-900">CREOIF – CSE / SSCT</b><p className="mt-2">Christelle CAMBONIE</p><p>contact.c@creoif.org · 06 51 41 69 67</p></div><div><b className="text-slate-900">Union départementale FO Paris</b><p className="mt-2">33 rue Villiers de l’Isle-Adam, 75020 Paris</p><p>01 53 01 61 00 · contact@udfo75.net</p></div></div></footer></div>;
}

function PublicForm() {
  const [courseIndex, setCourseIndex] = useState("0");
  const [sessionIndex, setSessionIndex] = useState("0");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const course = courses[Number(courseIndex)];
  const session = course.sessions[Number(sessionIndex)] ?? course.sessions[0];
  const [form, setForm] = useState<PublicFormState>({
    last_name:"",first_name:"",personal_address:"",postal_code:"",city:"",email:"",phone:"",job_title:"",company:"",work_location:"",department_name:"",hr_contact_name:"",company_address:"",company_postal_code:"",company_city:"",local_union:"",union_secretary:"",first_level_completed:false, fo_member_current:false, employer_notice_date:""
  });
  const set = <K extends keyof PublicFormState>(key: K, value: PublicFormState[K]) => setForm(old => ({...old,[key]:value}));
  const noticeDeadline = new Date(session.start + "T12:00:00"); noticeDeadline.setDate(noticeDeadline.getDate()-30);
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(""); if (!form.fo_member_current) { setError("Le programme est réservé aux adhérents FO à jour de cotisation."); return; } if (Number(courseIndex) > 0 && !form.first_level_completed) { setError("Le stage FO 1er niveau / Découverte de FO doit être suivi avant cette formation."); return; } setBusy(true);
    const payload: TablesInsert<"formation_requests"> = {
      region:"IDF", departement:"75", formation_title:course.title, session_start:session.start, session_end:session.end,
      training_location:course.location, ...form, first_level_completed:!!form.first_level_completed,
      employer_notice_date:form.employer_notice_date || null,
    };
    const { data: savedRequest, error: insertError } = await supabase
      .from("formation_requests").insert(payload).select("id").single();
    if (insertError || !savedRequest?.id) {
      setBusy(false);
      setError("L’inscription n’a pas pu être enregistrée. Vérifiez les champs ou réessayez. (" + (insertError?.message || "erreur inconnue") + ")");
      return;
    }
    // La préinscription est déjà enregistrée : une panne de notification ne doit pas la faire échouer.
    const { error: notificationError } = await supabase.functions.invoke("notify-formation-request", {
      body: { requestId: savedRequest.id },
    });
    if (notificationError) console.warn("Notification du gestionnaire non envoyée :", notificationError.message);
    setBusy(false);
    setSent(true); window.scrollTo({top:0,behavior:"smooth"});
  };
  if (sent) return <Shell><div className="mx-auto max-w-2xl rounded-3xl border border-teal-200 bg-white p-8 text-center shadow-sm"><div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-teal-50 text-teal-700"><ShieldCheck size={30}/></div><h1 className="text-3xl font-extrabold">Demande enregistrée</h1><p className="mt-3 text-slate-600">Votre demande de préinscription a bien été transmise au secteur Formation. Elle ne vaut pas validation définitive de votre inscription.</p><p className="mt-4 font-semibold">{course.title} · {dateFr(session.start)} au {dateFr(session.end)}</p><button className="mt-7 rounded-xl bg-red-600 px-5 py-3 font-bold text-white" onClick={()=>{setSent(false);setForm({last_name:"",first_name:"",personal_address:"",postal_code:"",city:"",email:"",phone:"",job_title:"",company:"",work_location:"",department_name:"",hr_contact_name:"",company_address:"",company_postal_code:"",company_city:"",local_union:"",union_secretary:"",first_level_completed:false,fo_member_current:false,employer_notice_date:""});}}>Nouvelle demande</button></div></Shell>;
  return <Shell>
    <section className="overflow-hidden rounded-3xl bg-slate-950 text-white shadow-xl"><div className="grid gap-6 p-7 md:grid-cols-[1.5fr_1fr] md:p-10"><div><span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-bold uppercase tracking-widest text-teal-200">Catalogue des formations 2027</span><h1 className="mt-5 max-w-2xl text-4xl font-extrabold leading-tight md:text-5xl">Se former pour agir et défendre les salariés.</h1><p className="mt-4 max-w-xl text-slate-300">Retrouvez les stages proposés et transmettez votre demande de préinscription en quelques minutes.</p></div><div className="rounded-2xl border border-white/10 bg-white/5 p-5"><div className="flex items-center gap-2 text-teal-200"><Info size={18}/><b>À savoir avant de vous inscrire</b></div><p className="mt-3 text-sm leading-6 text-slate-200">Les stages du catalogue sont ouverts aux adhérents FO à jour de cotisation. Le stage FO 1er niveau est l’étape préalable obligatoire aux autres stages, selon les conditions du programme.</p><p className="mt-3 text-sm leading-6 text-slate-200">La préinscription sur ce portail ne remplace pas l’inscription officielle sur e-FO ni les validations syndicales requises.</p></div></div></section>
    <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_320px]">
      <form onSubmit={submit} className="space-y-7 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm md:p-8">
        <div><h2 className="text-2xl font-extrabold">Demande de préinscription</h2><p className="mt-1 text-sm text-slate-500">Les champs marqués * sont obligatoires.</p></div>
        <section><h3 className="mb-4 border-b pb-2 font-extrabold">1. Formation souhaitée</h3><div className="grid gap-4 sm:grid-cols-2"><label><span className={labelClass}>Formation *</span><select className={inputClass} value={courseIndex} onChange={e=>{setCourseIndex(e.target.value);setSessionIndex("0");}}>{courses.map((c,i)=><option value={i} key={c.title}>{c.title}</option>)}</select></label><label><span className={labelClass}>Session *</span><select className={inputClass} value={sessionIndex} onChange={e=>setSessionIndex(e.target.value)}>{course.sessions.map((s,i)=><option value={i} key={s.start}>{dateFr(s.start)} au {dateFr(s.end)}</option>)}</select></label></div><div className="mt-3 rounded-xl bg-slate-50 p-4 text-sm"><b>{course.duration} · {course.capacity}</b><p className="mt-1 text-slate-600">{course.prerequisite}</p></div><label className="mt-4 flex items-start gap-3 text-sm"><input type="checkbox" required checked={!!form.fo_member_current} onChange={e=>set("fo_member_current",e.target.checked)} className="mt-1 h-4 w-4 accent-red-600"/><span>Je confirme être adhérent(e) FO à jour de cotisation. *</span></label><label className="mt-4 flex items-start gap-3 text-sm"><input type="checkbox" checked={!!form.first_level_completed} onChange={e=>set("first_level_completed",e.target.checked)} className="mt-1 h-4 w-4 accent-red-600"/><span>J’atteste avoir suivi le stage FO 1er niveau / Découverte de FO (si requis pour la formation choisie).</span></label></section>
        <section><h3 className="mb-4 border-b pb-2 font-extrabold">2. Vos coordonnées personnelles</h3><div className="grid gap-4 sm:grid-cols-2">{([["last_name","Nom *"],["first_name","Prénom *"],["personal_address","Adresse personnelle *"],["postal_code","Code postal *"],["city","Ville *"],["email","Adresse e-mail *"],["phone","Téléphone"],["job_title","Fonction / grade"]] as const).map(([key,title])=><label key={key} className={key==="personal_address"?"sm:col-span-2":""}><span className={labelClass}>{title}</span><input required={title.includes("*")} type={key==="email"?"email":"text"} className={inputClass} value={String(form[key]??"")} onChange={e=>set(key,e.target.value)}/></label>)}</div></section>
        <section><h3 className="mb-4 border-b pb-2 font-extrabold">3. Votre situation professionnelle</h3><div className="grid gap-4 sm:grid-cols-2">{([["company","Nom de l’entreprise *"],["work_location","Lieu de travail / affectation"],["department_name","Direction de rattachement"],["hr_contact_name","Nom du DRH / direction"],["company_address","Adresse de la direction"],["company_postal_code","Code postal de la direction"],["company_city","Ville de la direction"]] as const).map(([key,title])=><label key={key}><span className={labelClass}>{title}</span><input required={title.includes("*")} className={inputClass} value={String(form[key]??"")} onChange={e=>set(key,e.target.value)}/></label>)}</div></section>
        <section><h3 className="mb-4 border-b pb-2 font-extrabold">4. Renseignements syndicaux</h3><div className="grid gap-4 sm:grid-cols-2"><label><span className={labelClass}>Syndicat professionnel local FO</span><input className={inputClass} value={String(form.local_union)} onChange={e=>set("local_union",e.target.value)} /></label><label><span className={labelClass}>Nom du secrétaire syndical</span><input className={inputClass} value={String(form.union_secretary)} onChange={e=>set("union_secretary",e.target.value)} /></label></div><p className="mt-2 text-xs text-slate-500">Ces informations permettent d’identifier les validations syndicales à solliciter pour l’inscription officielle sur e-FO.</p></section>
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4"><h3 className="font-extrabold text-amber-950">Prévenez votre employeur dans les délais</h3><p className="mt-2 text-sm leading-6 text-amber-900">Le Code du travail prévoit une demande de congé de formation économique, sociale, environnementale et syndicale au moins 30 jours avant le début du stage. Elle précise les dates, la durée et l’organisme responsable.</p><p className="mt-2 text-sm font-bold text-amber-950">Pour cette session, faites votre demande au plus tard le {dateFr(noticeDeadline.toISOString().slice(0,10))}.</p><label className="mt-3 block"><span className={labelClass}>Date à laquelle vous avez informé votre employeur (si déjà fait)</span><input type="date" className={inputClass} value={String(form.employer_notice_date)} onChange={e=>set("employer_notice_date",e.target.value)}/></label><p className="mt-3 text-xs leading-5 text-amber-900">Sous réserve des conditions légales, le congé est rémunéré et les frais de stage, repas et transport au-delà du trajet habituel domicile-travail sont pris en charge par le CFMS, conformément au programme communiqué. Conservez une copie de votre demande et de la réponse de l’employeur.</p></section>
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <button disabled={busy} className="w-full rounded-xl bg-red-600 px-5 py-3.5 font-extrabold text-white shadow-lg shadow-red-200 transition hover:bg-red-700 disabled:opacity-60">{busy?"Transmission en cours…":"Transmettre ma demande"}</button><p className="text-xs text-slate-500">Votre demande sera transmise au Secteur Formation FO COM UES ILIAD pour étude et suivi. Vous pourrez être recontacté(e) afin de finaliser votre inscription officielle sur e-FO.</p>
      </form>
      <aside className="space-y-4"><div className="rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-extrabold">Le parcours d’inscription</h3><ol className="mt-4 space-y-3 text-sm text-slate-600"><li><b className="text-red-600">01.</b> Préinscription sur ce portail.</li><li><b className="text-red-600">02.</b> Prise de contact et vérification des prérequis.</li><li><b className="text-red-600">03.</b> Inscription officielle sur e-FO.</li><li><b className="text-red-600">04.</b> Validation par le syndicat local, l’UD puis le CFMS.</li><li><b className="text-red-600">05.</b> Suivi de l’inscription et de la participation.</li></ol></div><div className="rounded-2xl bg-teal-950 p-5 text-white"><h3 className="font-extrabold">Besoin d’un renseignement ?</h3><p className="mt-3 text-sm text-teal-100">Secteur Formation UD75</p><a className="mt-1 flex items-center gap-2 text-sm font-bold" href="mailto:secteur.formation@udfo75.net"><Mail size={15}/> secteur.formation@udfo75.net</a><a className="mt-1 flex items-center gap-2 text-sm font-bold" href="tel:+33680657096"><Phone size={15}/> 06 80 65 70 96</a><p className="mt-4 text-xs text-teal-200">Pour les stages CSE et SSCT : CREOIF, 33 rue Villiers de l’Isle-Adam, 75020 Paris.</p></div></aside>
    </div>
  </Shell>;
}

function ManagerLogin() {
  const [email,setEmail]=useState(""); const [password,setPassword]=useState(""); const [error,setError]=useState(""); const [busy,setBusy]=useState(false); const navigate=useNavigate();
  const login=async(e:React.FormEvent)=>{e.preventDefault();setBusy(true);setError("");const {data,error:authError}=await supabase.auth.signInWithPassword({email,password});if(authError||!data.user){setBusy(false);setError("Identifiants incorrects.");return;}const {data:roles,error:roleError}=await supabase.from("user_roles").select("role").eq("user_id",data.user.id);const allowed=!roleError&&roles?.some((r:{role:string})=>r.role === "gestionnaire_formation");if(!allowed){await supabase.auth.signOut();setBusy(false);setError("Ce compte n’a pas accès à la gestion des formations.");return;}setBusy(false);navigate("/gestion/tableau");};
  return <Shell><div className="mx-auto max-w-md rounded-3xl border border-slate-200 bg-white p-7 shadow-sm"><div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-900 text-white"><ShieldCheck/></div><h1 className="text-2xl font-extrabold">Espace gestionnaire</h1><p className="mt-2 text-sm text-slate-500">Connexion réservée au compte habilité à gérer les demandes de formation.</p><form className="mt-6 space-y-4" onSubmit={login}><label className="block"><span className={labelClass}>Adresse e-mail</span><input type="email" required className={inputClass} value={email} onChange={e=>setEmail(e.target.value)}/></label><label className="block"><span className={labelClass}>Mot de passe</span><input type="password" required className={inputClass} value={password} onChange={e=>setPassword(e.target.value)}/></label>{error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}<button disabled={busy} className="w-full rounded-xl bg-red-600 py-3 font-bold text-white disabled:opacity-60">{busy?"Connexion…":"Se connecter"}</button></form></div></Shell>;
}

function ManagerDashboard() {
  const [rows,setRows]=useState<RequestRow[]>([]); const [loading,setLoading]=useState(true); const [error,setError]=useState(""); const [filter,setFilter]=useState("toutes"); const navigate=useNavigate();
  const load=async()=>{setLoading(true);const {data,error:queryError}=await supabase.from("formation_requests").select("*").order("created_at",{ascending:false});if(queryError)setError(queryError.message);else setRows(data??[]);setLoading(false);};
  useEffect(()=>{let active=true;(async()=>{const {data:{user}}=await supabase.auth.getUser();if(!user){navigate("/gestion");return;}const {data:roles,error:roleError}=await supabase.from("user_roles").select("role").eq("user_id",user.id);if(roleError||!roles?.some((r:{role:string})=>["gestionnaire_formation","admin"].includes(r.role))){await supabase.auth.signOut();navigate("/gestion");return;}if(active)await load();})();return()=>{active=false;};},[navigate]);
  const filtered=useMemo(()=>filter==="toutes"?rows:rows.filter(r=>r.status===filter),[rows,filter]);
  const update=async(id:string,patch:TablesUpdate<"formation_requests">)=>{const {error:updateError}=await supabase.from("formation_requests").update(patch).eq("id",id);if(updateError){setError(updateError.message);return;}await load();};
  const exportExcel=()=>{const headers=["REGION FO COM","N° DU DEPARTEMENT","STAGE N°","INTITULE DU STAGE","LIEU DU STAGE","DATE DE DEBUT","DATE DE FIN","NOM","PRENOM","ADRESSE PERSONNELLE PRECISE","CODE POSTAL","VILLE","ADRESSE MAIL","NIVEAU DE FONCTION GRADE","NOM DE L'ENTREPRISE","LIEU DE TRAVAIL/AFFECTATION","DIRECTION DE RATTACHEMENT","NOM DU DRH DIRECTION","ADRESSE DIRECTION n° rue, avenue …","CODE POSTAL DIRECTION","VILLE DIRECTION"];
    const data=filtered.map(r=>[r.region,r.departement,r.stage_number??"",r.formation_title,r.training_location??"",r.session_start,r.session_end,r.last_name,r.first_name,r.personal_address,r.postal_code,r.city,r.email,r.job_title??"",r.company,r.work_location??"",r.department_name??"",r.hr_contact_name??"",r.company_address??"",r.company_postal_code??"",r.company_city??""]);
    const ws=XLSX.utils.aoa_to_sheet([["Demandes de formation FO COM UES ILIAD – export de suivi"],["Une ligne par participant. Les dates et intitulés correspondent au catalogue 2027."],headers,...data]);ws["!cols"]=headers.map(h=>({wch:Math.max(16,h.length+2)}));ws["!autofilter"]={ref:`A3:U${Math.max(3,data.length+3)}`};const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Inscriptions");XLSX.writeFile(wb,"inscriptions-formation-FO-2027.xlsx");};
  const logout=async()=>{await supabase.auth.signOut();navigate("/gestion");};
  return <Shell><div className="flex flex-wrap items-center justify-between gap-4"><div><span className="text-xs font-bold uppercase tracking-widest text-teal-700">Gestion des demandes</span><h1 className="mt-1 text-3xl font-extrabold">Tableau de suivi</h1><p className="mt-1 text-sm text-slate-500">Accès limité aux comptes autorisés pour le portail formation.</p></div><div className="flex gap-2"><button onClick={exportExcel} className="flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-bold text-white"><Download size={17}/> Export Excel</button><button onClick={logout} className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold"><LogOut size={17}/> Déconnexion</button></div></div>
    <div className="mt-6 grid gap-3 sm:grid-cols-4">{[["Total",rows.length],["Nouvelles",rows.filter(r=>r.status==="nouvelle").length],["En attente",rows.filter(r=>r.status==="en_attente"||r.status==="a_contacter").length],["Validées",rows.filter(r=>r.status==="validee").length]].map(([k,v])=><div key={k} className="rounded-2xl border border-slate-200 bg-white p-4"><div className="text-sm text-slate-500">{k}</div><div className="mt-1 text-3xl font-extrabold">{v}</div></div>)}</div>
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-extrabold">Demandes reçues</h2><select className={inputClass+" max-w-xs"} value={filter} onChange={e=>setFilter(e.target.value)}><option value="toutes">Tous les statuts</option>{["nouvelle","a_contacter","en_attente","validee","refusee","annulee"].map(s=><option key={s} value={s}>{s.replace("_"," ")}</option>)}</select></div>
    {error&&<p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {loading?<p className="py-12 text-center text-slate-500">Chargement…</p>:filtered.length===0?<p className="mt-4 rounded-2xl border border-dashed border-slate-300 p-10 text-center text-slate-500">Aucune demande pour ce filtre.</p>:<div className="mt-4 space-y-3">{filtered.map(r=><article key={r.id} className="rounded-2xl border border-slate-200 bg-white p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="font-extrabold">{r.last_name} {r.first_name}</div><div className="mt-1 text-sm text-slate-600">{r.formation_title} · {dateFr(r.session_start)} au {dateFr(r.session_end)}</div><div className="mt-1 text-xs text-slate-500">{r.company} · {r.email} {r.phone&&"· "+r.phone}</div></div><select aria-label="Statut de la demande" className={inputClass+" max-w-44"} value={r.status} onChange={e=>update(r.id,{status:e.target.value})}>{["nouvelle","a_contacter","en_attente","validee","refusee","annulee"].map(s=><option key={s} value={s}>{s.replace("_"," ")}</option>)}</select></div><details className="mt-4 border-t pt-3 text-sm"><summary className="cursor-pointer font-bold text-teal-800">Détails et suivi e-FO</summary><div className="mt-3 grid gap-3 md:grid-cols-3"><p><b>Adresse :</b> {r.personal_address}, {r.postal_code} {r.city}</p><p><b>Lieu de travail :</b> {r.work_location||"Non renseigné"}</p><p><b>DRH / Direction :</b> {r.hr_contact_name||"Non renseigné"}</p><p><b>Syndicat local :</b> {r.local_union||"Non renseigné"}</p><p><b>Secrétaire :</b> {r.union_secretary||"Non renseigné"}</p><p><b>Adhésion FO à jour :</b> {r.fo_member_current?"Confirmée":"Non confirmée"}</p><p><b>Stage 1er niveau :</b> {r.first_level_completed?"Déclaré effectué":"Non déclaré"}</p></div><div className="mt-4 grid gap-3 md:grid-cols-3"><label><span className={labelClass}>Statut e-FO</span><select className={inputClass} value={r.efo_status} onChange={e=>update(r.id,{efo_status:e.target.value})}>{["a_faire","en_cours","validee","refusee"].map(s=><option key={s} value={s}>{s.replace("_"," ")}</option>)}</select></label><label><span className={labelClass}>Date information employeur</span><input type="date" className={inputClass} value={r.employer_notice_date||""} onChange={e=>update(r.id,{employer_notice_date:e.target.value||null})}/></label><label><span className={labelClass}>Réponse employeur</span><input className={inputClass} defaultValue={r.employer_response||""} onBlur={e=>update(r.id,{employer_response:e.target.value})}/></label><label className="md:col-span-3"><span className={labelClass}>Notes internes</span><textarea className={inputClass} rows={2} defaultValue={r.notes||""} onBlur={e=>update(r.id,{notes:e.target.value})}/></label></div></details></article>)}</div>}
  </Shell>;
}

function FormationRouter() {
  return <BrowserRouter><Routes><Route path="/" element={<PublicForm/>}/><Route path="/gestion" element={<ManagerLogin/>}/><Route path="/gestion/tableau" element={<ManagerDashboard/>}/><Route path="*" element={<PublicForm/>}/></Routes></BrowserRouter>;
}

export default function FormationPortal() { return <FormationRouter/>; }
