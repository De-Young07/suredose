import { useState } from "react";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import ShellHeader from "@/components/ShellHeader";
import BigButton from "@/components/BigButton";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export default function Auth() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email)) return toast.error(t("auth.invalidEmail"));
    if (password.length < 8) return toast.error(t("auth.weakPassword"));
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      toast.success(t("auth.signedIn"));
      const role = params.get("role");
      const defaultPath = role === "doctor" ? "/doctor" : "/pharmacist";
      const redirect = params.get("redirect") || defaultPath;
      navigate(redirect);
    } catch (e: any) {
      toast.error(e.message ?? t("common.error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ShellHeader title={t("auth.title")} subtitle={t("auth.subtitle")}>
      <div className="sd-card space-y-3">
        <div>
          <label className="text-sm font-medium">{t("auth.email")}</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1.5 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none"
          />
        </div>
        <div>
          <label className="text-sm font-medium">{t("auth.password")}</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1.5 h-12 w-full rounded-xl border border-input bg-background px-3 text-base focus:border-primary focus:outline-none"
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Clinic staff accounts are provisioned by your clinic administrator.
        </p>
      </div>
      <div className="mt-6">
        <BigButton onClick={submit} disabled={busy}>
          <ShieldCheck className="mr-2 h-5 w-5" />
          {t("auth.signIn")}
        </BigButton>
      </div>
      <Link to="/" className="mt-4 block text-center text-xs text-muted-foreground">← {t("common.exit")}</Link>
    </ShellHeader>
  );
}
