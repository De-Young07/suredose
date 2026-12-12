import { Link } from "react-router-dom";
import { ShieldCheck, KeyRound, Stethoscope, Pill, Info, ArrowRight, HeartPulse, MessageCircle, Globe } from "lucide-react";
import { useTranslation } from "react-i18next";
import BigButton from "@/components/BigButton";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import phoneTimeline from "@/assets/phone-timeline.png";
import phonePlan from "@/assets/phone-plan.png";

export default function Index() {
  const { t } = useTranslation();

  const actions = [
    { to: "/patient", icon: KeyRound, title: t("home.actionPatient"), desc: t("home.actionPatientDesc") },
    { to: "/pharmacist", icon: Pill, title: t("home.actionPharmacist"), desc: t("home.actionPharmacistDesc") },
    { to: "/doctor", icon: Stethoscope, title: t("home.actionDoctor"), desc: t("home.actionDoctorDesc") },
    { to: "/learn", icon: Info, title: t("home.actionLearn"), desc: t("home.actionLearnDesc") },
  ];

  const features = [
    { icon: HeartPulse, title: t("home.f1Title"), desc: t("home.f1Desc") },
    { icon: KeyRound, title: t("home.f2Title"), desc: t("home.f2Desc") },
    { icon: MessageCircle, title: t("home.f3Title"), desc: t("home.f3Desc") },
    { icon: Globe, title: t("home.f4Title"), desc: t("home.f4Desc") },
  ];

  return (
    <div className="min-h-screen sd-gradient">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 pt-6">
        <div className="flex items-center gap-1.5">
          <ShieldCheck className="h-6 w-6 text-primary" />
          <span className="text-base font-semibold">{t("common.appName")}</span>
        </div>
        <div className="flex items-center gap-2">
          <LanguageSwitcher compact />
          <Link to="/learn" className="text-sm font-medium text-primary">{t("common.learn")}</Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-5 pb-20 pt-8">
        <section className="sd-fade-in grid items-center gap-10 md:grid-cols-2 md:gap-12 md:pt-6">
          <div className="order-2 md:order-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[hsl(var(--primary-soft))] px-3 py-1 text-xs font-semibold text-primary">
              <ShieldCheck className="h-3.5 w-3.5" /> Guided dose adherence · Nigeria
            </span>
            <h1 className="mt-4 text-4xl font-semibold leading-[1.05] tracking-tight md:text-6xl">Finish every treatment. Right dose, every time.</h1>
            <p className="mt-3 text-lg font-medium text-foreground">Malaria ACTs · Dose-by-dose guidance · Built for clinic rollout</p>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted-foreground md:text-base">
              Treatment doesn't fail only at the clinic — it fails at home. A SureDose code from your pharmacist or doctor turns into clear SMS/WhatsApp reminders and exact dosage tracking in your language.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/patient">
                <BigButton variant="primary" fullWidth={false} className="px-8">{t("home.startCta")}</BigButton>
              </Link>
              <Link to="/portal">
                <BigButton variant="outline" fullWidth={false} className="px-8">Clinician portal</BigButton>
              </Link>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Demo code: <span className="font-mono font-semibold">SD-MAL-2024</span> with any valid Nigerian phone number.
            </p>
          </div>

          <div className="relative order-1 mx-auto h-[420px] w-full max-w-md md:order-2 md:h-[580px]">
            <div className="absolute right-6 top-4 h-56 w-56 rounded-full bg-primary/85 md:right-10 md:h-80 md:w-80" aria-hidden />
            <div className="absolute -bottom-2 left-0 h-36 w-36 rounded-full bg-[hsl(var(--primary-soft))] md:h-52 md:w-52" aria-hidden />
            <img
              src={phonePlan}
              alt="SureDose treatment plan with active medication and dose reminders"
              width={1024}
              height={1536}
              className="absolute left-0 top-6 h-[330px] w-auto rotate-[-6deg] drop-shadow-2xl md:h-[480px]"
            />
            <img
              src={phoneTimeline}
              alt="SureDose daily timeline showing taken and upcoming doses"
              width={1024}
              height={1536}
              className="absolute bottom-0 right-0 h-[360px] w-auto rotate-[5deg] drop-shadow-2xl md:h-[510px]"
            />
          </div>
        </section>

        <section className="mt-10 grid grid-cols-3 gap-3 md:max-w-2xl">
          <Stat n="5" l="Nigerian languages" />
          <Stat n="1-Tap" l="Dose check-ins" />
          <Stat n="SMS" l="Direct reminders" />
        </section>

        <section className="mt-8 grid gap-3 md:grid-cols-2">
          {actions.map((a) => (
            <Link key={a.to} to={a.to} className="block">
              <div className="sd-card flex items-center gap-4 transition-all hover:border-primary/40">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[hsl(var(--primary-soft))] text-primary">
                  <a.icon className="h-6 w-6" />
                </div>
                <div className="flex-1">
                  <div className="text-base font-semibold">{a.title}</div>
                  <div className="text-sm text-muted-foreground">{a.desc}</div>
                </div>
                <ArrowRight className="h-5 w-5 text-muted-foreground" />
              </div>
            </Link>
          ))}
          <Link to="/portal" className="block">
            <div className="sd-card flex items-center gap-4 transition-all hover:border-primary/40">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[hsl(var(--primary-soft))] text-primary">
                <HeartPulse className="h-6 w-6" />
              </div>
              <div className="flex-1">
                <div className="text-base font-semibold">Clinician portal</div>
                <div className="text-sm text-muted-foreground">Your activated treatments, codes & bulk printing</div>
              </div>
              <ArrowRight className="h-5 w-5 text-muted-foreground" />
            </div>
          </Link>
        </section>

        <section className="mt-10">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Why teams trust SureDose</h2>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {features.map((f) => (
              <div key={f.title} className="sd-card">
                <div className="flex items-start gap-3">
                  <f.icon className="mt-0.5 h-5 w-5 text-primary" />
                  <div>
                    <div className="font-semibold">{f.title}</div>
                    <div className="mt-0.5 text-sm text-muted-foreground">{f.desc}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-10">
          <div className="sd-card sd-soft">
            <h2 className="text-sm font-semibold text-primary">Built to prevent underdosing & overdosing at home</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Clinicians set the exact tablet count and interval at the counter. Patients get timely reminders and clear missed-dose or severe-symptom escalation guidance.
            </p>
          </div>
        </section>

        <section className="mt-10">
          <Link to="/patient">
            <BigButton variant="primary">{t("home.startCta")}</BigButton>
          </Link>
          <p className="mt-3 text-center text-xs text-muted-foreground">
            Demo code: <span className="font-mono font-semibold">SD-MAL-2024</span> with any valid Nigerian phone number.
          </p>
        </section>
      </main>
    </div>
  );
}

function Stat({ n, l }: { n: string; l: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-3 text-center">
      <div className="text-lg font-bold text-primary">{n}</div>
      <div className="mt-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">{l}</div>
    </div>
  );
}

function Quote({ name, role, text }: { name: string; role: string; text: string }) {
  return (
    <figure className="sd-card">
      <blockquote className="text-sm leading-relaxed">"{text}"</blockquote>
      <figcaption className="mt-2 text-xs text-muted-foreground"><span className="font-semibold text-foreground">{name}</span> · {role}</figcaption>
    </figure>
  );
}
