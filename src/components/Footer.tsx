import { Phone, Mail, MapPin } from "lucide-react";
import { FacebookIcon, TwitterIcon, LinkedinIcon, YoutubeIcon } from "@/components/icons";
import logoFocom from "@/assets/logo-focom.png";
import { PLAY_STORE_URL, PLAY_STORE_BADGE_URL } from "@/lib/play-store";

const Footer = () => {
  const footerLinks = {
    "Syndicat": [
      { label: "Qui sommes-nous ?", href: "/le-syndicat" },
      { label: "Nos valeurs", href: "/le-syndicat" },
      { label: "Contact", href: "/contact" },
    ],
    "Ressources": [
      { label: "Actualités", href: "/actualites" },
      { label: "Agenda", href: "/agenda" },
      { label: "Publications", href: "/publications" },
      { label: "Vos Droits", href: "/vos-droits" },
    ],
    "Légal": [
      { label: "Mentions légales", href: "/mentions-legales" },
      { label: "Confidentialité", href: "/rgpd" },
      { label: "Suppression des données", href: "/suppression-donnees" },
    ],
  };

  const socialLinks = [
    { icon: FacebookIcon, href: "https://www.facebook.com/FOCOMUESIliad", label: "Facebook" },
  ];

  return (
    <footer className="bg-accent text-accent-foreground">
      <div className="container mx-auto px-4 py-12">
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-8">
          {/* Brand */}
          <div className="col-span-2 md:col-span-4 lg:col-span-1">
            <div className="flex items-center gap-3 mb-4">
              <img loading="lazy" 
                src={logoFocom} 
                alt="Logo FOCOM" 
                className="w-14 h-14 object-contain"
              />
              <div>
                <h3 className="font-serif text-xl font-bold">FOCOM</h3>
                <p className="text-xs text-accent-foreground/70">UES ILIAD</p>
              </div>
            </div>
            <p className="text-sm text-accent-foreground/70 mb-4">
              Votre syndicat engagé pour la défense de vos droits et l'amélioration de vos conditions de travail.
            </p>
            <div className="flex gap-3">
              {socialLinks.map((social, index) => (
                <a
                  key={index}
                  href={social.href}
                  aria-label={social.label}
                  className="w-9 h-9 rounded-lg bg-accent-foreground/10 flex items-center justify-center hover:bg-primary hover:text-primary-foreground transition-colors"
                >
                  <social.icon className="h-4 w-4" />
                </a>
              ))}
            </div>
            <div className="mt-5">
              <p className="text-sm text-accent-foreground/70 mb-2">
                L'application Android de votre syndicat est disponible&nbsp;!
              </p>
              <a
                href={PLAY_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Télécharger l’application FO COM UES ILIAD sur Google Play"
                className="inline-block transition-transform duration-200 hover:-translate-y-0.5"
              >
                <img
                  loading="lazy"
                  decoding="async"
                  src={PLAY_STORE_BADGE_URL}
                  alt="Disponible sur Google Play"
                  width="150"
                  height="44"
                  className="h-auto w-[150px] rounded-lg"
                />
              </a>
            </div>
          </div>

          {/* Links */}
          {Object.entries(footerLinks).map(([title, links]) => (
            <div key={title}>
              <h4 className="font-semibold mb-4">{title}</h4>
              <ul className="space-y-2">
                {links.map((link, index) => (
                  <li key={index}>
                    <a
                      href={link.href}
                      className="text-sm text-accent-foreground/70 hover:text-primary transition-colors"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* Contact info */}
        <div className="border-t border-accent-foreground/10 mt-10 pt-8">
          <div className="flex flex-wrap gap-6 justify-center text-sm text-accent-foreground/70">
            <a href="/contact" className="flex items-center gap-2 hover:text-primary transition-colors">
              <Phone className="h-4 w-4" />
              Contacter FO COM
            </a>
            <a href="mailto:contact@focomues-iliad.fr" className="flex items-center gap-2 hover:text-primary transition-colors">
              <Mail className="h-4 w-4" />
              contact@focomues-iliad.fr
            </a>
            <span className="flex items-center gap-2">
              <MapPin className="h-4 w-4" />
              Paris, France
            </span>
          </div>
        </div>

        {/* Copyright */}
        <div className="border-t border-accent-foreground/10 mt-8 pt-8 text-center">
          <p className="text-sm text-accent-foreground/50">
            © {new Date().getFullYear()} FOCOM UES ILIAD. Tous droits réservés.
          </p>
          <div className="flex justify-center gap-4 mt-2 text-xs text-accent-foreground/40">
            <a href="/mentions-legales" className="hover:text-accent-foreground transition-colors">Mentions légales</a>
            <a href="/rgpd" className="hover:text-accent-foreground transition-colors">Politique de confidentialité</a>
            <a href="/mentions-legales" className="hover:text-accent-foreground transition-colors">Conditions d’utilisation</a>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
