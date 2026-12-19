import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { HelpCircle, Search, ChevronDown, ChevronUp, MessageSquare, Phone, Mail, UserPlus, Shield, FileText, Trophy, FolderOpen } from "lucide-react";

const faqData = [
  {
    category: "Adhésion",
    icon: UserPlus,
    questions: [
      {
        question: "Comment adhérer à FO COM UES ILIAD ?",
        answer: "Depuis la page Adhésion, remplissez le formulaire. Le site génère un bulletin officiel PDF pré-rempli que vous pouvez télécharger, signer puis transmettre à FO COM via Mes demandes ou par email.",
      },
      {
        question: "Le bulletin PDF est-il le document officiel ?",
        answer: "Oui. Le formulaire sert à remplir automatiquement le bulletin officiel avec les champs correspondants. Vous gardez la main pour le télécharger et l’envoyer.",
      },
      {
        question: "Puis-je transmettre mon bulletin via le site ?",
        answer: "Oui. Après téléchargement, vous pouvez utiliser Mes demandes pour transmettre le bulletin ou contacter directement un représentant FO COM.",
      },
    ],
  },
  {
    category: "Droits salariés",
    icon: Shield,
    questions: [
      {
        question: "À quoi sert la page Vos droits ?",
        answer: "Elle regroupe des repères pratiques sur le temps de travail, les congés, la santé au travail, la rémunération, les contrats et les droits collectifs. En cas de doute, contactez FO COM.",
      },
      {
        question: "L’assistant juridique remplace-t-il un conseil personnalisé ?",
        answer: "Non. Il donne une première orientation. Une situation juridique dépend des faits, des documents et du contexte. FO COM peut vous aider à analyser votre dossier.",
      },
      {
        question: "Que faire en cas de difficulté au travail ?",
        answer: "Conservez les éléments factuels, notez les dates, gardez les messages utiles et contactez rapidement un représentant FO COM ou utilisez Mes demandes.",
      },
    ],
  },
  {
    category: "CSE et élections",
    icon: Trophy,
    questions: [
      {
        question: "Les élections CSE 2026 sont-elles terminées ?",
        answer: "Oui. La page Élections est désormais une page d’archive et de bilan : résultats définitifs, participation et élus FO COM.",
      },
      {
        question: "Où trouver les élus FO COM ?",
        answer: "Les élus sont visibles sur la page Élections et les représentants FO COM sont présentés sur la page Le syndicat.",
      },
      {
        question: "À quoi sert le CSE ?",
        answer: "Le CSE est consulté sur les sujets économiques, sociaux, organisationnels et conditions de travail. Les élus portent également les réclamations individuelles et collectives.",
      },
    ],
  },
  {
    category: "Mes demandes",
    icon: MessageSquare,
    questions: [
      {
        question: "À quoi sert Mes demandes ?",
        answer: "Cet espace permet de transmettre une question, un document, un bulletin d’adhésion ou un dossier à FO COM, puis de suivre les échanges.",
      },
      {
        question: "Puis-je joindre un document ?",
        answer: "Oui, selon les fonctionnalités disponibles, vous pouvez transmettre les éléments nécessaires à l’analyse de votre dossier.",
      },
      {
        question: "Mes échanges sont-ils confidentiels ?",
        answer: "Les demandes sont destinées aux personnes habilitées à les traiter. Évitez toutefois d’envoyer des informations inutiles ou excessives.",
      },
    ],
  },
  {
    category: "Documents utiles",
    icon: FolderOpen,
    questions: [
      {
        question: "Où trouver les accords et documents ?",
        answer: "La page Documents utiles centralise les accords, modèles, ressources pratiques et documents syndicaux disponibles.",
      },
      {
        question: "Je ne trouve pas un document, que faire ?",
        answer: "Contactez FO COM via la page Contact ou Mes demandes. Un représentant pourra vous orienter vers le bon document.",
      },
      {
        question: "Les documents sont-ils régulièrement mis à jour ?",
        answer: "Ils sont mis à jour progressivement. Les contenus liés aux négociations, élections et droits sont priorisés.",
      },
    ],
  },
  {
    category: "Contact FO COM",
    icon: Mail,
    questions: [
      {
        question: "Comment contacter FO COM ?",
        answer: "Vous pouvez utiliser la page Contact, envoyer un message via Mes demandes ou joindre directement un représentant FO COM depuis la page Le syndicat.",
      },
      {
        question: "Quel numéro appeler ?",
        answer: "Vous pouvez appeler le 01 23 45 67 89 ou utiliser les numéros directs des représentants quand ils sont affichés.",
      },
      {
        question: "Puis-je contacter FO COM sans être adhérent ?",
        answer: "Oui. FO COM peut vous orienter et vous informer. L’adhésion permet ensuite de renforcer l’action collective et l’accompagnement syndical.",
      },
    ],
  },
];

export default function FAQ() {
  const [searchQuery, setSearchQuery] = useState("");
  const [openQuestions, setOpenQuestions] = useState<Record<string, boolean>>({});
  const [activeCategory, setActiveCategory] = useState("Toutes");

  const categories = ["Toutes", ...faqData.map((d) => d.category)];

  const toggleQuestion = (key: string) => {
    setOpenQuestions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const filteredData = faqData
    .filter((section) => activeCategory === "Toutes" || section.category === activeCategory)
    .map((section) => ({
      ...section,
      questions: section.questions.filter(
        (q) =>
          searchQuery === "" ||
          q.question.toLowerCase().includes(searchQuery.toLowerCase()) ||
          q.answer.toLowerCase().includes(searchQuery.toLowerCase())
      ),
    }))
    .filter((section) => section.questions.length > 0);

  return (
    <div className="mx-auto w-full max-w-[1450px] space-y-6 px-4 pt-6 pb-8 sm:px-6 md:px-[clamp(22px,4vw,60px)]">
      <section className="relative overflow-hidden rounded-[18px] bg-[linear-gradient(112deg,#14243b_0%,#1d334c_66%,#0d615f_100%)] px-6 py-7 text-white sm:px-8 sm:py-9">
        <div aria-hidden="true" className="pointer-events-none absolute right-[6%] -top-[180px] hidden h-[330px] w-[330px] rounded-full border border-white/10 shadow-[0_0_0_35px_rgba(255,255,255,0.03),0_0_0_75px_rgba(255,255,255,0.02)] md:block" />
        <div className="relative grid gap-7 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
          <div>
            <p className="mb-3 inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.15em] text-[#80d5ce]">
              <HelpCircle className="h-3.5 w-3.5" /> FAQ
            </p>
            <h1 className="text-balance text-[clamp(26px,3.1vw,38px)] font-extrabold leading-[1.1] tracking-[-0.035em]">
              Questions fréquentes.
            </h1>
            <p className="mt-3 max-w-2xl text-[13px] leading-[1.65] text-[#d0d9e3] sm:text-[14px]">
              Retrouvez rapidement les réponses utiles sur l’adhésion, vos droits, le CSE, les demandes, les documents et les contacts FO COM.
            </p>
            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <Button asChild className="bg-[#dc2626] text-white hover:bg-[#b91c1c]">
                <Link to="/contact"><Mail className="mr-2 h-4 w-4" /> Contacter FO COM</Link>
              </Button>
              <Button asChild variant="outline" className="border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white">
                <Link to="/mes-reclamations"><MessageSquare className="mr-2 h-4 w-4" /> Faire une demande</Link>
              </Button>
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-1">
            {[
              { icon: UserPlus, title: "Adhésion", text: "Bulletin PDF, transmission, parcours." },
              { icon: Shield, title: "Droits", text: "Repères et accompagnement FO COM." },
              { icon: FileText, title: "Documents", text: "Accords, ressources et modèles." },
            ].map((item) => (
              <div key={item.title} className="rounded-[12px] border border-white/15 bg-white/10 p-3.5 backdrop-blur-sm">
                <item.icon className="mb-2 h-4 w-4 text-[#80d5ce]" />
                <p className="text-[13px] font-bold">{item.title}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-white/75">{item.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="rounded-[13px] border border-[#e9edf2] bg-white p-4 sm:p-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#99a3b0]" />
          <input
            type="search"
            aria-label="Rechercher une question"
            placeholder="Rechercher une question…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-[9px] border border-[#e5e9ee] bg-[#fafbfc] py-2.5 pl-10 pr-4 text-[13px] text-[#17243a] outline-none transition-colors focus:border-[#0d9488] focus:bg-white"
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                activeCategory === cat
                  ? "bg-[#dc2626] text-white"
                  : "bg-[#f5f7fa] text-[#68778a] hover:bg-[#e9edf2] hover:text-[#17243a]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        {filteredData.map((section, idx) => {
          const Icon = section.icon;
          return (
            <Card key={section.category} className="rounded-[13px] border-[#e9edf2] bg-white shadow-none">
              <CardContent className="p-5 sm:p-6">
                <div className="mb-4 flex items-center gap-3">
                  <div className="grid h-10 w-10 place-items-center rounded-[10px] bg-[#e9f8f6] text-[#0d817a]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h2 className="text-[18px] font-extrabold tracking-[-0.02em] text-[#17243a]">{section.category}</h2>
                </div>
                <div className="space-y-2.5">
                  {section.questions.map((q, i) => {
                    const key = `${idx}-${i}`;
                    const isOpen = openQuestions[key];
                    return (
                      <div key={q.question} className="overflow-hidden rounded-[10px] border border-[#edf0f3]">
                        <button
                          type="button"
                          onClick={() => toggleQuestion(key)}
                          className="flex w-full items-center justify-between gap-4 p-4 text-left transition-colors hover:bg-[#fafbfc]"
                        >
                          <span className="text-[13px] font-semibold text-[#17243a]">{q.question}</span>
                          {isOpen ? <ChevronUp className="h-4 w-4 shrink-0 text-[#8a96a5]" /> : <ChevronDown className="h-4 w-4 shrink-0 text-[#8a96a5]" />}
                        </button>
                        {isOpen && <div className="px-4 pb-4 text-[13px] leading-relaxed text-[#68778a]">{q.answer}</div>}
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </section>

      {filteredData.length === 0 && (
        <div className="rounded-[13px] border border-[#e9edf2] bg-white py-12 text-center">
          <HelpCircle className="mx-auto mb-3 h-10 w-10 text-[#b4bdc8]" />
          <p className="text-[13px] text-[#68778a]">Aucune question trouvée</p>
        </div>
      )}

      <section className="rounded-[13px] bg-[linear-gradient(145deg,#0e756f,#104d58)] p-6 text-white sm:p-7">
        <div className="grid gap-5 lg:grid-cols-[1fr_auto] lg:items-center">
          <div>
            <h2 className="text-[19px] font-extrabold">Vous ne trouvez pas votre réponse ?</h2>
            <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-[#d0e7e4]">
              Contactez vos représentants FO COM ou transmettez une demande depuis votre espace. Nous sommes là pour vous aider.
            </p>
          </div>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <Button asChild className="bg-white text-[#0f766e] hover:bg-[#e9f8f6]">
              <Link to="/contact"><Mail className="mr-2 h-4 w-4" /> Contact</Link>
            </Button>
            <Button asChild variant="outline" className="border-white/35 bg-white/10 text-white hover:bg-white/20 hover:text-white">
              <a href="tel:+33123456789"><Phone className="mr-2 h-4 w-4" /> 01 23 45 67 89</a>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
