import { Link } from "react-router-dom";
import IndiceAvent from "@/components/IndiceAvent";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Scale,
  Clock,
  Euro,
  Briefcase,
  Shield,
  Heart,
  GraduationCap,
  Phone,
  Bot,
  Mail,
  FileText,
  Users,
  Gavel,
  ChevronRight,
} from "lucide-react";
import ChatbotJuridique from "@/components/ChatbotJuridique";

const categories = [
  {
    icon: Clock,
    title: "Temps de travail",
    description: "Durée légale, heures supplémentaires, repos",
    items: [
      {
        question: "Quelle est la durée légale du travail ?",
        answer: "La durée légale du travail est de 35 heures par semaine. Au-delà, les heures sont considérées comme des heures supplémentaires et doivent être majorées.",
      },
      {
        question: "Quels sont mes droits aux congés payés ?",
        answer: "Tout salarié a droit à 2,5 jours ouvrables de congés par mois de travail effectif, soit 30 jours ouvrables, soit 5 semaines pour une année complète.",
      },
      {
        question: "Qu'est-ce que le droit à la déconnexion ?",
        answer: "Le droit à la déconnexion garantit le respect des temps de repos et de congé. L'employeur doit mettre en place des dispositifs de régulation de l'utilisation des outils numériques.",
      },
    ],
  },
  {
    icon: Euro,
    title: "Rémunération",
    description: "Salaire, primes, avantages",
    items: [
      {
        question: "Quand doit être versé mon salaire ?",
        answer: "Le salaire doit être versé à intervalles réguliers, au moins une fois par mois pour les salariés mensualisés. L'employeur doit remettre un bulletin de paie.",
      },
      {
        question: "Ai-je droit à une prime d'ancienneté ?",
        answer: "La prime d'ancienneté n'est pas obligatoire légalement mais peut être prévue par la convention collective, un accord d'entreprise ou le contrat de travail.",
      },
      {
        question: "Qu'est-ce que l'égalité salariale ?",
        answer: "À travail égal, salaire égal. L'employeur doit assurer une égalité de rémunération entre les femmes et les hommes pour un même travail ou un travail de valeur égale.",
      },
    ],
  },
  {
    icon: Briefcase,
    title: "Contrat de travail",
    description: "CDI, CDD, période d'essai",
    items: [
      {
        question: "Quelle est la durée de ma période d'essai ?",
        answer: "Pour un CDI : 2 mois pour les ouvriers et employés, 3 mois pour les agents de maîtrise et techniciens, 4 mois pour les cadres. Elle peut être renouvelée si un accord le prévoit.",
      },
      {
        question: "Quelles sont les mentions obligatoires du contrat ?",
        answer: "Le contrat doit notamment mentionner l'identité des parties, le lieu de travail, le poste, la date de début, la durée du travail, la rémunération et la convention collective applicable.",
      },
      {
        question: "Comment modifier mon contrat de travail ?",
        answer: "Toute modification d'un élément essentiel du contrat nécessite l'accord du salarié. Un refus ne peut pas constituer une faute, sauf abus particulier.",
      },
    ],
  },
  {
    icon: Shield,
    title: "Protection sociale",
    description: "Maladie, maternité, accidents",
    items: [
      {
        question: "Quels sont mes droits en cas de maladie ?",
        answer: "Selon votre ancienneté, la loi, la convention collective ou les accords d'entreprise peuvent prévoir un maintien de salaire en complément des indemnités journalières de Sécurité sociale.",
      },
      {
        question: "Quelle est la durée du congé maternité ?",
        answer: "La durée dépend de la situation familiale : 16 semaines pour les deux premiers enfants, 26 semaines à partir du troisième, et davantage en cas de naissances multiples.",
      },
      {
        question: "Qu'est-ce qu'un accident du travail ?",
        answer: "C'est un accident survenu par le fait ou à l'occasion du travail. Il doit être déclaré rapidement à l'employeur, qui le déclare ensuite à la CPAM.",
      },
    ],
  },
  {
    icon: Heart,
    title: "Santé au travail",
    description: "Prévention, médecine du travail",
    items: [
      {
        question: "À quelle fréquence dois-je voir le médecin du travail ?",
        answer: "Une visite d'information et de prévention est organisée après l'embauche, puis renouvelée périodiquement selon la situation du salarié et les risques du poste.",
      },
      {
        question: "Qu'est-ce que le droit d'alerte ?",
        answer: "Le salarié peut alerter l'employeur sur une situation de danger grave et imminent. Il peut exercer son droit de retrait si le danger persiste.",
      },
      {
        question: "Comment signaler un harcèlement ?",
        answer: "Vous pouvez alerter les représentants du personnel, le médecin du travail, l'inspection du travail ou votre syndicat. Le harcèlement peut aussi relever du pénal.",
      },
    ],
  },
  {
    icon: GraduationCap,
    title: "Formation",
    description: "CPF, plan de formation, bilan",
    items: [
      {
        question: "Comment utiliser mon CPF ?",
        answer: "Le Compte Personnel de Formation est consultable sur moncompteformation.gouv.fr. Il permet de financer des formations éligibles selon vos droits disponibles.",
      },
      {
        question: "Ai-je droit à un bilan de compétences ?",
        answer: "Oui, le bilan de compétences est accessible à tout salarié, notamment via le CPF ou dans certains dispositifs d'accompagnement professionnel.",
      },
      {
        question: "Qu'est-ce que la VAE ?",
        answer: "La Validation des Acquis de l'Expérience permet d'obtenir tout ou partie d'un diplôme grâce à son expérience professionnelle.",
      },
    ],
  },
];

const quickAccess = [
  {
    icon: Bot,
    title: "Assistant juridique",
    description: "Posez une question et obtenez une première orientation.",
    href: "#assistant-juridique",
  },
  {
    icon: Scale,
    title: "Recherche Légifrance",
    description: "Code du travail, CCNT Télécoms, conventions, lois et décrets.",
    href: "/legifrance",
  },
  {
    icon: Gavel,
    title: "Jurisprudence",
    description: "Décisions de la Cour de cassation (base JUDILIBRE).",
    href: "/judilibre",
  },
  {
    icon: FileText,
    title: "Documents utiles",
    description: "Accords, modèles, ressources et documents pratiques.",
    href: "/documents-utiles",
  },
  {
    icon: Users,
    title: "Contacter FO COM",
    description: "Un représentant peut vous aider à analyser votre situation.",
    href: "/contact",
  },
];

export default function VosDroits() {
  return (
    <div className="mx-auto w-full max-w-[1450px] space-y-6 px-4 pt-6 pb-8 sm:px-6 md:px-[clamp(22px,4vw,60px)]">
      <section className="relative overflow-hidden rounded-[18px] bg-[linear-gradient(112deg,#14243b_0%,#1d334c_66%,#0d615f_100%)] px-6 py-7 text-white sm:px-8 sm:py-9">
        <div aria-hidden="true" className="pointer-events-none absolute right-[6%] -top-[180px] hidden h-[330px] w-[330px] rounded-full border border-white/10 shadow-[0_0_0_35px_rgba(255,255,255,0.03),0_0_0_75px_rgba(255,255,255,0.02)] md:block" />
        <div className="relative grid gap-7 lg:grid-cols-[1.15fr_0.85fr] lg:items-center">
          <div>
            <p className="mb-3 inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.15em] text-[#80d5ce]">
              <Scale className="h-3.5 w-3.5" /> Vos droits
            </p>
            <h1 className="text-balance text-[clamp(26px,3.1vw,38px)] font-extrabold leading-[1.1] tracking-[-0.035em]">
              Comprendre, vérifier et défendre vos droits.
            </h1>
            <p className="mt-3 max-w-2xl text-[13px] leading-[1.65] text-[#d0d9e3] sm:text-[14px]">
              Retrouvez des repères pratiques sur le travail, la rémunération, le contrat, la protection sociale, la santé au travail et la formation. En cas de doute, FO COM peut vous accompagner.
            </p>
            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <Button asChild className="bg-[#dc2626] text-white hover:bg-[#b91c1c]">
                <a href="#assistant-juridique"><Bot className="mr-2 h-4 w-4" /> Poser une question</a>
              </Button>
              <Button asChild variant="outline" className="border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white">
                <Link to="/contact"><Mail className="mr-2 h-4 w-4" /> Contacter FO COM</Link>
              </Button>
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-1">
            {[
              { icon: Scale, title: "Repères", text: "Identifier rapidement les sujets à vérifier." },
              { icon: Shield, title: "Protection", text: "Ne pas rester seul face à une difficulté." },
              { icon: Bot, title: "Assistant", text: "Une première orientation disponible en ligne." },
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

      <section className="mt-6 grid gap-4 md:grid-cols-3">
        {quickAccess.map((item) => (
          <Card key={item.title} className="border-slate-200 bg-white shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md">
            <CardContent className="p-5">
              <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-600">
                <item.icon className="h-5 w-5" />
              </div>
              <h2 className="font-extrabold text-slate-900">{item.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-500">{item.description}</p>
              {item.href.startsWith("#") ? (
                <Button asChild variant="ghost" className="mt-3 px-0 text-red-600 hover:bg-transparent hover:text-red-700">
                  <a href={item.href}>Accéder <ChevronRight className="ml-1 h-4 w-4" /></a>
                </Button>
              ) : (
                <Button asChild variant="ghost" className="mt-3 px-0 text-red-600 hover:bg-transparent hover:text-red-700">
                  <Link to={item.href}>Accéder <ChevronRight className="ml-1 h-4 w-4" /></Link>
                </Button>
              )}
            </CardContent>
          </Card>
        ))}
      </section>

      <section className="mt-8 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {categories.map((category) => (
          <Card key={category.title} className="overflow-hidden border-slate-200 bg-white shadow-sm">
            <CardHeader className="border-b border-slate-100 bg-white pb-4">
              <div className="flex gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
                  <category.icon className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle className="text-lg font-extrabold text-slate-900">{category.title}</CardTitle>
                  <CardDescription>{category.description}</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-4">
              <Accordion type="single" collapsible className="w-full">
                {category.items.map((item, itemIndex) => (
                  <AccordionItem key={item.question} value={`item-${category.title}-${itemIndex}`}>
                    <AccordionTrigger className="text-left text-sm font-semibold text-slate-900">
                      {item.question}
                    </AccordionTrigger>
                    <AccordionContent className="text-sm leading-relaxed text-slate-500">
                      {item.answer}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </CardContent>
          </Card>
        ))}
      </section>

      <section id="assistant-juridique" className="mt-8 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-5 flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-2xl font-extrabold text-slate-900">Assistant juridique FO COM</h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-500">
              Les échanges passent par l'Edge Function Supabase sécurisée <span className="font-medium">chat-juridique</span>. L’outil donne une première orientation et ne remplace pas un accompagnement personnalisé.
            </p>
          </div>
        </div>
        <ChatbotJuridique themeId="vos-droits" />
      </section>

      <section className="rounded-[13px] bg-[linear-gradient(145deg,#0e756f,#104d58)] p-6 text-white sm:p-7">
        <div className="grid gap-5 lg:grid-cols-[1fr_auto] lg:items-center">
          <div>
            <h2 className="text-[19px] font-extrabold">Besoin d’aide personnalisée ?</h2>
            <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-[#d0e7e4]">
              Une réponse dépend toujours des faits, du contrat, des accords applicables et des preuves disponibles. FO COM peut vous accompagner.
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

      <section className="mt-10 rounded-2xl border border-amber-300/70 bg-amber-50/40 p-6">
        <h2 className="text-lg font-extrabold text-amber-900">🕯️ Les indices du calendrier de l'Avent</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Chaque jour de décembre, l'indice du quiz se cache ici. Ouvrez la case du jour sur le calendrier de l'Avent, puis revenez le dévoiler.
        </p>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <IndiceAvent day={1}>
            Instaurée par les lois Aubry en 2000, la semaine légale est descendue sous la barre des 40 heures : elle est aujourd'hui fixée à 35 heures.
          </IndiceAvent>
          <IndiceAvent day={4}>
            Article L4131-1 : aucun mandat, aucune carte à présenter. Face à un danger grave et imminent, ce droit appartient à chacun.
          </IndiceAvent>
          <IndiceAvent day={5}>
            De la 36e à la 43e heure, la majoration légale est de 25 % : un quart du salaire horaire.
          </IndiceAvent>
          <IndiceAvent day={8}>
            Pour un cadre : quatre mois, renouvelables une fois, soit huit mois au maximum.
          </IndiceAvent>
          <IndiceAvent day={12}>
            Semaines hautes, semaines basses : la moyenne reste constante sur l'année, encadrée par un accord collectif.
          </IndiceAvent>
          <IndiceAvent day={15}>
            Elle a remplacé la visite d'embauche et se déroule pendant les heures de travail, à la charge de l'employeur.
          </IndiceAvent>
          <IndiceAvent day={16}>
            Premier enfant : six semaines avant la naissance, dix après, soit seize semaines au total.
          </IndiceAvent>
          <IndiceAvent day={21}>
            Depuis 2021 : quatre jours obligatoires à la naissance, puis vingt-cinq jours de congé à prendre dans les six mois.
          </IndiceAvent>
        </div>
      </section>
    </div>
  );
}
