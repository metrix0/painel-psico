"use client";

import { createContext, useContext, useEffect, useState } from "react";

const PwaContext = createContext({ prompt: null, setPrompt: () => {}, installed: false, platform: "" });

export function PwaProvider({ children }) {
  const [prompt, setPrompt] = useState(null);
  const [installed, setInstalled] = useState(false);
  const [platform, setPlatform] = useState("");
  useEffect(() => {
    const media = window.matchMedia("(display-mode: standalone)");
    const update = () => setInstalled(media.matches || navigator.standalone === true);
    const onPrompt = event => { event.preventDefault(); setPrompt(event); };
    const onInstalled = () => { setInstalled(true); setPrompt(null); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    media.addEventListener("change", update);
    update();
    const ua = navigator.userAgent;
    setPlatform(/iPad|iPhone|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
      ? "ios" : /Android/i.test(ua) ? "android" : /Macintosh/i.test(ua) ? "mac" : "desktop");
    if ("serviceWorker" in navigator && window.isSecureContext && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(error => console.warn("PWA registration:", error));
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      media.removeEventListener("change", update);
    };
  }, []);
  return <PwaContext.Provider value={{ prompt, setPrompt, installed, platform }}>{children}</PwaContext.Provider>;
}

export function PwaInstallButton({ sidebar = false }) {
  const { prompt, setPrompt, installed, platform } = useContext(PwaContext);
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  if (installed || !platform) return null;

  async function install() {
    if (!prompt) { setHelp(value => !value); return; }
    setBusy(true);
    setHelp(false);
    try {
      await prompt.prompt();
      await prompt.userChoice;
    } catch {
      setHelp(true);
    } finally {
      setPrompt(null);
      setBusy(false);
    }
  }

  return <div className={sidebar ? "pwa-install pwa-install-sidebar" : "pwa-install"}>
    <button type="button" className={sidebar ? "signout pwa-install-trigger" : "btn soft pwa-install-trigger"} disabled={busy}
      aria-expanded={help} onClick={() => void install()}>
      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3v12m-4-4 4 4 4-4M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
      </svg>
      Instalar aplicativo
    </button>
    {help && <div className="pwa-install-help" role="status">
      {platform === "ios" ? "No Safari, toque em Compartilhar e depois em Adicionar à Tela de Início."
        : platform === "android" ? "No Chrome, abra o menu ⋮ e toque em Instalar aplicativo ou Adicionar à tela inicial."
        : platform === "mac" ? "No Safari, escolha Arquivo → Adicionar ao Dock; no Chrome, use o menu de instalação."
        : "No Chrome ou Edge, abra o menu do navegador e procure Instalar Painel Psico (ou o ícone de instalação na barra de endereço)."}
    </div>}
  </div>;
}
