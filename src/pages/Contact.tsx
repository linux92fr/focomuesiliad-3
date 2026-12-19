import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageBreadcrumb } from "@/components/PageBreadcrumb";
import { PortalPageHero } from "@/components/PortalPageHero";
import { Mail, Phone, MapPin, Clock, Send, Loader2, HelpCircle } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { isSupabaseConfigured, supabase } from "@/integrations/supabase/client";
import { FOCOM_EMAIL, FOCOM_PHONE_DISPLAY, FOCOM_PHONE_HREF } from "@/lib/contact";

const contactSchema = z.object({
  name: z.string().trim().min(1, "Le nom est requis").max(100),
  email: z.string().trim().email("Email invalide").max(255),
  subject: z.string().trim().min(1, "Le sujet est requis").max(200),
  message: z.string().trim().min(10, "Le message doit faire au moins 10 caractères").max(2000),
});

const Contact = () => {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    subject: "",
    message: "",
  });
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const contactInfo = [
    { icon: Phone, title: "Téléphone", details: FOCOM_PHONE_DISPLAY, href: FOCOM_PHONE_HREF, subtext: "Du lundi au vendredi, 9h-18h" },
    { icon: Mail, title: "Email", details: FOCOM_EMAIL, href: `mailto:${FOCOM_EMAIL}`, subtext: "Réponse sous 48h" },
    { icon: MapPin, title: "Adresse", details: "Paris, France", subtext: "Siège social" },
    { icon: Clock, title: "Permanences", details: "Mardi et Jeudi", subtext: "12h-14h" },
  ];

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: "" }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});

    const result = contactSchema.safeParse(formData);
    if (!result.success) {
      const newErrors: Record<string, string> = {};
      result.error.errors.forEach((err) => {
        newErrors[err.path[0] as string] = err.message;
      });
      setErrors(newErrors);
      return;
    }

    if (!isSupabaseConfigured) {
      toast.error("Service temporairement hors ligne", {
        description: `Vous pouvez nous joindre au ${FOCOM_PHONE_DISPLAY} ou à ${FOCOM_EMAIL}.`,
      });
      return;
    }

    setLoading(true);

    const { error } = await supabase.from("contact_messages").insert({
      name: result.data.name,
      email: result.data.email,
      subject: result.data.subject,
      message: result.data.message,
    });

    if (error) {
      console.error("Supabase error:", error);
      toast.error("Une erreur est survenue", {
        description: "Impossible d'envoyer votre message. Réessayez ou contactez-nous directement.",
      });
    } else {
      toast.success("Message envoyé avec succès !", {
        description: "Nous vous répondrons dans les plus brefs délais.",
      });
      setFormData({ name: "", email: "", subject: "", message: "" });
    }

    setLoading(false);
  };

  return (
    <div className="mx-auto w-full max-w-[1450px] space-y-6 px-4 pt-6 pb-8 sm:px-6 md:px-[clamp(22px,4vw,60px)]">
      <PageBreadcrumb steps={[{ label: "Contact" }]} />

      <PortalPageHero
        eyebrow="FO COM UES ILIAD · Contact"
        title="Contactez-nous."
        description="Une question, un besoin d'assistance ? Notre équipe FO COM est à votre écoute."
        icon={Mail}
        actions={
          <>
            <Button asChild className="bg-[#dc2626] text-white hover:bg-[#b91c1c]">
              <a href="#contact-form">
                <Send className="mr-2 h-4 w-4" /> Envoyer un message
              </a>
            </Button>
            <Button asChild variant="outline" className="border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white">
              <Link to="/faq">
                <HelpCircle className="mr-2 h-4 w-4" /> Consulter la FAQ
              </Link>
            </Button>
          </>
        }
        aside={
          <div className="grid grid-cols-2 gap-2.5">
            {contactInfo.map((item) => (
              <div key={item.title} className="rounded-[12px] border border-white/15 bg-white/10 p-3 backdrop-blur-sm">
                <item.icon className="mb-2 h-4 w-4 text-[#80d5ce]" />
                <p className="text-[12px] font-bold text-white">{item.title}</p>
                <p className="tabular-nums mt-0.5 truncate text-[11px] text-white/75">{item.details}</p>
              </div>
            ))}
          </div>
        }
      />

      <section id="contact-form" className="grid gap-5 lg:grid-cols-3">
        {/* Contact Info */}
        <div className="space-y-3 lg:col-span-1">
          <h2 className="text-[18px] font-extrabold tracking-[-0.02em] text-[#17243a]">Nos coordonnées</h2>
          {contactInfo.map((item, index) => (
            <Card key={index} className="rounded-[13px] border-[#e9edf2] shadow-none">
              <CardContent className="flex items-start gap-3.5 p-4">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-[#e9f8f6] text-[#0d817a]">
                  <item.icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[13px] font-bold text-[#17243a]">{item.title}</h3>
                  {item.href ? (
                    <a href={item.href} className="tabular-nums text-[13px] font-medium text-[#26364b] hover:text-[#c91f2b]">
                      {item.details}
                    </a>
                  ) : (
                    <p className="text-[13px] font-medium text-[#26364b]">{item.details}</p>
                  )}
                  <p className="text-[11px] text-[#8a96a5]">{item.subtext}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Contact Form */}
        <div className="lg:col-span-2">
          <Card className="rounded-[13px] border-[#e9edf2] shadow-none">
            <CardHeader>
              <CardTitle>Envoyez-nous un message</CardTitle>
              <CardDescription>
                Remplissez le formulaire ci-dessous et nous vous répondrons rapidement
              </CardDescription>
            </CardHeader>
            <CardContent>
                  <form onSubmit={handleSubmit} className="space-y-6">
                    <div className="grid md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label htmlFor="name">Nom complet *</Label>
                        <Input
                          id="name" name="name" value={formData.name}
                          onChange={handleChange} placeholder="Votre nom"
                          maxLength={100} className={errors.name ? "border-destructive" : ""}
                        />
                        {errors.name && <p className="text-sm text-destructive">{errors.name}</p>}
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="email">Email *</Label>
                        <Input
                          id="email" name="email" type="email" value={formData.email}
                          onChange={handleChange} placeholder="votre@email.fr"
                          maxLength={255} className={errors.email ? "border-destructive" : ""}
                        />
                        {errors.email && <p className="text-sm text-destructive">{errors.email}</p>}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="subject">Sujet *</Label>
                      <Input
                        id="subject" name="subject" value={formData.subject}
                        onChange={handleChange} placeholder="Objet de votre message"
                        maxLength={200} className={errors.subject ? "border-destructive" : ""}
                      />
                      {errors.subject && <p className="text-sm text-destructive">{errors.subject}</p>}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="message">Message *</Label>
                      <Textarea
                        id="message" name="message" value={formData.message}
                        onChange={handleChange} placeholder="Votre message..."
                        rows={6} maxLength={2000}
                        className={errors.message ? "border-destructive" : ""}
                      />
                      <div className="flex justify-between items-center">
                        {errors.message
                          ? <p className="text-sm text-destructive">{errors.message}</p>
                          : <span />}
                        <span className="text-xs text-muted-foreground">{formData.message.length}/2000</span>
                      </div>
                    </div>

                    <Button type="submit" size="lg" disabled={loading}>
                      {loading ? (
                        <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Envoi en cours...</>
                      ) : (
                        <><Send className="h-4 w-4 mr-2" />Envoyer le message</>
                      )}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </div>
      </section>
    </div>
  );
};

export default Contact;