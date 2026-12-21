import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { Mail, CheckCircle2, Loader2 } from 'lucide-react';
import { z } from 'zod';

const emailSchema = z.string().trim().toLowerCase().email("Veuillez entrer une adresse email valide").max(254, "L'email est trop long");

export function NewsletterSubscriptionForm() {
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const { toast } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setIsSubscribed(false);
    try {
      const normalizedEmail = emailSchema.parse(email);
      const unsubscribeToken = crypto.randomUUID();
      const { error: insertError } = await supabase.from('newsletter_subscribers').insert({
        email: normalizedEmail, is_active: true, unsubscribe_token: unsubscribeToken,
        subscribed_at: new Date().toISOString(),
      });

      if (insertError?.code === '23505') {
        const { error } = await supabase.functions.invoke('request-newsletter-resubscription', {
          body: { email: normalizedEmail },
        });
        if (error) console.error('Newsletter resubscription request failed:', error);
        toast({
          title: 'Vérifiez votre boîte mail',
          description: "Si cette adresse correspond à un ancien abonnement désactivé, un lien de confirmation a été demandé. Vérifiez également vos courriers indésirables.",
        });
        setEmail('');
        return;
      }
      if (insertError) throw insertError;

      const { error: welcomeError } = await supabase.functions.invoke('send-welcome-email', {
        body: { email: normalizedEmail, unsubscribeToken },
      });
      toast({
        title: 'Abonnement enregistré',
        description: welcomeError
          ? "Votre abonnement est enregistré, mais l'email de bienvenue n'a pas pu être envoyé."
          : "Merci de vous être abonné à la newsletter FO COM UES ILIAD.",
      });
      setIsSubscribed(true);
      setEmail('');
    } catch (error: unknown) {
      if (error instanceof z.ZodError) {
        toast({ title: 'Erreur de validation', description: error.errors[0].message, variant: 'destructive' });
      } else {
        console.error('Newsletter subscription error:', error);
        toast({ title: 'Erreur', description: "Une erreur est survenue lors de l'abonnement. Veuillez réessayer.", variant: 'destructive' });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="space-y-2">
        <Label htmlFor="newsletter-email" className="text-background">Votre adresse email</Label>
        <Input id="newsletter-email" type="email" maxLength={254} placeholder="votre@email.com"
          value={email} onChange={(e) => setEmail(e.target.value)}
          onBlur={() => setEmail((value) => value.trim().toLowerCase())}
          required disabled={isSubmitting || isSubscribed}
          className="bg-background text-foreground placeholder:text-muted-foreground" />
      </div>
      <Button type="submit" className="w-full" disabled={isSubmitting || isSubscribed}>
        {isSubmitting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Abonnement en cours...</>
          : isSubscribed ? <><CheckCircle2 className="mr-2 h-4 w-4" />Abonné !</>
          : <><Mail className="mr-2 h-4 w-4" />S'abonner</>}
      </Button>
      {isSubscribed && <p className="text-sm text-center text-background/70">Votre abonnement est enregistré. Vous recevrez bientôt nos actualités.</p>}
    </form>
  );
}
