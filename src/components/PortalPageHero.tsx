import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

interface PortalPageHeroProps {
  eyebrow: string;
  title: string;
  description: string;
  icon: LucideIcon;
  badge?: string;
  actions?: ReactNode;
  aside?: ReactNode;
}

export function PortalPageHero({
  eyebrow,
  title,
  description,
  icon: Icon,
  badge,
  actions,
  aside,
}: PortalPageHeroProps) {
  return (
    <section className="relative overflow-hidden rounded-[18px] bg-[linear-gradient(112deg,#14243b_0%,#1d334c_66%,#0d615f_100%)] text-white">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-[6%] -top-[180px] hidden h-[330px] w-[330px] rounded-full border border-white/10 shadow-[0_0_0_35px_rgba(255,255,255,0.03),0_0_0_75px_rgba(255,255,255,0.02)] md:block"
      />

      <div className="relative grid gap-6 px-6 py-7 sm:px-8 sm:py-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:px-10 lg:py-9">
        <div className="min-w-0">
          <div className="mb-3 inline-flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.15em] text-[#80d5ce]">
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span>{eyebrow}</span>
          </div>
          <h1 className="max-w-3xl text-balance text-[clamp(26px,3.1vw,38px)] font-extrabold leading-[1.1] tracking-[-0.035em] text-white">
            {title}
          </h1>
          <p className="mt-3 max-w-2xl text-[13px] leading-[1.65] text-[#d0d9e3] sm:text-[14px]">
            {description}
          </p>
          {badge && (
            <p className="mt-3 text-[12px] font-semibold text-[#80d5ce]">
              {badge}
            </p>
          )}
          {actions && <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap">{actions}</div>}
        </div>
        {aside && <div className="grid gap-3 sm:grid-cols-2 lg:w-80 lg:grid-cols-1">{aside}</div>}
      </div>
    </section>
  );
}
